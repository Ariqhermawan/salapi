// Organizer follows (20261204170000_organizer_follows.sql): a signed-in, non-anonymous account follows an organizer's
// wallet; only the count is public, and names go only to the account whose own list it is (owner, 24 Dec 2026). The
// server module runs over stand-ins for the database and the session.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as follows from "../lib/organizer-follows.ts";
import { ORGANIZER_PROFILE_COPY } from "../lib/i18n/organizer-profile.ts";
import { appRequire } from "./app-require.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const owner = "00000000-0000-4000-8000-000000000001";
const organizer = `G${"A".repeat(55)}`;
const mine = `G${"B".repeat(55)}`;

test("the follow RPC result is read strictly; anything unexpected is unavailable, never a follow", () => {
  assert.deepEqual(follows.organizerFollowResult({ ok: true, following: true, followers: 31 }), { ok: true, following: true, followers: 31 });
  assert.deepEqual(follows.organizerFollowResult({ ok: true, following: false, followers: 0 }), { ok: true, following: false, followers: 0 });
  for (const code of ["self", "rate_limited", "limit", "invalid"] as const)
    assert.deepEqual(follows.organizerFollowResult({ ok: false, code }), { ok: false, code, error: follows.ORGANIZER_FOLLOW_ERRORS[code] });
  for (const bad of [null, "ok", { ok: true, following: "yes", followers: 1 }, { ok: true, following: true, followers: -1 },
    { ok: true, following: true, followers: 1.5 }, { ok: false, code: "drop table" }, []])
    assert.equal((follows.organizerFollowResult(bad) as { code?: string }).code, "unavailable", JSON.stringify(bad));
});

test("the old per-device flag is read defensively, offered once to a signed-in visitor, and cleared on any answer", () => {
  assert.equal(follows.legacyOrganizerFollowKey("readers_club"), "salapi.organizer.follow.readers_club");
  assert.equal(follows.legacyOrganizerFollowKey("Bad Handle"), null);
  const store = new Map([["salapi.organizer.follow.readers_club", "1"], ["salapi.organizer.follow.other", "0"]]);
  const storage = { getItem: (key: string) => store.get(key) ?? null, removeItem: (key: string) => { store.delete(key); } };
  assert.equal(follows.readLegacyOrganizerFollow(storage, "readers_club"), true);
  assert.equal(follows.readLegacyOrganizerFollow(storage, "other"), false);
  assert.equal(follows.readLegacyOrganizerFollow({ getItem() { throw new Error("blocked"); } }, "readers_club"), false);
  assert.equal(follows.readLegacyOrganizerFollow(null, "readers_club"), false);
  follows.clearLegacyOrganizerFollow(storage, "readers_club");
  assert.equal(store.has("salapi.organizer.follow.readers_club"), false);
  assert.doesNotThrow(() => follows.clearLegacyOrganizerFollow({ removeItem() { throw new Error("blocked"); } }, "readers_club"));

  const state = (viewer: follows.OrganizerFollowViewer, following: boolean) => ({ ok: true as const, followers: 3, viewer, following });
  assert.equal(follows.legacyFollowOffer(state("account", false), true), "offer");
  assert.equal(follows.legacyFollowOffer(state("account", true), true), "clear", "already following: nothing to convert");
  assert.equal(follows.legacyFollowOffer(state("self", false), true), "clear", "your own profile: the flag means nothing");
  assert.equal(follows.legacyFollowOffer(state("guest", false), true), "keep", "a guest keeps the flag until they sign in");
  assert.equal(follows.legacyFollowOffer(state("account", false), false), "keep");
  assert.equal(follows.legacyFollowOffer({ ok: false, code: "unavailable", error: "" }, true), "keep");
  assert.equal(follows.legacyFollowOffer(null, true), "keep");
});

type Account = { ok: true; ownerId: string; address: string } | { ok: false; code: string; ownerId?: string };
function server(options: { account?: Account; count?: number | null; own?: boolean; ownError?: boolean; rpc?: unknown; rpcError?: boolean;
  preview?: boolean; configured?: boolean } = {}) {
  const calls = { rpc: [] as unknown[], counts: [] as unknown[][], own: [] as unknown[][], account: 0 };
  const result = (value: unknown) => ({ abortSignal: () => ({ then: (resolve: (value: unknown) => unknown) => Promise.resolve(value).then(resolve),
    maybeSingle: async () => value }) });
  const admin = {
    from(table: string) {
      assert.equal(table, "organizer_follows");
      return { select(columns: string, opts?: { count?: string; head?: boolean }) {
        const filters: unknown[] = [];
        const chain = {
          eq(column: string, value: string) {
            filters.push([column, value]);
            if (opts?.head) {
              calls.counts.push(filters);
              return result(options.count === null ? { count: null, error: { code: "x" } } : { count: options.count ?? 0, error: null });
            }
            if (filters.length < 2) return chain;
            assert.equal(columns, "organizer_wallet");
            calls.own.push(filters);
            return result(options.ownError ? { data: null, error: { code: "x" } } : { data: options.own ? { organizer_wallet: value } : null, error: null });
          },
        };
        assert.ok(opts?.head ? columns === "follower_id" && opts.count === "exact" : true);
        return chain;
      } };
    },
    rpc(name: string, args: unknown) {
      assert.equal(name, "set_organizer_follow");
      calls.rpc.push(args);
      return result(options.rpcError ? { data: null, error: { code: "x" } } : { data: options.rpc ?? { ok: true, following: true, followers: 1 }, error: null });
    },
  };
  const api = appRequire({ stubs: {
    // The fixture wallets have the shape of an address, not its checksum.
    "@stellar/stellar-sdk": { StrKey: { isValidEd25519PublicKey: (value: string) => /^G[A-Z2-7]{55}$/.test(value) } },
    "@/lib/local-preview": { isLocalPreview: options.preview ?? false },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => admin },
    "@/lib/supabase/env": { supabaseAdminConfigured: () => options.configured ?? true },
    "@/lib/server/accountWallet": { async readAccountWallet() { calls.account++; return options.account ?? { ok: true, ownerId: owner, address: mine }; } },
  } })<typeof import("../lib/server/organizerFollows.ts")>("@/lib/server/organizerFollows");
  return { ...api, calls };
}

test("anyone reads the count; only the signed-in viewer learns their own follow, and never who else follows", async () => {
  const guest = server({ account: { ok: false, code: "guest" }, count: 12 });
  assert.deepEqual(plain(await guest.readOrganizerFollowState(organizer)), { ok: true, followers: 12, viewer: "guest", following: false });
  assert.deepEqual(guest.calls.own, [], "a guest's read never looks up follower rows");
  assert.deepEqual(plain(guest.calls.counts), [[["organizer_wallet", organizer]]]);

  const account = server({ count: 31, own: true });
  assert.deepEqual(plain(await account.readOrganizerFollowState(organizer)), { ok: true, followers: 31, viewer: "account", following: true });
  assert.deepEqual(plain(account.calls.own), [[["follower_id", owner], ["organizer_wallet", organizer]]], "only the viewer's own row");

  const noWallet = server({ account: { ok: false, code: "no_wallet", ownerId: owner }, count: 2, own: false });
  assert.deepEqual(plain(await noWallet.readOrganizerFollowState(organizer)), { ok: true, followers: 2, viewer: "account", following: false });

  const self = server({ account: { ok: true, ownerId: owner, address: organizer }, count: 5 });
  assert.deepEqual(plain(await self.readOrganizerFollowState(organizer)), { ok: true, followers: 5, viewer: "self", following: false });

  const anonymous = server({ account: { ok: false, code: "unavailable" }, count: 1 });
  assert.equal((await anonymous.readOrganizerFollowState(organizer) as { viewer?: string }).viewer, "guest");

  for (const broken of [server({ count: null }), server({ ownError: true }), server({ preview: true }), server({ configured: false })])
    assert.equal((await broken.readOrganizerFollowState(organizer) as { code?: string }).code, "unavailable");
  assert.equal((await server().readOrganizerFollowState("not-a-wallet") as { code?: string }).code, "invalid");
});

// ── The two lists on the account's own Profile (owner, 24 Dec 2026) ──────────────────────────────────────────────────

type Follow = { follower_id: string; organizer_wallet: string; created_at: string };
const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
/** The nth account: its user id and its wallet. */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const wallet = (n: number) => `G${"C".repeat(53)}${letters[Math.floor(n / 32)]}${letters[n % 32]}`;
/** A database that really filters, orders, counts and cuts, so a missing filter hands out somebody else's rows. */
function people(options: { account?: Account; follows?: Follow[]; short?: boolean; broken?: string[]; handles?: Map<string, string> | "down"; photos?: "down";
  slow?: "account" | "registry" | "photos" } = {}) {
  const never = new Promise<never>(() => {});
  const asked = { photoBatches: [] as number[], handles: [] as string[][], tables: [] as string[], bounded: 0 };
  const accounts = Array.from({ length: 90 }, (_, n) => ({ user_id: id(n), public_key: wallet(n) })).filter(row => row.user_id !== id(7));
  const admin = { from(table: string) {
    asked.tables.push(table);
    let rows: Record<string, string>[] = table === "wallets" ? accounts : table === "organizer_follows" ? options.follows ?? [] : assert.fail(table), limit = Infinity;
    const query = {
      select: () => query,
      eq(column: string, value: string) { rows = rows.filter(row => row[column] === value); return query; },
      in(column: string, values: string[]) { rows = rows.filter(row => values.includes(row[column])); return query; },
      order(column: string, { ascending }: { ascending: boolean }) { rows = [...rows].sort((a, b) => a[column].localeCompare(b[column]) * (ascending ? 1 : -1)); return query; },
      limit(value: number) { limit = value; return query; },
      abortSignal(signal: unknown) { assert.ok(signal instanceof AbortSignal); asked.bounded++; return query; },
      then: (done: (value: unknown) => unknown) => Promise.resolve(options.broken?.includes(table) ? { data: null, count: null, error: { code: "x" } }
        : { data: rows.slice(0, options.short ? 1 : limit), count: rows.length, error: null }).then(done),
    };
    return query;
  } };
  const api = appRequire({ globals: { AbortSignal, setTimeout: (done: () => void, ms: number, ...values: []) => setTimeout(done, ms / 100, ...values) }, stubs: {
    "@stellar/stellar-sdk": { StrKey: { isValidEd25519PublicKey: (value: string) => /^G[A-Z2-7]{55}$/.test(value) } },
    "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => admin },
    "@/lib/supabase/env": { supabaseAdminConfigured: () => true },
    "@/lib/server/accountWallet": { readAccountWallet: async () => options.slow === "account" ? never : options.account ?? { ok: true, ownerId: owner, address: mine } },
    "@/lib/server/walletActivityIdentity": { async readRegistryHandles(wallets: string[]) {
      asked.handles.push(wallets);
      if (options.handles === "down") throw new Error("registry down");
      if (options.slow === "registry") return never;
      return options.handles ?? new Map(wallets.map(value => [value, `user_${value.slice(-2).toLowerCase()}`]));
    } },
    "@/lib/server/publicAccountPhoto": { async readPublicAccountPhotosByHandle(byHandle: Map<string, string>) {
      asked.photoBatches.push(byHandle.size);
      if (options.photos === "down") throw new Error("photos down");
      if (options.slow === "photos") return never;
      return new Map([...byHandle.keys()].map(handle => [handle, `/api/public/account-photo/@${handle}?v=1`]));
    } },
  } })<typeof import("../lib/server/organizerFollows.ts")>("@/lib/server/organizerFollows");
  return { read: async (kind: unknown, expectedOwner: unknown = owner) => plain(await api.readOwnFollowList(kind, expectedOwner)), asked };
}
const followsMe = (n: number, created_at: string, organizer_wallet = mine): Follow => ({ follower_id: id(n), organizer_wallet, created_at });

test("an account reads the names in its own two lists, newest first, whatever the date of the follow", async () => {
  const rows = [followsMe(2, "2026-12-05T10:00:00Z"), followsMe(3, "2026-12-24T05:00:00Z"), followsMe(4, "2026-12-23T10:00:00Z"), followsMe(5, "2026-12-24T05:00:00Z", organizer),
    { follower_id: owner, organizer_wallet: wallet(9), created_at: "2026-12-06T10:00:00Z" }, { follower_id: id(4), organizer_wallet: wallet(8), created_at: "2026-12-06T10:00:00Z" }];
  const h = people({ follows: rows });
  const named = (n: number, day: string) => { const username = `user_${wallet(n).slice(-2).toLowerCase()}`; return { username, photoUrl: `/api/public/account-photo/@${username}?v=1`, day }; };
  // Owner, 24 Dec 2026, "Tampilkan semua": no cut-off date, so a follow from before that day is named like any other.
  assert.deepEqual(await h.read("followers"), { ok: true, total: 3, people: [named(3, "2026-12-24"), named(4, "2026-12-23"), named(2, "2026-12-05")] });
  assert.deepEqual(await h.read("following"), { ok: true, total: 1, people: [named(9, "2026-12-06")] });
  assert.equal(h.asked.bounded, h.asked.tables.length, "every read has a timeout");
  // One zone for everyone, Jakarta, where 18:30 UTC is already the next day. A zone the caller could choose (a cookie, an
  // argument) would show the minute of a follow: the day flips with it.
  const late = await people({ follows: [followsMe(2, "2026-12-23T18:30:00Z")] }).read("followers");
  assert.equal(late.ok && late.people[0].day, "2026-12-24");
  assert.doesNotMatch(read("../app/organizer-follow-actions.ts"), /cookies|time-zone/i);
});

test("nobody else gets a name: a guest and an unknown session get nothing, and an answer holds no wallet, id or email", async () => {
  const follows = [followsMe(2, "2026-12-05T10:00:00Z")];
  for (const code of ["guest", "unavailable"]) {
    const h = people({ account: { ok: false, code }, follows });
    for (const kind of ["followers", "following"]) assert.deepEqual(await h.read(kind), { ok: false });
    assert.deepEqual(h.asked.tables, [], "no row is read for them");
  }
  // The page shows another account than the one signed in now (another tab changed it): nothing, and no row is read. Whom
  // the page names only ever closes the list: the rows are always the session's own.
  for (const other of [id(2), mine, "", null, undefined]) {
    const changed = people({ follows: [...follows, { follower_id: id(2), organizer_wallet: organizer, created_at: "2026-12-06T10:00:00Z" }] });
    for (const kind of ["followers", "following"]) assert.deepEqual(await changed.read(kind, other ?? null), { ok: false });
    assert.deepEqual(changed.asked.tables, []);
  }
  // Only the kind can be asked for; an account or a wallet in its place is refused before any read.
  const h = people({ follows });
  for (const kind of [mine, id(2), "", null, undefined, { kind: "followers" }, ["followers"]]) assert.deepEqual(await h.read(kind), { ok: false });
  assert.deepEqual(h.asked.tables, []);
  const answer = await people({ follows, handles: new Map() }).read("followers");
  assert.deepEqual(answer, { ok: true, total: 1, people: [{ username: null, photoUrl: null, day: "2026-12-05" }] }, "no username: neither a photo (its address would name the wallet) nor anything else");
  for (const text of [JSON.stringify(answer), JSON.stringify(await h.read("followers"))]) assert.doesNotMatch(text, /G[A-Z2-7]{55}|00000000-0000|@[^"/]*\./);
});

test("a slow list never holds up the next Server Action, and gives up by itself; slow photos only cost the photos", async () => {
  // Server Actions run one at a time on the client: the action has to end while its list is still being read.
  const asked: unknown[][] = [];
  const { readOwnFollows } = appRequire({ stubs: { "@/lib/server/organizerFollows": { readOwnFollowList: (...args: unknown[]) => { asked.push(args); return new Promise(() => {}); } } } })
    <typeof import("../app/organizer-follow-actions.ts")>("@/app/organizer-follow-actions");
  assert.ok((await readOwnFollows("followers", owner)).list instanceof Promise);
  assert.deepEqual(asked, [["followers", owner]]);

  // One limit over all the names together, the session check included, which has none of its own.
  const follows = [followsMe(2, "2026-12-05T10:00:00Z")];
  for (const slow of ["account", "registry"] as const) assert.deepEqual(await people({ follows, slow }).read("followers"), { ok: false }, slow);
  const bare = await people({ follows, slow: "photos" }).read("followers");
  assert.deepEqual(bare.ok && bare.people.map(person => [person.username !== null, person.photoUrl]), [[true, null]]);
});

test("a read that failed says so: never an empty list, a missing row or a name taken away", async () => {
  const follows = [followsMe(2, "2026-12-05T10:00:00Z"), followsMe(3, "2026-12-06T10:00:00Z")];
  for (const [why, over] of Object.entries({ follows: { broken: ["organizer_follows"] }, wallets: { broken: ["wallets"] }, registry: { handles: "down" as const }, "a short page": { short: true } }))
    assert.deepEqual(await people({ follows, ...over }).read("followers"), { ok: false }, why);
  // A photo is only a photo: every row stays, with initials.
  const bare = await people({ follows, photos: "down" }).read("followers");
  assert.deepEqual(bare.ok && bare.people.map(person => [person.username !== null, person.photoUrl]), [[true, null], [true, null]]);
  // A follower whose wallet row is gone is still one row (7 has none).
  const gone = await people({ follows: [followsMe(7, "2026-12-07T10:00:00Z"), ...follows] }).read("followers");
  assert.deepEqual(gone.ok && [gone.total, gone.people.map(person => person.username === null)], [3, [true, false, false]]);
  // Really nobody, and an account nobody can follow yet: empty, not failed.
  assert.deepEqual(await people().read("followers"), { ok: true, total: 0, people: [] });
  assert.deepEqual(await people({ account: { ok: false, code: "no_wallet", ownerId: owner } }).read("followers"), { ok: true, total: 0, people: [] });
});

test("a long list is its newest 50, with the whole total and every photo", async () => {
  const h = people({ follows: Array.from({ length: 80 }, (_, n) => followsMe(n + 8, new Date(Date.UTC(2026, 10, 1) + n * 3_600_000).toISOString())) });
  const answer = await h.read("followers");
  assert.ok(answer.ok);
  assert.deepEqual([answer.total, answer.people.length, answer.people[0].username, answer.people.at(-1)?.username],
    [80, follows.FOLLOW_LIST_ROWS, `user_${wallet(87).slice(-2).toLowerCase()}`, `user_${wallet(38).slice(-2).toLowerCase()}`]);
  assert.deepEqual([h.asked.handles.length, h.asked.photoBatches], [1, [24, 24, 2]], "one registry batch; photos within the photo read's own cap, which would drop the rest");
  assert.ok(answer.people.every(person => person.photoUrl));
});

test("follow and unfollow run the rate-limited database function for the signed-in account only", async () => {
  const h = server({ rpc: { ok: true, following: true, followers: 32 } });
  assert.deepEqual(plain(await h.setOrganizerFollow(organizer, true)), { ok: true, following: true, followers: 32 });
  assert.deepEqual(plain(h.calls.rpc), [{ p_follower: owner, p_organizer: organizer, p_follow: true }]);

  const guest = server({ account: { ok: false, code: "guest" } });
  assert.equal((await guest.setOrganizerFollow(organizer, true) as { code?: string }).code, "guest");
  const self = server({ account: { ok: true, ownerId: owner, address: organizer } });
  assert.equal((await self.setOrganizerFollow(organizer, true) as { code?: string }).code, "self");
  const anonymous = server({ account: { ok: false, code: "unavailable" } });
  assert.equal((await anonymous.setOrganizerFollow(organizer, true) as { code?: string }).code, "unavailable");
  for (const h2 of [guest, self, anonymous]) assert.deepEqual(h2.calls.rpc, [], "nothing is written for them");

  const invalid = server();
  for (const [wallet, follow] of [["nope", true], [organizer, "yes"], [organizer, 1]] as const)
    assert.equal((await invalid.setOrganizerFollow(wallet, follow) as { code?: string }).code, "invalid");
  assert.equal(invalid.calls.account, 0, "invalid input is refused before the account is read");

  assert.equal((await server({ rpc: { ok: false, code: "rate_limited" } }).setOrganizerFollow(organizer, false) as { code?: string }).code, "rate_limited");
  assert.equal((await server({ rpcError: true }).setOrganizerFollow(organizer, false) as { code?: string }).code, "unavailable");
  assert.equal((await server({ preview: true }).setOrganizerFollow(organizer, true) as { code?: string }).code, "unavailable");
});

test("the server actions only forward to the follow module", () => {
  const actions = read("../app/organizer-follow-actions.ts");
  assert.match(actions, /^"use server";/);
  assert.match(actions, /return readOrganizerFollowState\(organizerWallet\);/);
  assert.match(actions, /return setOrganizerFollow\(organizerWallet, follow\);/);
});

test("the profile shows the count where the prototype does, follows through the account, and never converts the old flag silently", () => {
  const screen = read("../components/screens/OrganizerProfileScreen.tsx");
  const css = read("../components/screens/OrganizerProfileScreen.module.css");
  assert.doesNotMatch(screen, /localStorage\.setItem|on this device", \{/, "follows are no longer kept in the browser");
  assert.match(screen, /readOrganizerFollow\(address\)/);
  assert.match(screen, /setOrganizerFollowing\(address, next\)/);
  // You's blue card (owner request 14 Dec 2026): Followers, Following and Causes supported above Follow, Tip and Report.
  assert.match(screen, /<ProfileCounts followers=\{followers\} following=\{organizer\?\.following \?\? null\}/);
  assert.ok(screen.indexOf("<ProfileCounts") < screen.indexOf("className={styles.actions}"), "the counts sit above the actions");
  assert.match(css, /\.actions > :is\(\.follow, \.donate\) \{ min-width: 0; flex: 1; \}/);
  // A guest is sent to sign-in; the organizer never sees Follow on their own profile.
  assert.match(screen, /if \(follow\?\.ok && follow\.viewer === "guest"\) return goSignIn\(\);/);
  assert.match(screen, /router\.push\(`\/signin\?next=\$\{encodeURIComponent\(/);
  assert.match(screen, /\{!ownProfile && <button type="button" className=\{styles\.follow\}/);
  // The old flag: offered once to a signed-in visitor (legacyFollowOffer), cleared by Follow or No thanks.
  assert.match(screen, /const step = legacyFollowOffer\(state, readLegacyOrganizerFollow\(localStore\(\), handle\)\);/);
  assert.match(screen, /onClick=\{\(\) => void toggleFollow\(true\)\}>\{c\("Follow"\)\}/);
  assert.match(screen, /onClick=\{answerLegacyOffer\}>\{c\("No thanks"\)\}/);
  for (const key of ["Following @{handle}", "No thanks", "Anonymous",
    "You followed @{handle} on this device before. Follow with your Salapi account?",
    "Following could not be updated. Try again.", "Too many follow changes. Try again in a few minutes."] as const) {
    assert.equal(ORGANIZER_PROFILE_COPY[key].length, 3, key);
    assert.ok(ORGANIZER_PROFILE_COPY[key].every(text => text.length > 0), key);
  }
  assert.equal(ORGANIZER_PROFILE_COPY["Following @{handle}"][0], "Sinusundan mo na si @{handle}", "the prototype's own Tagalog");
});

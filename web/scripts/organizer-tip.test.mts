// Tip the organizer (owner request, 5 Dec 2026; organizer_tips, 20261205120000). The profile's Tip button opens the tip
// flow (never a cause's donate screen); the tip is a username Send whose saved review binds the tip context; a row is
// written only after the transfer is confirmed on chain, once per hash; the public history never carries a name, photo,
// wallet or hash for an Anonymous tip; and the totals add up. Server modules run in a VM with every dependency stubbed:
// no database, network or session is touched.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as sdk from "@stellar/stellar-sdk";
import * as tip from "../lib/organizer-tip.ts";
import { anonymousTip, cardKindLabel, receiptTitle } from "../lib/activity-receipt.ts";
import { ORGANIZER_PROFILE_COPY } from "../lib/i18n/organizer-profile.ts";
import { ORGANIZER_TIP_COPY } from "../lib/i18n/organizer-tip.ts";
import { XLM_ACTIVITY_ASSET, USDC_ACTIVITY_ASSET, type WalletActivityItem } from "../lib/wallet-activity.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const compile = (path: string) => ts.transpileModule(read(path), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
function load<T>(path: string, modules: Record<string, unknown>, globals: Record<string, unknown> = {}): T {
  const exports = {};
  runInNewContext(compile(path), { exports, AbortSignal, Buffer, URLSearchParams, ...globals, require(name: string) {
    if (!(name in modules)) throw new Error(`Unexpected dependency ${name}`);
    return modules[name];
  } });
  return exports as T;
}

const owner = "00000000-0000-4000-8000-000000000001";
const organizer = sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32, 41)).publicKey();
const tipper = sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32, 42)).publicKey();
const shy = sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32, 43)).publicKey();
const hash = "a".repeat(64);
const otherHash = "b".repeat(64);
const intentId = "11111111-1111-4111-8111-111111111111";

// ── The button and the flow ──────────────────────────────────────────────────────────────────────────────────────

test("the organizer profile's button is Tip, opens the tip flow (not a cause), and is hidden on your own profile and without a wallet", () => {
  const screen = read("../components/screens/OrganizerProfileScreen.tsx");
  assert.match(screen, /\{tipHref && <Link className=\{styles\.donate\} href=\{tipHref\} data-testid="organizer-tip">\{c\("Tip"\)\}<\/Link>\}/);
  assert.match(screen, /const tipHref = preview \|\| !address \|\| ownProfile \? null/);
  // A guest goes to sign-in and comes back to this profile; everyone else opens /organizer/<handle>/tip.
  assert.match(screen, /follow\.viewer === "guest" \? `\/signin\?\$\{new URLSearchParams\(\{ next: `\/organizer\/\$\{handle\}` \}\)\}` : `\/organizer\/\$\{handle\}\/tip`/);
  assert.doesNotMatch(screen, /c\("Donate"\)|causeV2DonatePath|causeV1DonationPath|current\?\.donate/);
  // The order in the action row stays Follow, Tip, report flag.
  assert.ok(screen.indexOf("className={styles.follow}") < screen.indexOf('data-testid="organizer-tip"'));
  assert.ok(screen.indexOf('data-testid="organizer-tip"') < screen.indexOf("className={styles.flag}"));
  // The tip page signs a guest in with next back to the profile, and reads the Send asset on the server.
  const page = read("../app/organizer/[username]/tip/page.tsx");
  assert.match(page, /await requireWalletSession\(`\/organizer\/\$\{handle\}`\);/);
  assert.match(page, /if \(await viewerSendAsset\(\) === "USDC"\)/);
  assert.match(page, /readContract\(CONTRACTS\.usernameRegistry, "resolve", \[sc\.str\(handle\)\]\)/);
});

test("Tip reads as the owner asked in every language", () => {
  assert.deepEqual(ORGANIZER_PROFILE_COPY.Tip, ["Tip", "Beri tip", "Tặng tip"]);
  for (const [phrase, row] of [...Object.entries(ORGANIZER_PROFILE_COPY), ...Object.entries(ORGANIZER_TIP_COPY)])
    for (const [index, text] of row.entries()) {
      for (const name of phrase.match(/\{\w+\}/g) ?? []) assert.ok(text.includes(name), `${phrase} [${index}] keeps ${name}`);
      assert.ok(text.trim(), `${phrase} [${index}]`);
    }
});

test("the tip screen uses Send's amount card and presets, binds the display choice into the review, and defaults it on", () => {
  const screen = read("../components/screens/TipScreen.tsx");
  assert.match(screen, /const PRESETS = \["2", "5", "10", "20"\];/);
  assert.match(screen, /<AmountCard id="tip-amount"/);
  assert.match(screen, /const \[showName, setShowName\] = useState\(true\);/);
  assert.match(screen, /const named = showName && !!mine;/);
  // From you with your photo, To @organizer with theirs, the amount, the network fee, the free Salapi fee.
  for (const phrase of ['c("From")', 'c("To")', 'c("You send")', 'c("Network fee")', 'c("Salapi fee")', 'c("Free")', "photoUrl={myPhoto}", "photoUrl={organizerPhoto}"])
    assert.ok(screen.includes(phrase), phrase);
  // Without a username the toggle is off and disabled, with the claim-username hint back to this tip.
  assert.match(screen, /checked=\{review\.showUsername\} disabled=\{!mine \|\| pending\}/);
  assert.match(screen, /href=\{`\/username\?\$\{new URLSearchParams\(\{ next: `\$\{profile\}\/tip` \}\)\}`\}>\{c\("Claim a username to show it\."\)\}/);
  // Changing the choice prepares the tip again: it is part of the saved review.
  assert.match(screen, /onChange=\{event => \{ setShowName\(event\.target\.checked\); reviewTip\(event\.target\.checked, review\); \}\}/);
  // You can't tip yourself.
  assert.match(screen, /const self = mine === handle;/);
  assert.match(screen, /c\("You can't tip yourself\."\)/);
  // The SendScreen is untouched by tips: it never names a context.
  assert.doesNotMatch(read("../components/screens/SendScreen.tsx"), /context|organizer-tip/i);
});

// ── The tip context ──────────────────────────────────────────────────────────────────────────────────────────────

test("the tip context is exactly a kind, the organizer wallet and the display choice, and must match on confirm", () => {
  assert.deepEqual(tip.tipContext(organizer, true), { kind: "tip", organizerWallet: organizer, showUsername: true });
  assert.throws(() => tip.tipContext("not-a-wallet", true));
  assert.equal(tip.parseSendContext(undefined), undefined);
  for (const bad of [null, "tip", [], { kind: "tip", organizerWallet: organizer }, { kind: "tip", organizerWallet: organizer, showUsername: true, x: 1 },
    { kind: "donate", organizerWallet: organizer, showUsername: true }, { kind: "tip", organizerWallet: "G", showUsername: true },
    { kind: "tip", organizerWallet: organizer, showUsername: 1 }]) assert.equal(tip.parseSendContext(bad), null, JSON.stringify(bad));
  const reviewed = tip.tipContext(organizer, false);
  assert.equal(tip.sendContextMatches(reviewed, reviewed, organizer), true);
  assert.equal(tip.sendContextMatches(undefined, undefined, organizer), true, "a plain Send stays a plain Send");
  assert.equal(tip.sendContextMatches(reviewed, undefined, organizer), false, "a tip is never confirmed as a plain Send");
  assert.equal(tip.sendContextMatches(undefined, reviewed, organizer), false, "a plain Send is never confirmed as a tip");
  assert.equal(tip.sendContextMatches(reviewed, tip.tipContext(organizer, true), organizer), false);
  assert.equal(tip.sendContextMatches(reviewed, reviewed, tipper), false, "the transfer must go to the organizer");
  assert.equal(tip.sendContextMatches(tip.tipContext(tipper, false), reviewed, organizer), false);
});

type ActionCalls = { prepare: unknown[][]; confirm: unknown[][]; record: unknown[]; status: string[]; consumed: unknown[][] };
function tipActions(options: { handle?: string | null; confirm?: unknown; status?: unknown; intent?: unknown; preparedHash?: string | null; record?: unknown } = {}) {
  const calls: ActionCalls = { prepare: [], confirm: [], record: [], status: [], consumed: [] };
  const api = load<{
    prepareOrganizerTip(...args: unknown[]): Promise<Record<string, unknown>>;
    confirmOrganizerTip(...args: unknown[]): Promise<Record<string, unknown>>;
    checkSubmittedOrganizerTip(...args: unknown[]): Promise<Record<string, unknown>>;
  }>("../app/organizer-tip-actions.ts", {
    "./actions": {
      async myHandle() { return options.handle === undefined ? "reader" : options.handle; },
      async prepareUsernameSend(...args: unknown[]) { calls.prepare.push(args); return { ok: true, intentId, recipient: organizer, amountStroops: "50000000", feeStroops: "100", sender: tipper }; },
      async confirmUsernameSend(...args: unknown[]) { calls.confirm.push(args); return options.confirm ?? { ok: true, to: organizer, hash, link: `https://x/${hash}`, amountStroops: "50000000" }; },
      async checkSubmittedTransaction(value: string) { calls.status.push(value); return options.status ?? { ok: true, hash: value, link: `https://x/${value}` }; },
    },
    "@/lib/server/confirmationIntent": {
      async getConfirmationWallet() { return { ownerId: owner, address: tipper }; },
      async readConsumedConfirmationIntent(...args: unknown[]) { calls.consumed.push(args); return options.intent === undefined ? {
        id: intentId, ownerId: owner, walletAddress: tipper, transactionXdr: "saved-xdr", feeStroops: "100",
        payload: { network: "Testnet", username: "readers_club", sender: tipper, recipient: organizer, amountStroops: "50000000", context: tip.tipContext(organizer, false) },
      } : options.intent; },
    },
    "@/lib/server/organizerTips": {
      preparedTransactionHash: (xdr: string) => xdr === "saved-xdr" ? (options.preparedHash === undefined ? hash : options.preparedHash) : null,
      async recordOrganizerTip(input: unknown) { calls.record.push(input); return options.record === undefined ? { id: "22222222-2222-4222-8222-222222222222" } : options.record; },
    },
    "@/lib/organizer-tip": tip,
  });
  return { api, calls };
}

test("a tip review passes the tip context, with the organizer as the reviewed recipient, through the username Send path", async () => {
  const { api, calls } = tipActions();
  const result = await api.prepareOrganizerTip("readers_club", "50000000", organizer, true);
  assert.deepEqual(plain(calls.prepare), [["readers_club", "50000000", organizer, { kind: "tip", organizerWallet: organizer, showUsername: true }]]);
  assert.equal(result.showUsername, true);
  // Without a verified username the tip is Anonymous whatever was asked, and the answer says so.
  const nameless = tipActions({ handle: null });
  assert.equal((await nameless.api.prepareOrganizerTip("readers_club", "50000000", organizer, true)).showUsername, false);
  assert.deepEqual(plain(nameless.calls.prepare[0][3]), { kind: "tip", organizerWallet: organizer, showUsername: false });
  // Bad input prepares nothing.
  for (const args of [["readers_club", "1", "G-not", true], ["readers_club", "1", organizer, "yes"], [null, "1", organizer, true]]) {
    const bad = tipActions();
    assert.equal((await bad.api.prepareOrganizerTip(...args)).ok, false);
    assert.deepEqual(bad.calls.prepare, []);
  }
});

test("a tip row is written only after the transfer is confirmed, from the confirmed transfer, once per hash", async () => {
  const { api, calls } = tipActions();
  const result = await api.confirmOrganizerTip(intentId, "XLM", organizer, false);
  assert.deepEqual(plain(calls.confirm), [[intentId, "XLM", { kind: "tip", organizerWallet: organizer, showUsername: false }]]);
  assert.deepEqual(plain(calls.record), [{ ownerId: owner, tipperWallet: tipper, organizerWallet: organizer, asset: "XLM", amountUnits: "50000000",
    showUsername: false, transactionHash: hash }]);
  assert.equal(result.tipId, "22222222-2222-4222-8222-222222222222");
  // USDC: the exact units, as USDC.
  const usdc = tipActions({ confirm: { ok: true, asset: "USDC", to: organizer, hash, link: "x", amountUnits: "50000000" } });
  await usdc.api.confirmOrganizerTip(intentId, "USDC", organizer, true);
  assert.equal((usdc.calls.record[0] as { asset: string }).asset, "USDC");
  // Pending, refused or failed: nothing is recorded.
  for (const answer of [{ ok: false, pending: true, hash, link: "x", error: "Pending" }, { ok: false, error: "Rejected" },
    { ok: false, code: "insufficient_balance", error: "Low" }]) {
    const h = tipActions({ confirm: answer });
    assert.equal((await h.api.confirmOrganizerTip(intentId, "XLM", organizer, true)).ok, false);
    assert.deepEqual(h.calls.record, [], JSON.stringify(answer));
  }
  // A transfer that went somewhere else is never recorded as this organizer's tip.
  const elsewhere = tipActions({ confirm: { ok: true, to: tipper, hash, link: "x", amountStroops: "1" } });
  assert.equal((await elsewhere.api.confirmOrganizerTip(intentId, "XLM", organizer, true)).tipId, null);
  assert.deepEqual(elsewhere.calls.record, []);
  // A record that fails leaves the confirmed transfer confirmed.
  const failed = tipActions({ record: null });
  const kept = await failed.api.confirmOrganizerTip(intentId, "XLM", organizer, true);
  assert.equal(kept.ok, true); assert.equal(kept.tipId, null);
  for (const args of [[intentId, "EURC", organizer, true], [intentId, "XLM", "G", true], [intentId, "XLM", organizer, "no"]]) {
    const bad = tipActions();
    assert.equal((await bad.api.confirmOrganizerTip(...args)).ok, false);
    assert.deepEqual(bad.calls.confirm, []);
  }
});

test("a pending tip is recorded by the read-only reconcile only when Stellar confirms the exact reviewed transaction", async () => {
  const { api, calls } = tipActions();
  const result = await api.checkSubmittedOrganizerTip(intentId, hash);
  assert.equal(result.ok, true); assert.equal(result.tipId, "22222222-2222-4222-8222-222222222222");
  assert.deepEqual(plain(calls.consumed), [[intentId, "username_send"]]);
  assert.deepEqual(plain(calls.record), [{ ownerId: owner, tipperWallet: tipper, organizerWallet: organizer, asset: "XLM", amountUnits: "50000000",
    showUsername: false, transactionHash: hash }]);
  // Still pending, or failed: nothing recorded.
  for (const status of [{ ok: false, pending: true, hash, error: "Pending" }, { ok: false, error: "Failed" }]) {
    const h = tipActions({ status });
    assert.equal((await h.api.checkSubmittedOrganizerTip(intentId, hash)).ok, false);
    assert.deepEqual(h.calls.record, []); assert.deepEqual(h.calls.consumed, []);
  }
  // Confirmed, but not the saved review's own transaction, not a tip, or no saved review: nothing recorded.
  const plainSend = { id: intentId, ownerId: owner, walletAddress: tipper, transactionXdr: "saved-xdr", feeStroops: "100",
    payload: { network: "Testnet", username: "readers_club", sender: tipper, recipient: organizer, amountStroops: "50000000" } };
  for (const setup of [{ preparedHash: otherHash }, { intent: null }, { intent: plainSend }]) {
    const h = tipActions(setup);
    const answer = await h.api.checkSubmittedOrganizerTip(intentId, hash);
    assert.equal(answer.ok, true); assert.equal(answer.tipId, null);
    assert.deepEqual(h.calls.record, [], JSON.stringify(setup));
  }
  const invalid = tipActions();
  assert.equal((await invalid.api.checkSubmittedOrganizerTip(intentId, "nope")).ok, false);
  assert.deepEqual(invalid.calls.status, []);
});

// ── The server module: records, the public history and Activity ────────────────────────────────────────────────────

type Row = Record<string, unknown>;
function tipServer(options: { rows?: Row[]; totals?: Row[]; error?: boolean; existing?: Row | null; handles?: Map<string, string>; configured?: boolean } = {}) {
  const calls = { upserts: [] as unknown[][], filters: [] as unknown[][], or: [] as string[], handleReads: [] as string[][], selects: [] as string[] };
  const admin = {
    from(table: string) {
      assert.equal(table, "organizer_tips");
      const filters: unknown[] = [];
      let columns = "";
      const answer = () => {
        calls.filters.push(filters);
        if (options.error) return { data: null, error: { code: "42P01" } };
        if (columns === "asset, amount_units") return { data: options.totals ?? options.rows ?? [], error: null };
        if (filters.some(filter => Array.isArray(filter) && filter[0] === "in")) return { data: options.rows ?? [], error: null };
        return { data: options.rows ?? [], error: null };
      };
      const chain: Record<string, unknown> = {
        select(value: string) { columns = value; calls.selects.push(value); return chain; },
        eq(column: string, value: unknown) { filters.push([column, value]); return chain; },
        in(column: string, value: unknown) { filters.push(["in", column, value]); return chain; },
        or(value: string) { calls.or.push(value); return chain; },
        order() { return chain; },
        limit(value: number) { filters.push(["limit", value]); return chain; },
        abortSignal() { return chain; },
        then(resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) { return Promise.resolve(answer()).then(resolve, reject); },
        async maybeSingle() { return options.error ? { data: null, error: { code: "x" } } : { data: options.existing === undefined ? { id: "33333333-3333-4333-8333-333333333333", organizer_wallet: organizer, tipper_wallet: tipper } : options.existing, error: null }; },
        upsert(row: unknown, opts: unknown) { calls.upserts.push([row, opts]); return { abortSignal: async () => options.error ? { error: { code: "42P01" } } : { error: null } }; },
      };
      return chain;
    },
  };
  const api = load<{
    recordOrganizerTip(input: unknown): Promise<{ id: string } | null>;
    readOrganizerTipsPage(wallet: unknown, before?: string | null): Promise<tip.OrganizerTipsPage>;
    attachOrganizerTips(wallet: string, items: WalletActivityItem[]): Promise<{ items: WalletActivityItem[]; anonymous: Set<string> }>;
    preparedTransactionHash(xdr: string): string | null;
  }>("../lib/server/organizerTips.ts", {
    "server-only": {}, "@stellar/stellar-sdk": sdk, "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => admin }, "@/lib/supabase/env": { supabaseAdminConfigured: () => options.configured ?? true },
    "@/lib/server/walletActivityIdentity": { async readRegistryHandles(wallets: string[]) { calls.handleReads.push(wallets); return options.handles ?? new Map([[tipper, "reader"]]); } },
    "@/lib/organizer-tip": tip,
  }, { Date });
  return { api, calls };
}

const record = { ownerId: owner, tipperWallet: tipper, organizerWallet: organizer, asset: "XLM", amountUnits: "50000000", showUsername: true, transactionHash: hash };

test("a confirmed tip is written once per transaction hash (on conflict do nothing), and a missing table only answers null", async () => {
  const { api, calls } = tipServer();
  assert.deepEqual(plain(await api.recordOrganizerTip(record)), { id: "33333333-3333-4333-8333-333333333333" });
  const [row, opts] = calls.upserts[0] as [Row, Row];
  assert.deepEqual(plain(opts), { onConflict: "transaction_hash", ignoreDuplicates: true });
  assert.equal(row.transaction_hash, hash); assert.equal(row.tipper_owner_id, owner); assert.equal(row.show_username, true);
  assert.equal(row.amount_units, "50000000"); assert.equal(row.asset, "XLM"); assert.equal(row.organizer_wallet, organizer);
  // A repeat answers the existing row; a row for another tip under this hash is never claimed.
  assert.equal(await tipServer({ existing: { id: "x", organizer_wallet: tipper, tipper_wallet: organizer } }).api.recordOrganizerTip(record), null);
  assert.equal(await tipServer({ error: true }).api.recordOrganizerTip(record), null, "until the migration is applied");
  assert.equal(await tipServer({ configured: false }).api.recordOrganizerTip(record), null);
  for (const bad of [{ ...record, transactionHash: "x" }, { ...record, tipperWallet: organizer }, { ...record, asset: "EURC" },
    { ...record, amountUnits: "0" }, { ...record, amountUnits: "1.5" }, { ...record, ownerId: "me" }, { ...record, showUsername: "yes" }]) {
    const h = tipServer();
    assert.equal(await h.api.recordOrganizerTip(bad), null, JSON.stringify(bad));
    assert.deepEqual(h.calls.upserts, []);
  }
});

const storedRows: Row[] = [
  { id: "44444444-4444-4444-8444-444444444441", tipper_owner_id: owner, tipper_wallet: tipper, asset: "USDC", amount_units: "50000000",
    show_username: true, transaction_hash: hash, confirmed_at: "2026-12-05T10:00:00.123456+00:00" },
  { id: "44444444-4444-4444-8444-444444444442", tipper_owner_id: owner, tipper_wallet: shy, asset: "XLM", amount_units: "123456789",
    show_username: false, transaction_hash: otherHash, confirmed_at: "2026-12-05T09:00:00+00:00" },
];

test("the public history names a tipper only by choice, and an Anonymous tip carries no name, photo, wallet or hash", async () => {
  const { api, calls } = tipServer({ rows: storedRows, handles: new Map([[tipper, "reader"], [shy, "shy_one"]]) });
  const page = await api.readOrganizerTipsPage(organizer);
  assert.equal(page.ok, true);
  if (!page.ok) return;
  assert.deepEqual(plain(page.tips), [
    { id: storedRows[0].id, asset: "USDC", amountUnits: "50000000", confirmedAt: "2026-12-05T10:00:00.123Z", tipper: { username: "reader", wallet: tipper }, transactionHash: hash },
    { id: storedRows[1].id, asset: "XLM", amountUnits: "123456789", confirmedAt: "2026-12-05T09:00:00.000Z", tipper: null, transactionHash: null },
  ]);
  // Nothing about the Anonymous tipper or their transaction is in the answer at all.
  const json = JSON.stringify(page);
  assert.ok(!json.includes(shy) && !json.includes(otherHash) && !json.includes("shy_one"));
  // The registry is asked only for the tipper who chose to be shown.
  assert.deepEqual(plain(calls.handleReads), [[tipper]]);
  assert.deepEqual(plain(page.totals), { count: 2, xlmStroops: "123456789", usdcUnits: "50000000", partial: false });
  // A tipper who chose to be shown but has no verified @username (or a deleted account) is Anonymous too.
  const unnamed = await tipServer({ rows: storedRows, handles: new Map() }).api.readOrganizerTipsPage(organizer);
  assert.ok(unnamed.ok && unnamed.tips.every(row => row.tipper === null && row.transactionHash === null));
  const deleted = await tipServer({ rows: [{ ...storedRows[0], tipper_owner_id: null }] }).api.readOrganizerTipsPage(organizer);
  assert.ok(deleted.ok && deleted.tips[0].tipper === null);
  // The client-side parser refuses an answer that carries a hash for an Anonymous tip.
  assert.equal(tip.parseOrganizerTipsPage({ ...plain(page), tips: [{ ...plain(page.tips[1]), transactionHash: otherHash }] }).ok, false);
  assert.deepEqual(tip.parseOrganizerTipsPage(plain(page)), plain(page));
});

test("the history is newest first, paginated by a checked cursor, and hidden (unavailable) until the table exists", async () => {
  const many = Array.from({ length: tip.ORGANIZER_TIPS_PAGE_SIZE + 1 }, (_, index) => ({ ...storedRows[1],
    id: `55555555-5555-4555-8555-${String(index).padStart(12, "0")}`, confirmed_at: `2026-12-0${index < 10 ? 4 : 3}T10:00:${String(index % 60).padStart(2, "0")}+00:00` }));
  const { api, calls } = tipServer({ rows: many });
  const page = await api.readOrganizerTipsPage(organizer);
  assert.ok(page.ok);
  if (!page.ok) return;
  assert.equal(page.tips.length, tip.ORGANIZER_TIPS_PAGE_SIZE);
  assert.equal(page.nextCursor, `${many[tip.ORGANIZER_TIPS_PAGE_SIZE - 1].confirmed_at}_${many[tip.ORGANIZER_TIPS_PAGE_SIZE - 1].id}`);
  assert.ok(tip.tipCursor(page.nextCursor));
  const next = tipServer({ rows: [] });
  await next.api.readOrganizerTipsPage(organizer, page.nextCursor);
  const at = many[tip.ORGANIZER_TIPS_PAGE_SIZE - 1];
  assert.deepEqual(next.calls.or, [`confirmed_at.lt."${at.confirmed_at}",and(confirmed_at.eq."${at.confirmed_at}",id.lt.${at.id})`]);
  assert.deepEqual(calls.or, []);
  for (const bad of ["x", "2026-12-05_nope", `${at.confirmed_at}_${at.id}),or(id.gt.0`, "1".repeat(200)])
    assert.deepEqual(plain(await tipServer().api.readOrganizerTipsPage(organizer, bad)), { ok: false, code: "invalid" }, bad);
  assert.deepEqual(plain(await tipServer().api.readOrganizerTipsPage("not-a-wallet")), { ok: false, code: "invalid" });
  assert.deepEqual(plain(await tipServer({ error: true }).api.readOrganizerTipsPage(organizer)), { ok: false, code: "unavailable" });
  // The public route answers 503 for "unavailable", 400 for bad input, and accepts no other query.
  const route = read("../app/api/public/organizer-tips/[wallet]/route.ts");
  assert.match(route, /status: page\.code === "invalid" \? 400 : 503/);
  assert.match(route, /\[\.\.\.query\.keys\(\)\]\.some\(key => key !== "before"\)/);
});

test("totals add up per asset, and the tip just made is listed at once for its account only, counted once", () => {
  assert.deepEqual(tip.organizerTipTotals([{ asset: "XLM", amount_units: "10" }, { asset: "USDC", amount_units: "50000000" },
    { asset: "USDC", amount_units: "25000000" }, { asset: "EURC", amount_units: "1" }, { asset: "XLM", amount_units: "x" }]),
  { count: 3, xlmStroops: "10", usdcUnits: "75000000", partial: false });
  assert.equal(tip.tipTotalText({ count: 2, xlmStroops: "0", usdcUnits: "75000000", partial: false }), "$7.50");
  assert.equal(tip.tipTotalText({ count: 2, xlmStroops: "200000000", usdcUnits: "75009999", partial: false }), "$7.50 + 20 XLM");
  assert.equal(tip.tipTotalText({ count: 0, xlmStroops: "0", usdcUnits: "0", partial: false }), "$0.00");
  // USDC rounds down to the cent on a list; XLM reads as Activity writes it.
  assert.equal(tip.tipAmountText({ asset: "USDC", amountUnits: "19999999" }), "$1.99");
  assert.equal(tip.tipAmountText({ asset: "XLM", amountUnits: "123456789" }), "12.3456789 XLM");

  const store = new Map<string, string>();
  const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); } };
  const now = Date.parse("2026-12-05T10:05:00Z");
  const entry = { ownerId: owner, organizerWallet: organizer, transactionHash: hash, tipId: "66666666-6666-4666-8666-666666666666",
    tipper: null, asset: "USDC" as const, amountUnits: "50000000", confirmedAt: "2026-12-05T10:04:00.000Z" };
  tip.rememberOrganizerTip(storage, entry);
  assert.equal(tip.takeOrganizerTip(storage, organizer, "00000000-0000-4000-8000-000000000009", now), null, "another account never sees it");
  assert.equal(store.size, 0, "and it is dropped");
  tip.rememberOrganizerTip(storage, entry);
  assert.equal(tip.takeOrganizerTip(storage, tipper, owner, now), null, "another organizer's profile leaves it alone");
  const row = tip.takeOrganizerTip(storage, organizer, owner, now);
  assert.deepEqual(row, { id: entry.tipId, tipper: null, asset: "USDC", amountUnits: "50000000", confirmedAt: entry.confirmedAt, transactionHash: null });
  assert.equal(tip.takeOrganizerTip(storage, organizer, owner, now), null, "taken once");
  const page = { ok: true as const, tips: [], totals: { count: 1, xlmStroops: "10", usdcUnits: "0", partial: false }, nextCursor: null };
  const shown = tip.withJustTipped(page, row);
  assert.deepEqual(shown.totals, { count: 2, xlmStroops: "10", usdcUnits: "50000000", partial: false });
  assert.equal(shown.tips[0].id, entry.tipId);
  assert.equal(tip.withJustTipped(shown, row), shown, "the server's row (same id) is never counted twice");
  // Too old: not listed.
  tip.rememberOrganizerTip(storage, entry);
  assert.equal(tip.takeOrganizerTip(storage, organizer, owner, now + tip.JUST_TIPPED_MAX_AGE_MS + 120_000), null);
  // Signing out forgets it.
  assert.match(read("../components/screens/SettingsScreen.tsx"), new RegExp(`removeItem\\("${tip.JUST_TIPPED_KEY.replaceAll(".", "\\.")}"\\)`));
});

const item = (overrides: Partial<WalletActivityItem>): WalletActivityItem => ({ id: "1:sac-0", hash, createdAt: "2026-12-05T10:00:00Z", direction: "sent",
  amountStroops: "50000000", asset: XLM_ACTIVITY_ASSET, fee: { status: "unavailable" }, counterparty: organizer, kind: "soroban-transfer", ...overrides });

test("Activity says Tip to @organizer for the tipper and Tip from @x or Anonymous for the organizer", async () => {
  const rows = [{ transaction_hash: hash, organizer_wallet: organizer, tipper_wallet: tipper, asset: "XLM", amount_units: "50000000", show_username: true },
    { transaction_hash: otherHash, organizer_wallet: organizer, tipper_wallet: shy, asset: "USDC", amount_units: "70000000", show_username: false }];
  const sent = await tipServer({ rows }).api.attachOrganizerTips(tipper, [item({}), item({ id: "2:sac-0", hash: otherHash })]);
  assert.deepEqual(plain(sent.items.map(row => row.tip ?? null)), [{ anonymous: false }, null], "only this wallet's own tip is marked");
  const received = await tipServer({ rows }).api.attachOrganizerTips(organizer, [
    item({ direction: "received", counterparty: tipper }),
    item({ id: "2:sac-0", hash: otherHash, direction: "received", counterparty: shy, asset: USDC_ACTIVITY_ASSET, amountStroops: "70000000" }),
    item({ id: "3:sac-0", hash: otherHash, direction: "received", counterparty: shy, amountStroops: "1" }),
  ]);
  assert.deepEqual(plain(received.items.map(row => row.tip ?? null)), [{ anonymous: false }, { anonymous: true }, null]);
  // The Anonymous tipper's identity is left out of the organizer's page, unless they are named elsewhere on it.
  assert.deepEqual([...received.anonymous], []);
  const onlyTip = await tipServer({ rows }).api.attachOrganizerTips(organizer, [item({ id: "2:sac-0", hash: otherHash, direction: "received",
    counterparty: shy, asset: USDC_ACTIVITY_ASSET, amountStroops: "70000000" })]);
  assert.deepEqual([...onlyTip.anonymous], [shy]);
  assert.deepEqual(plain((await tipServer({ error: true }).api.attachOrganizerTips(organizer, [item({})])).items[0].tip ?? null), null);

  const tipped = item({ tip: { anonymous: false } });
  assert.equal(cardKindLabel(tipped, "en"), "Tip"); assert.equal(receiptTitle(tipped, "en"), "Tip");
  assert.equal(cardKindLabel(tipped, "vi"), "Tiền tip");
  assert.equal(cardKindLabel(item({}), "en"), "Sent", "a plain transfer is unchanged");
  assert.equal(anonymousTip(item({ direction: "received", tip: { anonymous: true } })), true);
  assert.equal(anonymousTip(item({ direction: "sent", tip: { anonymous: true } })), false, "the tipper still sees @organizer");
  const activity = read("../components/screens/ActivityScreen.tsx");
  assert.match(activity, /const counterpartName = hiddenTipper \? r\("anonymousTipper"\)/);
  const detail = read("../components/screens/TransferActivityDetail.tsx");
  assert.match(detail, /const other = hiddenTipper \? undefined :/);
  assert.match(detail, /!context && receipt\.counterparty && !hiddenTipper \? <CopyRow/);
  assert.match(read("../lib/server/walletActivity.ts"), /identities: identities\.filter\(identity => !anonymous\.has\(identity\.address\)\)/);
});

test("the hash bound on reconcile is the prepared transaction's own: signing does not change it", () => {
  const { api } = tipServer();
  const source = sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32, 44));
  const transaction = new sdk.TransactionBuilder(new sdk.Account(source.publicKey(), "1"), { fee: "100", networkPassphrase: sdk.Networks.TESTNET })
    .addOperation(sdk.Operation.payment({ destination: organizer, asset: sdk.Asset.native(), amount: "1" })).setTimeout(30).build();
  const unsigned = transaction.toXDR();
  const expected = Buffer.from(transaction.hash()).toString("hex");
  transaction.sign(source);
  assert.equal(api.preparedTransactionHash(unsigned), expected);
  assert.equal(Buffer.from(transaction.hash()).toString("hex"), expected);
  assert.equal(api.preparedTransactionHash("not-xdr"), null);
});

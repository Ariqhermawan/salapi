import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as savedCauses from "../lib/saved-causes.ts";
import * as stroopsDisplay from "../lib/format-stroops-display.ts";
import * as marketPrices from "../lib/market-prices.ts";
import * as usdcMoney from "../lib/usdc-money.ts";
import { ALL, browseStatuses, filterBrowseCauses } from "../lib/donate-catalog.ts";
import { PROTOTYPE_CAUSES } from "../lib/prototype-causes.ts";
import { CAUSES_CATALOG_COPY } from "../lib/i18n/causes-catalog.ts";

const owner = "00000000-0000-4000-8000-000000000001";
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
// Results built inside the VM sandbox have its own Object prototype.
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

test("saved cause ids accept only Cause v1 to v5 ids, newest first, without duplicates", () => {
  // A bare id stays Cause v1 [C18]; v2-N is the XLM contract, v3-N the USDC one (migration 20261204120000) and v4-N the
  // K14 USDC one (migration 20261220120000), v5-N the withdraw-anytime one (migration 20261222100000).
  for (const id of ["1", "12", "v2-4", "v2-18446744073709551615", "18446744073709551615", "v3-4", "v3-18446744073709551615", "v4-4", "v5-4"])
    assert.equal(savedCauses.savedCauseId(id), id);
  for (const id of ["0", "01", "v2-0", "v3-0", "v1-4", "v6-4", "v5-04", "v3-04", "v2-18446744073709551616", "v3-18446744073709551616", "mei",
    "https://evil.test", "1&x=2", "", 7, null])
    assert.equal(savedCauses.savedCauseId(id), null, String(id));
  assert.deepEqual(savedCauses.savedCauseIds(["v3-5", "v2-5", "5", "v3-5"]), ["v3-5", "v2-5", "5"], "v3-5, v2-5 and 5 are three causes");
  assert.deepEqual(savedCauses.savedCauseIds(["v2-5", "3", "v2-5", "bad", "4"]), ["v2-5", "3", "4"]);
  assert.deepEqual(savedCauses.savedCauseIds(["1", "2", "3"], 2), ["1", "2"]);
  assert.deepEqual(savedCauses.savedCauseIds("v2-5"), []);
});

test("the old browser-only list is read defensively and capped for one import", () => {
  const storage = (value: string | null) => ({ getItem: (key: string) => key === savedCauses.LEGACY_SAVED_CAUSES_KEY ? value : null });
  assert.equal(savedCauses.LEGACY_SAVED_CAUSES_KEY, "salapi.cause-v1.saved.v1");
  assert.deepEqual(savedCauses.readLegacySavedCauses(storage(JSON.stringify(["v2-4", "mei", "7"]))), ["v2-4", "7"]);
  assert.deepEqual(savedCauses.readLegacySavedCauses(storage("{not json")), []);
  assert.deepEqual(savedCauses.readLegacySavedCauses(storage(null)), []);
  assert.deepEqual(savedCauses.readLegacySavedCauses({ getItem() { throw new Error("blocked"); } }), []);
  assert.deepEqual(savedCauses.readLegacySavedCauses(null), []);
  const many = Array.from({ length: 150 }, (_, index) => String(index + 1));
  assert.equal(savedCauses.readLegacySavedCauses(storage(JSON.stringify(many))).length, savedCauses.MAX_SAVED_CAUSE_IMPORT);
});

type Row = { user_id: string; cause_id: string; created_at: string };
function server(options: { owner?: { ok: true; userId: string } | { ok: false; code: string; error: string }; rows?: Row[]; fail?: "select" | "count" | "write" } = {}) {
  const rows: Row[] = [...(options.rows ?? [])];
  const calls = { owner: 0, writes: [] as unknown[] };
  const result = (value: unknown) => ({ then: (resolve: (value: unknown) => unknown) => Promise.resolve(value).then(resolve) });
  const admin = { from(table: string) {
    assert.equal(table, "saved_causes");
    return {
      select(columns: string, opts?: { count?: string; head?: boolean }) {
        assert.equal(columns, "cause_id");
        const filters: [string, string][] = [];
        const chain = {
          eq(column: string, value: string) { filters.push([column, value]); return opts?.head ? result(options.fail === "count" ? { count: null, error: { code: "x" } }
            : { count: rows.filter(row => row.user_id === value).length, error: null }) : chain; },
          order(column: string, { ascending }: { ascending: boolean }) { assert.equal(column, "created_at"); assert.equal(ascending, false); return chain; },
          limit(count: number) {
            assert.equal(count, savedCauses.MAX_SAVED_CAUSES);
            if (options.fail === "select") return result({ data: null, error: { code: "x" } });
            const [, userId] = filters.find(([column]) => column === "user_id")!;
            return result({ data: rows.filter(row => row.user_id === userId).sort((a, b) => b.created_at.localeCompare(a.created_at))
              .map(row => ({ cause_id: row.cause_id })), error: null });
          },
        };
        return chain;
      },
      upsert(value: Row | Row[], opts: { onConflict: string; ignoreDuplicates: boolean }) {
        assert.equal(opts.onConflict, "user_id,cause_id"); assert.equal(opts.ignoreDuplicates, true);
        calls.writes.push(["upsert", value]);
        if (options.fail === "write") return result({ error: { code: "x" } });
        for (const row of Array.isArray(value) ? value : [value]) if (!rows.some(item => item.user_id === row.user_id && item.cause_id === row.cause_id))
          rows.push({ ...row, created_at: row.created_at ?? new Date(Date.now() + rows.length).toISOString() });
        return result({ error: null });
      },
      delete() {
        const filters: Record<string, string> = {};
        const chain = { eq(column: string, value: string) {
          filters[column] = value;
          if (!filters.user_id || !filters.cause_id) return chain;
          calls.writes.push(["delete", { ...filters }]);
          const index = rows.findIndex(row => row.user_id === filters.user_id && row.cause_id === filters.cause_id);
          if (index >= 0) rows.splice(index, 1);
          return result({ error: null });
        } };
        return chain;
      },
    };
  } };
  const exports = {} as typeof import("../lib/server/savedCauses.ts");
  const code = ts.transpileModule(read("../lib/server/savedCauses.ts"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  runInNewContext(code, { exports, Date, require(name: string) {
    if (name === "server-only") return {};
    if (name === "@/lib/supabase/admin") return { createSupabaseAdmin: () => admin };
    if (name === "@/lib/saved-causes") return savedCauses;
    if (name === "@/lib/server/verifiedAccountOwner") return { async verifiedAccountOwner(expected: unknown) {
      calls.owner++;
      return options.owner ?? (expected === owner ? { ok: true, userId: owner } : { ok: false, code: "account_changed", error: "changed" });
    } };
    throw new Error(`Unexpected dependency ${name}`);
  } });
  return { ...exports, rows, calls };
}

test("saved causes are bound to the verified account; guests and changed accounts read and write nothing", async () => {
  const guest = server({ owner: { ok: false, code: "unauthenticated", error: "Sign in" } });
  assert.deepEqual(plain(await guest.readSavedCauses(owner)), { ok: false, code: "unauthenticated", error: "Sign in" });
  assert.equal((await guest.setSavedCause("v2-4", true, owner)).ok, false);
  assert.equal((await guest.importSavedCauses(["v2-4"], owner)).ok, false);
  assert.deepEqual(guest.calls.writes, []);
  const changed = server();
  assert.deepEqual(plain(await changed.setSavedCause("v2-4", true, "someone-else")), { ok: false, code: "account_changed", error: "changed" });
  assert.deepEqual(changed.calls.writes, []);
  // Invalid input is refused before the account is even checked.
  const invalid = server();
  for (const [id, save] of [["mei", true], ["v2-4", "yes"], ["1&x=2", false]] as const)
    assert.equal((await invalid.setSavedCause(id, save, owner) as { code?: string }).code, "invalid");
  assert.equal(invalid.calls.owner, 0);
});

test("save, remove and read keep one row per cause, newest first, and stop at the limit", async () => {
  const h = server();
  assert.deepEqual(plain(await h.setSavedCause("v2-4", true, owner)), { ok: true, saved: true });
  await new Promise(resolve => setTimeout(resolve, 2));
  assert.deepEqual(plain(await h.setSavedCause("7", true, owner)), { ok: true, saved: true });
  assert.deepEqual(plain(await h.setSavedCause("7", true, owner)), { ok: true, saved: true });
  assert.deepEqual(plain(await h.readSavedCauses(owner)), { ok: true, causeIds: ["7", "v2-4"] });
  assert.deepEqual(plain(await h.setSavedCause("7", false, owner)), { ok: true, saved: false });
  assert.deepEqual(plain(await h.readSavedCauses(owner)), { ok: true, causeIds: ["v2-4"] });
  const full = server({ rows: Array.from({ length: savedCauses.MAX_SAVED_CAUSES }, (_, index) =>
    ({ user_id: owner, cause_id: String(index + 1), created_at: new Date(1_800_000_000_000 + index).toISOString() })) });
  assert.equal((await full.setSavedCause("v2-9", true, owner) as { code?: string }).code, "limit");
  assert.deepEqual(plain(await full.setSavedCause("1", false, owner)), { ok: true, saved: false });
  for (const fail of ["select", "count", "write"] as const) {
    const broken = server({ fail });
    const result = fail === "select" ? await broken.readSavedCauses(owner) : await broken.setSavedCause("v2-4", true, owner);
    assert.equal((result as { code?: string }).code, "storage", fail);
  }
});

test("a one-time import adds only new valid ids in the browser's order and never removes account saves", async () => {
  const h = server({ rows: [{ user_id: owner, cause_id: "v2-1", created_at: new Date(1_700_000_000_000).toISOString() }] });
  const result = await h.importSavedCauses(["v2-5", "bad", "v2-1", "3"], owner);
  assert.deepEqual(plain(result), { ok: true, causeIds: ["v2-5", "3", "v2-1"] });
  assert.deepEqual(h.calls.writes.length, 1);
  assert.deepEqual((h.calls.writes[0] as [string, Row[]])[1].map(row => row.cause_id), ["v2-5", "3"]);
  assert.deepEqual(plain(await h.importSavedCauses([], owner)), { ok: true, causeIds: ["v2-5", "3", "v2-1"] });
  assert.equal(h.calls.writes.length, 1);
  assert.equal((await h.importSavedCauses("v2-5", owner) as { code?: string }).code, "invalid");
  assert.equal((await h.importSavedCauses(Array.from({ length: 101 }, (_, i) => String(i + 1)), owner) as { code?: string }).code, "invalid");
});

test("the migration is additive, owner-bound and closed to direct client access", () => {
  const sql = read("../supabase/migrations/20261203100000_saved_causes.sql");
  assert.match(sql, /create table if not exists public\.saved_causes/);
  assert.match(sql, /references auth\.users \(id\) on delete cascade/);
  assert.match(sql, /primary key \(user_id, cause_id\)/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /as restrictive\s+for all to anon, authenticated using \(false\) with check \(false\)/);
  assert.match(sql, /grant select, insert, delete on public\.saved_causes to service_role/);
  assert.doesNotMatch(sql, /\b(drop table|truncate|update public|delete from|alter table public\.(?!saved_causes))/i);
});

test("live Saved and the bookmark use the account list; guests are sent to sign-in", () => {
  const screen = read("../components/screens/PrototypeCausesScreen.tsx");
  const hook = read("../lib/ui/useSavedCauses.ts");
  assert.match(screen, /useSavedCauses\(live\)/);
  assert.doesNotMatch(screen, /localStorage/, "the causes screen no longer keeps saved causes in the browser");
  assert.match(screen, /router\.replace\(`\/signin\?next=\$\{encodeURIComponent\("\/saved"\)\}`\)/);
  assert.match(hook, /router\.push\(`\/signin\?next=\$\{encodeURIComponent\(/);
  assert.match(hook, /importAccountSavedCauses\(legacy, owner\)/);
  assert.match(hook, /local\.removeItem\(LEGACY_SAVED_CAUSES_KEY\)/);
  // Every bookmark change says where the cause went (prototype toast).
  assert.match(screen, /saved: "Saved\. It is in Profile, Saved causes"/);
  assert.match(screen, /removed: "Removed from saved"/);
  for (const key of ["Saved. It is in Profile, Saved causes", "Removed from saved", "No saved causes", "Save {title}", "Remove {title} from saved causes"] as const)
    assert.equal(CAUSES_CATALOG_COPY[key].length, 3, key);
  // A saved cause that left the catalog stays on Saved.
  assert.match(screen, /useOffCatalogTitles\(/);
  // :hover only for a fine pointer (DESIGN.md Motion).
  const css = read("../components/screens/PrototypeCausesScreen.module.css");
  const outside = css.replace(/@media \(hover: hover\) and \(pointer: fine\) \{[^}]*\{[^}]*\}\s*\}/g, "");
  assert.doesNotMatch(outside, /:hover/);
  assert.match(css, /\.strip > li \{[^}]*width: 166px/);
});

test("raised and goal read in one unit, and the figure never disappears without a market price", () => {
  const amounts = {} as typeof import("../lib/ui/cause-amounts.ts");
  runInNewContext(ts.transpileModule(read("../lib/ui/cause-amounts.ts"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
    { exports: amounts, require: (name: string) => name === "@/lib/format-stroops-display" ? stroopsDisplay : name === "@/lib/market-prices" ? marketPrices : name === "@/lib/usdc-money" ? usdcMoney : (() => { throw new Error(name); })() });
  const { causeAmountDisplay } = amounts;
  const at = Math.floor(Date.now() / 1000);
  const fresh = { status: "fresh", source: "CoinGecko", fetchedAt: at, assets: {
    xlm: { prices: { usd: 0.2, php: 11, idr: 3200, vnd: 5000 }, updatedAt: at }, usdc: { prices: { usd: 1, php: 56, idr: 16000, vnd: 25000 }, updatedAt: at } } } as const;
  const usd = causeAmountDisplay({ netTotal: "500000000", goal: "1000000000", goalUsdCents: 2_200_000 }, fresh as never);
  assert.equal(usd.raisedDisplay, "≈ $10.00 USDC"); assert.equal(usd.targetDisplay, "$22,000.00");
  const noUsdGoal = causeAmountDisplay({ netTotal: "500000000", goal: "1234567890000", goalUsdCents: null }, fresh as never);
  assert.equal(noUsdGoal.raisedDisplay, "50.00 XLM"); assert.equal(noUsdGoal.targetDisplay, "123,456.79 XLM");
  const noPrice = causeAmountDisplay({ netTotal: "500000000", goal: "1000000000", goalUsdCents: 2_200_000 }, null);
  assert.equal(noPrice.raisedDisplay, "50.00 XLM"); assert.equal(noPrice.targetDisplay, "100.00 XLM");
  assert.equal(noPrice.targetCents, 0);

  // Browse cards write the prototype's figures exactly (owner decision, 3 Dec 2026): usdc(raised) and
  // usd(goal).slice(1), no "≈" and no "$"; the estimate is flagged for assistive technology instead.
  const { causeCardAmounts } = amounts;
  const card = causeCardAmounts({ netTotal: "431035000000", goal: "1000000000", goalUsdCents: 154_000 }, fresh as never);
  assert.equal(card.raisedDisplay, "8,620.70 USDC"); assert.equal(card.targetDisplay, "1,540.00"); assert.equal(card.raisedEstimate, true);
  const nothing = causeCardAmounts({ netTotal: "0", goal: "1000000000", goalUsdCents: 90_000 }, fresh as never);
  assert.equal(nothing.raisedDisplay, "0 USDC"); assert.equal(nothing.targetDisplay, "900.00"); assert.equal(nothing.raisedEstimate, false);
  const cardNoPrice = causeCardAmounts({ netTotal: "500000000", goal: "1000000000", goalUsdCents: 2_200_000 }, null);
  assert.equal(cardNoPrice.raisedDisplay, "50.00 XLM"); assert.equal(cardNoPrice.targetDisplay, "100.00"); assert.equal(cardNoPrice.raisedEstimate, false);
  const cardNoGoal = causeCardAmounts({ netTotal: "500000000", goal: "0", goalUsdCents: null }, fresh as never);
  assert.equal(cardNoGoal.raisedDisplay, "50.00 XLM"); assert.equal(cardNoGoal.targetDisplay, undefined);
  for (const figure of [card, nothing, cardNoPrice, cardNoGoal]) assert.doesNotMatch(`${figure.raisedDisplay} ${figure.targetDisplay ?? ""}`, /[≈$]/);
});

test("card chips keep the prototype's fills with readable text", () => {
  const css = read("../components/screens/PrototypeCausesScreen.module.css");
  // Prototype cause-cards.css fills, information blue for the rest. Text: white on blue and violet, a dark ink of the
  // fill's hue on the others (owner decision, 9 Dec 2026, option B; dark-theme.test.mts checks every ratio).
  assert.ok(css.includes(".categoryPill { background: #335cff; color: #fff; }"));
  for (const [slug, colour, ink] of [["disaster-relief", "#fa7319", "#371c0d"], ["medical", "#fb3748", "#321313"], ["education", "#335cff", ""],
    ["family", "#fb4ba3", "#361926"], ["community", "#22d3bb", "#012b25"], ["creator-support", "#7d52f4", ""], ["care-meals", "#f6b51e", "#302103"],
    ["volunteer-action", "#47c2ff", "#042838"], ["animal-care", "#1fc16b", "#0e2b18"]])
    assert.ok(css.includes(`.categoryPill[data-category="${slug}"] { background: ${colour};${ink ? ` color: ${ink};` : ""} }`), slug);
  // STATUS_TONE_ON_PHOTO and the light badge tokens; the faded grey is opaque so white text holds on any photo.
  for (const [tone, rule] of [["info", "background: #335cff;"], ["warning", "background: #fa7319; color: #371c0d;"],
    ["success", "background: #1fc16b; color: #0e2b18;"], ["faded", "background: #5c5c5c;"]])
    assert.ok(css.includes(`.status[data-tone="${tone}"] { ${rule} }`), tone);
  const screen = read("../components/screens/PrototypeCausesScreen.tsx");
  assert.match(screen, /Funding: "info", Paused: "faded", Scheduled: "faded", "Awaiting proof": "warning", "In review": "faded",/);
  assert.match(screen, /"Proof approved": "success", "Refund available": "warning", Released: "success", Closed: "faded",/);
  // The rating on a card is the global OrganizerRating: the module must target it with :global to align it.
  assert.match(css, /\.smallByline > :global\(\.sl-organizer-rating\) \{ grid-column: 1 \/ -1; grid-row: 2; justify-self: end; \}/);
  assert.match(css, /\.byline > :global\(\.sl-organizer-rating\) \{ margin-left: auto; \}/);
});

test("an empty category or unknown slug opens the Donate page, as the prototype's Category10n does", () => {
  const screen = read("../components/screens/PrototypeCausesScreen.tsx");
  assert.match(screen, /const pageCategory = categorySlugParam \? categories\.find\(name => categorySlug\(name\) === categorySlugParam\) : undefined;/);
  assert.match(screen, /if \(ready && categorySlugParam && !pageCategory\) router\.replace\("\/causes"\);/);
  assert.doesNotMatch(screen, /No causes in this category yet/);
});

test("Status offers the prototype's folds: Paused counts as Funding, Proof approved as In review", () => {
  const base = PROTOTYPE_CAUSES[0];
  const causes = [{ ...base, id: "a", status: "Proof approved" as const }, { ...base, id: "b", status: "Paused" as const }];
  assert.deepEqual(browseStatuses(causes), [ALL, "Funding", "In review"]);
  assert.deepEqual(filterBrowseCauses(causes, ALL, "In review").map(cause => cause.id), ["a"]);
  // Cause v1 takes no new donations, so browse never shows one as Funding.
  assert.match(read("../components/screens/CauseV1CausesScreen.tsx"), /source === "v1" && \(status === "Funding" \|\| status === "Paused"\) \? "Closed"/);
});

test("the organizer page tips the organizer (not a cause) and keeps the Total raised format", () => {
  const screen = read("../components/screens/OrganizerProfileScreen.tsx");
  // Owner request (5 Dec 2026): the button between Follow and the flag is Tip, to the organizer's own wallet; it no
  // longer opens the donate screen of one of the organizer's causes.
  assert.doesNotMatch(screen, /causeV2DonatePath|causeV1DonationPath|current\?\.donate/);
  assert.match(screen, /\{tipHref && !donor && <Link className=\{styles\.donate\} href=\{tipHref\} data-testid="organizer-tip"><RiHandHeartLine size=\{18\} aria-hidden="true" \/>\{c\("Tip"\)\}<\/Link>\}/);
  // usd(raised): "$3,872.53", no "≈" and no "USDC"; the estimate is said to assistive technology.
  assert.match(screen, /text: formatUsdCents\(Math\.round\(estimate \* 100\)\), estimate: stroops > 0n/);
  assert.doesNotMatch(screen, /`≈ \$\{formatUsdCents/);
  // A viewer whose money is USDC reads an XLM card in dollars (owner decision, 7 Dec 2026); off keeps the card as before.
  // A v3 cause is read as USDC (exact dollars), every earlier one as XLM [C11].
  assert.match(screen, /causeCardAmounts\(\{ \.\.\.cause, asset \}, prices, dollarsOnly\)/);
});

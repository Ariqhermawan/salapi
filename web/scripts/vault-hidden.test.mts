import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as sdk from "@stellar/stellar-sdk";
import { NextRequest, NextResponse } from "next/server.js";
import { appRequire } from "./app-require.ts";
import { hiddenVaultRoute, VAULT_HIDDEN, VAULT_HIDDEN_HOME } from "../lib/vault-key.ts";
import { VAULT_CLOSED } from "../lib/vault-usdc.ts";
import { DISASTER_VAULT_COPY, disasterVaultCopy } from "../lib/i18n/disaster-vault.ts";
import { AID_GROUPS, DISASTER_SHOWCASES } from "../lib/disaster-showcase.ts";
import { learnGuidesCopy } from "../lib/i18n/learn-guides.ts";
import { legalPage } from "../lib/i18n/legal.ts";
import { docsCopy } from "../lib/i18n/docs.ts";
import { usdcFaqCopy } from "../lib/i18n/usdc-faq.ts";
import { LEARN } from "../lib/learn-content.ts";
import { CAUSE_ORGANIZER_COPY } from "../lib/i18n/cause-organizer.ts";
import { activityContextHref } from "../lib/wallet-activity.ts";

// Owner decision, 24 Dec 2026 (docs/product/plan-v42.md): the Disaster Vault is hidden. One switch, VAULT_HIDDEN
// (lib/vault-key.ts): everyone goes to Donate; no new contribution; the 1% is named for what it is for. Since 2 Jan 2027 it
// is off as well: no guardian or partner opens it, no payout, no public read. `false` opens everything again.
const LOCALES = ["en", "tl", "id", "vi"] as const;
const guardian = sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32, 4)).publicKey();
const partner = sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32, 21)).publicKey();
const VAULT_D3 = sdk.StrKey.encodeContract(Buffer.alloc(32, 3));
const someone = sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32, 9)).publicKey();

class Redirect extends Error { to: string; constructor(to: string) { super(`redirect ${to}`); this.to = to; } }
type Viewer = { hidden?: boolean; wallet?: string | null; userId?: string | null; cookie?: string; fails?: boolean };

/** The real pages over the real viewer rules; the chain, the session and the screens are stand-ins. */
function pages({ hidden = true, wallet = null, userId = wallet ? "user" : null, cookie, fails = false }: Viewer = {}) {
  const props: Record<string, unknown>[] = [];
  const screen = { __esModule: true, default: (given: Record<string, unknown>) => { props.push(given); return null; } };
  const load = appRequire({
    globals: { process: { env: { NODE_ENV: "production", SALAPI_USDC_ROLLOUT: "default", ...(cookie ? { SALAPI_E2E_HARNESS: "1" } : {}) } } },
    stubs: {
      "@/lib/vault-key": { VAULT_HIDDEN: hidden },
      "@/lib/local-preview": { isLocalPreview: false },
      "@/lib/supabase/env": { supabaseConfigured: () => true },
      "next/navigation": { redirect: (to: string) => { throw new Redirect(to); }, notFound: () => { throw new Error("not found"); } },
      "next/headers": { cookies: async () => ({ get: (name: string) => name === cookie ? { value: "1" } : undefined }) },
      "@/lib/server/userWallet": { currentUserId: async () => userId, currentWalletPublicKey: async () => wallet },
      "@/lib/server/disasterV4Pool": { disasterV4Deployment: async () => { if (fails) throw new Error("RPC down"); return { cfg: { signers: [guardian] } }; } },
      "@/lib/server/stellar": { readContract: async (_id: string, method: string, args: string[]) => {
        if (fails) throw new Error("RPC down");
        return method === "partner_assignment" && args[0] === "storm-2026" ? { first: partner, second: "G" } : null;
      }, sc: { str: (value: string) => value } },
      "@/app/disaster-actions": { disasterLegacyArchive: async () => ({ state: { ok: true, status: {}, config: { signers: [someone] } }, events: { ok: false }, proposals: [], viewer: wallet }) },
      "@/lib/server/xlmDisplay": { xlmDisplayFlags: async () => ({ viewer: false }) },
      "@/components/screens/TransparencyScreen": screen, "@/components/screens/DisasterRecipientScreen": screen,
      "@/components/screens/PrototypeDisasterVaultScreen": { PrototypeDisasterVaultContributeScreen: () => null }, "@/app/vault/legacy-d3/LegacyD3Archive": screen,
      "@/components/route-loading/VaultLoading": screen,
    },
  });
  /** Where a page sends this viewer, or null with what its screen was given. */
  return async (page: string, query: Record<string, string> = {}, params: Record<string, string> = {}) => {
    const { default: Page } = load<{ default: (input: unknown) => Promise<{ props: Record<string, unknown> }> }>(`@/app/${page}/page`);
    try {
      const element = await Page({ searchParams: Promise.resolve(query), params: Promise.resolve(params) });
      return { to: null, props: element.props };
    } catch (error) {
      if (error instanceof Redirect) return { to: error.to, props: null };
      throw error;
    }
  };
}
const VAULT_PAGES = ["vault/(home)", "vault/contribute", "vault/legacy-v4", "vault/legacy-d3", "ngo/[id]", "transparency"];
const PARAMS = { id: partner };

test("the switch hides the Vault's own pages and aliases, and nothing beside them", () => {
  assert.equal(VAULT_HIDDEN, true);
  assert.equal(VAULT_HIDDEN_HOME, "/causes");
  for (const path of ["/vault", "/vault/", "/vault?tab=activity", "/vault/contribute", "/vault/legacy-v4", "/vault/legacy-d3#x", "/transparency", `/ngo/${partner}`]) {
    assert.equal(hiddenVaultRoute(path), true, path);
    assert.equal(hiddenVaultRoute(path, false), false, `${path} opens again with the switch off`);
  }
  // A receipt already sent, the aid groups Donate shows too, Arisan's rooms and Savings are not the Vault's.
  for (const path of ["/vault/success/abc", "/vault/aid-groups/dompet-dhuafa", "/vaults", "/vaults/room", "/savings", "/causes", "/"])
    assert.equal(hiddenVaultRoute(path), false, path);
});

test("a guest, a signed-in viewer and a failed read all end on Donate", async () => {
  for (const [name, viewer] of Object.entries({ guest: {}, "signed in": { wallet: partner }, "failed read": { wallet: guardian, fails: true } }))
    for (const page of VAULT_PAGES) assert.equal((await pages(viewer)(page, {}, PARAMS)).to, "/causes", `${name}: ${page}`);
  assert.equal((await pages()("profiles", { type: "ngo" })).to, "/causes");
  // The harness cookie opens nothing where the harness is off: production never sets SALAPI_E2E_HARNESS.
  assert.equal((await pages({ cookie: "salapi_e2e_vault" })("vault/(home)")).to, null);
  assert.equal((await pages({ cookie: "salapi_e2e_phase" })("vault/(home)")).to, "/causes");
});

test("nobody opens it while it is off, and no link signs a guest in for it: not a guardian, a partner or the D3 signer", async () => {
  const viewers = { guardian: pages({ wallet: guardian }), partner: pages({ wallet: partner }), "the D3 contract's own signer": pages({ wallet: someone }), guest: pages() };
  for (const [name, visit] of Object.entries(viewers)) for (const page of VAULT_PAGES)
    for (const query of [{}, { partner: "storm-2026" }, { vault: "usdc-v4", partner: "storm-2026" }] as Record<string, string>[])
      assert.equal((await visit(page, query, PARAMS)).to, "/causes", `${name}: ${page} ${JSON.stringify(query)}`);
});

test("`false` opens every page again, with Contribute", async () => {
  const visit = pages({ hidden: false, wallet: someone });
  assert.equal((await visit("vault/(home)")).props?.contribute, true);
  for (const page of ["vault/contribute", "vault/legacy-v4", "vault/legacy-d3", "ngo/[id]"]) assert.equal((await visit(page, {}, PARAMS)).to, null, page);
  assert.equal((await visit("transparency")).to, "/vault");
  assert.equal((await visit("profiles", { type: "ngo" })).to, "/vault?cat=all");
});

test("the server refuses a new contribution to either vault before it reads or signs anything", async () => {
  const reads: string[] = [];
  const never = (name: string) => async () => { reads.push(name); throw new Error(name); };
  const load = appRequire({ stubs: {
    "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/server/userWallet": { getAuthenticatedSigner: never("session"), currentUserId: never("session"), currentWalletPublicKey: never("session") },
    "@/lib/server/stellar": { readContract: never("chain"), prepareContractCallAs: never("chain"), invokeAs: never("chain") },
    "@/lib/server/marketPrices": { getMarketPrices: never("price") },
  } });
  const { disasterV4Contribute } = load<{ disasterV4Contribute: (input: unknown) => Promise<unknown> }>("@/app/disaster-v4-actions");
  for (const vaultKey of ["usdc-v4", "legacy-v4", undefined])
    assert.deepEqual({ ...await disasterV4Contribute({ amountUsd: "5", vaultKey }) as object }, { ok: false, error: VAULT_CLOSED });
  assert.deepEqual(reads, []);
  const { refuseLegacyXlmVaultContribution } = load<typeof import("../lib/server/legacyXlmDonations.ts")>("@/lib/server/legacyXlmDonations");
  for (const phase of ["off", "preview", "default"] as const) assert.throws(() => refuseLegacyXlmVaultContribution(phase), /closed/, phase);
  assert.doesNotThrow(() => refuseLegacyXlmVaultContribution("off", false));
  for (const locale of LOCALES) assert.ok(locale === "en" || disasterVaultCopy(locale)(VAULT_CLOSED) !== VAULT_CLOSED, locale);
});

test("the server refuses every payout step and every read of the three vaults while it is off, before the chain", async () => {
  const reads: string[] = [];
  const chain = (name: string) => async () => { reads.push(name); throw new Error(name); };
  const closed = (hidden: boolean, rollout = "default") => appRequire({ globals: { process: { env: { NODE_ENV: "production", SALAPI_USDC_ROLLOUT: rollout, DISASTER_CONTRACT: VAULT_D3 } } }, stubs: {
    "@/lib/vault-key": { VAULT_HIDDEN: hidden }, "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/server/userWallet": { getAuthenticatedSigner: async () => ({ publicKey: guardian, secret: "S", demo: false }), currentUserId: async () => "user", currentWalletPublicKey: async () => guardian },
    "@/lib/server/stellar": { disasterId: () => VAULT_D3, RPC_URL: "https://rpc.invalid", readContract: chain("read"), invokeAs: chain("invoke"), prepareContractCallAs: chain("prepare"),
      sc: new Proxy({}, { get: () => (value: unknown) => value }) },
    "@/lib/server/disasterV4Pool": { disasterV4Deployment: chain("pool"), disasterV4DeploymentRead: chain("pool"), readDisasterV4PublicBalance: chain("pool") },
    "@/lib/server/disasterV4Events": { readDisasterV4Events: chain("events") }, "@/lib/server/vaultLedger": { readVaultMonthsFeed: chain("months") },
  } });
  type Answer = { ok: boolean; error?: string };
  const load = closed(true);
  const v4 = load<Record<string, (...args: unknown[]) => Promise<Answer>>>("@/app/disaster-v4-actions");
  const d3 = load<Record<string, (...args: unknown[]) => Promise<Answer>>>("@/app/disaster-actions");
  for (const key of ["usdc-v4", "legacy-v4"]) for (const [name, ...args] of [["disasterV4State"], ["disasterV4Proposals", "0"], ["disasterV4PartnerAssignment", "storm-2026"], ["disasterV4Events"],
    ["disasterV4ProposeAssignment", "storm-2026", partner, someone], ["disasterV4ProposeRelease", "storm-2026"], ["disasterV4Control", "Pause"], ["disasterV4Approve", "1"],
    ["disasterV4Execute", "1"], ["disasterV4AcceptPartner", "storm-2026"]] as [string, ...string[]][])
    assert.deepEqual({ ...await v4[name](...args, key) }, { ok: false, error: VAULT_CLOSED }, `${name} ${key}`);
  for (const [name, ...args] of [["disasterState"], ["disasterProposals"], ["disasterEvents"], ["disasterPropose", { kind: "Pause" }], ["disasterApprove", "1"], ["disasterExecute", "1"]] as [string, ...unknown[]][])
    assert.deepEqual({ ...await d3[name](...args) }, { ok: false, error: VAULT_CLOSED }, `D3 ${name}`);
  // In `preview` it would first ask the USDC vault whether this viewer guards it.
  const ngo = await closed(true, "preview")<{ ngoVaultPayouts(address: string): Promise<Answer> }>("@/app/ngo-actions").ngoVaultPayouts(partner);
  assert.deepEqual([ngo.ok, ngo.error], [false, VAULT_CLOSED]);
  for (const [route, query] of [["", ""], ["/events", "?vault=usdc-v4"], ["/months", "?vault=legacy-v4"]]) {
    const answer = await load<{ GET(request: Request): Promise<Response> }>(`@/app/api/public/disaster-vault${route}/route`).GET(new Request(`https://salapi.app/api/public/disaster-vault${route}${query}`));
    assert.deepEqual([answer.status, answer.headers.get("cache-control"), await answer.json()], [404, "no-store", { ok: false, error: VAULT_CLOSED }], route);
  }
  assert.deepEqual(reads, [], "nothing reached the chain");
  // The same calls go through to it again with the switch off.
  await closed(false)<typeof v4>("@/app/disaster-v4-actions").disasterV4Approve("1", "usdc-v4");
  await closed(false)<typeof d3>("@/app/disaster-actions").disasterState();
  assert.deepEqual(reads, ["pool", "read", "read"]);
});

test("an old link leaves from the proxy with a 307, before any Vault frame", async () => {
  const visit = async (path: string, { cookie = "", method = "GET", hidden = true, harness = false } = {}) => {
    const { proxy } = appRequire({ globals: { process: { env: { NODE_ENV: "production", ...(harness ? { SALAPI_E2E_HARNESS: "1" } : {}) } }, Request, Headers, URL }, stubs: {
      "next/server": { NextResponse }, "@/lib/vault-key": { VAULT_HIDDEN: hidden }, "@/lib/local-preview": { isLocalPreview: false },
      "@/lib/supabase/env": { SUPABASE_URL: "https://project.supabase.co", SUPABASE_ANON: "", supabaseConfigured: () => false },
    } })<{ proxy: (request: NextRequest) => Promise<Response> }>("@/proxy");
    const response = await proxy(new NextRequest(`https://salapi.app${path}`, { method, headers: { host: "salapi.app", cookie } }));
    return response.status === 307 ? response.headers.get("location")!.replace("https://salapi.app", "") : null;
  };
  for (const path of ["/vault", "/vault?tab=activity", "/vault/contribute", "/vault/legacy-v4", "/vault/legacy-d3", "/transparency", `/ngo/${partner}`, "/profiles?type=ngo"])
    assert.equal(await visit(path), "/causes", path);
  assert.equal(await visit("/vault", { cookie: "sb-project-auth-token=x" }), "/causes");
  assert.equal(await visit("/vault?vault=usdc-v4&partner=storm-2026"), "/causes");
  // A Server Action posted from a page that is still open gets its own answer.
  assert.equal(await visit("/vault", { method: "POST" }), null);
  assert.equal(await visit("/vault", { cookie: "salapi_e2e_vault=1" }), "/causes", "never in production");
  assert.equal(await visit("/vault", { cookie: "salapi_e2e_vault=1", harness: true }), null);
  for (const path of [`/vault/success/${"a".repeat(64)}`, "/vault/aid-groups/dompet-dhuafa", "/causes"]) assert.equal(await visit(path), null, path);
  assert.equal(await visit("/vault", { hidden: false }), null);
  assert.equal(await visit("/profiles?type=ngo", { hidden: false }), "/vault?cat=all");
});

test("a gift already made keeps its receipt: the amount and its Stellar link, no Vault name, balance, invitation or way in", () => {
  const passthrough = { __esModule: true, default: () => null };
  const show = (hidden: boolean, asset: "USDC" | "XLM", receipt = true) => {
    const { default: Screen } = appRequire({ globals: { document: {}, window: { location: { origin: "https://salapi.app" } } }, stubs: {
      "@/lib/vault-key": { VAULT_HIDDEN: hidden }, // The pinned Done bar is drawn into the phone's layer, which only a browser has.
      react: { ...React, useSyncExternalStore: () => ({}) }, "react-dom": { createPortal: (node: unknown) => node },
      "@remixicon/react": new Proxy({}, { get: () => () => null }),
      "next/navigation": { useRouter: () => ({ replace() {} }), usePathname: () => "/vault/success/a", useSearchParams: () => new URLSearchParams() },
      "@/app/disaster-v4-actions": { disasterV4State: async () => ({ ok: false }) }, "@/lib/supabase/env": { supabaseConfigured: () => false },
      "@/components/I18nProvider": { useT: () => ({ locale: "en", currency: "en" }) }, "@/components/XlmDisplayProvider": { useXlmDollarsOnly: () => false },
      "@/components/MarketPricesProvider": { useMarketPrices: () => ({ prices: { status: "unavailable" } }) },
      "@/components/vault/VaultPiggyScene": passthrough, "@/components/ui/MoneyFlow": { __esModule: true, default: ({ value }: { value: string }) => value },
      "@/lib/ui/useExitFlow": { useExitFlow: () => () => {} },
    } })<{ default: React.ComponentType<Record<string, unknown>> }>("@/components/screens/VaultContributionReceiptScreen");
    return renderToStaticMarkup(React.createElement(Screen, { unavailable: false, vaultBalanceStroops: hidden ? null : "900000000",
      receipt: receipt ? { hash: "a".repeat(64), link: "https://stellar.expert/tx/a", amountStroops: "50000000", asset, vaultKey: "usdc-v4" } : null }));
  };
  for (const asset of ["USDC", "XLM"] as const) {
    const html = show(true, asset);
    assert.match(html, /You gave [^<]*5[^<]* for disaster relief\./, asset);
    assert.match(html, /href="https:\/\/stellar\.expert\/tx\/a"/);
    assert.match(html, />Done</);
    assert.doesNotMatch(html.replace(/<[^>]*>/g, " "), /vault|Share/i, asset);
    assert.doesNotMatch(html, /href="\/vault/);
    assert.match(show(false, asset), /You gave [^<]* to the Disaster Vault\.[\s\S]*Share/, "as before with the switch off");
  }
  assert.match(show(true, "USDC", false), /Open Activity/);
  assert.match(show(false, "USDC", false), /Open the vault/);
});

test("an NGO's page offers no gift to a pool that takes none, and still takes a report", () => {
  const show = (contribute: boolean, locale: string) => {
    const { default: Screen } = appRequire({ globals: { document: {}, window: { location: { search: "" } } }, stubs: {
      "@remixicon/react": new Proxy({}, { get: () => () => null }), "@phosphor-icons/react/dist/csr/Flag": { Flag: () => null },
      "next/navigation": { useRouter: () => ({ push() {}, replace() {} }) }, "@/lib/ui/useGoBack": { useGoBack: () => () => {} },
      "@/components/I18nProvider": { useT: () => ({ locale, currency: "en" }) }, "@/components/XlmDisplayProvider": { useXlmDollarsOnly: () => true },
      "@/components/MarketPricesProvider": { useMarketPrices: () => ({ prices: { status: "unavailable" } }) },
      "@/lib/ui/useXlmValuesAtTime": { useXlmValuesAtTime: () => ({ figure: () => null }) },
      "@/components/screens/CauseOrganizerParts": { CauseScreenHeader: () => null }, "@/components/screens/CauseV1DetailScreen": { CauseV1ReportSheet: () => null },
      "@/components/ui/kit": { Ico: new Proxy({}, { get: () => () => null }), PoweredByStellar: () => null },
    } })<{ default: React.ComponentType<Record<string, unknown>> }>("@/components/screens/DisasterRecipientScreen");
    return renderToStaticMarkup(React.createElement(Screen, { address: partner, vaultKey: "legacy-v4", contribute }));
  };
  for (const locale of LOCALES) {
    const copy = disasterVaultCopy(locale), hidden = show(false, locale), open = show(true, locale);
    for (const words of [`>${copy("Donate")}</button>`, copy("Donations go to the shared Disaster Vault.")]) {
      assert.ok(!hidden.includes(words), `${locale}: ${words}`);
      assert.ok(open.includes(words), `${locale}: ${words} is back with the switch off`);
    }
    // Alone in its row, Report says its name instead of being a flag beside an empty space.
    const report = copy("Report this NGO");
    assert.ok(hidden.includes(`${report}</button>`), locale);
    assert.ok(open.includes(`aria-label="${report}"`) && !open.includes(`${report}</button>`), locale);
  }
});

test("a disaster's cause shows its aid groups without the pool's 20%, which is not a share of that cause", () => {
  const show = (hidden: boolean, locale: string) => {
    const load = appRequire({ globals: { document: {}, window: {} }, stubs: {
      "@/lib/vault-key": { VAULT_HIDDEN: hidden }, "@remixicon/react": new Proxy({}, { get: () => () => null }),
      "@/components/I18nProvider": { useT: () => ({ locale }) }, "@/lib/ui/useGoBack": { useGoBack: () => () => {} },
    } });
    const { ShowcaseAidGroups } = load<{ ShowcaseAidGroups: React.ComponentType<Record<string, unknown>> }>("@/components/vault/DisasterShowcase");
    const { AidGroupDetails } = load<{ AidGroupDetails: React.ComponentType<Record<string, unknown>> }>("@/components/vault/AidGroupScreen");
    return [renderToStaticMarkup(React.createElement(ShowcaseAidGroups, { showcase: DISASTER_SHOWCASES[1], copy: disasterVaultCopy(locale as "en"), locale, className: "", titleClassName: "" })),
      renderToStaticMarkup(React.createElement(AidGroupDetails, { slug: Object.keys(AID_GROUPS)[0] }))];
  };
  const example = { en: /as an example; it has not invited or paid them/, tl: /bilang halimbawa; hindi pa/, id: /sebagai contoh; Salapi belum/, vi: /như một ví dụ; Salapi chưa/ };
  for (const locale of LOCALES) {
    const [groups, group] = show(true, locale);
    for (const html of [groups, group]) assert.doesNotMatch(html, /20\s?%|Vault/, locale);
    assert.match(group, example[locale], locale);
    for (const html of show(false, locale)) assert.match(html, /20%/, `${locale}: back with the switch`);
  }
});

test("every line the Vault's screens ask for is in their dictionary, for the day they open again", () => {
  for (const file of ["DisasterControls", "DisasterPartnersV4", "VaultParts", "screens/DisasterRecipientScreen", "screens/TransparencyScreen", "vault/AidGroupScreen",
    "vault/DisasterShowcase", "vault/VaultPoolPending", "web/WebVault"]) {
    const phrases = [...readFileSync(new URL(`../components/${file}.tsx`, import.meta.url), "utf8").matchAll(/\bcopy\(("(?:[^"\\]|\\.)+")/g)].map(match => JSON.parse(match[1]) as string);
    assert.ok(phrases.length, file);
    assert.deepEqual(phrases.filter(phrase => !(phrase in DISASTER_VAULT_COPY)), [], file);
  }
});

test("no guide, term, document or row names or links the Vault, and Salapi's fee is one 2%, in every language", () => {
  // Where an earlier cause is explained, one sentence says where half of the 2% goes: the contract pays it to the fund.
  const half = { en: /half of that(?: 2%)? goes to Salapi's disaster aid fund/, tl: /kalahati (?:nito|ng 2% na iyon) ang napupunta sa pondo ng Salapi para sa tulong sa sakuna/,
    id: /separuh(?:nya| dari 2% itu) masuk ke dana bantuan bencana Salapi/, vi: /một nửa (?:trong|của 2%) đó vào quỹ cứu trợ thiên tai của Salapi/ };
  for (const locale of LOCALES) {
    // Cause v5's own answers are not here: their words change with its next contract.
    const { rules, contracts, evidence } = docsCopy(locale);
    const pages = { learn: learnGuidesCopy(locale).guides, terms: legalPage(locale, "terms"), "terms with Cause v5": legalPage(locale, "terms", true), docs: [rules, contracts, evidence], faq: usdcFaqCopy(locale), fund: LEARN[locale].fund };
    for (const [name, page] of Object.entries(pages)) {
      const words = JSON.stringify(page);
      assert.doesNotMatch(words.replace(/"Base vault[^"]*"/g, ""), /Disaster Vault|\bVault\b|"\/vault"/, `${locale} ${name}`);
      assert.match(words, /2%/, `${locale} ${name}`);
      assert.doesNotMatch(words, /(?<![\d.])1%|\$0\.54/, `${locale} ${name}`);
      assert.equal(words.match(new RegExp(half[locale], "g"))?.length ?? 0, name === "faq" ? 0 : 1, `${locale} ${name}`);
    }
    // Docs explains the fund's payout, with its link, only while the Vault is shown.
    const shown = docsCopy(locale, true, false).rules;
    assert.deepEqual(shown.filter(rule => !docsCopy(locale, true).rules.some(other => other.title === rule.title)).map(rule => "href" in rule && rule.href), ["/vault"], locale);
    assert.doesNotMatch(JSON.stringify(legalPage(locale, "privacy")), /Vault/, `${locale} privacy`);
    assert.equal(learnGuidesCopy(locale, false, false).guides.length, learnGuidesCopy(locale).guides.length + 1, "the Vault's own guide comes back with the switch");
  }
  // Fee words outside Cause v5 (its files, and the two phrases in cause-v42 that only its screens read).
  for (const file of ["fee-stories", "organizer-tip", "cause-organizer", "inbox", "cause-v42"]) {
    const lines = readFileSync(new URL(`../lib/i18n/${file}.ts`, import.meta.url), "utf8").split("\n").filter(line => /Disaster Vault/.test(line) && !/^\s*(?:\/\/|\*)/.test(line));
    assert.deepEqual(lines.map(line => line.trim().slice(0, 30)), file === "cause-v42" ? ['"Disaster Vault": ["Disaster V', '"What is the Disaster Vault?":'] : [], file);
  }
  // What an organizer reads before claiming a stage of an earlier cause (CauseV2ManageScreen).
  const manage = readFileSync(new URL("../components/screens/CauseV2ManageScreen.tsx", import.meta.url), "utf8");
  const claim = [...manage.matchAll(/\bc\("([^"]*Salapi's 2% fee[^"]*)"/g)].map(match => match[1] as keyof typeof CAUSE_ORGANIZER_COPY);
  assert.equal(claim.length, 2);
  for (const phrase of claim) for (const words of [phrase, ...CAUSE_ORGANIZER_COPY[phrase]]) {
    assert.match(words, /2%.*Salapi|Salapi.*2%/, words);
    assert.doesNotMatch(words, /1%|disaster|sakuna|bencana|thiên tai/, words);
  }
  const gift = { type: "disaster-contribution", referenceId: null, contractId: "C", title: null } as const;
  assert.equal(activityContextHref(gift), null);
  assert.equal(activityContextHref(gift, false, false), "/vault");
});

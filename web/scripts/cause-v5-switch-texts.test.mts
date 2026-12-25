import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { appRequire } from "./app-require.ts";
import { IDS, loadRegistry } from "./usdc-registry-fixture.mts";
import { docsCopy } from "../lib/i18n/docs.ts";

// Pages whose words follow SALAPI_CAUSE_V5: a public page tells Cause v5's rules only once it is every new cause.

const LOCALES = ["en", "tl", "id", "vi"] as const;

/** /docs as the server draws it: the text of its cards, and the contract ids it links. */
function docs(setting: string | undefined, locale: typeof LOCALES[number]) {
  const { env, stellar } = loadRegistry({ pin: { v3: IDS.v3, v4: IDS.v4, v5: IDS.v5, usdcVault: IDS.usdcVault }, env: { SALAPI_CAUSE_V5: setting, SALAPI_USDC_ROLLOUT_OWNERS: "owner" } });
  const none = () => null;
  const load = appRequire({ globals: { process: { env } }, stubs: {
    "@/lib/server/stellar": { ...stellar, CONTRACTS: new Proxy(stellar.CONTRACTS as object, { get: (pins, name) => Reflect.get(pins, name) ?? `C-${String(name)}` }),
      causeCampaignV1Id: none, causeCampaignV2Id: none, disasterId: none, disasterV4Id: none, donationCampaignId: none, recurringCampaignId: none },
    "@/components/I18nProvider": { useT: () => ({ locale }) },
    "@/lib/ui/useGoBack": { useGoBack: () => () => {} },
    "next/navigation": { useRouter: () => ({}), usePathname: () => "/docs" },
  } });
  const page = load<{ default: () => React.ReactElement }>("@/app/docs/page").default;
  const html = renderToStaticMarkup(createElement(page));
  const text = html.replace(/<[^>]+>/g, "\n").replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
  return { text, contracts: [...html.matchAll(/testnet\/contract\/([^"]+)"/g)].map(match => match[1]) };
}

test("/docs names the Cause v5 contract and its rules only while the switch is default, in four languages", () => {
  for (const locale of LOCALES) {
    const today = docsCopy(locale), opened = docsCopy(locale, true);
    const v5Only = [opened.contracts.causesV5[0], opened.rules[0].body[1], opened.rules[1].title];
    for (const setting of [undefined, "off", "preview", "anything"]) {
      const { text, contracts } = docs(setting, locale);
      assert.ok(!contracts.includes(IDS.v5) && contracts[0] === IDS.v4, `${locale} ${setting}: the first contract is today's`);
      for (const words of v5Only) assert.ok(!text.includes(words), `${locale} ${setting}: ${words}`);
      assert.ok(text.includes(today.rules[0].body[1]) && text.includes(today.contracts.causesSplit[1]));
    }
    const { text, contracts } = docs("default", locale);
    assert.deepEqual(contracts.slice(0, 3), [IDS.v5, IDS.v4, IDS.v3], locale);
    // The hidden Disaster Vault's contract only settles earlier causes, so it is under the archive, not among those in use.
    assert.ok(text.indexOf(opened.contracts.vaultUsdc[0]) > text.indexOf(opened.archive(contracts.length - 6)), locale);
    assert.equal(contracts.indexOf(IDS.usdcVault), 6, locale);
    for (const words of [...v5Only, ...opened.rules[0].body]) assert.ok(text.includes(words), `${locale}: ${words}`);
    // The older rules stay, under a title of their own, and the older contract no longer calls its causes new.
    assert.ok(text.includes(today.rules[0].body[1]) && text.includes(opened.contracts.causesSplit[1]), locale);
    assert.ok(!text.includes(today.contracts.causesSplit[1]), locale);
  }
});

test("Docs: a Cause v5 withdrawal pays 2% to Salapi, and its rules never name the Disaster Vault", () => {
  for (const locale of LOCALES) {
    const { rules, contracts } = docsCopy(locale, true), words = [rules[0].title, ...rules[0].body, ...contracts.causesV5].join(" ");
    assert.doesNotMatch(words, /vault|1%|[–—]/i, locale);
    // A withdrawal, a tip and a refund each name it, and so does the contract's row.
    for (const text of [...rules[0].body.slice(1, 4), contracts.causesV5[1]]) assert.match(text, /2%/, locale);
    // Causes on the older contracts pay the same 2%; where half of it goes is said there (scripts/vault-hidden.test.mts).
    assert.match(rules[1].body[0], /Salapi[^.%]*2%|2%[^.%]*Salapi/, locale);
    // Their rules stay word for word, except that causes with the fee claimed apart are no longer the new ones.
    const older = rules[1].body, before = docsCopy(locale).rules[0].body, changed = older.flatMap((text, index) => text === before[index] ? [] : [index]);
    assert.deepEqual([older.length, changed], [before.length, [2]], locale);
    assert.ok(older[2].includes("2026") && !before[2].includes("2026"), locale);
    // The switch changes nothing in the copy everyone reads today.
    assert.deepEqual(docsCopy(locale, true).rules.slice(2), docsCopy(locale).rules.slice(1), locale);
  }
});

test("the Manage tabs have titles of their own, and never a cause's own title", () => {
  const load = appRequire();
  const cause = load<{ metadata: unknown; generateMetadata?: unknown }>("@/app/manage/[id]/[[...parts]]/page");
  assert.deepEqual([cause.metadata, cause.generateMetadata], [{ title: "Your cause · Salapi" }, undefined]);
});

test("the older donations guide (/learn/fund) leads to Learn for everyone who is told about Cause v5", async () => {
  for (const [setting, user, to] of [["default", null, "/learn"], ["preview", "owner", "/learn"], ["preview", "someone", null], ["off", "owner", null]] as const) {
    let went: string | null = null;
    const load = appRequire({ globals: { process: { env: { SALAPI_CAUSE_V5: setting, SALAPI_USDC_ROLLOUT: "default", SALAPI_USDC_ROLLOUT_OWNERS: "owner" } } }, stubs: {
      "@/lib/server/userWallet": { currentUserId: async () => user },
      "next/navigation": { notFound: () => { throw new Error("not found"); }, redirect: (path: string) => { went = path; throw new Error("redirect"); } },
    } });
    const page = load<{ default: (props: { params: Promise<{ topic: string }> }) => Promise<unknown> }>("@/app/learn/[topic]/page").default;
    const open = (topic: string) => page({ params: Promise.resolve({ topic }) });
    if (to) await assert.rejects(open("fund"), /redirect/); else await open("fund");
    assert.equal(went, to, `${setting} ${user}`);
    went = null;
    await open("grow");
    assert.equal(went, null, "the other guides stay");
  }
});

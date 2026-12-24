import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { appRequire } from "./app-require.ts";
import { causePartnerHost, causePartnerLogoOk, parseCausePartner } from "../lib/cause-partner.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const origin = "https://fixture.supabase.co";
const logo = `${origin}/storage/v1/object/public/cause-campaign-v1-media/public/00000000-0000-4000-8000-000000000002/partner-00000000-0000-4000-8000-000000000003.jpg`;

test("K7: a partner needs only a name; the rest is optional, and nothing named is no partner", () => {
  assert.equal(parseCausePartner(undefined), null);
  assert.equal(parseCausePartner({ name: "  ", line: "", website: "", logo: "" }), null);
  assert.deepEqual(parseCausePartner({ name: " Rumah Baca ", line: " Runs the room ", website: "https://rumahbaca.org", logo }, origin),
    { name: "Rumah Baca", line: "Runs the room", website: "https://rumahbaca.org", logo });
  assert.deepEqual(parseCausePartner({ name: "Rumah Baca" }), { name: "Rumah Baca", line: "", website: "", logo: "" });
  assert.equal(causePartnerHost("https://www.rumahbaca.org/about"), "rumahbaca.org");
});

test("K7: a half partner, a plain-http or odd website, and a logo from anywhere but Salapi's bucket are refused", () => {
  for (const bad of [{ line: "Runs the room" }, { name: "R" }, { name: "Rumah", website: "http://rumahbaca.org" },
    { name: "Rumah", website: "javascript:alert(1)" }, { name: "Rumah", website: "https://user:pw@rumahbaca.org" },
    { name: "Rumah", logo: "https://elsewhere.example/a.jpg" }, { name: "Rumah", logo: logo.replace(origin, "https://elsewhere.example") },
    { name: "Rumah", logo: `${logo}?x=1` }, { name: "Rumah\u0007" }, { name: "x".repeat(61) }, "Rumah", ["Rumah"]])
    assert.equal(parseCausePartner(bad, origin), undefined, JSON.stringify(bad));
  assert.ok(causePartnerLogoOk(logo, origin));
  assert.ok(causePartnerLogoOk(logo), "the path alone is checked where the storage origin is not known (the browser)");
});

test("K7: the cause page shows the card under the organizer only when a partner is named, and its page is the aid group's", () => {
  const screen = read("../components/screens/CauseV2DetailScreen.tsx");
  assert.match(screen, /<\/CauseOrganizerCard>\n\s*\{display\?\.partner && <CausePartnerCard partner=\{\{ \.\.\.display\.partner, cause: campaign\.title \}\} web=\{web\} \/>\}/);
  assert.match(read("../lib/server/causeCampaignV2.ts"), /partner: parseCausePartner\(publication\.metadata\.partner\) \?\? null \};/);
  const card = read("../components/cause/CausePartner.tsx");
  assert.match(card, /<PartnerAidGroupScreen partner=\{partner\} onBack=\{close\} \/>/);
  assert.match(card, /<PartnerDetails partner=\{partner\} \/>/);
  const aid = read("../components/vault/AidGroupScreen.tsx");
  // Additive: the Vault's own aid group page and details are as they were.
  assert.match(aid, /export default function AidGroupScreen\(\{ slug \}: \{ slug: AidGroupSlug \}\)/);
  assert.match(aid, /export function AidGroupDetails\(\{ slug \}: \{ slug: AidGroupSlug \}\)/);
  assert.match(aid, /<IllustrationChip copy=\{t\.text\} label="Named by the organizer" \/>/);
  assert.match(aid, /rel="noopener noreferrer nofollow">\{causePartnerHost\(partner\.website\)\}/);
  // No example aid group is ever drawn on a cause: the card only takes what the organizer published.
  assert.doesNotMatch(card + aid.slice(aid.indexOf("export type AidGroupPartner")), /AID_GROUPS|dompet|Dompet/);
});

test("K7: Create keeps the partner with the draft and launch publishes it only when named", async () => {
  const create = read("../components/screens/PrototypeCreateCauseScreen.tsx");
  assert.match(create, /recurring, budget: budgetLines, partner: partnerValue \?\? null,/);
  assert.match(create, /!validPartner && \(partnerNameMissing \|\| !partnerLinkBad\) && "partner-name"/);
  assert.match(create, /await shrinkPhoto\(file, \{ maxEdge: 512, maxBytes: 256 \* 1024 \}\)/);
  assert.match(read("../app/cause-v1-actions.ts"), /\.\.\.\(draft\.formData\.partner \? \{ partner: draft\.formData\.partner \} : \{\}\),/);
  const { CAUSE_V42_COPY } = await import("../lib/i18n/cause-v42.ts");
  const { causeOrganizerCopy } = await import("../lib/i18n/cause-organizer.ts");
  const page = CAUSE_V42_COPY as Record<string, readonly string[]>;
  for (const key of ["Partner NGO", "Named by the organizer", "Partner of the cause: {title}", "Website",
    "The organizer named this NGO and wrote this page. Salapi has not checked the link between them, and pays the NGO nothing."])
    assert.ok(page[key]?.length === 3 && page[key].every(text => text.trim()), key);
  const start = create.indexOf("{/* K7 (Ariq, 20 Dec 2026)");
  const keys = [...create.slice(start, create.indexOf("Proof · {count} of 5", start)).matchAll(/\bc\("([^"]+)"/g)].map(match => match[1]);
  assert.ok(keys.length >= 9, String(keys.length));
  for (const locale of ["tl", "id", "vi"] as const) {
    const c = causeOrganizerCopy(locale) as (key: string) => string;
    for (const key of keys) assert.notEqual(c(key), undefined, `${locale}: ${key}`);
  }
});

// 24 Dec 2026: Links looked required, and a gray Continue never said which field it waited for.
test("Create step 2 marks what may stay empty, and an unfinished step keeps Continue open to name the field", () => {
  const load = appRequire({ stubs: {
    "next/navigation": { useRouter: () => ({ push() {}, replace() {} }), usePathname: () => "/create",
      useSearchParams: () => new URLSearchParams("step=2&version=v5") },
    "@/components/I18nProvider": { useT: () => ({ locale: "en", t: (key: string) => key }) },
    "@/components/WebView": { useWebLayoutShown: () => true },
  } });
  const { default: Create } = load<typeof import("../components/screens/PrototypeCreateCauseScreen.tsx")>("@/components/screens/PrototypeCreateCauseScreen");
  const html = renderToStaticMarkup(createElement(Create));
  for (const label of ["About them", "Links", "Partner NGO", "Proof · 0 of 5"])
    assert.match(html, new RegExp(">" + label + "</(?:label|p)><span>Optional</span>"), label);
  // Nobody is picked yet, so the step is unfinished: no error is shown before Continue is pressed, and it can be pressed.
  assert.doesNotMatch(html, /aria-checked="true"/);
  assert.doesNotMatch(html, /data-tone="error"|aria-invalid/);
  const next = html.match(/<button[^>]*>(?:(?!<\/button>).)*Continue(?:(?!<\/button>).)*<\/button>/)?.[0] ?? "";
  assert.ok(next, "Continue is drawn");
  assert.doesNotMatch(next.slice(0, next.indexOf(">")), /\sdisabled/);
  // Every field that can be named has its line, and the line is the field's description.
  for (const id of ["beneficiary-kinds", "beneficiary-name", "beneficiary-location", "beneficiary-links", "partner-website"]) {
    assert.ok(html.includes('aria-describedby="' + id + '-hint"') && html.includes('id="' + id + '-hint"'), id);
  }
});

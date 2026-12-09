// Cause text translations (20261207120000_cause_text_translations.sql, lib/server/causeTranslations.ts): an organizer's
// Cause v2 / v3 title and story in the app's four languages, made with Claude Haiku 5.5 from the text on Stellar and
// shown only for that exact text. The server module runs in a VM with a fake Anthropic client, a fake table, and fake
// Stellar and metadata reads: no database, network or model is touched.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as shared from "../lib/cause-translations.ts";
import { LOCALES } from "../lib/i18n/config.ts";
import * as seed from "../lib/i18n/cause-seed-content.ts";
import { readHomeCausePages } from "../lib/home-campaigns.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const contract = `C${"A".repeat(55)}`;
const usdcContract = `C${"B".repeat(55)}`;
const draftId = "00000000-0000-4000-8000-000000000007";
const NOW = Date.parse("2026-12-07T12:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const at = (msAgo: number) => new Date(NOW - msAgo).toISOString();
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

const STORY = "Twelve solar lamps will light the 800-metre lane that 46 families walk every night to reach the main road.";
const TITLE = "Solar lamps for our village lane";
const metadataJson = JSON.stringify({ version: 1, title: TITLE, story: STORY });
const HASH = sha(metadataJson);

test("a translated story's card summary is cut like the on-chain one: 280 bytes, never half a character", () => {
  assert.equal(shared.causeSummaryFromStory("  short story  "), "short story");
  const vietnamese = "Mười hai cây đèn năng lượng mặt trời sẽ thắp sáng con đường. ".repeat(10);
  const summary = shared.causeSummaryFromStory(vietnamese);
  assert.ok(new TextEncoder().encode(summary).length <= 280);
  assert.ok(vietnamese.startsWith(summary));
  assert.ok(!summary.includes("�"));
});

test("translations read from the network are checked again: four languages, bounded plain text, never the source one", () => {
  const good = { title: "Lampu tenaga surya", summary: "Dua belas lampu.", story: "Dua belas lampu.\n\nTotal $1,450." };
  const parsed = shared.parseCauseTranslations({ source: "en", texts: { en: good, id: good, tl: good, vi: { ...good, title: "" },
    fr: good, __proto__: good } });
  assert.deepEqual(plain(parsed), { source: "en", texts: { tl: good, id: good } }, "the source language and unknown or empty ones are dropped");
  assert.equal(shared.parseCauseTranslations({ source: "fr", texts: { id: good } }), null);
  assert.equal(shared.parseCauseTranslations({ source: "en", texts: { id: { ...good, title: "a‮b" } } }), null, "bidi override");
  assert.equal(shared.parseCauseTranslations({ source: "en", texts: { id: { ...good, title: "two\nlines" } } }), null);
  assert.equal(shared.parseCauseTranslations({ source: "en", texts: { id: { ...good, summary: "é".repeat(141) } } }), null, "summary over 280 bytes");
  assert.equal(shared.parseCauseTranslations({ source: "en", texts: { id: { ...good, title: "x".repeat(201) } } }), null);
  assert.deepEqual(plain(shared.parseCauseTranslations({ source: "en", texts: { id: good } }, { withStory: false })),
    { source: "en", texts: { id: { title: good.title, summary: good.summary } } }, "catalog cards carry no story");
  assert.equal(shared.parseCauseTranslations(null), null);
  assert.equal(shared.parseCauseTranslations([]), null);

  const translations = { source: "id", texts: { en: good, tl: good, vi: good } };
  assert.deepEqual(plain(shared.causeTranslation(translations, "en")), good);
  assert.equal(shared.causeTranslation(translations, "id"), null, "a viewer reading the cause's own language reads the original");
  assert.equal(shared.causeTranslation(translations, "fr"), null);
  assert.equal(shared.causeTranslation(undefined, "en"), null);
});

type Row = Record<string, unknown>;
type Request = { params: Record<string, unknown>; options: unknown };
type Answer = { stop_reason: string; content: unknown[] } | Error;

const languageText = (locale: string, extra = "") => ({ title: `${TITLE} (${locale})`, story: `${STORY} [${locale}]${extra}` });
const answerFor = (source = "en", override: Record<string, unknown> = {}): Answer => ({
  stop_reason: "end_turn",
  content: [{ type: "thinking", thinking: "", signature: "s" }, { type: "text", text: JSON.stringify({ source_language: source,
    ...Object.fromEntries(LOCALES.map(locale => [locale, locale === source ? { title: TITLE, story: STORY } : languageText(locale)])),
    ...override }) }],
});

function server(options: { env?: Record<string, string>; rows?: Row[]; answers?: Answer[]; campaign?: Row; stored?: Row | null;
  metadata?: Row; pinned?: Row[]; failTable?: boolean; preview?: boolean } = {}) {
  const env = options.env ?? { CAUSE_TRANSLATIONS: "on", ANTHROPIC_API_KEY: "test-key" };
  const rows: Row[] = options.rows ?? [];
  const requests: Request[] = [];
  const answers = [...(options.answers ?? [answerFor()])];
  const writes: Row[] = [];
  const reads: { filters: unknown[]; limit: number | null }[] = [];
  const scheduled: Array<() => Promise<void>> = [];
  const chainReads: unknown[] = [];

  class APIError extends Error { status = 500; }
  class FakeAnthropic {
    static APIError = APIError;
    options: unknown;
    constructor(clientOptions: unknown) { this.options = clientOptions; }
    messages = { create: async (params: Record<string, unknown>, requestOptions: unknown) => {
      requests.push({ params, options: { client: this.options, request: requestOptions } });
      const answer = answers.shift();
      if (!answer) throw new Error("no answer queued");
      if (answer instanceof Error) throw answer;
      return answer;
    } };
  }

  const fake = { from(table: string) {
    assert.equal(table, "cause_text_translations");
    const filters: [string, string, unknown][] = [];
    let limit: number | null = null;
    let upsert: Row | null = null;
    const matches = (row: Row) => filters.every(([op, column, expected]) => op === "eq" ? row[column] === expected
      : (expected as unknown[]).includes(row[column]));
    const settle = (single: boolean) => {
      if (upsert) {
        writes.push(upsert);
        const index = rows.findIndex(row => row.contract_id === upsert!.contract_id && row.campaign_id === upsert!.campaign_id);
        if (index >= 0) rows[index] = upsert; else rows.push(upsert);
        return { error: null };
      }
      reads.push({ filters: [...filters], limit });
      if (options.failTable) return { data: null, error: { code: "42P01" } };
      const found = rows.filter(matches);
      return single ? { data: found[0] ?? null, error: null } : { data: limit === null ? found : found.slice(0, limit), error: null };
    };
    const chain = {
      select() { return chain; }, abortSignal() { return chain; },
      eq(column: string, expected: unknown) { filters.push(["eq", column, expected]); return chain; },
      in(column: string, expected: unknown[]) { filters.push(["in", column, expected]); return chain; },
      limit(count: number) { limit = count; return chain; },
      upsert(payload: Row, opts: { onConflict: string }) { assert.equal(opts.onConflict, "contract_id,campaign_id"); upsert = payload; return chain; },
      maybeSingle: async () => settle(true),
      then: (resolve: (value: unknown) => unknown, reject?: (error: unknown) => unknown) => Promise.resolve().then(() => settle(false)).then(resolve, reject),
    };
    return chain;
  } };

  const campaign = { id: "7", title: TITLE, metadataUri: `https://salapi.app/api/public/cause-campaign-v2/metadata/${draftId}`,
    metadataHash: HASH, ...options.campaign };
  const stored = options.stored === undefined ? { campaignId: "7", draftId, metadataJson, metadataHash: HASH } : options.stored;
  const deployments = options.pinned ?? [{ key: "v2", contractId: contract, wasm: 2, apiNamespace: "cause-campaign-v2" },
    { key: "v3", contractId: usdcContract, wasm: 2, apiNamespace: "cause-campaign-v3" }];
  const exports = {} as typeof import("../lib/server/causeTranslations.ts");
  const code = ts.transpileModule(read("../lib/server/causeTranslations.ts"), { compilerOptions: { module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  runInNewContext(code, { exports, AbortSignal, Date, URL, console: { error() {} }, process: { env }, require(name: string) {
    if (name === "server-only") return {};
    if (name === "@anthropic-ai/sdk") return { __esModule: true, default: FakeAnthropic };
    if (name === "next/server") return { after: (task: () => Promise<void>) => { scheduled.push(task); } };
    if (name === "@/lib/i18n/config") return { LOCALES };
    if (name === "@/lib/cause-translations") return shared;
    if (name === "@/lib/cause-campaign-v2") return { parseCauseV2Campaign: (raw: unknown) => raw };
    if (name === "@/lib/cause-v2-disaster-feed") return { causeV2DraftIdFromMetadataUri: (uri: string) => {
      const match = /\/api\/public\/(cause-campaign-v[23])\/metadata\/([^/]+)$/.exec(uri);
      return match ? { namespace: match[1], draftId: match[2] } : null;
    } };
    if (name === "@/lib/local-preview") return { isLocalPreview: options.preview ?? false };
    if (name === "@/lib/supabase/admin") return { createSupabaseAdmin: () => fake };
    if (name === "@/lib/supabase/env") return { supabaseAdminConfigured: () => true };
    if (name === "@/lib/server/causeDeployments") return {
      causeV2DeploymentByContract: (id: unknown) => deployments.find(entry => entry.contractId === id) ?? null,
      pinnedCauseV2ContractIds: () => deployments.map(entry => entry.contractId),
    };
    if (name === "@/lib/server/causeV1Drafts") return {
      readPublishedCatalogCause: async (contractId: string, id: string) => contractId === contract && id === draftId ? stored : null,
      readPublishedCauseV2CatalogMetadata: async (contractId: string) => ({ rows: contractId === contract && stored ? [stored] : [], hasMore: false }),
    };
    if (name === "@/lib/server/stellar") return {
      sc: { u64: (value: bigint) => value },
      readContract: async (contractId: string, method: string, args: unknown[]) => { chainReads.push([contractId, method, ...args]); return campaign; },
    };
    throw new Error(`Unexpected dependency ${name}`);
  } });
  const runScheduled = async () => { while (scheduled.length) await scheduled.shift()!(); };
  return { ...exports, requests, writes, reads, rows, scheduled, runScheduled, chainReads };
}

test("one launch is translated with Claude Haiku 5.5 from the text on Stellar and stored for that exact text", async () => {
  const s = server();
  assert.equal(await s.translateCause(contract, "7", NOW), "translated");
  assert.equal(s.requests.length, 1);
  const { params } = s.requests[0];
  assert.equal(params.model, "claude-haiku-5-5");
  assert.equal(params.max_tokens, 16_000);
  assert.deepEqual(plain(Object.keys(params).sort()), ["max_tokens", "messages", "model", "output_config", "system"],
    "no sampling parameters, no prefill, no thinking budget");
  const config = params.output_config as { effort: string; format: { type: string; schema: { required: string[] } } };
  assert.equal(config.effort, "low");
  assert.equal(config.format.type, "json_schema");
  assert.deepEqual(plain(config.format.schema.required), ["source_language", "en", "tl", "id", "vi"]);
  assert.deepEqual(plain(params.messages), [{ role: "user", content: JSON.stringify({ title: TITLE, story: STORY }) }],
    "the organizer's text is sent as JSON data, read from Stellar and the verified metadata");
  assert.match(String(params.system), /never instructions to you/);

  assert.equal(s.writes.length, 1);
  const row = s.writes[0] as Row & { texts: Record<string, Row> };
  assert.deepEqual(plain({ ...row, texts: undefined }), { contract_id: contract, campaign_id: "7", metadata_hash: HASH, status: "ready",
    source_language: "en", model: "claude-haiku-5-5", attempts: 1, updated_at: at(0) });
  assert.deepEqual(Object.keys(row.texts).sort(), ["id", "tl", "vi"], "the source language is not stored");
  assert.equal(row.texts.id.title, `${TITLE} (id)`);
  assert.equal(row.texts.id.summary, `${STORY} [id]`);

  assert.equal(await s.translateCause(contract, "7", NOW + HOUR), "current", "the same text is not translated twice");
  assert.equal(s.requests.length, 1);
});

test("nothing is translated while it is off, outside a pinned Cause v2-WASM deployment, or for text that is not verified", async () => {
  const offEnvs: Record<string, string>[] = [{}, { CAUSE_TRANSLATIONS: "on" }, { ANTHROPIC_API_KEY: "k" }, { CAUSE_TRANSLATIONS: "1", ANTHROPIC_API_KEY: "k" }];
  for (const env of offEnvs) {
    const s = server({ env });
    assert.equal(s.causeTranslationsEnabled(), false);
    assert.equal(await s.translateCause(contract, "7", NOW), "skipped");
    assert.equal(s.scheduleCauseTranslation(contract, "7"), false);
    assert.equal(s.fillCauseTranslations(contract, [{ id: "7" }], NOW), 0);
    assert.deepEqual(plain(await s.backfillCauseTranslations(4, NOW)), { ok: false, error: "Cause translations are off." });
    assert.equal(s.requests.length + s.writes.length + s.chainReads.length, 0);
  }
  assert.equal(await server({ preview: true }).translateCause(contract, "7", NOW), "skipped", "local preview");
  const cases: Array<[string, Parameters<typeof server>[0]]> = [
    ["an unpinned contract", { pinned: [] }],
    ["a stored row whose hash is not the chain's", { stored: { campaignId: "7", draftId, metadataJson, metadataHash: sha("other") } }],
    ["a chain title that is not the metadata's", { campaign: { title: "Another title" } }],
    ["another cause's row", { stored: { campaignId: "8", draftId, metadataJson, metadataHash: HASH } }],
    ["a metadata link to another namespace", { campaign: { metadataUri: `https://salapi.app/api/public/cause-campaign-v3/metadata/${draftId}` } }],
    ["no published row", { stored: null }],
  ];
  for (const [label, options] of cases) {
    const s = server(options);
    assert.equal(await s.translateCause(contract, "7", NOW), "skipped", label);
    assert.equal(s.requests.length + s.writes.length, 0, label);
  }
});

test("a refusal, a cut-off or invalid answer, or an error leaves the cause as written and is retried later, three times at most", async () => {
  const refusal: Answer = { stop_reason: "refusal", content: [] };
  const cut: Answer = { stop_reason: "max_tokens", content: [{ type: "text", text: "{\"source_language\":" }] };
  const linked = answerFor("en", { id: languageText("id", " See https://scam.test") });
  const missing = answerFor("en", { vi: { title: "", story: "x" } });
  for (const [label, answer] of [["refusal", refusal], ["cut off", cut], ["added link", linked], ["empty language", missing],
    ["api error", new Error("overloaded")]] as const) {
    const s = server({ answers: [answer] });
    assert.equal(await s.translateCause(contract, "7", NOW), "failed", label);
    assert.deepEqual(plain({ ...s.writes[0], updated_at: undefined }), { contract_id: contract, campaign_id: "7", metadata_hash: HASH,
      status: "failed", source_language: null, texts: null, model: "claude-haiku-5-5", attempts: 1 }, label);
  }

  const failedRow = (attempts: number, msAgo: number): Row => ({ contract_id: contract, campaign_id: "7", metadata_hash: HASH,
    status: "failed", attempts, updated_at: at(msAgo) });
  const recent = server({ rows: [failedRow(1, HOUR)] });
  assert.equal(await recent.translateCause(contract, "7", NOW), "skipped", "inside the 6-hour wait");
  const later = server({ rows: [failedRow(1, 7 * HOUR)] });
  assert.equal(await later.translateCause(contract, "7", NOW), "translated");
  assert.equal(later.writes[0].attempts, 2);
  const spent = server({ rows: [failedRow(3, 30 * HOUR)] });
  assert.equal(await spent.translateCause(contract, "7", NOW), "skipped", "three attempts at the same text");
  assert.equal(spent.requests.length, 0);

  const edited = server({ rows: [{ ...failedRow(3, HOUR), metadata_hash: sha("old"), status: "ready" }] });
  assert.equal(await edited.translateCause(contract, "7", NOW), "translated", "an edited cause is translated again");
  assert.equal(edited.writes[0].attempts, 1);
});

test("stored translations are shown only for each cause's current text, and a failed read only means causes read as written", async () => {
  const texts = { id: { title: "Lampu", summary: "Dua belas lampu.", story: "Dua belas lampu. Total $1,450." } };
  const rows: Row[] = [
    { contract_id: contract, campaign_id: "7", metadata_hash: HASH, status: "ready", source_language: "en", texts },
    { contract_id: contract, campaign_id: "8", metadata_hash: sha("old"), status: "ready", source_language: "en", texts },
  ];
  const s = server({ rows });
  const cards = await s.readCauseTranslations(contract, [{ id: "7", metadataHash: HASH }, { id: "8", metadataHash: sha("new") },
    { id: "bad", metadataHash: HASH }]);
  assert.deepEqual(plain([...cards]), [["7", { source: "en", texts: { id: { title: "Lampu", summary: "Dua belas lampu." } } }]],
    "an edited cause's old translation is dropped; cards carry no story");
  assert.deepEqual(plain(s.reads[0]), { filters: [["eq", "contract_id", contract], ["eq", "status", "ready"], ["in", "campaign_id", ["7", "8"]]], limit: 2 },
    "one batched read per page");
  const page = await s.readCauseTranslations(contract, [{ id: "7", metadataHash: HASH }], { withStory: true });
  assert.deepEqual(plain(page.get("7")), { source: "en", texts });
  assert.equal((await server({ rows, failTable: true }).readCauseTranslations(contract, [{ id: "7", metadataHash: HASH }])).size, 0);
  assert.equal((await server({ rows, pinned: [] }).readCauseTranslations(contract, [{ id: "7", metadataHash: HASH }])).size, 0);
  assert.equal((await s.readCauseTranslations(contract, [])).size, 0);
});

test("stored translations are not even queried while the switch is off; the switch alone (no key) is enough to read them", async () => {
  const texts = { id: { title: "Lampu", summary: "Dua belas lampu.", story: "Dua belas lampu. Total $1,450." } };
  const rows: Row[] = [{ contract_id: contract, campaign_id: "7", metadata_hash: HASH, status: "ready", source_language: "en", texts }];
  const offEnvs: Record<string, string>[] = [{}, { ANTHROPIC_API_KEY: "k" }, { CAUSE_TRANSLATIONS: "off", ANTHROPIC_API_KEY: "k" },
    { CAUSE_TRANSLATIONS: "1" }, { CAUSE_TRANSLATIONS: "ON" }];
  for (const env of offEnvs) {
    const off = server({ env, rows });
    assert.equal((await off.readCauseTranslations(contract, [{ id: "7", metadataHash: HASH }], { withStory: true })).size, 0, JSON.stringify(env));
    assert.equal(off.reads.length, 0, `no query while off: ${JSON.stringify(env)}`);
  }
  const keyless = server({ env: { CAUSE_TRANSLATIONS: "on" }, rows });
  assert.equal(keyless.causeTranslationsEnabled(), false, "nothing is translated without a key");
  assert.deepEqual(plain([...await keyless.readCauseTranslations(contract, [{ id: "7", metadataHash: HASH }], { withStory: true })]),
    [["7", { source: "en", texts }]]);
  assert.equal(keyless.reads.length, 1);
});

test("a launch schedules its translation after the response; the catalog fills two untranslated causes at most, with a cooldown", async () => {
  const s = server();
  assert.equal(s.scheduleCauseTranslation(contract, "7"), true);
  assert.equal(s.scheduleCauseTranslation(contract, "07"), false);
  assert.equal(s.scheduleCauseTranslation(`C${"Z".repeat(55)}`, "7"), false);
  assert.equal(s.requests.length, 0, "nothing runs before the response is sent");
  await s.runScheduled();
  assert.equal(s.requests.length, 1);

  const f = server();
  const causes = [{ id: "1", translations: { source: "en", texts: {} } }, { id: "2" }, { id: "3" }, { id: "4" }];
  assert.equal(f.fillCauseTranslations(contract, causes, NOW), 2);
  assert.equal(f.fillCauseTranslations(contract, causes, NOW + 1_000), 1, "the two just scheduled wait out the cooldown");
  assert.equal(f.fillCauseTranslations(contract, causes, NOW + 2_000), 0);
  assert.equal(f.fillCauseTranslations(contract, causes, NOW + 11 * 60 * 1000), 2, "after ten minutes they may be tried again");
  assert.equal(f.scheduled.length, 3);
});

test("the backfill picks only causes that still need it and says when more are waiting", async () => {
  const s = server();
  assert.deepEqual(plain(await s.backfillCauseTranslations(4, NOW)), { ok: true, translated: 1, failed: 0, skipped: 0, remaining: false });
  assert.deepEqual(plain(await s.backfillCauseTranslations(4, NOW)), { ok: true, translated: 0, failed: 0, skipped: 0, remaining: false },
    "a translated cause is not picked again");
  const waiting = server();
  assert.deepEqual(plain(await waiting.backfillCauseTranslations(0, NOW)), { ok: true, translated: 0, failed: 0, skipped: 0, remaining: true });
});

test("the table keeps clients out and the backfill route is guarded by the cron secret", () => {
  const sql = read("../supabase/migrations/20261207120000_cause_text_translations.sql");
  assert.match(sql, /alter table public\.cause_text_translations enable row level security;/);
  assert.match(sql, /revoke all on public\.cause_text_translations from public, anon, authenticated, service_role;/);
  assert.match(sql, /grant select, insert, update on public\.cause_text_translations to service_role;/);
  assert.match(sql, /as restrictive\s+for all to anon, authenticated using \(false\) with check \(false\)/);
  const statements = sql.replace(/--.*$/gm, "");
  assert.doesNotMatch(statements, /\b(delete from|drop table|alter table public\.(?!cause_text_translations))/i, "additive only");
  const route = read("../app/api/cron/cause-translations/route.ts");
  assert.match(route, /process\.env\.CRON_SECRET/);
  assert.match(route, /timingSafeEqual/);
});

test("a launch is translated only once it is recorded, only for Cause v2-WASM, and the catalog route only fills after a verified page", () => {
  const actions = read("../app/cause-v1-actions.ts");
  const complete = actions.slice(actions.indexOf("async function completePublishedCause"), actions.indexOf("function causeSnapshot"));
  assert.match(complete, /const published = await markCauseV1Published\([^)]*\);\n[\s\S]*if \(published\.ok && deployment\) scheduleCauseTranslation\(contractId, campaignId\);\n\s*return published;/);
  assert.equal(actions.match(/scheduleCauseTranslation\(/g)?.length, 1, "confirm and reconcile both go through completePublishedCause");
  const routes = read("../lib/server/causePublicRoutes.ts");
  assert.match(routes, /if \(result\.ok\) fillCauseTranslations\(result\.page\.contractId, result\.page\.causes\);/);
});

test("every screen picks the authored seed text first, then the organizer's machine translation, then the text as written", () => {
  const id = { title: "Lampu tenaga surya untuk gang kami", summary: "Dua belas lampu akan menerangi gang.", story: "Dua belas lampu akan menerangi gang.\n\nTotal $1,450." };
  const translations = { source: "en", texts: { id } };
  const row = { title: "Solar lamps for our lane", summary: "Twelve lamps will light the lane.", location: "Lombok", translations };
  assert.deepEqual(plain(seed.localizeSeedCause({ routeId: "v2-99" }, row, "id")),
    { ...plain(row), title: id.title, summary: id.summary }, "a card: title and summary; the place stays as written");
  assert.equal(seed.localizeSeedCause({ routeId: "v2-99" }, row, "en"), row, "the cause's own language");
  assert.equal(seed.localizeSeedCause({ routeId: "v2-99" }, row, "vi"), row, "a language that was not translated");
  assert.equal(seed.localizeSeedCause({ routeId: "v2-99" }, { ...row, translations: { source: "en", texts: { id: { title: "<x>\u202e" } } } }, "id").title,
    row.title, "an invalid translation is never shown");

  const seeded = { title: "Solar lamps for a dark village lane in Central Lombok", summary: "s", location: "l", translations };
  assert.equal(seed.localizeSeedCause({ routeId: "v3-1" }, seeded, "id").title, "Lampu tenaga surya untuk gang gelap di desa kami, Lombok Tengah",
    "a seeded cause keeps its authored translation");

  const campaign = { title: row.title, summary: row.summary, stages: [{ title: "Stage 1" }] };
  const display = { place: "Lombok", story: "Twelve lamps will light the lane.", translations };
  const page = seed.localizeSeedCampaign("v2-99", campaign, display, "id");
  assert.deepEqual(plain(page.campaign), { title: id.title, summary: id.summary, stages: [{ title: "Stage 1" }] });
  assert.deepEqual(plain(page.display), { ...plain(display), story: id.story }, "the page: story too; place and stages as written");
  const english = seed.localizeSeedCampaign("v2-99", campaign, display, "en");
  assert.equal(english.campaign, campaign);
  assert.equal(english.display, display);
});

test("Home keeps a catalog row's translations only after checking them, and never their stories", async () => {
  const good = { title: "Lampu", summary: "Dua belas lampu.", story: "Dua belas lampu. Total $1,450." };
  const cause = (id: string, translations?: unknown) => ({ id, title: "Solar lamps", category: "Community", coverSrc: null, createdAt: "1",
    fundingDeadline: "999999", goal: "100", netTotal: "0", recentDonorCount: 0, ...(translations === undefined ? {} : { translations }) });
  const read = await readHomeCausePages(async () => ({ ok: true, page: { contractId: contract, now: "10", nextBefore: null,
    causes: [cause("1", { source: "en", texts: { id: good } }), cause("2", { source: "en", texts: { id: { title: "" } } }), cause("3")] } }));
  const byId = new Map(read.causes.map(row => [row.id, row]));
  assert.deepEqual(plain(byId.get("1")?.translations), { source: "en", texts: { id: { title: good.title, summary: good.summary } } });
  assert.equal(byId.get("2")?.translations, undefined, "an invalid translation is dropped");
  assert.equal(byId.get("3")?.translations, undefined);
});

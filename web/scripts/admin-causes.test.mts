// The panel's page about causes: what lib/server/adminCauses.ts reads, and what lib/admin-causes-view.ts says and sends.
import test from "node:test";
import assert from "node:assert/strict";
import { StrKey } from "@stellar/stellar-sdk";
import type { FeeRow } from "../lib/admin-money.ts";
import { appRequire } from "./app-require.ts";
import { createMemorySupabase } from "./seed/memory-supabase.ts";

type Load = ReturnType<typeof appRequire>;
const USD = 10_000_000n, HOUR = 3_600_000, REAL = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 1)), TESTER = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 2)), CAUSE_WALLET = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 3)), PASSKEY = StrKey.encodeContract(Buffer.alloc(32, 4)), SPONSOR = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 5)), TEAM = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 6));
const ADMIN = "11111111-1111-4111-8111-111111111111", OWNER = "22222222-2222-4222-8222-222222222222", ORIGIN = "https://project.supabase.co";
const at = (hoursAgo: number) => new Date(Date.now() - hoursAgo * HOUR).toISOString(), seconds = (hoursAgo: number) => BigInt(Math.floor((Date.now() - hoursAgo * HOUR) / 1000));
const viewer = { viewerId: ADMIN, viewerEmail: null, appUrl: "https://salapi.app" };

/** The real loader and page over a chain, a database and accounts kept here. `down`: what does not answer ("v3", "accounts", a table). */
function world() {
  process.env.NEXT_PUBLIC_SUPABASE_URL = ORIGIN;
  process.env.SUPABASE_SERVICE_ROLE_KEY ??= "fixture"; process.env.SALAPI_ADMIN_USER_IDS = ADMIN;
  const db = createMemorySupabase(), down = new Set<string>(), logged: string[] = [], reads: string[] = [], chain: Record<string, Record<string, unknown>[]> = {};
  const people: Record<string, { username: string; segment: string }> = { [REAL]: { username: "dewi", segment: "real" }, [TESTER]: { username: "qa.one", segment: "qa" }, [PASSKEY]: { username: "passkey", segment: "real" }, [TEAM]: { username: "timsatu", segment: "team" } };
  /** The ledger's donations: network fees Salapi paid, and what each gift was worth. */
  const ledger: FeeRow[] = [];
  const gift = (key: string, campaignId: number, units: bigint | null, payerWallet = REAL) => { const eventId = String(ledger.length + 1); ledger.push({ account: SPONSOR, eventId, leg: 0, kind: "network_fee", action: "donate", units: -100n, amountUnits: units, tipUnits: null, payerWallet, toWallet: null, contractId: pins[key].contractId, campaignId: String(campaignId), hash: `h${eventId}`, at: at(100 - ledger.length) }); };
  const load: Load = appRequire({ stubs: {
    "@/lib/server/feeLedger": { loadFeeLedger: async (asked: { stored?: boolean }) => { assert.equal(asked.stored, true, "this page does not wait for Horizon"); if (down.has("ledger")) throw new Error("no ledger"); return { rows: ledger, accounts: [{ address: SPONSOR, held: 1n, gap: 0n }], caughtUp: true, readAt: at(0) }; } },
    "next/cache": { revalidateTag() {} },
    "@/lib/server/stellar": { sc: { u64: (value: bigint) => value, u32: (value: number) => value }, readContract: async (contractId: string, method: string, [before, limit]: [bigint, number]) => {
      const key = keyOf(contractId); reads.push(`${key} ${method} ${before}`);
      if (down.has(key) || down.has("chain")) throw new Error("RPC down");
      return (chain[key] ?? []).filter(row => before === 0n || (row.id as bigint) < before).slice(0, limit);
    } },
    "@/lib/server/accountSegments": { readAccounts: async () => { if (down.has("accounts")) throw new Error("no accounts"); return { users: [{ id: ADMIN, wallet: { username: "ariq" } }],
      person: (wallet: string) => ({ wallet, userId: wallet === TEAM ? ADMIN : people[wallet] ? OWNER : null, username: people[wallet]?.username ?? null, segment: people[wallet]?.segment ?? "unknown" }) }; } },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from: (table: string) => { reads.push(table); if (down.has(table)) throw new Error(`${table} down`); return db.from(table); } }) },
  }, globals: { console: { ...console, error: (...words: unknown[]) => { logged.push(words.join(" ")); } } } });
  const { pinnedCauseDeployments } = load<typeof import("../lib/server/causeDeployments.ts")>("@/lib/server/causeDeployments"), pins = Object.fromEntries(pinnedCauseDeployments().map(pin => [pin.key, pin]));
  const keyOf = (contractId: string) => Object.keys(pins).find(key => pins[key].contractId === contractId)!;
  const add = (key: string, row: Record<string, unknown>) => { (chain[key] ??= []).push(row); chain[key].sort((a, b) => Number((b.id as bigint) - (a.id as bigint))); };
  /** A cause of the contracts before v5, as they answer it. */
  const old = (key: string, id: bigint, change: Record<string, unknown> = {}, config: Record<string, unknown> = {}) => add(key, { id, title: `Old ${id}`, category: "Medical", state: ["Funding"], paused: false, unlisted: false, goal: 100n * USD, net_total: 40n * USD, total: (change.net_total as bigint | undefined) ?? 40n * USD, escrow: 10n * USD, donor_count: 4, created_at: seconds(500),
    stages: [{ funded: 28n * USD, gross_funded: 30n * USD, released: true }, { funded: 9n * USD, gross_funded: 10n * USD, released: false }], config: { creator: TESTER, token: pins[key].tokenSac, organizer_fee_bps: 300, funding_deadline: seconds(-500), ...config }, ...change });
  const v5 = (id: bigint, change: Record<string, unknown> = {}, config: Record<string, unknown> = {}) => add("v5", { id, config: { creator: REAL, cause_wallet: CAUSE_WALLET, token: pins.v5.tokenSac, organizer_fee_bps: 300, goal: 100n * USD, deadline: seconds(-240), ...config },
    title: `Books ${id}`, category: "Education", summary: "New school books for sixty children in Barangay Malaya.", metadata_uri: "https://x.test/m", metadata_hash: new Uint8Array(32).fill(9), photo_count: 1, created_at: seconds(48), kyc_waived: true, state: ["Open"], donated: 50n * USD, donor_count: 2,
    tips: 0n, withdrawn: 0n, withdrawal_count: 0, forfeited: 0n, income_held: 0n, fee_held: 0n, fee_base: 0n, income_claimable: 0n, income_claimed: 0n, proof_count: 0, last_proof_at: null, refunded: 0n, swept_at: null, frozen_at: null, unlisted: false, ...change });
  const step = (key: string, campaign_id: number, action: string, reason = "", hoursAgo = 1) => { const rows = db.memory.rows("cause_controls"); rows.push({ id: rows.length + 1, contract_id: pins[key].contractId, campaign_id, action, reason, actor_id: ADMIN, created_at: at(hoursAgo) }); };
  const report = (id: string, cause_id: string, hoursAgo: number, status = "received") => db.memory.rows("cause_reports").push({ id, cause_id, status, created_at: at(hoursAgo) });
  const { loadAdminCauses, heldNearRefunds } = load<typeof import("../lib/server/adminCauses.ts")>("@/lib/server/adminCauses"), view = load<typeof import("../lib/admin-causes-view.ts")>("@/lib/admin-causes-view");
  const page = async (query = "") => { const { status, body } = view.renderCausesPage(viewer, await loadAdminCauses(), new URLSearchParams(`section=causes&${query}`)); return { status, text: body.value }; };
  const { parseCauseControl: parse, addCauseControl: write } = load<typeof import("../lib/server/causeControls.ts")>("@/lib/server/causeControls");
  return { db, down, logged, reads, pins, chain, old, v5, step, report, gift, loadAdminCauses, heldNearRefunds, view, page, parse, write };
}
/** The rows of the list, by address, and a tile's figure. */
const rows = (text: string) => new Map([.../<ul class="cz"[\s\S]*?<\/ul>/.exec(text)?.[0].matchAll(/<li id="c-[\s\S]*?\n {2}<\/li>/g) ?? []].map(([row]) => [/\/cause\/(v\d-\d+)"/.exec(row)![1], row]));
const tile = (text: string, key: string) => new RegExp(`data-n="cause-${key}">([^<]*)<`).exec(text)?.[1];

test("every cause of every contract is in the list: page after page, hidden, paused, ended, frozen, and one made with a contract wallet", async () => {
  const w = world();
  for (let id = 1n; id <= 45n; id++) w.old("v2", id, { unlisted: true });
  w.old("v3", 1n, { state: ["Released"] }); w.old("v3", 2n, { state: ["Refundable"] }); w.old("v3", 3n, { paused: true }); w.old("v3", 4n, {}, { creator: PASSKEY });
  // Text the contract never checked, and a proof link the app's strict reader refuses: a list to moderate from still shows it.
  w.old("v3", 5n, { title: new TextEncoder().encode("Bytes"), stages: [{ funded: 1n, gross_funded: 1n, released: false, proof_uri: "not a link" }] });
  w.v5(1n, { state: ["Paused"] }); w.v5(2n, { state: ["Ended"], donated: 10n * USD, withdrawn: 10n * USD }); w.v5(3n, { state: ["Frozen"], frozen_at: seconds(1) }); w.v5(4n, { state: ["Refunding"] }); w.v5(5n);
  const { causes, partial, problems } = await w.loadAdminCauses(), by = new Map(causes!.map(cause => [cause.routeId, cause]));
  assert.deepEqual([causes!.length, partial, problems], [55, false, []]);
  assert.deepEqual(["v3-1", "v3-2", "v3-3", "v3-4", "v2-7", "v5-1", "v5-2", "v5-3", "v5-4", "v5-5"].map(id => by.get(id)!.state), ["paid", "refunding", "paused", "funding", "funding", "paused", "paid", "frozen", "refunding", "funding"]);
  assert.deepEqual([by.get("v3-4")!.organizer, by.get("v3-5")!.title, by.get("v2-1")!.asset], [{ wallet: PASSKEY, username: "passkey", userId: OWNER, segment: "real" }, "Bytes", "XLM"]);
  assert.deepEqual([by.get("v3-3")!.raised, by.get("v3-3")!.withdrawn, by.get("v5-2")!.withdrawn], [40n * USD, 30n * USD, 10n * USD]);
  assert.deepEqual(w.reads.filter(read => read.startsWith("v2 ")), ["v2 campaigns 0", "v2 campaigns 26", "v2 campaigns 6"]);
});

test("what cannot be read is said, and never looks like none", async () => {
  const w = world();
  w.v5(1n); w.old("v3", 1n); w.old("v3", 2n, { goal: "a lot" });
  const short = await w.loadAdminCauses();
  assert.deepEqual([short.partial, short.causes!.length, short.problems], [true, 2, ["1 cause di kontrak v3 tidak bisa dibaca dan tidak ada di daftar ini."]]);

  const x = world(); x.v5(1n); x.old("v3", 1n); x.step("v5", 1, "hold", "Under check");
  for (const part of ["v3", "accounts", "cause_reports", "cause_controls", "cause_campaign_v2_drafts"]) x.down.add(part);
  const { status, text } = await x.page("status=semua");
  assert.equal(status, 200);
  for (const line of ["Cause di kontrak v3 belum terbaca", "Akun belum terbaca", "Foto cause belum terbaca", "Laporan belum terbaca. Itu bukan berarti tidak ada laporan.", "Status ditahan dan disembunyikan belum terbaca"]) assert.ok(text.includes(line), line);
  assert.deepEqual(["aktif", "tahan", "uang", "lapor"].map(key => tile(text, key)), ["?", "?", "?", "?"]);
  assert.doesNotMatch(text, /Tidak ada yang (ditahan|menunggu)|Riwayat tindakan|class="bars|method="post"/, "nothing is called none, and nothing can be changed blind");
  assert.match(text, /status=ditahan">Ditahan <span>\?<\/span>/); assert.match((await x.page("status=ditahan")).text, /belum terbaca, jadi daftar ini belum bisa disaring begitu/);
  assert.match(text, /Status cause ini belum terbaca, jadi belum bisa diubah/);
  const y = world(); y.down.add("chain");
  assert.equal((await y.page()).status, 503);
});

test("the contracts are asked at most once a minute; reports and what an admin did are read every time", async () => {
  const w = world(); w.v5(1n);
  await w.loadAdminCauses(); w.step("v5", 1, "hold", "Under check"); w.report("r1", "v5-1", 1);
  const again = (await w.loadAdminCauses()).causes![0];
  assert.deepEqual([w.reads.filter(read => read === "v5 campaigns 0").length, again.control!.held!.reason, again.reports], [1, "Under check", ["r1"]]);
  // A failure is not kept.
  const x = world(); x.v5(1n); x.down.add("v5"); assert.equal((await x.loadAdminCauses()).causes!.length, 0); x.down.clear(); assert.equal((await x.loadAdminCauses()).causes!.length, 1);
});

test("a report counts for the cause it is about: a bare number is Cause v1, and one from before a v5 launch is about an earlier cause", async () => {
  const w = world(); w.v5(3n); w.old("v1", 3n); w.old("v3", 3n);
  w.report("late", "v5-3", 1); w.report("early", "v5-3", 60); w.report("bare", "3", 1, "under_review"); w.report("ngo", "vault", 1); w.report("closed", "v3-3", 1, "resolved");
  const data = await w.loadAdminCauses(), of = (id: string) => data.causes!.find(cause => cause.routeId === id)!.reports;
  assert.deepEqual([of("v5-3"), of("v1-3"), of("v3-3"), data.reports], [["late"], ["bare"], [], { open: 4, review: 1 }]);
  const list = rows((await w.page("status=semua")).text);
  assert.match(list.get("v5-3")!, /href="\/\?section=cause-reports&amp;report=late">1 laporan terbuka/);
  assert.doesNotMatch(list.get("v3-3")!, /laporan terbuka →/);
});

test("the money is what people and the team gave, also to a cause of a test account; every cause donors see counts, and the list says whose", async () => {
  const w = world();
  w.v5(1n, { donated: 12_345_6789012n }); w.v5(2n, { category: "Medical" }); w.old("v3", 1n, { total: 1_020n * USD, net_total: 999n * USD }); w.old("v2", 1n, { net_total: 7n * USD }, { creator: TEAM });
  w.gift("v3", 1, 2_000_0000001n); w.gift("v3", 1, 5n * USD, PASSKEY); w.gift("v5", 1, 3n * USD); w.gift("v5", 2, 1n); w.gift("v3", 1, 900n * USD, TESTER); w.gift("v3", 1, null); w.gift("v3", 99, 4n * USD); w.gift("v5", 1, 40n * USD, TEAM);
  const { text } = await w.page();
  assert.deepEqual([tile(text, "aktif"), tile(text, "uang")], ["4", "2.048,00"]);
  assert.match(text, /title="2\.048,0000002 USDC"/); assert.match(text, /5 donasi dari 2 orang/, "two wallets of one account are one person"); assert.match(text, /3 milik orang asli dan tim, 1 akun tes/);
  assert.match(text, /data-tip="Pendidikan: 43 USDC"/); assert.match(text, /data-tip="Kesehatan: 2\.005,0000002 USDC"/);
  assert.match(text, /dari orang asli dan akun tim, termasuk admin[^<]*\(sejak \d+ \w+ \d{4}\)/);
  const active = (await w.page("grafik=aktif")).text; assert.match(active, /data-tip="Kesehatan: 3 cause aktif"/); assert.match(active, /data-tip="Pendidikan: 1 cause aktif"/);
  const list = rows(text); assert.deepEqual([...list.keys()].sort(), ["v2-1", "v3-1", "v5-1", "v5-2"]);
  assert.match(list.get("v5-1")!, /<b>12\.345,6789012<\/b> dari 100 USDC<\/p>[\s\S]*?<\/span>12\.345%<\/p>/); assert.match(list.get("v3-1")!, /<b>1\.020<\/b> dari 100 USDC<\/p>/, "every donation in full, as on every screen"); assert.match(list.get("v3-1")!, /@qa\.one<\/a> \(akun tes\)/);
  // Without the ledger, or without knowing who counts, no amount is said; the causes still count.
  for (const [what, note] of [["ledger", /3 milik orang asli dan tim, 1 akun tes/], ["accounts", /Pemiliknya belum terbaca/]] as const) { w.down.add(what); const { text: page } = await w.page(); w.down.clear();
    assert.deepEqual([tile(page, "aktif"), tile(page, "uang")], ["4", "?"], what); assert.match(page, note); assert.match(page, /Donasi belum terbaca|Akun belum terbaca/); assert.match(page, /data-tip="Kesehatan: 3 cause aktif"/); assert.doesNotMatch(page, /data-tip="[^"]*USDC"/); }
});

test("the filters: a category by its button or bar, a status, a search and an order, and a count is what the click shows", async () => {
  const w = world();
  w.v5(1n); w.v5(12n, { category: "Medical", title: "Klinik", donated: 90n * USD }); w.v5(2n, { state: ["Paused"] }); w.old("v3", 1n, { unlisted: true }); w.step("v5", 12, "hold", "Foto orang lain"); w.report("r", "v3-1", 1);
  const ids = async (query: string) => [...rows((await w.page(query)).text).keys()];
  assert.deepEqual([await ids(""), await ids("status=ditahan"), await ids("status=dijeda"), await ids("status=tersembunyi"), await ids("status=selesai"), await ids("status=apa")], [["v5-1"], ["v5-12"], ["v5-2"], ["v3-1"], [], ["v5-1"]]);
  assert.deepEqual([await ids("status=semua&kategori=Medical"), await ids("status=semua&q=%40QA.one"), await ids("status=semua&q=v5-1"), await ids("status=semua&q=klin"), await ids(`status=semua&q=${TESTER.slice(0, 9)}`)], [["v5-12", "v3-1"], ["v3-1"], ["v5-1"], ["v5-12"], ["v3-1"]]);
  assert.equal((await ids("status=semua&urut=terkumpul"))[0], "v5-12"); assert.equal((await ids("status=semua&urut=laporan"))[0], "v3-1");
  const { text } = await w.page("status=semua&kategori=Medical&q=klin&urut=laporan");
  // The numbers between 2 and 12 are causes that could not be read, so each count is "at least".
  assert.match(text, /aria-current="true">Kesehatan <span>1\+<\/span>/); assert.match(text, /href="\/\?section=causes&amp;status=ditahan&amp;kategori=Medical&amp;q=klin&amp;urut=laporan">Ditahan <span>1\+</);
  for (const field of [`name="status" value="semua"`, `name="kategori" value="Medical"`, `name="urut" value="laporan"`]) assert.match(text, new RegExp(`<form class="find"[^]*?${field}`), "a search keeps the other filters");
});

test("a form sends exactly what the server reads, and its answer comes back at that cause with the same filters", async () => {
  const w = world(); w.v5(1n); w.v5(2n); w.step("v5", 2, "hold", "Foto <b>orang</b> lain"); w.step("v5", 2, "hide");
  const { text } = await w.page("status=semua&kategori=Education&q=books&tampil=80"), list = rows(text), contractId = w.pins.v5.contractId!;
  const forms = (row: string) => [...row.matchAll(/<form method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].map(([, action, body]) => ({ action: action.replaceAll("&amp;", "&"),
    fields: new URLSearchParams([...body.matchAll(/<input[^>]* name="([a-z]+)"(?: value="([^"]*)")?/g)].map(([, name, value = ""]) => [name, value])) }));
  const sent = [...forms(list.get("v5-1")!), ...forms(list.get("v5-2")!)];
  assert.deepEqual(sent.map(({ fields }) => w.parse(fields)), [["1", "hold"], ["1", "hide"], ["2", "release"], ["2", "show"]].map(([campaignId, action], i) => ({ contractId, campaignId, action, reason: "", step: [0, 0, 1, 2][i] })), "with the step each form was drawn for");
  for (const { action } of sent) assert.equal(action, "/?section=causes&status=semua&kategori=Education&q=books&tampil=80");
  assert.match(list.get("v5-1")!, /name="reason" required minlength="5" maxlength="300"/);
  assert.match(list.get("v5-2")!, /class="held"/); assert.match(list.get("v5-2")!, /<b>Ditahan oleh @ariq<\/b>, \d+ \w+ 20\d\d, \d\d\.\d\d WIB: Foto &lt;b&gt;orang&lt;\/b&gt; lain/);

  // Held now, so it no longer fits "Aktif": it stays in view all the same, at the anchor the address names.
  const back = w.view.causesHref(new URLSearchParams("section=causes&kategori=Education&evil=1"), { contractId, campaignId: "2" }, "updated");
  assert.equal(back, `/?section=causes&kategori=Education&cause=${contractId}%3A2&notice=updated#c-${contractId}-2`);
  const after = (await w.page(back.slice(back.indexOf("&") + 1, back.indexOf("#")))).text, row = rows(after).get("v5-2")!;
  assert.ok(row.startsWith(`<li id="c-${contractId}-2"`)); assert.match(row, /role="status">Tersimpan\. Cause ini tidak muncul lagi di daftar\./); assert.equal(after.split("Tersimpan.").length, 2);
  for (const [notice, words] of [["same", "Tidak ada yang diubah"], ["reason", "Belum ditahan. Tulis alasannya"], ["unavailable", "Belum tersimpan"]]) assert.ok(rows((await w.page(`cause=${contractId}:1&notice=${notice}`)).text).get("v5-1")!.includes(words), words);
  assert.match(rows((await w.page(`cause=${contractId}:1&notice=reason`)).text).get("v5-1")!, /<details class="act" id="k-v5-1" open data-as="1">/, "the form that was refused is open again");
  // The log, newest first.
  assert.deepEqual([...after.matchAll(/<b>@ariq<\/b> (\w+) <b>([^<]+)</g)].map(([, did, title]) => `${did} ${title}`), ["menyembunyikan Books 2", "menahan Books 2"]);
});

test("a hold says when the contract lets donors take the money back, in the form, on the held cause, on the tile and to the digest", async () => {
  const w = world(), DAY = 24, day = (hoursAhead: number) => new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short", year: "numeric" }).format(Date.now() + hoursAhead * HOUR).replace(/\.$/, "");
  const approved = (daysAgo: number) => ({ state: ["Approved"], current_stage: 1, stages: [{ funded: 1n, gross_funded: 1n, released: true, approved_at: seconds(90 * DAY) }, { funded: 9n * USD, released: false, approved_at: seconds(daysAgo * DAY) }] });
  w.old("v3", 1n, approved(25)); w.old("v3", 2n, approved(2)); w.old("v3", 3n, { ...approved(25), state: ["TestnetWaived"] }); w.old("v3", 4n);
  w.v5(1n, { pool: 50n * USD }); w.v5(2n, { donated: 10n * USD, withdrawn: 10n * USD }); w.v5(3n, { state: ["Refunding"], pool: 5n * USD });
  const at = Object.fromEntries((await w.loadAdminCauses()).causes!.map(cause => [cause.routeId, cause.refundsAt]));
  // 30 days after the third rating; 60 days after a Cause v5 ends. Nothing waits for the organizer in the others, or no clock runs.
  const inDays = (iso: string | null) => iso && Math.round((Date.parse(iso) - Date.now()) / (DAY * HOUR));
  assert.deepEqual(["v3-1", "v3-2", "v3-3", "v3-4", "v5-1", "v5-2", "v5-3"].map(id => inDays(at[id])), [5, 28, null, null, 70, null, null]);
  const form = async (id: string) => /name="action" value="hold"|<p>(Selama ditahan[^<]*)<\/p>/.exec(rows((await w.page("status=semua")).text).get(id)!)![1];
  assert.match(await form("v3-1"), new RegExp(`tenggat di kontraknya tetap berjalan: mulai ${day(5 * DAY)} donatur bisa mengambil uangnya sebagai refund`)); assert.match(await form("v3-1"), /kecuali cek identitas penerimanya sudah tercatat/);
  assert.match(await form("v5-1"), new RegExp(`mulai ${day(70 * DAY)}`)); assert.doesNotMatch(await form("v5-1"), /cek identitas/);
  assert.doesNotMatch((await w.page("status=semua")).text, /kapan saja/);
  for (const id of [1, 2, 4]) w.step("v3", id, "hold", "Foto orang lain"); w.step("v5", 1, "hold", "Foto orang lain");
  const { text } = await w.page("status=ditahan");
  assert.match(rows(text).get("v3-1")!, new RegExp(`class="why">[^]*Tenggat di kontrak tetap berjalan: mulai ${day(5 * DAY)} `)); assert.doesNotMatch(rows(text).get("v3-4")!, /class="why">[^]*Tenggat[^]*<\/p>\s*<details/);
  assert.match(text, new RegExp(`Paling dekat jadi refund: ${day(5 * DAY)}`));
  const soon = () => w.heldNearRefunds(new Date());
  assert.deepEqual(await soon(), [{ causeId: "v3-1", days: 5 - 1 }], "within a week, in whole days left");
  const x = world(); x.step("v4", 7, "hold", "Under check"); x.down.add("v4");
  assert.deepEqual(await x.heldNearRefunds(new Date()), [{ causeId: "v4-7", days: null }]);
  x.down.add("cause_controls"); await assert.rejects(x.heldNearRefunds(new Date()));
});

test("a cause before v5 runs the clock of its state, as effective_state in contracts/cause-campaign-v2 and -v3 does, and none once that has passed", async () => {
  const w = world(), DAY = 24, inDays = (iso: string | null) => iso && Math.round((Date.parse(iso) - Date.now()) / (DAY * HOUR));
  const stages = (current: Record<string, unknown>) => ({ current_stage: 1, stages: [{ funded: 1n, gross_funded: 1n, released: true, due_date: seconds(60 * DAY), approved_at: seconds(20 * DAY) }, { funded: 9n * USD, released: false, due_date: seconds(3 * DAY), approved_at: null, ...current }] });
  const cases: [Record<string, unknown>, Record<string, unknown>, number | null, RegExp | null][] = [
    // Three ratings: 30 days for the identity check. Still Approved after them means the check was in time, for good.
    [{ state: ["Approved"], ...stages({ approved_at: seconds(29 * DAY) }) }, {}, 1, /kecuali cek identitas penerimanya sudah tercatat di kontrak/],
    [{ state: ["Approved"], ...stages({ approved_at: seconds(45 * DAY) }) }, {}, null, null],
    [{ state: ["InReview"], review_deadline: seconds(-3 * DAY), ...stages({}) }, {}, 3, /kecuali tiga donatur sudah menilai buktinya sebelum itu/],
    // No proof: 7 days after the stage opened. That is its due date or the last payout, the later one; the first stage opens when funding ended, a recurring one not before its due date.
    [{ state: ["AwaitingProof"], last_release_at: seconds(5 * DAY), ...stages({}) }, {}, 4, /kecuali buktinya sudah dikirim sebelum itu/],
    [{ state: ["AwaitingProof"], last_release_at: seconds(1 * DAY), ...stages({}) }, {}, 6, /buktinya/],
    [{ state: ["AwaitingProof"], ...stages({}), current_stage: 0, funding_closed_at: seconds(2 * DAY) }, {}, 5, /buktinya/],
    [{ state: ["AwaitingProof"], ...stages({}), current_stage: 0, funding_closed_at: null }, { funding_deadline: seconds(6 * DAY) }, 1, /buktinya/],
    [{ state: ["Scheduled"], stages: [{ funded: 9n * USD, released: false, due_date: seconds(-10 * DAY) }], current_stage: 0, funding_closed_at: seconds(2 * DAY) }, { recurring: true }, 17, /buktinya/],
    // Nobody gave, so nothing goes back; and a waived payout, or one the contract turned already, has no clock.
    [{ state: ["AwaitingProof"], ...stages({}), last_release_at: seconds(1 * DAY), escrow: 0n }, {}, null, null],
    [{ state: ["TestnetWaived"], ...stages({ approved_at: seconds(2 * DAY) }) }, {}, null, null], [{ state: ["Refundable"], review_deadline: seconds(1 * DAY), ...stages({}) }, {}, null, null],
    // A clock nobody can make out does not take the cause off the list.
    [{ state: ["InReview"], ...stages({}) }, {}, null, null],
  ];
  cases.forEach(([change, config], i) => { w.old("v4", BigInt(i + 1), change, config); w.step("v4", i + 1, "hold", "Foto orang lain"); });
  // Cause v1 asks for no identity check on Stellar.
  w.old("v1", 1n, { state: ["Approved"], current_stage: 1 });
  const { causes } = await w.loadAdminCauses(), by = new Map(causes!.map(cause => [cause.routeId, cause])), list = rows((await w.page("status=ditahan")).text);
  assert.deepEqual(cases.map((_, i) => inDays(by.get(`v4-${i + 1}`)!.refundsAt)), cases.map(([, , days]) => days)); assert.equal(by.get("v1-1")!.refundsAt, null);
  cases.forEach(([, , , unless], i) => { const row = list.get(`v4-${i + 1}`)!; if (unless) assert.match(row, unless); else assert.doesNotMatch(row, /kecuali|sebagai refund/, `v4-${i + 1}`); });
  assert.deepEqual((await w.heldNearRefunds(new Date())).map(({ causeId, days }) => `${causeId} ${days}`).sort(), ["v4-1 0", "v4-3 2", "v4-4 3", "v4-5 5", "v4-6 4", "v4-7 0"], "none for the check that was in time, and the reviews and proofs that are due are told");
});

test("a contract that does not answer never makes its held causes disappear: they are counted and named", async () => {
  const w = world(); w.v5(1n); w.old("v3", 4n); w.step("v3", 4, "hold", "Foto <b>orang</b> lain"); w.down.add("v3");
  const { text } = await w.page("status=ditahan"), counts = (page: string) => [...page.matchAll(/>(Aktif|Ditahan|Semua|Semua kategori|Pendidikan) <span>([^<]*)</g)].map(([, name, count]) => `${name} ${count}`);
  assert.equal(tile(text, "tahan"), "1"); assert.doesNotMatch(text, /Tidak ada yang ditahan/);
  assert.deepEqual(counts(text), ["Semua kategori ?", "Pendidikan ?", "Aktif 1+", "Ditahan ?", "Semua 1+"], "the button does not say 0 beside a tile that says 1");
  assert.match(text, /Masih ditahan, walau cause-nya belum terbaca: v3-4 \(Foto &lt;b&gt;orang&lt;\/b&gt; lain\)\./);
  const x = world(); x.v5(1n); x.old("v3", 1n); x.step("v3", 1, "hold", "Foto orang lain");
  assert.deepEqual(counts((await x.page("status=ditahan")).text), ["Semua kategori 1", "Pendidikan 0", "Aktif 1", "Ditahan 1", "Semua 2"]);
  // Nor does the chart: with a contract unread, a category where nothing was found is not known.
  const chart = async (...down: string[]) => { const z = world(); z.v5(1n); z.old("v2", 1n); z.gift("v5", 1, 50n * USD); down.forEach(key => z.down.add(key)); const { text: page } = await z.page(); return [/<h2 id="per-kategori">([^<]*)</.exec(page)![1], ...[...page.matchAll(/data-tip="((?:Pendidikan|Kesehatan): [^"]+)"/g)].map(([, tip]) => tip).sort()]; };
  assert.deepEqual(await chart(), ["Per kategori", "Kesehatan: 0 USDC", "Pendidikan: 50 USDC"]);
  assert.deepEqual(await chart("v3"), ["Per kategori, sedikitnya", "Kesehatan: belum terbaca, bukan nol", "Pendidikan: 50 USDC"]);
});

test("a cause of a contract the app sends no new gift to is not active: it is an archive", async () => {
  const w = world(); w.v5(1n); w.old("v1", 1n, {}, { creator: REAL }); w.old("v1", 2n, { paused: true }, { creator: REAL });
  const { text } = await w.page();
  assert.deepEqual([tile(text, "aktif"), [...rows(text).keys()]], ["1", ["v5-1"]]);
  const done = rows((await w.page("status=selesai")).text);
  assert.deepEqual([...done.keys()].sort(), ["v1-1", "v1-2"]); assert.match(done.get("v1-1")!, /Arsip, donasi ditutup/); assert.doesNotMatch(done.get("v1-1")!, /donasi tetap bisa masuk/);
});

test("a bar opens the causes it counts, and an empty list leads to the same category in every status", async () => {
  const w = world(); w.v5(1n); w.v5(2n, { state: ["Ended"], category: "Medical" }); w.v5(3n, { state: ["Refunding"], category: "Medical" });
  const bar = (text: string, name: string) => new RegExp(`<a href="([^"]+)"[^>]*data-tip="${name}:`).exec(text)![1].replaceAll("&amp;", "&");
  const raised = bar((await w.page()).text, "Kesehatan"), active = bar((await w.page("grafik=aktif")).text, "Pendidikan");
  assert.deepEqual([raised, active], ["/?section=causes&status=semua&kategori=Medical", "/?section=causes&kategori=Education&grafik=aktif"]);
  assert.deepEqual([...rows((await w.page(raised.slice(17))).text).keys()].sort(), ["v5-2", "v5-3"]);
  assert.match((await w.page("kategori=Medical")).text, /<a href="\/\?section=causes&amp;status=semua&amp;kategori=Medical">Lihat 2 cause Kesehatan di semua status<\/a>/);
});

test("a step is written for the hold the admin saw, with the reason counted as the database counts it, and a failure is logged without it", async () => {
  const w = world(), contractId = w.pins.v5.contractId!, rows = () => w.db.memory.rows("cause_controls");
  const ask = async (action: string, step: number, reason = "") => { const answer = await w.write({ contractId, campaignId: "1", action: action as "hold", reason, step, actorId: ADMIN }); rows().forEach((row, i) => { row.id ??= i + 1; }); return answer; };
  const stored = () => rows().map(row => row.action);
  assert.equal(await ask("hold", 0, "🙈🙈🙈"), "reason", "three characters, though six in JavaScript");
  assert.equal(await ask("hold", 0, "Foto orang"), "updated");
  // Someone releases it and holds it again for another reason; the first admin's page still shows the old hold.
  w.step("v5", 1, "release"); w.step("v5", 1, "hold", "Dana dipertanyakan");
  assert.deepEqual([await ask("release", 1), stored()], ["changed", ["hold", "release", "hold"]]);
  assert.deepEqual([await ask("release", 3), await ask("release", 3), await ask("hide", 0), await ask("show", 1)], ["updated", "same", "updated", "changed"]);
  w.down.add("cause_controls");
  assert.equal(await ask("hold", 0, "Rahasia orang ini"), "unavailable");
  assert.match(w.logged.at(-1)!, /^\[admin\] a cause step was not saved: hold /); assert.doesNotMatch(w.logged.join(), /Rahasia/);
  const long = (reason: string) => w.parse(new URLSearchParams({ contract: contractId, campaign: "1", action: "hold", reason, step: "0" }));
  assert.ok(long("🙈".repeat(300))); assert.equal(long("🙈".repeat(301)), null);
  assert.equal(w.parse(new URLSearchParams({ contract: contractId, campaign: "1", action: "hold", reason: "Foto orang" })), null, "a form without the step it was drawn for");
});

test("freezing in the contract is explained and never a button, and what people typed is text", async () => {
  const w = world(); w.v5(1n, { title: `<img src=x onerror="a()">` }); w.v5(2n, { state: ["Frozen"], frozen_at: seconds(1) }); w.old("v3", 1n); w.report("r", "v5-1", 1);
  w.db.memory.rows("cause_campaign_v2_drafts").push({ draft_id: "a", status: "published", contract_id: w.pins.v5.contractId, campaign_id: "1", public_media: [{ type: "image", url: `${ORIGIN}/storage/v1/object/public/m/a.jpg` }] },
    { draft_id: "b", status: "published", contract_id: w.pins.v5.contractId, campaign_id: "2", public_media: [{ type: "image", url: "https://elsewhere.test/a.jpg" }] });
  const { text } = await w.page("status=semua"), list = rows(text), ice = (id: string) => /<details class="ice">([\s\S]*?)<\/details>/.exec(list.get(id)!)![1];
  assert.match(ice("v5-1"), /Ini tidak bisa dibatalkan/); assert.match(ice("v5-1"), /report=r#bekukan"/); assert.match(ice("v5-2"), /sudah dibekukan di kontrak/); assert.match(ice("v3-1"), /\(v3\) tidak punya fungsi bekukan/);
  for (const id of list.keys()) assert.doesNotMatch(ice(id), /<button|<form|stellar contract/);
  assert.doesNotMatch(text, /<img src=x|<script/i); assert.match(text, /&lt;img src=x onerror=&quot;a\(\)&quot;&gt;/);
  assert.match(list.get("v5-1")!, /src="\/_next\/image\?url=[^"]+a\.jpg&amp;w=128/); assert.doesNotMatch(text, /elsewhere\.test/, "a photo from anywhere else is not asked for");
});

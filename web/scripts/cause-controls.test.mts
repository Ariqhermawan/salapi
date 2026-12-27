// A cause an admin holds takes no gift and pays its organizer nothing, whatever its contract still allows, while refunds, photos
// and settings go on; one an admin hides is in no public list and still opens (lib/server/causeControls.ts). Cause v5 runs over
// the fake Stellar and database of scripts/cause-v5-world.mts; the earlier causes' own actions are in usdc-cause-flows.test.mts.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import ts from "typescript";
import { CAUSE_HELD, CAUSE_HOLD_UNREAD, causeControlsNow, type ControlAction, type ControlRow } from "../lib/cause-controls.ts";
import { CAUSE_HOLD_COPY } from "../lib/i18n/cause-hold.ts";
import { causeV5Step } from "../lib/owned-cause-step.ts";
import { appRequire } from "./app-require.ts";
import { code, control, DONOR, FIRST, GIVER, newAddress, sha256, TO, USD, withdraw, world, type World } from "./cause-v5-world.mts";
import { IDS } from "./usdc-registry-fixture.mts";

const ROUTE = "v5-7";
const unread = (w: World) => { w.chain.broken.add("cause_controls:read"); };
/** What left the cause, its wallet and the Personal wallet so far, and the reviews still open. */
const out = (w: World) => [w.chain.withdrawSubmits, w.chain.stepSubmits, w.chain.forwards.length, w.chain.onwards.length, w.chain.gifts.length];
const intentOf = async (asked: Promise<{ ok: boolean; intentId?: string; code?: string }>) => { const ready = await asked; assert.ok(ready.ok, ready.code); return ready.intentId!; };

/** A cause whose first withdrawal waits in its wallet. */
async function waiting(): Promise<World> {
  const w = world();
  w.chain.forward = "failed";
  await withdraw(w);
  w.chain.forward = "ok";
  return w;
}
/** One withdrawal arrived and its photos are posted: the fee and tips are open. */
async function open(): Promise<World> {
  const w = world();
  w.chain.income = 3n * USD;
  await withdraw(w);
  assert.equal(await code(w.actions.causeV5MarkSeen(String(w.rows()[0].id))), "ok");
  w.chain.proofs.push({ hash: sha256("proof").toString("hex"), at: w.chain.now });
  Object.assign(w.chain, { claimable: w.chain.income, income: 0n, proven: w.chain.withdrawn });
  return w;
}
/** The fee and tips reached Personal, and the payment on to the exchange did not leave. */
async function claimed(): Promise<World> {
  const w = await open();
  w.chain.onward = "failed";
  await w.actions.causeV5ConfirmIncomeSend(await intentOf(w.actions.causeV5PrepareIncomeSend(ROUTE)));
  w.chain.onward = "ok";
  return w;
}
const donor = async () => world({ owner: GIVER, address: DONOR.publicKey(), phase: "default" });
const GIFT = { routeId: ROUTE, amountUsd: "25", tipUsd: "2.50" };

type Step = [name: string, start: () => Promise<World>, prepare: (w: World) => Promise<{ ok: boolean; intentId?: string; code?: string }>, confirm: (w: World, intentId: string) => Promise<{ ok: boolean; code?: string }>];
const lastRow = (w: World) => String(w.rows().at(-1)!.id), lastSend = (w: World) => String(w.sends().at(-1)!.id);
const MONEY: Step[] = [
  ["a gift with a tip", donor, w => w.gifts.causeV5PrepareGift(GIFT), (w, id) => w.gifts.causeV5ConfirmGift(id, false)],
  ["a withdrawal", async () => world(), w => w.actions.causeV5PrepareWithdraw(FIRST), (w, id) => w.actions.causeV5ConfirmWithdraw(id)],
  ["Send again", waiting, w => w.actions.causeV5PrepareSendAgain(lastRow(w)), (w, id) => w.actions.causeV5ConfirmSendAgain(id)],
  ["another address", waiting, w => newAddress(w, { ...TO, memo: "777" }), (w, id) => w.actions.causeV5ConfirmAddress(id)],
  ["the fee and tips to Personal", open, w => w.actions.causeV5PrepareShare(ROUTE), (w, id) => w.actions.causeV5ConfirmShare(id)],
  ["the fee and tips to the exchange", open, w => w.actions.causeV5PrepareIncomeSend(ROUTE), (w, id) => w.actions.causeV5ConfirmIncomeSend(id)],
  ["the fee and tips, sent again", claimed, w => w.actions.causeV5PrepareIncomeAgain(lastSend(w)), (w, id) => w.actions.causeV5ConfirmIncomeAgain(id)],
];

for (const [name, start, prepare, confirm] of MONEY)
  test(`Cause v5, ${name}: refused at Review and at Confirm while the cause is held or nobody can say, and open again after the release`, async () => {
    for (const [stop, refusal] of [[(w: World) => control(w, "hold"), "held"], [unread, "hold_unread"]] as const) {
      const w = await start(), before = await intentOf(prepare(w)), was = out(w);
      stop(w);
      const refused = await prepare(w);
      assert.deepEqual([refused.ok, refused.code, refused.intentId], [false, refusal, undefined], "at Review");
      assert.equal(await code(confirm(w, before) as never), refusal, "at Confirm, for a review from before it");
      assert.deepEqual(out(w), was, "nothing was sent");
      // Hidden is another matter: it stops no money.
      w.chain.broken.clear();
      if (refusal === "held") control(w, "release");
      control(w, "hide");
      const intentId = await intentOf(prepare(w));
      assert.equal(await code(confirm(w, intentId) as never), "ok", "released");
      assert.notDeepEqual(out(w), was);
    }
    // Another cause's hold is not this one's.
    const w = await start();
    control(w, "hold", "70");
    assert.equal((await prepare(w)).ok, true);
  });

test("Cause v5: a hold that comes between the two payments of one Confirm keeps the money where it is, and what already left is still told", async () => {
  const w = world();
  w.chain.afterWithdraw = () => control(w, "hold");
  const after = await withdraw(w);
  assert.deepEqual([after.withdrawals[0].state, w.chain.withdrawSubmits, w.chain.forwards.length], ["not_sent", 1, 0]);
  // The same between the claim and the exchange payment.
  const fee = await open();
  fee.chain.afterClaim = () => control(fee, "hold");
  const onward = await fee.actions.causeV5ConfirmIncomeSend(await intentOf(fee.actions.causeV5PrepareIncomeSend(ROUTE)));
  assert.deepEqual([onward.view?.income.last?.state, fee.chain.onwards.length], ["not_sent", 0]);
  // A gift and a withdrawal nobody saw land: held or not, what became of them is read and said.
  const gave = await donor();
  gave.chain.step = "landed-unseen"; gave.chain.forgets = "all";
  const sent = await gave.gifts.causeV5ConfirmGift(await intentOf(gave.gifts.causeV5PrepareGift(GIFT)), false);
  control(gave, "hold"); gave.chain.forgets = "none";
  const pending = await gave.gifts.causeV5PendingGift(ROUTE);
  assert.deepEqual([sent.ok && sent.gift.state, pending.ok && pending.gift?.state], ["checking", "confirmed"]);
  const moved = world();
  moved.chain.forward = "landed-unseen"; moved.chain.forgets = "payments";
  await withdraw(moved);
  control(moved, "hold"); moved.chain.forgets = "none";
  const told = await moved.actions.causeV5Reconcile(ROUTE);
  assert.equal(told.ok && told.view.withdrawals[0].state, "sent");
});

/** Holds the cause (or breaks that read) the moment a row is saved in this table: after Confirm asked, before anything is sent. */
function stopOnSave(w: World, table: string, stop: (w: World) => void) {
  const rows = w.tables[table], push = rows.push.bind(rows);
  let armed = true;
  rows.push = (...items) => { if (armed) { armed = false; stop(w); } return push(...items); };
}

test("Cause v5: a hold that comes after Confirm asked, while the payment is saved or signed, still stops it, and the payment is on record as never sent", async () => {
  for (const [stop, refusal] of [[(w: World) => { control(w, "hold"); }, "held"], [unread, "hold_unread"]] as const) {
    for (const [index, table, open] of [[0, "cause_campaign_v2_operations", "status"], [1, "cause_v5_withdrawals", "status"], [4, "cause_campaign_v2_operations", "status"], [5, "cause_v5_income_sends", "status"]] as const) {
      const [name, start, prepare, confirm] = MONEY[index], w = await start(), id = await intentOf(prepare(w)), was = out(w);
      stopOnSave(w, table, stop);
      assert.equal(await code(confirm(w, id) as never), refusal, name);
      assert.deepEqual(out(w), was, `${name}: nothing was sent`);
      assert.ok(["failed", "not_withdrawn", "not_claimed"].includes(String(w.tables[table].at(-1)![open])), `${name}: ${w.tables[table].at(-1)![open]}`);
      // So it can be made again at once, once the cause is open.
      w.chain.broken.clear();
      if (refusal === "held") control(w, "release");
      w.chain.now += 1n;
      assert.equal(await code(confirm(w, await intentOf(prepare(w))) as never), "ok", `${name}, released`);
    }
    // The payment to the exchange is built after the claim landed.
    const w = await open(), id = await intentOf(w.actions.causeV5PrepareIncomeSend(ROUTE));
    w.chain.beforePayment = () => { w.chain.beforePayment = () => undefined; stop(w); };
    const onward = await w.actions.causeV5ConfirmIncomeSend(id);
    assert.deepEqual([w.chain.onwards.length, w.sends().at(-1)!.status], [0, "held"], "the money waits in Personal");
    if (refusal === "held") assert.deepEqual([onward.view?.income.last?.state, onward.view?.income.last?.refused], ["not_sent", "held"]);
  }
});

test("Cause v5: a hold that comes as a withdrawal's row turns to forwarding still stops its payment to the exchange", async () => {
  for (const stop of [(w: World) => { control(w, "hold"); }, unread]) {
    const w = await waiting(), id = await intentOf(w.actions.causeV5PrepareSendAgain(lastRow(w))), row = w.rows()[0], was = out(w);
    let status = row.status;
    Object.defineProperty(row, "status", { enumerable: true, get: () => status, set: next => { status = next; if (next === "forwarding") stop(w); } });
    await w.actions.causeV5ConfirmSendAgain(id);
    assert.deepEqual(out(w), was, "nothing was sent");
    assert.deepEqual([row.status, row.forward_attempts], ["forwarding", 2], "though the payment was saved");
  }
});

test("Cause v5: a second Confirm whose first is on its way is never told that the hold stopped it", async () => {
  const w = await open(), id = await intentOf(w.actions.causeV5PrepareShare(ROUTE));
  // The first Confirm took the review and has not saved its step yet.
  w.intents.get(id)!.consumed = true;
  control(w, "hold");
  assert.equal(await code(w.actions.causeV5ConfirmShare(id)), "checking");
});

test("Cause v5: Your causes promises nothing about an open fee while nobody can say whether the cause is held", async () => {
  const w = await open();
  w.tables.cause_campaign_v2_drafts[0].transaction_hash = "ab".repeat(32);
  w.chain.withdrawn = w.chain.proven = w.chain.donated; // Only the fee is left to move.
  const why = async () => { const read = await w.actions.causeV5OwnedCauses(); assert.ok(read.ok); return causeV5Step(read.rows[0], false).why; };
  assert.equal(await why(), "Donors can see the photos. Your fee and tips are open.");
  unread(w);
  assert.equal(await why(), "Donors can see the photos.");
});

test("Cause v5: refunds, photos and the organizer's settings go on while the cause is held or nobody can say", async () => {
  for (const stop of [(w: World) => control(w, "hold"), unread]) {
    const back = await donor();
    Object.assign(back.chain, { state: "Refunding", owed: { share: 40n * USD, income: 0n } });
    stop(back);
    assert.equal((await back.refunds.causeV5ConfirmRefund(await intentOf(back.refunds.causeV5PrepareRefund(ROUTE)))).ok, true);
    assert.equal(back.chain.refunds.length, 1);
    const w = world();
    await withdraw(w);
    stop(w);
    const photos = new FormData();
    photos.set("routeId", ROUTE);
    // "invalid_photos" is the answer of a cause that takes photos now.
    assert.equal(await code(w.actions.causeV5PrepareProof(photos)), "invalid_photos");
    for (const change of ["pause", "resume", "hide", "show", "end"] as const)
      assert.equal((await w.settings.causeV5ConfirmSetting(await intentOf(w.settings.causeV5PrepareSetting(ROUTE, change)))).ok, true, change);
  }
});

test("Cause v5: its page, Donate, Manage and Your causes say the cause is paused, and nothing special when that could not be read", async () => {
  const w = await open();
  w.tables.cause_campaign_v2_drafts[0].transaction_hash = "ab".repeat(32);
  control(w, "hold"); control(w, "hide");
  const held = async () => (await w.views.publicCauseV5(7n))?.held, view = async () => { const page = await w.actions.causeV5Reconcile(ROUTE); assert.ok(page.ok); return page.view; };
  assert.equal(await held(), true, "and a hidden cause still opens at its own address");
  const { can, income } = await view();
  assert.deepEqual([can.withdraw, can.claim, income.can, can.proof.allowed], [...Array(3).fill({ allowed: false, reason: "held" }), false]);
  const row = async () => { const read = await w.actions.causeV5OwnedCauses(); assert.ok(read.ok); return read.rows[0]; };
  assert.deepEqual([(await row()).held, (await row()).onProfile], [{ withdraw: true, proof: false, paused: true }, false], "the organizer still has it in their list");
  control(w, "release");
  assert.deepEqual([await held(), (await view()).can.claim.allowed, (await row()).held], [undefined, true, { withdraw: false, proof: false }]);
  unread(w);
  assert.deepEqual([await held(), (await view()).can.withdraw, (await row()).held], [undefined, { allowed: false, reason: "hold_unread" }, "unread"]);
});

test("steps are read in the order they were written, and the two kinds never answer for each other", () => {
  const rows = (...actions: ControlAction[]) => actions.map((action, at): ControlRow => ({ id: at + 1, contractId: "C", campaignId: "7", action, reason: "", actorId: "a", at: "" })).reverse();
  const now = (...actions: ControlAction[]) => { const found = causeControlsNow(rows(...actions)).get("C:7"); return [found?.held?.id ?? null, found?.hidden?.id ?? null]; };
  assert.deepEqual([now(), now("hold"), now("hold", "hide"), now("hold", "hide", "release"), now("hold", "hide", "release", "show", "hold")], [[null, null], [1, null], [1, 2], [null, 2], [5, null]]);
});

test("both sentences are in the other three languages", () => {
  for (const sentence of [CAUSE_HELD, CAUSE_HOLD_UNREAD] as const) assert.equal(new Set([sentence, ...CAUSE_HOLD_COPY[sentence]]).size, 4, sentence);
});

// ── The public lists ──

/** The real list rules over a page of three causes and a table of steps; `null`: the table cannot be read. */
function lists(steps: Array<[id: string, action: ControlAction]> | null, held: { reads: number } = { reads: 0 }) {
  const rows = steps?.map(([campaign_id, action], at) => ({ id: at + 1, contract_id: IDS.v3, campaign_id, action, reason: "a test", actor_id: "a", created_at: "2026-12-26T00:00:00Z" }));
  const query = { select: () => query, order: () => query, eq: () => query, in: () => query, limit: () => query, range: () => query,
    abortSignal: async () => { held.reads++; return rows ? { data: rows, error: null } : { data: null, error: { message: "down" } }; } };
  return appRequire({ stubs: { "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from: (table: string) => { assert.equal(table, "cause_controls"); return query; } }) } } })<
    typeof import("../lib/server/causeControls.ts")>("@/lib/server/causeControls");
}
const page = { contractId: IDS.v3, now: "1", nextOffset: "20", causes: ["1", "2", "3"].map(id => ({ id, paused: false })) };
const listed = async (steps: Parameters<typeof lists>[0], browse = true) => {
  const answer = await lists(steps).listedPage(Promise.resolve({ ok: true as const, page }), browse);
  assert.ok(answer.ok);
  return [answer.page.causes.map(({ id, paused }) => paused ? `${id} paused` : id), answer.partial ?? false, answer.page.nextOffset];
};

test("a hidden cause is on no list; a held one shows as paused, and is not among those that take a gift", async () => {
  assert.deepEqual(await listed([]), [["1", "2", "3"], false, "20"]);
  assert.deepEqual(await listed([["2", "hide"]]), [["1", "3"], false, "20"]);
  assert.deepEqual(await listed([["2", "hide"], ["3", "hold"]]), [["1", "3 paused"], false, "20"]);
  assert.deepEqual(await listed([["2", "hide"], ["3", "hold"]], false), [["1"], false, "20"], "Home's lists take open causes only");
  assert.deepEqual(await listed([["2", "hide"], ["2", "show"], ["3", "hold"], ["3", "release"]]), [["1", "2", "3"], false, "20"]);
  assert.deepEqual(await listed(null), [["1", "2", "3"], true, "20"], "unread: the list says it is short, so nobody keeps it");
  const failed = { ok: false as const, error: "down" };
  assert.deepEqual(await lists(null).listedPage(Promise.resolve(failed), true), failed);
  // One read for the whole page, however many causes are on it.
  const seen = { reads: 0 };
  await lists([], seen).listedPage(Promise.resolve({ ok: true as const, page }), true);
  assert.equal(seen.reads, 1);
});

test("Cause v5's own catalog leaves a hidden cause out and never keeps an answer it could not check", async () => {
  const load = (steps: Parameters<typeof lists>[0]) => {
    const registry = { causeDeployment: () => ({ key: "v5", contractId: IDS.v3 }), causeDeploymentListingRole: () => "current" };
    const { GET } = appRequire({ stubs: { "next/cache": { unstable_cache: (read: unknown) => read }, "@/lib/server/causeDeployments": registry, "@/lib/server/causeV5Rollout": { causeV5Phase: () => "default" },
      "@/lib/server/causeControls": lists(steps), "@/lib/server/causeV5Lists": { publicCauseV5Catalog: async () => ({ ok: true, page }) },
      "@/lib/server/e2eHarness": { harnessRolloutPhase: async () => null, causeV2HarnessCatalogPage: () => null } } })<typeof import("../app/api/public/cause-campaign-v5/catalog/route.ts")>("@/app/api/public/cause-campaign-v5/catalog/route");
    return GET(new Request("https://salapi.app/x?offset=0&scope=browse"));
  };
  const read = async (steps: Parameters<typeof lists>[0]) => { const answer = await load(steps); return [(await answer.json() as { page: typeof page }).page.causes.map(({ id }) => id), answer.headers.get("Vercel-CDN-Cache-Control") !== null]; };
  assert.deepEqual([await read([["2", "hide"]]), await read(null)], [[["1", "3"], true], [["1", "2", "3"], false]]);
});

// ── Every action, also the next one ──

/** What prepares, reviews or sends a payment or a contract call. */
const SENDS = /^(?:prepareContractCallAs|submitPreparedContractCallAs|submitSignedPayment|createConfirmationIntent)$/;
/** Where a held cause is refused: the earlier causes' one guard, and the rules of a Cause v5 that take `held`. */
const DECIDES = /(?:^|:)(?:refuseHeldCause|refuseGift|withdrawBlock|sendBlock|addressBlock|incomeSendBlock|incomeAgainBlock|claimBlock)$/;

/** Each top-level function of the files that move a cause's money, with every function of them it leads to. */
function actionTree() {
  const paths = [...readdirSync(new URL("../app", import.meta.url)).filter(name => /^cause-.*actions\.ts$/.test(name)).map(name => `app/${name}`),
    ...readdirSync(new URL("../lib/server", import.meta.url)).filter(name => /^cause.*\.ts$/.test(name)).map(name => `lib/server/${name}`)];
  const bodies = new Map<string, string>(), exported: Array<[path: string, name: string]> = [];
  for (const path of paths) {
    const file = ts.createSourceFile(path, readFileSync(new URL(`../${path}`, import.meta.url), "utf8"), ts.ScriptTarget.Latest, true);
    for (const node of file.statements) {
      const named = ts.isFunctionDeclaration(node) && node.name ? [[node.name.text, node.getText()]] : ts.isVariableStatement(node) ? node.declarationList.declarations.map(item => [item.name.getText(), item.getText()]) : [];
      for (const [name, text] of named) {
        // Two files may use one name (`failure`, `review`): a local one answers first, and both are followed otherwise.
        bodies.set(`${path}:${name}`, text); bodies.set(name, `${bodies.get(name) ?? ""}\n${text}`);
        if (path.startsWith("app/") && ts.canHaveModifiers(node) && ts.getModifiers(node)?.some(item => item.kind === ts.SyntaxKind.ExportKeyword)) exported.push([path, name]);
      }
    }
  }
  const reach = (path: string, name: string, seen = new Set<string>()): Set<string> => {
    const key = bodies.has(`${path}:${name}`) ? `${path}:${name}` : name;
    if (seen.has(key)) return seen;
    seen.add(key);
    const home = key.includes(":") ? path : "";
    for (const [word] of (bodies.get(key) ?? "").matchAll(/\b[A-Za-z_]\w*\b/g)) if (word !== name && (bodies.has(`${home}:${word}`) || bodies.has(word))) reach(home, word, seen);
      else if (SENDS.test(word) || DECIDES.test(word)) seen.add(word);
    return seen;
  };
  return { exported, reach };
}

/** What still moves something on Stellar for a held cause, and why it may. Anything else that sends must ask first. */
const GOES_ON = {
  "a donor's refund": /^causeV(?:1|2)(?:Prepare|Confirm)Refund$|^causeV5(?:Prepare|Confirm)Refund$|^causeV5TakeReturn$/,
  "a rating": /^causeV[12](?:Prepare|Confirm)Rating$/,
  "photos and proof": /^causeV[25](?:Prepare|Confirm)Proof$/,
  "a launch: the cause is not there yet": /^causeV[12](?:Prepare|Confirm)Publish$|^causeV5(?:Prepare|Confirm)Create$/,
  "the organizer's own settings and page": /^causeV[12](?:Prepare|Confirm)(?:ManageAction|MetadataEdit|GoalEdit)$|^causeV5(?:Prepare|Confirm)Setting$|^causeV5Prepare(?:Edit|Cover)$/,
};

test("every action that sends something to Stellar for a cause asks whether an admin holds it, or is named here with its reason", () => {
  const { exported, reach } = actionTree(), asks: string[] = [], goesOn: string[] = [], forgot: string[] = [];
  for (const [path, name] of exported) {
    const reached = reach(path, name);
    if (![...reached].some(call => SENDS.test(call))) continue;
    const allowed = Object.values(GOES_ON).some(names => names.test(name)), read = [...reached].some(call => /(?:^|:)causeHeld$/.test(call));
    (allowed ? goesOn : read && [...reached].some(call => DECIDES.test(call)) ? asks : forgot).push(name);
  }
  assert.deepEqual(forgot, [], "a new money action calls causeHeld() or refuseHeldCause() before it prepares and before it sends");
  assert.deepEqual(asks.toSorted(), ["causeV2PrepareDonation", "causeV2PrepareRelease", "causeV2PrepareClaimFee", "causeV5PrepareGift", "causeV5PrepareWithdraw", "causeV5PrepareSendAgain", "causeV5PrepareAddress",
    "causeV5PrepareShare", "causeV5PrepareIncomeSend", "causeV5PrepareIncomeAgain"].flatMap(name => [name, name.replace("Prepare", "Confirm")]).sort(), "each kind of payment has its refusal tested above or in usdc-cause-flows.test.mts");
  assert.ok(goesOn.length > 10, goesOn.join());
});

test("no other file of the app sends contract calls, so a cause's money has no way around those actions", () => {
  const files = readdirSync(new URL("../app", import.meta.url), { recursive: true, encoding: "utf8" }).map(name => name.replaceAll("\\", "/")).filter(name => /\.tsx?$/.test(name) && !/^cause-[\w-]*actions\.ts$/.test(name)
    && /\b(?:submitPreparedContractCallAs|sendCauseForward|invokeContractAs)\b/.test(readFileSync(new URL(`../app/${name}`, import.meta.url), "utf8")));
  // Send and wallet, the old campaigns (D4), monthly giving (D5), Disaster Vault and the Sprint 2 settlement page: none is a cause.
  assert.deepEqual(files.sort(), ["actions.ts", "campaign-actions.ts", "disaster-v4-actions.ts", "recurring-campaign-actions.ts", "sprint-2/settlement/actions.ts"]);
});

test("every public list of causes is read with the controls, once per list", () => {
  const body = (path: string, start: string) => { const text = readFileSync(new URL(`../${path}`, import.meta.url), "utf8"), at = text.indexOf(start); assert.ok(at >= 0, `${path}: ${start}`); return text.slice(at, text.indexOf("\n}\n", at)); };
  const reads = (text: string) => text.match(/\b(?:readCauseControls|listedPage)\(/g)?.length ?? 0;
  for (const [path, start] of [["lib/server/causePublicRoutes.ts", "function catalogSnapshot("], ["lib/server/causeV2Ticker.ts", "export async function publicCauseV2TickerPage("],
    ["lib/server/causeCampaignV2.ts", "export async function publicCauseV2FeaturedDisaster("], ["lib/server/causeOrganizer.ts", "async function readProfile("], ["lib/server/youCauses.ts", "export async function readCauseCards("],
    ["app/api/public/cause-campaign-v1/route.ts", "export async function GET("], ["app/api/public/cause-campaign-v1/catalog/route.ts", "const catalogPage"], ["lib/server/causeV5Catalog.ts", "export const"]] as const)
    assert.equal(reads(body(path, start)), 1, path);
});

// The organizer's settings of a Cause v5 (stop donations for a while, hide the cause, end it), over the fake Stellar and
// database of scripts/cause-v5-world.mts, and the words and the migration they need.
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { previewView } from "../lib/cause-v5-preview.ts";
import type { CauseV5SettingChange } from "../lib/cause-v5-settings.ts";
import type { CauseV5OrganizerView, CauseV5State } from "../lib/cause-v5-view.ts";
import { causeV5Copy } from "../lib/i18n/cause-v5.ts";
import { CAUSE_V5_SETTINGS_COPY } from "../lib/i18n/cause-v5-settings.ts";
import { appRequire } from "./app-require.ts";
import { code, DAYS_LATER, key, STRANGER, withdraw, world, type World } from "./cause-v5-world.mts";

const CHANGES = ["pause", "resume", "hide", "show", "end"] as const;
const DAY = 86_400n;
async function review(w: World, change: CauseV5SettingChange): Promise<string> {
  const ready = await w.settings.causeV5PrepareSetting("v5-7", change);
  assert.ok(ready.ok, `${change}: ${JSON.stringify(ready.ok ? null : ready.code)}`);
  return ready.intentId;
}
const set = async (w: World, change: CauseV5SettingChange) => w.settings.causeV5ConfirmSetting(await review(w, change));
async function done(w: World, change: CauseV5SettingChange) {
  const answer = await set(w, change);
  assert.ok(answer.ok, `${change}: ${JSON.stringify(answer.ok ? null : answer.code)}`);
  return answer.view;
}
const operations = (w: World) => w.tables.cause_campaign_v2_operations.map(row => [row.action, row.status]);
const refused = (w: World, change: CauseV5SettingChange) => code(w.settings.causeV5PrepareSetting("v5-7", change));
const freeze = (w: World, state = "Frozen") => Object.assign(w.chain, { state, frozenAt: w.chain.now });

test("each setting is reviewed first, then confirmed once, and the page says what the contract holds", async () => {
  const w = world();
  const paused = await review(w, "pause");
  assert.equal(w.chain.state, "Open", "a review changes nothing");
  const off = await w.settings.causeV5ConfirmSetting(paused);
  assert.ok(off.ok);
  assert.deepEqual([off.view.state, off.view.settings.donations.allowed, off.view.can.withdraw.allowed], ["Paused", true, true], "withdrawals go on while paused");
  assert.equal(await code(w.settings.causeV5ConfirmSetting(paused)), "checking", "a review is used once");
  assert.equal((await done(w, "resume")).state, "Open");

  assert.equal((await done(w, "hide")).settings.unlisted, true);
  assert.equal((await w.views.publicCauseV5(7n))?.unlisted, true);
  assert.equal((await done(w, "show")).settings.unlisted, false);
  assert.equal(w.chain.stepSubmits, 4);
  assert.deepEqual(w.landing, [{}, {}, {}, {}], "the landing counts its causes again after each");
  assert.deepEqual(operations(w), [["set_paused", "confirmed"], ["set_paused", "confirmed"], ["set_unlisted", "confirmed"], ["set_unlisted", "confirmed"]]);
});

test("ending stops donations for good, leaves 60 days to withdraw, and the cause can still be hidden", async () => {
  const w = world(), view = await done(w, "end");
  assert.equal(view.state, "Ended");
  assert.equal(view.withdrawClosesAt, Number(w.chain.now + 60n * DAY) * 1000);
  assert.equal(view.can.withdraw.allowed, true);
  assert.deepEqual(view.settings.donations, { allowed: false, reason: "ended" });
  for (const change of ["pause", "resume", "end"] as const) assert.equal(await refused(w, change), "ended", change);
  assert.equal((await done(w, "hide")).settings.unlisted, true);
  assert.equal((await withdraw(w)).withdrawals[0].state, "sent");
});

test("only the organizer changes a setting", async () => {
  for (const change of CHANGES) {
    const other = world({ owner: STRANGER, address: key(9).publicKey() });
    assert.equal(await refused(other, change), "not_owner");
    const passkey = world({ custody: "turnkey" });
    assert.equal(await refused(passkey, change), "passkey_wallet");
    const out = world();
    out.viewer.signedIn = false;
    assert.equal(await refused(out, change), "signed_out");
    for (const w of [other, passkey, out]) assert.equal(w.intents.size + w.chain.stepSubmits, 0, change);
  }
  // Somebody else's review is not theirs to confirm.
  const w = world(), intent = await review(w, "end");
  Object.assign(w.viewer, { ownerId: STRANGER, address: key(9).publicKey() });
  assert.equal(await code(w.settings.causeV5ConfirmSetting(intent)), "expired");
  assert.equal(w.chain.state, "Open");
});

test("a cause Salapi stopped cannot be hidden, paused or ended, also when it was reviewed just before or a year later", async () => {
  for (const change of ["pause", "hide", "end"] as const) {
    for (const state of ["Frozen", "Closed"]) {
      const w = world(), intent = await review(w, change);
      freeze(w, state);
      const answer = await w.settings.causeV5ConfirmSetting(intent);
      assert.ok(!answer.ok);
      assert.equal(answer.code, "frozen");
      assert.deepEqual([answer.view?.settings.donations, answer.view?.settings.listing], [{ allowed: false, reason: "frozen" }, { allowed: false, reason: "frozen" }]);
      assert.equal(await refused(w, change), "frozen");
      assert.deepEqual([w.chain.stepSubmits, w.chain.unlisted], [0, false]);
    }
  }
});

test("a screen that is behind is told how the cause stands, and nothing is sent", async () => {
  const w = world(), twice = [await review(w, "pause"), await review(w, "pause")];
  assert.equal(await code(w.settings.causeV5ConfirmSetting(twice[0])), "ok");
  const stale = await w.settings.causeV5ConfirmSetting(twice[1]);
  assert.ok(!stale.ok);
  assert.deepEqual([stale.code, stale.view?.state], ["expired", "Paused"]);
  assert.equal(await refused(w, "pause"), "expired");
  assert.equal(w.chain.stepSubmits, 1);
  for (const change of ["constructor", "freeze", "", null, 7]) assert.equal(await refused(w, change as CauseV5SettingChange), "not_found");
  for (const route of ["v3-7", "7", "", null]) assert.equal(await code(w.settings.causeV5PrepareSetting(route as string, "hide")), "not_found");
});

test("a setting nobody saw land is looked up, never sent again, and holds back only the other settings", async () => {
  const w = world();
  w.chain.step = "landed-unseen"; w.chain.forgets = "all";
  assert.equal(await code(set(w, "pause")), "checking");
  assert.equal(await code(w.settings.causeV5CheckSetting("v5-7")), "checking");
  w.chain.step = "ok";
  assert.equal(await refused(w, "hide"), "checking");
  assert.equal(await code(w.actions.causeV5Reconcile("v5-7")), "ok", "money does not wait for a setting");
  assert.equal(await code(w.actions.causeV5PrepareShare("v5-7")), "nothing_to_claim");
  w.chain.forgets = "none";
  const told = await w.settings.causeV5CheckSetting("v5-7");
  assert.ok(told.ok);
  assert.equal(told.view.state, "Paused");
  assert.deepEqual([operations(w), w.chain.stepSubmits], [[["set_paused", "confirmed"]], 1]);
  // And the other way round: a setting does not wait for a proof or a claim.
  const claim = world();
  claim.chain.claimable = 5n; claim.chain.step = "lost";
  const share = await claim.actions.causeV5PrepareShare("v5-7");
  assert.ok(share.ok);
  assert.equal(await code(claim.actions.causeV5ConfirmShare(share.intentId)), "checking");
  assert.equal(await code(claim.settings.causeV5PrepareSetting("v5-7", "hide")), "ok");
});

test("a setting that was lost leaves the cause as it was, and the organizer can choose again once it can no longer land", async () => {
  const w = world();
  w.chain.step = "lost";
  assert.equal(await code(set(w, "end")), "checking");
  w.chain.now += 100n;
  assert.equal(await refused(w, "end"), "checking");
  w.chain.now += 300n;
  const told = await w.settings.causeV5CheckSetting("v5-7");
  assert.ok(told.ok);
  assert.equal(told.view.state, "Open");
  assert.deepEqual(operations(w), [["end", "failed"]]);
  w.chain.step = "ok";
  assert.equal((await done(w, "end")).state, "Ended");
  // Days later the RPC forgot it: Stellar's older record says it landed, and without one it still holds nothing back.
  for (const [step, status] of [["landed-unseen", "confirmed"], ["lost", "submitting"]] as const) {
    const old = world();
    old.chain.step = step; old.chain.forgets = "all";
    assert.equal(await code(set(old, "hide")), "checking");
    old.chain.now += DAYS_LATER;
    assert.equal(await code(old.settings.causeV5CheckSetting("v5-7")), "ok", step);
    assert.equal(operations(old)[0][1], status, step);
    old.chain.step = "ok";
    assert.equal(await refused(old, step === "lost" ? "hide" : "show"), "ok", step);
  }
});

test("the public lists are read again once Stellar has the change, at once or when it is found later, and not for one that failed", async () => {
  const dropped = (w: World) => w.calls.filter(call => call.startsWith("revalidate:"));
  for (const change of ["hide", "end"] as const) {
    const w = world();
    await done(w, change);
    assert.deepEqual(dropped(w), ['revalidate:public-cause-catalog:{"expire":1}'], change);
    const later = world();
    Object.assign(later.chain, { step: "landed-unseen", forgets: "all" });
    assert.equal(await code(set(later, change)), "checking");
    assert.deepEqual(dropped(later), [], "nobody knows yet");
    later.chain.forgets = "none";
    assert.equal(await code(later.settings.causeV5CheckSetting("v5-7")), "ok");
    assert.equal(dropped(later).length, 1, `${change}: found by a later look`);
  }
  const failed = world();
  failed.chain.step = "failed";
  assert.equal(await code(set(failed, "hide")), "unavailable");
  assert.deepEqual(dropped(failed), []);
  // The change is on Stellar: lists that stay behind for a minute never make it look failed.
  const stuck = world();
  stuck.chain.broken.add("next:tags");
  const { error } = console;
  console.error = () => {};
  try { assert.equal((await done(stuck, "hide")).settings.unlisted, true); } finally { console.error = error; }
});

test("a setting the contract refused, or the fee sponsor, changed nothing and can be tried at once", async () => {
  const w = world();
  w.chain.step = "failed";
  assert.equal(await code(set(w, "pause")), "unavailable");
  w.chain.step = "ok"; w.chain.sponsorRefuses = true;
  assert.equal(await code(set(w, "pause")), "network_fee");
  w.chain.sponsorRefuses = false; w.chain.now += 1n;
  assert.equal((await done(w, "pause")).state, "Paused");
  assert.deepEqual(operations(w), [["set_paused", "failed"], ["set_paused", "failed"], ["set_paused", "confirmed"]]);
});

test("nothing is sent when the review or its hash cannot be saved, as before the migration, or while the switch is off", async () => {
  const before = world();
  before.chain.broken.add("reviews:insert");
  for (const change of ["pause", "hide", "end"] as const) assert.equal(await refused(before, change), "unavailable");
  const w = world(), intent = await review(w, "pause");
  w.chain.broken.add("cause_campaign_v2_operations:insert");
  assert.equal(await code(w.settings.causeV5ConfirmSetting(intent)), "unavailable");
  const off = world({ phase: "off" });
  assert.equal(await refused(off, "hide"), "not_found");
  assert.equal(before.chain.stepSubmits + w.chain.stepSubmits + off.chain.stepSubmits, 0);
});

test("a cause that got no donations asks to be shared only while it can still take them", () => {
  for (const locale of ["en", "tl", "id", "vi"] as const) {
    const t = causeV5Copy(locale), load = appRequire({ stubs: { "@/components/I18nProvider": { useT: () => ({ locale }) }, "@/lib/ui/useGoBack": { useGoBack: () => () => {} },
      "next/navigation": { useRouter: () => ({}), usePathname: () => "/manage/v5-1" } } });
    const { default: Screen } = load<typeof import("../components/cause-v5/ManageScreen.tsx")>("@/components/cause-v5/ManageScreen");
    const page = (state: CauseV5State, given: Partial<CauseV5OrganizerView> = {}) =>
      renderToStaticMarkup(createElement(Screen, { view: { ...previewView("empty", "testnet"), state, ...given }, actions: {} as never }));
    const asks = [t("Share your cause"), t("No donations yet"), t("When someone donates, the money waits here until you withdraw it.")], closed = t("This cause closed without any donations.");
    for (const state of ["Open", "Paused"] as const) {
      const html = page(state);
      assert.ok(asks.every(words => html.includes(words)) && !html.includes(closed), `${locale} ${state}`);
    }
    for (const state of ["Ended", "Refunding", "Closed", "Frozen"] as const) {
      const html = page(state);
      assert.ok(asks.every(words => !html.includes(words)) && html.includes(closed), `${locale} ${state}`);
      // Donors took every donation back: that is not a cause nobody gave to.
      assert.ok(!page(state, { donatedUnits: "50000000" }).includes(closed), `${locale} ${state}: refunded`);
    }
  }
});

test("the newest list of reviews in the database takes every action the code asks for, and this step adds only its own", () => {
  const folder = new URL("../supabase/migrations/", import.meta.url), read = (name: string) => readFileSync(new URL(name, folder), "utf8");
  const listed = (sql: string) => [.../wallet_confirmation_intents_action_check check \(action in \(([^;]*)\)\);/.exec(sql.replace(/^--.*$/gm, ""))![1].matchAll(/'(\w+)'/g)].map(match => match[1]);
  const lists = readdirSync(folder).sort().filter(name => /add constraint wallet_confirmation_intents_action_check/.test(read(name).replace(/^--.*$/gm, "")));
  const union = /ConfirmationIntentAction =([\s\S]*?);/.exec(readFileSync(new URL("../lib/confirmation-intent.ts", import.meta.url), "utf8"))![1];
  const asked = [...union.matchAll(/"(\w+)"/g)].map(match => match[1]);
  const newest = listed(read(lists.at(-1)!));
  for (const action of asked) assert.ok(newest.includes(action), `${lists.at(-1)} drops ${action}`);
  const own = lists.findIndex(name => name.startsWith("20261224120000"));
  assert.deepEqual(listed(read(lists[own])).filter(action => !listed(read(lists[own - 1])).includes(action)), ["cause_v5_setting"]);
  assert.deepEqual(listed(read(lists[own - 1])).filter(action => !listed(read(lists[own])).includes(action)), [], "and drops none");
});

test("the settings are said in four languages, and End says when refunds start by the contract's own days", () => {
  const slots = (text: string) => [...new Set([...text.matchAll(/\{\w+\}/g)].map(match => match[0]))].sort().join();
  const screen = ["CauseSettings", "CauseEdit"].map(name => readFileSync(new URL(`../components/cause-v5/${name}.tsx`, import.meta.url), "utf8")).join();
  for (const [english, words] of Object.entries(CAUSE_V5_SETTINGS_COPY)) {
    assert.equal(words.length, 3, english);
    assert.ok(screen.includes(JSON.stringify(english)), `unused: ${english}`);
    for (const text of [english, ...words]) {
      assert.ok(text.trim(), english);
      assert.equal(slots(text), slots(english), text);
      assert.doesNotMatch(text, /[–—]|\bQA\b|vault/i, text);
    }
  }
  const refunds = Object.entries(CAUSE_V5_SETTINGS_COPY).find(([english]) => english.startsWith("Refunds start"));
  assert.ok(refunds);
  for (const text of [refunds[0], ...refunds[1]]) assert.match(text, /\b60\b/);
  assert.match(readFileSync(new URL("../../contracts/cause-campaign-v5/src/lib.rs", import.meta.url), "utf8"), /REFUND_DELAY_SECONDS: u64 = 60 \* DAY;/);
});

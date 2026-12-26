import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { Account, Keypair, MuxedAccount } from "@stellar/stellar-sdk";
import { addressProblem, amountPlan, arrivalLimits, arrivedSince, earlierFirst, isMemoCode, memoFromQr, memoProblem, problemText, readBack, shownSteps, unknownYet, withAddress, withdrawalMark } from "../lib/cause-v5-form.ts";
import { REPORT_HOLD_SECONDS } from "../lib/cause-v2-manage.ts";
import { grossForArrival, MIN_WITHDRAW, withdrawSplit } from "../lib/cause-v5-money.ts";
import { PREVIEW_ADDRESS, PREVIEW_STATES, previewActions, previewView } from "../lib/cause-v5-preview.ts";
import { GIVE_NOW, giveView, refundStatus } from "../lib/cause-v5-give-preview.ts";
import { CAUSE_V5_COPY, causeV5Copy, exchangeName } from "../lib/i18n/cause-v5.ts";
import { CAUSE_V5_GIVE_COPY } from "../lib/i18n/cause-v5-give.ts";
import { CAUSE_V5_REFUND_COPY, causeV5RefundCopy } from "../lib/i18n/cause-v5-refund.ts";
import { CAUSE_V5_RETURNS_COPY } from "../lib/i18n/cause-v5-returns.ts";
import { causeV5Rules } from "../lib/i18n/cause-v5-rules.ts";
import { docsCopy } from "../lib/i18n/docs.ts";
import { learnGuidesCopy } from "../lib/i18n/learn-guides.ts";
import { legalPage } from "../lib/i18n/legal.ts";
import { usdcFaqCopy } from "../lib/i18n/usdc-faq.ts";
import { causeOrganizerCopy } from "../lib/i18n/cause-organizer.ts";
import { appRequire } from "./app-require.ts";

const usd = (dollars: number) => BigInt(Math.round(dollars * 100)) * 100_000n;
const range = (min: bigint, max: bigint) => ({ kind: "range" as const, minUnits: String(min), maxUnits: String(max) });
const FEE = 500;

test("only a full Stellar address passes, and a clear mistake is named while it is still typed", () => {
  const evm = "0x8f3a4be19d07c6a2f53e8b1d9473ce05a6b1d2e4";
  assert.equal(addressProblem(PREVIEW_ADDRESS, true), null);
  assert.equal(addressProblem(` ${PREVIEW_ADDRESS} `, true), null);
  assert.equal(addressProblem("", true), null);
  assert.equal(addressProblem("GD7QHL", false), null);
  assert.equal(addressProblem("GD7QHL", true), "not_stellar");
  assert.equal(addressProblem(evm, false), "not_stellar");
  // One wrong letter keeps the shape but breaks the checksum.
  assert.equal(addressProblem(PREVIEW_ADDRESS.replace("GD7Q", "GD7R"), false), "not_stellar");
  const say = (address: string) => problemText(causeV5Copy("en"), "not_stellar", "Binance", address);
  assert.match(say(evm), /Ethereum or BNB Chain/);
  assert.match(say("TJRabPrwbZy45sbavfcjinPJC18kjpRTv8"), /Tron/);
  assert.match(say("GD7QHL"), /56 characters/);
});

test("a memo is checked as the exchange prints it, and an M address needs none", () => {
  const muxed = new MuxedAccount(new Account(PREVIEW_ADDRESS, "0"), "48217730").accountId();
  assert.equal(memoProblem("48217730", PREVIEW_ADDRESS), null);
  assert.equal(memoProblem("", PREVIEW_ADDRESS), null);
  assert.equal(memoProblem("048217730", PREVIEW_ADDRESS), "memo_leading_zero");
  assert.equal(memoProblem("x".repeat(29), PREVIEW_ADDRESS), "memo_invalid");
  assert.equal(memoProblem("48217730", muxed), "memo_with_muxed");
});

test("the memo's own QR fills in a memo only, and anything else in it is refused", () => {
  assert.deepEqual(memoFromQr(" 48217730 ", "binance"), { memo: "48217730" });
  assert.deepEqual(memoFromQr("18446744073709551615", "binance"), { memo: "18446744073709551615" });
  assert.deepEqual(memoFromQr("18446744073709551616", "binance"), { problem: "memo_invalid" });
  assert.deepEqual(memoFromQr("0048217", "binance"), { problem: "memo_leading_zero" });
  assert.deepEqual(memoFromQr("salapi-cause", "other"), { memo: "salapi-cause" });
  assert.deepEqual(memoFromQr("x".repeat(28), "other"), { memo: "x".repeat(28) });
  assert.deepEqual(memoFromQr("x".repeat(29), "other"), { problem: "memo_invalid" });
  // Binance's memo is a number, so words from its QR mean the wrong code was scanned.
  for (const [text, exchange] of [["salapi-cause", "binance"], ["", "binance"], ["", "other"], ["https://exchange.example/m/1", "other"], ["12\n34", "other"], ["số 12", "other"]] as const)
    assert.deepEqual(memoFromQr(text, exchange), { problem: "memo_qr_other" }, text);
  const muxed = new MuxedAccount(new Account(PREVIEW_ADDRESS, "0"), "7").accountId();
  for (const text of [PREVIEW_ADDRESS, `web+stellar:pay?destination=${PREVIEW_ADDRESS}&memo=5`, muxed, "0x8f3a4be19d07c6a2f53e8b1d9473ce05a6b1d2e4"])
    for (const exchange of ["binance", "other"] as const) assert.deepEqual(memoFromQr(text, exchange), { problem: "memo_qr_address" }, text);
  assert.ok(isMemoCode("memo_qr_address") && isMemoCode("memo_qr_other") && !isMemoCode("no_account"));
});

test("a memo in the address field and an address missing on this network each say why", () => {
  const t = causeV5Copy("en");
  assert.match(problemText(t, "not_stellar", "Binance", "48217730"), /^This is a memo, not an address/);
  assert.match(problemText(t, "no_account", "your exchange", PREVIEW_ADDRESS, true), /Stellar Testnet.*Mainnet only/);
  assert.match(problemText(t, "no_account", "Binance", PREVIEW_ADDRESS), /no account at this address on Stellar yet/);
  assert.match(problemText(t, "no_trustline", "your exchange", PREVIEW_ADDRESS, true), /isn't set up to hold USDC on Stellar Testnet/);
  assert.match(problemText(t, "no_trustline", "Binance", PREVIEW_ADDRESS), /isn't set up to hold USDC/);
  // Where the fee and tips go there is no field to mend: never "copy it again" or "add the number".
  assert.match(problemText(t, "saved_address", "Binance"), /^The saved address at Binance can't receive USDC right now\. Nothing was sent there\. .*Personal/);
});

test("the amount someone types is what the exchange receives, between $15.00 and everything", () => {
  const rule = range(grossForArrival(MIN_WITHDRAW, FEE), usd(120));
  const limits = arrivalLimits(rule, FEE);
  assert.equal(limits.maxCents, usd(111.6));
  assert.equal(limits.half, usd(55.8));
  const fifty = amountPlan("50", rule, FEE);
  assert.equal(fifty.problem, null);
  assert.ok(fifty.arrive >= usd(50) && fifty.arrive - usd(50) < 10n, String(fifty.arrive));
  assert.equal(withdrawSplit(fifty.gross!, FEE).toCause, fifty.arrive);
  assert.equal(amountPlan("15", rule, FEE).gross, grossForArrival(MIN_WITHDRAW, FEE));
  assert.equal(amountPlan("14.99", rule, FEE).problem, "too_small");
  assert.equal(amountPlan("111.61", rule, FEE).problem, "too_much");
  assert.equal(amountPlan("", rule, FEE).problem, "empty");
  // "All" takes the whole pool, down to the last unit.
  assert.equal(amountPlan("111.60", rule, FEE).gross, usd(120));
});

test("less than $15.00 left can only be withdrawn whole, and half is offered only when it is $15.00 or more", () => {
  const last = range(usd(8), usd(8));
  assert.equal(arrivalLimits(last, FEE).onlyAll, true);
  assert.equal(amountPlan("", last, FEE).gross, usd(8));
  assert.equal(arrivalLimits(range(grossForArrival(MIN_WITHDRAW, FEE), usd(20)), FEE).half, null);
});

test("a withdrawal that failed or is still checked never counts as money that reached the exchange", () => {
  for (const state of ["failed", "checking", "not-sent"] as const) assert.equal(arrivedSince(previewView(state, "testnet").withdrawals, null), 0n, state);
  const sent = previewView("sent", "testnet");
  assert.equal(arrivedSince(sent.withdrawals, null), usd(15));
  assert.equal(arrivedSince(sent.withdrawals, sent.withdrawals[0].at), 0n);
  assert.equal(earlierFirst(sent, sent.withdrawals[0].address), null);
  assert.equal(earlierFirst(sent, "G".padEnd(56, "A"))?.id, sent.withdrawals[0].id);
});

test("another address starts without a memo; correcting a wrong one keeps it", () => {
  const other = Keypair.random().publicKey();
  const draft = { exchange: "binance" as const, address: PREVIEW_ADDRESS, memo: "48217730", noMemo: false };
  assert.equal(withAddress(draft, ` ${PREVIEW_ADDRESS} `).memo, "48217730", "the same account, pasted again");
  assert.deepEqual(withAddress({ ...draft, noMemo: true }, other), { exchange: "binance", address: other, memo: "", noMemo: false });
  assert.equal(withAddress({ ...draft, address: "" }, PREVIEW_ADDRESS).memo, "48217730", "the memo was typed first");
  assert.equal(withAddress({ ...draft, address: "0x8f3a4be19d07c6a2f53e8b1d9473ce05a6b1d2e4" }, PREVIEW_ADDRESS).memo, "48217730");
});

test("a lost answer is over only when the payment's row changes", async () => {
  const before = previewView("f1", "testnet"), sending = previewView("checking", "testnet"), sent = previewView("sent", "testnet");
  assert.equal(withdrawalMark(before), withdrawalMark(previewView("f1", "testnet")));
  assert.notEqual(withdrawalMark(sending), withdrawalMark(sent));
  assert.equal(withdrawalMark(previewView("f0", "testnet")), "");
  const actions = { reconcile: async () => ({ ok: true as const, view: before }) };
  assert.deepEqual(await readBack(actions, "v5-1", () => true), { ok: true, view: before });
  assert.deepEqual(await readBack(actions, "v5-1", () => false), { ok: false, code: "checking", view: before });
  assert.deepEqual(await readBack({ reconcile: async () => { throw new Error("offline"); } }, "v5-1", () => true), { ok: false, code: "checking" });
});

test("the preview adds up: donated is what is left, what was withdrawn and nothing else", () => {
  for (const state of PREVIEW_STATES) for (const network of ["testnet", "mainnet"] as const) {
    const view = previewView(state, network);
    const out = view.withdrawals.filter(row => row.state !== "failed").reduce((sum, row) => sum + BigInt(row.grossUnits), 0n);
    assert.equal(BigInt(view.poolUnits) + out, BigInt(view.donatedUnits), `${state} ${network}`);
    // Fee and tips that were claimed are in Personal, at the exchange, or on their way there.
    const { last, sentUnits, movedUnits, recordsAvailable } = view.income;
    if (!recordsAvailable) { assert.deepEqual([last, sentUnits, movedUnits], [null, "0", "0"], "unread sends say nothing"); continue; }
    const between = last?.state === "checking" || last?.state === "not_sent" ? BigInt(last.amountUnits!) : 0n;
    assert.equal(BigInt(sentUnits) + BigInt(movedUnits) + between, BigInt(view.share.claimedUnits), `${state} ${network}`);
    assert.ok(previewActions(state, network));
  }
});

test("the page is read again while anything on it is not known yet", () => {
  for (const state of PREVIEW_STATES) assert.equal(unknownYet(previewView(state, "testnet")), ["checking", "income-checking", "income-unread"].includes(state), state);
});

test("the page points at one next step, and never at one a stopped cause has closed", () => {
  const steps = (state: (typeof PREVIEW_STATES)[number]) => Object.values(shownSteps(previewView(state, "testnet"))).join();
  assert.equal(steps("f0"), "open,locked,locked");
  assert.equal(steps("checking"), "open,locked,locked");
  assert.equal(steps("not-sent"), "open,locked,locked", "photos wait until the money reached the exchange");
  assert.equal(steps("sent"), "open,open,locked");
  assert.equal(steps("f1"), "done,open,locked", "more is left to withdraw, and the photos come first");
  assert.equal(steps("f2"), "done,done,open");
  assert.equal(steps("moved"), "done,done,done");
  assert.equal(steps("again"), "done,open,locked");
  assert.equal(steps("frozen"), "locked,locked,locked");
  assert.equal(steps("frozen-held"), "locked,locked,locked");
  for (const held of ["frozen-held", "reviewing-held"] as const) {
    const view = previewView(held, "testnet");
    assert.deepEqual([view.withdrawals[0].state, view.can.send.allowed], ["not_sent", false], held);
  }
  assert.equal(steps("reviewing"), "done,open,locked");
  // Unread rows are not "nothing arrived": the server's own step stands.
  assert.equal(shownSteps({ ...previewView("f1", "testnet"), withdrawals: [], recordsAvailable: false }).proof, "open");
});

test("every sentence is there in four languages, with the same figures and no dash or test wording", () => {
  const slots = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(match => match[0]).sort().join();
  for (const [english, words] of [...Object.entries(CAUSE_V5_COPY), ...Object.entries(CAUSE_V5_GIVE_COPY), ...Object.entries(CAUSE_V5_REFUND_COPY), ...Object.entries(CAUSE_V5_RETURNS_COPY)]) {
    assert.equal(words.length, 3, english);
    for (const text of [english, ...words]) {
      assert.ok(text.trim(), english);
      assert.equal([...new Set(slots(text).split(","))].join(), [...new Set(slots(english).split(","))].join(), `${english} → ${text}`);
      assert.doesNotMatch(text, /[–—]|\bQA\b/, text);
    }
  }
});

test("Donate never promises a refund: those words are only on a cause whose refunds are open, and every sentence for donors is on a screen", () => {
  const read = (name: string) => readFileSync(new URL(`../components/${name}.tsx`, import.meta.url), "utf8");
  const donating = ["cause/DonorFeeInfo", "cause-v5/DonateAfter", "cause-v5/DonateScreen"].map(read).join("\n"), page = ["cause-v5/DonorScreen", "cause-v5/MoneyWent", "cause-v5/RefundCard"].map(read).join("\n");
  const screens = donating + page;
  assert.doesNotMatch(donating, /cause-v5-(?:refund|returns)/);
  for (const english of Object.keys(CAUSE_V5_RETURNS_COPY)) assert.ok((page + read("cause-v5/ManageScreen")).includes(JSON.stringify(english)), `unused: ${english}`);
  for (const english of Object.keys(CAUSE_V5_REFUND_COPY)) assert.ok(page.includes(JSON.stringify(english)), `unused: ${english}`);
  for (const english of Object.keys(CAUSE_V5_GIVE_COPY)) {
    assert.doesNotMatch(english, /refund|money back/i);
    assert.ok(screens.includes(JSON.stringify(english)), `unused: ${english}`);
  }
});

// Ariq, 24 Dec 2026: a Cause v5 pays one Salapi fee of 2%, and nothing of it goes to the Disaster Vault. Every file of its
// screens and words is read from its folder, so a new one is checked too. The screens drawn with their figures, and the
// stories behind the i's, are in e2e/cause-v5-fee.spec.ts.
test("nothing on a Cause v5's screens names the Vault, disaster relief or a 1% part, in any language", () => {
  const folder = (path: string) => readdirSync(new URL(`../${path}/`, import.meta.url)).filter(name => /\.tsx?$/.test(name)).map(name => `${path}/${name}`);
  // Comments may say how the contract splits it; `vault` in lower case is the name of its first part of 1%.
  const code = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\/\*[^]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "");
  const screens = folder("components/cause-v5"), words = folder("lib/i18n").filter(path => /\/cause-v5[^/]*$/.test(path) && !path.endsWith("cause-v5-rules.ts"));
  assert.ok(screens.length > 10 && words.length > 4, "the folders moved");
  for (const path of [...screens, ...words])
    assert.doesNotMatch(code(path), /Vault|disaster|tile-vault|"vault"|\/vault|(?<![\d.])1\s?%/, `${path}: a Cause v5 has one fee, "Salapi (2%)", its vault and salapi parts added up`);

  const story = appRequire()<typeof import("../components/screens/PrototypeFeeStory.tsx")>("@/components/screens/PrototypeFeeStory");
  for (const locale of ["en", "tl", "id", "vi"] as const) {
    const { guides, terms, olderTerms } = causeV5Rules(locale), told = JSON.stringify([guides, terms, olderTerms]), c = causeOrganizerCopy(locale);
    const slides = story.organizerFeeStory(c, true), older = story.organizerFeeStory(c);
    for (const text of [told, JSON.stringify(slides)]) assert.doesNotMatch(text, /vault|(?<![\d.])1\s?%/i, locale);
    // Create's i opens the story by its number: the slide left out comes after them all.
    assert.deepEqual([slides.length, slides[story.organizerStoryStart.platform].title], [older.length - 1, c("2% keeps Salapi going")], locale);
    const { story: first, cause, organizer } = story.organizerStoryStart;
    assert.deepEqual([first, organizer].map(start => slides[start].art), [first, organizer].map(start => older[start].art), locale);
    // The first drawing had a coin on its way to the disaster fund's safe.
    assert.match(slides[cause].art, /story-split-v5\.png$/, locale);
    // Every other cause pays the same 2%, and its story still says where the other half of it goes.
    assert.ok(older.some(slide => slide.title === c("The other half is for disaster aid")), locale);
    assert.doesNotMatch(JSON.stringify(older), /(?<![\d.])1\s?%/, locale);
    // What nobody takes in the year refunds are open is Salapi's, and the card, Learn and Terms say so.
    assert.match(causeV5RefundCopy(locale)("Take it by {date}. After that, it goes to Salapi."), /\{date\}.*Salapi\.$/, locale);
    for (const last of [guides[2].body[1], terms.paragraphs[2]]) assert.match(last, /Salapi\.$/, locale);
    // Donors of a stopped cause get back held tips, and never the 2% a tip paid when it was given (`donate` in the contract).
    // The other 2% in Terms and Docs is what a refund after the deadline pays.
    const stopped = causeV5RefundCopy(locale)("Your tips and the organizer's fee that were still held. Nothing is taken off now, but the 2% Salapi took from a tip when you gave it does not come back.");
    for (const [text, times] of [[guides[2].body[1], 1], [stopped, 1], [terms.paragraphs[2], 2], [docsCopy(locale, true).rules[0].body[3], 2]] as const)
      assert.equal(text.match(/2%/g)?.length, times, `${locale}: ${text}`);
  }
});

test("Learn and Terms explain Cause v5 only to a viewer who sees it, with the contract's own numbers, in every language", () => {
  const contract = readFileSync(new URL("../../contracts/cause-campaign-v5/src/lib.rs", import.meta.url), "utf8");
  // The rules these texts state. One of them changed in the contract means the texts change too.
  for (const rule of ["REFUND_DELAY_SECONDS: u64 = 60 * DAY", "REFUND_WINDOW_SECONDS: u64 = 365 * DAY", "FEE_BPS: u32 = 100", "MAX_ORGANIZER_FEE_BPS: u32 = 500"])
    assert.ok(contract.includes(`const ${rule};`), rule);
  for (const locale of ["en", "tl", "id", "vi"] as const) {
    const learn = learnGuidesCopy(locale, true), guides = learn.guides, usual = learnGuidesCopy(locale).guides;
    const terms = legalPage(locale, "terms", true).sections, usualTerms = legalPage(locale, "terms").sections;
    assert.equal(guides.length, usual.length + 3, locale);
    assert.equal(new Set(guides.map(guide => guide.title)).size, guides.length, "no two answers share a title");
    // The older answers stay word for word; the two that spoke for every cause say which causes they are about.
    assert.deepEqual(guides.slice(3).map(guide => guide.body[0]), usual.map(guide => guide.body[0]));
    assert.deepEqual(guides.slice(3).flatMap((guide, index) => guide.title === usual[index].title ? [] : [index]), [0, 5]);
    // The Vault's guide, which says new causes add nothing to it, is hidden with the Vault (lib/vault-key.ts); shown again it is the second.
    const longer = (hidden: boolean) => learnGuidesCopy(locale, true, hidden).guides.slice(3).flatMap((guide, index) =>
      guide.body.length === learnGuidesCopy(locale, false, hidden).guides[index].body.length ? [] : [index]);
    assert.deepEqual([longer(true), longer(false)], [[], [1]]);
    assert.equal(terms.length, usualTerms.length + 1, locale);
    const [before, after] = [usualTerms[1].paragraphs, terms[2].paragraphs];
    assert.deepEqual(after.slice(1), before.slice(1));
    // Only the first sentence changes: "New causes run on…" is no longer about these.
    const kept = before[0].slice(before[0].indexOf(". ") + 1);
    assert.ok(/ 0 (?:to|hanggang|sampai|đến) 5% /.test(kept) && after[0].endsWith(kept) && !after[0].startsWith(before[0].slice(0, before[0].indexOf(". "))), locale);
    // Terms names the older causes by date, three times: "need three donor ratings" read as if every cause does (Ariq, 26 Dec 2026).
    const { olderTerms, terms: { paragraphs: v5Terms } } = causeV5Rules(locale), older = { en: "created before 24 December 2026", tl: "ginawa bago ang Disyembre 24, 2026",
      id: "dibuat sebelum 24 Desember 2026", vi: "được tạo trước ngày 24 tháng 12 năm 2026" }[locale];
    for (const text of [olderTerms, v5Terms[3], before[3]]) assert.ok(text.includes(older), `${locale}: ${text}`);
    assert.doesNotMatch(olderTerms + before[3], /[–—]/, locale);
    // The date also covers D4 and D5, whose contracts take only the organizer's share, and causes that hold XLM.
    assert.match(olderTerms, /USDC.*XLM/, locale);
    const noFee = { en: "D4 causes and recurring D5 causes pay no Salapi fee", tl: "Walang fee ng Salapi ang mga D4 cause at mga recurring na D5 cause",
      id: "Galang dana D4 dan galang dana berulang D5 tidak dikenai biaya Salapi", vi: "Các mục đích gây quỹ D4 và gây quỹ định kỳ D5 không mất phí Salapi" }[locale];
    assert.ok(before[2].includes(noFee) && / 0 (?:to|hanggang|sampai|đến) 10%/.test(before[2]), locale);
    // How long a report holds the photos, as the server counts it.
    const days = String(REPORT_HOLD_SECONDS / 86_400n);
    assert.ok(guides[1].body[1].includes(days) && problemText(causeV5Copy(locale), "open_report", "").includes(days), `${locale}: ${days} days`);
    for (const text of [JSON.stringify(guides.slice(0, 3)), JSON.stringify(terms[1])]) {
      for (const number of ["60", "2%", "0–5%"]) assert.ok(text.includes(number), `${locale}: ${number}`);
      assert.doesNotMatch(text.replaceAll("0–5%", ""), /[–—]|\bQA\b|Binance|v5/i, locale);
    }
    // Nobody else reads a word of it, and Privacy is the same for everyone.
    assert.ok(!JSON.stringify([usual, usualTerms]).includes(guides[0].body[0]) && !JSON.stringify(usualTerms).includes(terms[1].heading), locale);
    assert.equal(legalPage(locale, "privacy", true), legalPage(locale, "privacy"));
  }
  // The USDC FAQ: one Salapi fee of 2%, and money out through an exchange as it is today, for organizers on Testnet only.
  const practice = { en: /practice exchange on Testnet/, tl: /Sa Testnet.*practice exchange/, id: /Di Testnet.*exchange latihan/, vi: /Trên Testnet.*sàn thử nghiệm/ };
  const fee = { en: "Salapi's fee is 2%", tl: "2% ang fee ng Salapi", id: "biaya Salapi 2%", vi: "phí của Salapi là 2%" };
  for (const locale of ["en", "tl", "id", "vi"] as const) {
    const answers = usdcFaqCopy(locale).guides.map(guide => guide.body.join(" "));
    assert.equal(answers.filter(answer => answer.includes(fee[locale])).length, 1, locale);
    assert.equal(answers.filter(answer => practice[locale].test(answer)).length, 1, locale);
    assert.match(learnGuidesCopy(locale, true).guides[0].body[1], /practice exchange|exchange latihan|sàn thử nghiệm/, locale);
  }
  const page = (path: string) => readFileSync(new URL(`../app/${path}/page.tsx`, import.meta.url), "utf8");
  for (const path of ["learn", "terms", "learn/usdc"]) assert.match(page(path), /causeV5=\{await causeV5ShownTo\(currentUserId\)\}/, path);
  assert.doesNotMatch(page("privacy"), /causeV5/);
});

test("the sample donor page adds up: what was given is what left plus what is still there", () => {
  for (const name of ["", "new", "goal", "way", "many", "closed", "frozen"]) {
    const view = giveView(name);
    assert.equal(BigInt(view.donatedUnits), BigInt(view.withdrawnUnits) + BigInt(view.poolUnits), name);
    for (const row of view.withdrawals ?? []) {
      assert.equal(BigInt(row.grossUnits), [row.arriveUnits, row.vaultUnits, row.salapiUnits, row.organizerUnits].reduce((sum, part) => sum + BigInt(part), 0n), name);
      assert.ok(row.at < GIVE_NOW);
    }
  }
});

test("the sample refunds add up", () => {
  for (const name of ["closed", "frozen", "frozen-more", "closed-done"]) {
    const status = refundStatus(name);
    assert.ok(status.ok);
    for (const refund of [status.offer, status.last?.state === "confirmed" ? status.last.receipt : null]) if (refund)
      assert.equal(BigInt(refund.payoutUnits), BigInt(refund.shareUnits) - BigInt(refund.vaultUnits) - BigInt(refund.salapiUnits) + BigInt(refund.incomeUnits), name);
  }
});

test("Testnet never names a real exchange or real money", () => {
  for (const locale of ["en", "tl", "id", "vi"] as const) {
    assert.doesNotMatch(exchangeName(causeV5Copy(locale), "binance", true), /Binance/);
    assert.equal(exchangeName(causeV5Copy(locale), "binance", false), "Binance");
  }
});

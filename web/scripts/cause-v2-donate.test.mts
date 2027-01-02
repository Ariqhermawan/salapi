import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formatCauseDate } from "../lib/cause-date.ts";
import { causeV2DonateAmount, causeV2DonateAnonymous, causeV2DonateGatePath, causeV2DonatePath, DONATE_AMOUNT_DRAFT, DONATE_MIN_CENTS, donateAmountCents } from "../lib/cause-v2-route.ts";
import { causeDonateScreenSplit, causeDonationCents, causeDonationShares, causeV2Finished, causeV2FundingOpen, causeV2ProgressPercent,
  causeV2Reach, causeV2StatusWord, causeDaysLeft, oneSalapiFee, preparedDonationMatches } from "../lib/cause-v2-view.ts";
import { causeV1DonationSplit } from "../lib/cause-v1-money.ts";
import { CAUSE_V42_COPY, causeCopy } from "../lib/i18n/cause-v42.ts";
import { donateTipDraft } from "../lib/send-asset.ts";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const hash = "a".repeat(64);

// v2-4 was created at 2026-11-30 22:54:51 UTC: 1 Dec 05:54 in Jakarta and 06:54 in Manila.
const CREATED = "1796079291";

test("cause dates follow the viewer's zone, so a cause created on 1 Dec WIB never reads 30 Nov", () => {
  assert.equal(formatCauseDate(CREATED, "en", { timeZone: "Asia/Jakarta" }), "1 Dec 2026");
  assert.equal(formatCauseDate(CREATED, "en", { timeZone: "Asia/Manila" }), "1 Dec 2026");
  assert.equal(formatCauseDate(CREATED, "en", { timeZone: "UTC" }), "30 Nov 2026");
  assert.equal(formatCauseDate(CREATED, "id", { timeZone: "Asia/Jakarta" }), "1 Des 2026");
  assert.equal(formatCauseDate(CREATED, "en", { timeZone: "Asia/Jakarta", withYear: false }), "1 Dec");
  assert.equal(formatCauseDate("0", "en"), "");
  assert.equal(formatCauseDate("not-a-number", "en"), "");
  // The page passes the viewer's zone; nothing on the cause or donate surface pins UTC again.
  for (const file of ["../components/screens/CauseV2DetailScreen.tsx", "../components/screens/CauseV2DonationScreen.tsx",
    "../components/cause/CauseParts.tsx", "../lib/cause-date.ts"])
    assert.doesNotMatch(source(file), /timeZone:\s*"UTC"/, file);
  assert.match(source("../components/cause/CauseParts.tsx"), /const timeZone = useViewerTimeZone\(\);[^]*?formatCauseDate\(seconds, locale, \{ withYear, withTime, timeZone: timeZone \?\? "UTC" \}\)/);
});

test("donate steps live on their own routes and a guest signs in before the amount form", () => {
  assert.equal(causeV2DonatePath("4"), "/donate/v2-4");
  assert.equal(causeV2DonatePath("4", "amount", { amount: "5" }), "/donate/v2-4?amount=5");
  assert.equal(causeV2DonatePath("4", "review", { amount: "12.50" }), "/donate/v2-4/review?amount=12.50");
  assert.equal(causeV2DonatePath("4", "success", { tx: hash, amount: "5" }), `/donate/v2-4/success?tx=${hash}`);
  assert.equal(causeV2DonatePath("4", "amount", { amount: "1e9" }), "/donate/v2-4");
  assert.equal(causeV2DonatePath("4", "success", { tx: "nope" }), "/donate/v2-4/success");
  // "Donate anonymously" outlives a reload, and ends with the gift.
  assert.equal(causeV2DonatePath("4", "amount", { amount: "5", anonymous: true }), "/donate/v2-4?amount=5&anon=1");
  assert.equal(causeV2DonatePath("4", "success", { tx: hash, anonymous: true }), `/donate/v2-4/success?tx=${hash}`);
  // A Review link cannot be confirmed by another session, so the guest returns to Amount with the amount kept.
  assert.equal(causeV2DonateGatePath("4", "review", { amount: "5" }), "/donate/v2-4?amount=5");
  assert.equal(causeV2DonateGatePath("4", "success", { tx: hash }), `/donate/v2-4/success?tx=${hash}`);
  // A page that hands over "Donate anonymously" gets it back after Sign in.
  assert.equal(causeV2DonateGatePath("4", "amount", { amount: "5", tx: hash, anonymous: true }), "/donate/v2-4?amount=5&anon=1");
  assert.equal(causeV2DonateAmount("10"), "10");
  assert.equal(causeV2DonateAmount("10.123"), undefined);
  assert.equal(causeV2DonateAmount(["10"]), undefined);

  const route = source("../components/screens/CauseV2DonationRoute.tsx");
  assert.match(route, /const account = await readAccountWallet\(\);\n\s+if \(!account\.ok && account\.code === "guest"\)\n\s+redirect\(`\/signin\?\$\{new URLSearchParams\(\{ next: causeV2DonateGatePath\(parsed\.routeId, step/);
  // The page hands "Donate anonymously" over, and the redirect keeps it, so an anonymous gift never comes back named.
  assert.match(route, /causeV2DonateGatePath\(parsed\.routeId, step, \{ amount, typed, anonymous, tx: transactionHash \}\)/);
  assert.match(source("../app/donate/[id]/(amount)/page.tsx"), /anonymous=\{causeV2DonateAnonymous\(anon\)\}/);
  assert.deepEqual(["1", "0", undefined, ["1", "1"], []].map(value => causeV2DonateAnonymous(value)), [true, false, false, true, false]);
  // The gate answers before the cause is awaited (its public read starts beside the session's), so a guest never sees
  // the amount form first.
  assert.ok(route.indexOf("redirect(`/signin") < route.indexOf("await detailRead"));
  const detailAlias = source("../app/cause/[id]/page.tsx");
  assert.match(detailAlias, /if \(donate === "1"\) redirect\(`\/donate\/\$\{id\}`\);/);
  for (const step of ["donate/[id]/(amount)/page.tsx", "donate/[id]/success/page.tsx"])
    assert.match(source(`../app/${step}`), /if \(\/\^v\[234\]-\/\.test\(id\)\)\n\s+return <CauseV2DonationRoute routeId=\{id\}/, step);
  // K2 (19 Dec 2026): one Donate screen; an old Review link opens it with its amount, and nothing on it is confirmed.
  assert.match(source("../app/donate/[id]/review/page.tsx"),
    /if \(\/\^v\[2345\]-\/\.test\(id\)\) redirect\(causeV2DonatePath\(id, "amount", \{ amount: causeV2DonateAmount\(amount\), anonymous: causeV2DonateAnonymous\(anon\) \}\)\);/);
  assert.doesNotMatch(source("../app/donate/[id]/review/page.tsx"), /CauseV2DonationRoute/);
  assert.match(source("../app/cause/[id]/donate/page.tsx"), /redirect\(causeV2DonatePath\(id, "amount"/);
  assert.match(source("../app/cause/[id]/donate/[step]/page.tsx"), /redirect\(causeV2DonatePath\(id, value,/);
  // [C2] A full route id builds its own deployment's steps; a bare id keeps meaning Cause v2.
  assert.equal(causeV2DonatePath("v3-4", "review", { amount: "5" }), "/donate/v3-4/review?amount=5");
  assert.equal(causeV2DonateGatePath("v3-4", "review", { amount: "5" }), "/donate/v3-4?amount=5");
  assert.equal(causeV2DonatePath("v2-4"), "/donate/v2-4");
  // The detail page's Donate opens the flow instead of scrolling to an inline form.
  const detail = source("../components/screens/CauseV2DetailScreen.tsx");
  assert.match(detail, /href=\{`\/donate\/\$\{savedId\}`\} data-testid="cause-v2-donate"/);
  assert.doesNotMatch(detail, /cause-v2-donation-usd|Support this cause/);
});

test("sample causes and their donate steps exist only in local preview", () => {
  for (const file of ["cause/[id]/page.tsx", "cause/[id]/feedback/page.tsx", "cause/[id]/report/page.tsx",
    "donate/[id]/(amount)/page.tsx", "donate/[id]/review/page.tsx", "donate/[id]/success/page.tsx"]) {
    const page = source(`../app/${file}`);
    assert.match(page, /if \(isLocalPreview && \(?PROTOTYPE_CAUSES\.some\(cause => cause\.id === id\)/, file);
    assert.doesNotMatch(page, /redirect\("\/campaigns\?mode=testnet"\)/, file);
  }
  assert.match(source("../components/screens/PrototypeDonationScreen.tsx"), /<Link href="\/causes">Browse causes<\/Link>/);
  assert.match(source("../app/cause/[id]/not-found.tsx"), /<CauseMissing \/>/);
  assert.match(source("../app/donate/[id]/not-found.tsx"), /<CauseMissing \/>/);
  assert.match(source("../components/CauseMissing.tsx"), /href="\/causes"/);
});

test("Review splits the typed USD amount by the exact on-chain fee shares and the parts add up", () => {
  // $10 with a 5% organizer fee: 1% vault, 1% platform, 5% organizer, 93% to the cause.
  const split = causeDonationCents(1000, { gross: "400000000", vault: "4000000", salapi: "4000000", organizer: "20000000" });
  assert.deepEqual(split, { youPay: 1000, vault: 10, salapi: 10, organizerFee: 50, campaignReceives: 930 });
  // An amount whose parts round: the four lines still sum to what the donor pays.
  const odd = causeDonationCents(333, { gross: "133200000", vault: "1332000", salapi: "1332000", organizer: "3996000" });
  assert.equal(odd.vault + odd.salapi + odd.organizerFee + odd.campaignReceives, 333);
  assert.deepEqual(causeDonationCents(0, { gross: "1", vault: "0", salapi: "0", organizer: "0" }),
    { youPay: 0, vault: 0, salapi: 0, organizerFee: 0, campaignReceives: 0 });
});

// Ariq, 25 Dec 2026: Salapi's fee is 2%, one row. The older contracts take it as two parts of 1%; the parts are added in units.
test("Salapi's one fee adds the contract's two parts before it is rounded to a cent, never two rounded cents", () => {
  const shown = (cents: number, bps = 0) => causeDonationCents(cents, oneSalapiFee(causeDonateScreenSplit(cents, bps))!);
  // $1.49: 1.49 cents twice is 2.98, so 3 cents; each part alone rounds to 1. $1.50: 1.5 twice is 3; each alone rounds to 2.
  for (const [cents, apart] of [[149, 2], [150, 4]] as const) {
    const parts = causeDonationCents(cents, causeDonateScreenSplit(cents, 0)!);
    assert.equal(parts.vault + parts.salapi, apart, `${cents}: what two rounded rows added up to`);
    assert.deepEqual(shown(cents), { youPay: cents, vault: 0, salapi: 3, organizerFee: 0, campaignReceives: cents - 3 });
  }
  for (let cents = 100; cents <= 2_000; cents += 1) for (const bps of [0, 250, 500]) {
    const split = causeDonateScreenSplit(cents, bps)!, one = oneSalapiFee(split)!, row = causeDonationCents(cents, one);
    assert.equal(BigInt(one.salapi), BigInt(split.vault) + BigInt(split.salapi), "the units are the contract's own");
    assert.deepEqual([one.gross, one.organizer], [split.gross, split.organizer]);
    assert.equal(row.salapi, Math.round(Number(one.salapi) / 100_000));
    assert.equal(row.salapi + row.organizerFee + row.campaignReceives, cents);
    assert.equal(causeDonationShares(one, "en").salapi, "2%");
  }
  assert.equal(oneSalapiFee(null), null);
});

test("each part's share comes from the exact chain split, shows a decimal only when needed and adds up to 100%", () => {
  // USDC units (7 decimals). Ariq's tester: $17 at a 2.5% organizer fee read "Cause receives 95%" (1623 of 1700 cents).
  const usd = (cents: bigint, bps: bigint) => { const gross = cents * 100_000n;
    return { gross: String(gross), organizer: String(gross * bps / 10_000n), vault: String(gross / 100n), salapi: String(gross / 100n) }; };
  assert.deepEqual(causeDonationShares(usd(1700n, 250n), "en"), { organizer: "2.5%", vault: "1%", salapi: "1%", cause: "95.5%" });
  assert.deepEqual(causeDonationShares(usd(1700n, 0n), "en"), { organizer: "0%", vault: "1%", salapi: "1%", cause: "98%" });
  assert.deepEqual(causeDonationShares(usd(1700n, 500n), "en"), { organizer: "5%", vault: "1%", salapi: "1%", cause: "93%" });
  // The decimal mark follows the app language.
  assert.equal(causeDonationShares(usd(1700n, 250n), "id").cause, "95,5%");
  assert.equal(causeDonationShares(usd(1700n, 250n), "vi").cause, "95,5%");
  assert.equal(causeDonationShares(usd(1700n, 250n), "tl").cause, "95.5%");
  // A gift whose parts are a stroop off a round share (the contract floors) still reads whole basis points, and the four
  // always add up to 100%: the cause gets what the fees leave.
  const odd = { gross: "123456789", organizer: String(123456789n * 250n / 10_000n), vault: "1234567", salapi: "1234567" };
  assert.deepEqual(causeDonationShares(odd, "en"), { organizer: "2.5%", vault: "1%", salapi: "1%", cause: "95.5%" });
  for (const bps of [0n, 1n, 125n, 250n, 333n, 500n, 1000n]) for (const cents of [1n, 17n, 333n, 1700n, 99_999n]) {
    const shares = causeDonationShares(usd(cents, bps), "en");
    const sum = Object.values(shares).reduce((total, label) => total + Math.round(Number(label.replace("%", "")) * 100), 0);
    assert.equal(sum, 10_000, `${cents} cents at ${bps} bps: ${JSON.stringify(shares)}`);
  }
});

test("the amount step validates on the client and never shows raw stroops", () => {
  const screen = source("../components/screens/CauseV2DonationScreen.tsx");
  const css = source("../components/screens/PrototypeDonationScreen.module.css");
  // A text field with a decimal keypad at 56px: no native stepper and no iOS focus zoom.
  assert.match(screen, /<input id="cause-donation-amount" data-testid="cause-v2-donation-amount"\n\s+inputMode="decimal"/);
  assert.doesNotMatch(screen, /type="number"/);
  assert.match(css, /\.amountInput :is\(input, \.roll\) \{[^}]*font-size: 56px/);
  assert.match(css, /\.amountInput :is\(input, \.roll\) \{ font-size: 52px; \}/);
  // Every size of the field is a size of the figure that rolls over it, and that figure is there only without focus.
  assert.doesNotMatch(css, /\.amountInput input \{/);
  assert.match(screen, /\{!typing && <div className=\{styles\.roll\}[^>]*><MoneyFlow value=\{figure\.shown \|\| "0"\} point=\{figure\.point\} \/><\/div>\}/);
  assert.match(screen, /const PRESETS = \[200, 500, 1000, 2000\];/);
  assert.match(screen, /const donateOff = tooSmall \|\| insufficient \|\| busy/);
  assert.match(screen, /data-testid="cause-v2-confirm-donation"\s+disabled=\{donateOff\}/);
  assert.match(screen, /t\("Enter \$1 or more\."\)/);
  assert.match(screen, /t\("That is more than your Salapi balance of \{balance\}\."/);
  // Add money goes through the Top up mark, so coming back pops to this Amount entry (prototype useAddMoney).
  assert.match(screen, /const addMoney = useAddMoney\(\(\) => \(\{ \.\.\.field\.carried, anonymous: anonymous \? "1" : "", tip: tipText, tipTyped \}\),/);
  assert.match(screen, /t\("Your wallet is empty"\)/);
  assert.match(screen, /t\("Your balance is under \$1"\)/);
  // Paused and ended causes say why instead of showing an active form.
  assert.match(screen, /t\("Donations are paused"\) : t\("This cause has ended"\)/);
  // Money is shown through the formatters, never as stroop integers.
  assert.doesNotMatch(screen, /stroops<\/|\} stroops|XLM stroops/);
  assert.match(screen, /const money = \(value: number\) => <MoneyFlow value=\{usd\(value\)\} animated=\{!typing\} \/>;/);
  assert.match(screen, /\{money\(split\?\.organizerFee \?\? 0\)\}/);
  const detail = source("../components/screens/CauseV2DetailScreen.tsx");
  assert.doesNotMatch(detail, /\} stroops|feeStroops\}/);
});

// C09 (tester feedback, 19 Dec 2026): a guest types an amount in Quick donate and the phone's Amount sheet too, under
// the same rules as the signed-in Donate, read from one place, and its button reads Donate as that screen's does.
test("a guest's typed amount follows the signed-in Donate's rules and its button reads Donate", () => {
  assert.ok(["", "5", "12.", "12.5", "123456789.99"].every(text => DONATE_AMOUNT_DRAFT.test(text)));
  assert.ok(!["1.234", "1234567890", "-1", "1e3", "$5", "5,5"].some(text => DONATE_AMOUNT_DRAFT.test(text)));
  assert.deepEqual(["", "12.", "7.5", "0.99", "1", "19.99"].map(donateAmountCents), [null, null, 750, 99, 100, 1999]);
  assert.equal(DONATE_MIN_CENTS, 100);
  const guest = source("../components/web/GuestDonate.tsx");
  assert.match(guest, /import \{ DONATE_AMOUNT_DRAFT, DONATE_MIN_CENTS, donateAmountCents \} from "@\/lib\/cause-v2-route";/);
  assert.match(guest, /const ready = cents !== null && cents >= DONATE_MIN_CENTS;/);
  assert.match(guest, /<AmountTapArea className=\{styles\.big\} \{\.\.\.figure\.row\}><span>\{typed\.symbol\}<\/span><input id=\{field\} data-testid="guest-donate-amount" inputMode="decimal"/);
  assert.match(guest, /typed\.accepts\(next, text => DONATE_AMOUNT_DRAFT\.test\(text\)\)\) typed\.edit\(next\);/);
  assert.match(guest, /t\("Enter \$1 or more\."\)/);
  assert.match(guest, /aria-disabled=\{!ready\} onClick=\{\(\) => \{ if \(ready\) setGate\(true\); \}\}>\n\s*\{t\("Donate"\)\}/);
  assert.doesNotMatch(guest, /Review donation/);
  // The gate's heading prints the typed amount as a heading does ($7.50, or Rp 150.000), and the sign-in link carries it:
  // the exact dollars, and what was typed.
  assert.match(guest, /\{ amount: typed\.local \? formatLocalText\(typed\.text, typed\.local\) : usdShort\(amount\) \}/);
  assert.match(guest, /onSignIn\(typed\.carried\)/);
  // The signed-in Donate reads the same rules.
  const screen = source("../components/screens/CauseV2DonationScreen.tsx");
  assert.match(screen, /DONATE_AMOUNT_DRAFT as AMOUNT_DRAFT, DONATE_MIN_CENTS, donateAmountCents as amountCents/);
  assert.match(screen, /const tooSmall = cents === null \|\| cents < DONATE_MIN_CENTS;/);
});

test("figures, status words and reach come from the verified campaign and the server clock", () => {
  const now = "1800000000";
  const config = { creator: "GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT", beneficiary: "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y",
    token: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC", organizerFeeBps: 500, recurring: false,
    fundingDeadline: String(1800000000 + 18 * 86_400 - 60) };
  const base = { state: "Funding" as const, paused: false, config, total: "862070000", netTotal: "862070000", goal: "1540000000", fundingClosedAt: "0", donorCount: 41 };
  assert.equal(causeV2FundingOpen(base, now), true);
  assert.equal(causeV2Finished(base, now), false);
  // Whole days, rounded down like the Causes list: a minute short of 18 days is 17.
  assert.deepEqual(causeV2Reach(base, now), { daysLeft: 17, lastDaySeconds: null, closedAt: null, donors: 41 });
  assert.equal(causeV2Reach({ ...base, config: { ...config, fundingDeadline: String(1800000000 + 18 * 86_400) } }, now).daysLeft, 18);
  assert.equal(causeV2ProgressPercent(base), 55.97);
  assert.equal(causeV2StatusWord(base, now), "Funding");
  assert.equal(causeV2StatusWord({ ...base, paused: true }, now), "Paused");
  // The deadline passed while the chain still reads Funding: the cause is closed to donations.
  const late = { ...base, config: { ...config, fundingDeadline: "1799999999" } };
  assert.equal(causeV2FundingOpen(late, now), false);
  assert.equal(causeV2StatusWord(late, now), "Awaiting proof");
  assert.equal(causeV2Finished({ ...base, netTotal: base.goal }, now), true);
  assert.equal(causeV2StatusWord({ ...base, state: "Approved" as const }, now), "Proof approved");
  assert.equal(causeV2StatusWord({ ...base, state: "Refundable" as const }, now), "Refunds open");
});

test("every cause and donate phrase has Tagalog, Indonesian and Vietnamese", () => {
  for (const [key, row] of Object.entries(CAUSE_V42_COPY)) {
    assert.equal(row.length, 3, key);
    for (const text of row) assert.ok(text.trim().length > 0, key);
    const names = (key.match(/\{\w+\}/g) ?? []).sort();
    for (const text of row) assert.deepEqual((text.match(/\{\w+\}/g) ?? []).sort(), names, `${key} → ${text}`);
  }
  assert.equal(causeCopy("tl")("Review donation"), "I-review ang donasyon");
  assert.equal(causeCopy("id")("Amount · USD"), "Jumlah · USD");
  assert.equal(causeCopy("en")("{n} days left", { n: 18 }), "18 days left");
  assert.equal(causeCopy("tl")("{n} days left", { n: 18 }), "18 araw na lang");
});

test("Donate checks the spendable balance (amount, then amount plus network fee) and answers a shortfall with a typed code", () => {
  const actions = source("../app/cause-v2-actions.ts");
  const prepare = actions.slice(actions.indexOf("export async function causeV2PrepareDonation"), actions.indexOf("export async function causeV2ConfirmDonation"));
  assert.match(prepare, /const beforeFee = spendShortfall\(amount, spending\.balance\);\n\s*if \(beforeFee\) return insufficientBalanceResult\(beforeFee\);/);
  assert.match(prepare, /spendShortfall\(amount, spending\.balance, BigInt\(prepared\.feeStroops\)\)/);
  assert.match(prepare, /insufficientBalanceResult\(unknownFeeShortfall\(spending\.balance\)\)/);
  assert.doesNotMatch(prepare, /Number\(amountUsd\)/, "USD cents are parsed as integers");
  const confirm = actions.slice(actions.indexOf("export async function causeV2ConfirmDonation"), actions.indexOf("export async function causeV2PrepareRelease"));
  assert.match(confirm, /submitFailure\(result\.error, \{ amountStroops: amount, feeStroops: BigInt\(intent\.feeStroops\), balance: fresh\?\.ok \? fresh\.balance : null \}\)/);
  assert.doesNotMatch(confirm, /pending: result\.pending, hash, link: txLink\(hash\), error: result\.error/, "a rejected submission is never passed through raw");
});

test("the Donate amount step names the limit or the reserve, and a balance rejection at Review is not shown as a receipt", () => {
  const screen = source("../components/screens/CauseV2DonationScreen.tsx");
  // The route's server-started read stands in for the first fetch only (perf round 4).
  assert.match(screen, /useSpendingBalance\(step === "success" \? null : "\/api\/account\/spending", harnessBalance, initialReads\?\.spending \?\? null\)/);
  assert.match(screen, /spendShortfall\(estimatedStroops, spendable, feeAllowance\)/);
  assert.match(screen, /lineForShortfall\(locale, gap, price, limit => t\("That is more than your Salapi balance of \{balance\}\.", \{ balance: limit \}\)\)/);
  assert.match(screen, /> usableStroops;/);
  assert.match(screen, /disabled=\{busy \|\| presetOff\(value\)\}/);
  // Only ok, or a submission still pending with its hash, opens Success; a balance rejection is handled first.
  const send = screen.slice(screen.indexOf("const send = async ("));
  assert.ok(send.indexOf("if (isInsufficientBalance(result)) {") < send.indexOf("if (hash && \"pending\" in result && result.pending === true) { settling(hash); return; }"));
  assert.doesNotMatch(screen, /Number\(BigInt\(availableStroops\)\) \/ 10_000_000 \* price/, "balance cents come from bigint stroops");
});

test("a Donate confirm rejected with a hash but not pending (tx_insufficient_fee) stays on Donate and never opens Success", () => {
  const screen = source("../components/screens/CauseV2DonationScreen.tsx");
  const start = screen.indexOf("const send = async (");
  const confirm = screen.slice(start, screen.indexOf("\n  const ", start + 10));
  // The only Success paths: ok, or pending === true with a hash (or the recovery read of a pending operation).
  // Only a confirmed result hands its receipt to Success; a pending hash never does.
  assert.deepEqual(confirm.match(/toSuccess\([^)]*\)/g), ["toSuccess(hash, prepared)", "toSuccess(result.hash, prepared, result)"]);
  assert.match(confirm, /const settling = \(hash: string\) => \{ toSuccess\(hash, prepared\); if \(tipUsd\) setTip\(\{ state: "held", usd: tipUsd \}\); \};/);
  assert.deepEqual(confirm.match(/settling\([\w.]+\)/g), ["settling(hash)", "settling(pending.pending.transactionHash)", "settling(pending.pending.transactionHash)"]);
  assert.match(confirm, /if \(hash && "pending" in result && result\.pending === true\) \{ settling\(hash\); return; \}/);
  assert.match(confirm, /if \(hash\) \{ setPreview\(null\); setRecoveryError\(t\.text\(balanceMessage\(locale, result\.error\)\)\); return; \}/);
  // A lost answer is read back by its review (causeV2CheckDonation) through the same answer, never Confirmed again.
  assert.equal(confirm.match(/causeV2ConfirmDonation\(/g)?.length, 1);
  assert.match(confirm, /if \(earlier\?\.ok && earlier\.donation\) \{ markDonating\(routeId, null\); await answer\(earlier\.donation\); return; \}/);
  // The server answers tx_insufficient_fee with a sentence, pending false, and its hash.
  const actions = source("../app/cause-v2-actions.ts");
  const submit = actions.slice(actions.indexOf("export async function causeV2ConfirmDonation"), actions.indexOf("export async function causeV2PrepareRelease"));
  assert.match(submit, /pending: false as const, hash, link: txLink\(hash\)/);
});

test("every screen counts whole days left the same way, rounded down (prototype: 7.7 hours left is the Last day)", () => {
  const now = "1800000000";
  assert.equal(causeDaysLeft(String(1800000000 + 18 * 86_400 - 60), now), 17);
  assert.equal(causeDaysLeft(String(1800000000 + 18 * 86_400), now), 18);
  assert.equal(causeDaysLeft(String(1800000000 + 7.7 * 3600), now), 0);
  assert.equal(causeDaysLeft("1799999999", now), 0);
  // The Causes list (floor inline), the Home peek and the Cause v1 page use the same rule; none rounds up.
  assert.ok(source("../components/screens/CauseV1CausesScreen.tsx").includes("Number(remainingSeconds / 86_400n)"));
  assert.ok(source("../components/CausePeek.tsx").includes("causeDaysLeft(cause.fundingDeadline, now)"));
  assert.ok(source("../components/screens/CauseV1DetailScreen.tsx").includes("Math.floor(remainingMs / 86_400_000)"));
  for (const path of ["../components/CausePeek.tsx", "../components/screens/CauseV1DetailScreen.tsx", "../lib/cause-v2-view.ts"]) {
    const text = source(path);
    assert.ok(!text.includes("86_399n") && !text.includes("Math.ceil(remainingMs"), path);
  }
});

// K2 (Ariq, 19 Dec 2026): the fees show while the amount is typed, from the contract's own rule; Donate refuses a
// prepared intent whose dollars or split differ from those rows, so the donor confirms exactly what they read.
test("Donate's rows are the contract's split of the typed cents, and a prepared intent must match them to be sent", () => {
  assert.deepEqual(causeDonateScreenSplit(1000, 500), { gross: "100000000", vault: "1000000", salapi: "1000000", organizer: "5000000", net: "93000000" });
  // A cause with no organizer fee: the row reads $0.00 and the cause gets 98%.
  assert.deepEqual(causeDonateScreenSplit(1000, 0), { gross: "100000000", vault: "1000000", salapi: "1000000", organizer: "0", net: "98000000" });
  for (const bad of [0, -1, 1.5, Number.NaN]) assert.equal(causeDonateScreenSplit(bad, 500), null, String(bad));
  assert.equal(causeDonateScreenSplit(1000, 125), null, "a fee the contract refuses");
  // The same numbers as the server's split (app/cause-v2-actions.ts causeV1DonationSplit) for every amount and fee.
  for (const bps of [0, 50, 250, 450, 500]) for (const cents of [100, 101, 333, 1700, 99_999]) {
    const server = causeV1DonationSplit(BigInt(cents) * 100_000n, bps);
    assert.deepEqual(causeDonateScreenSplit(cents, bps), { gross: String(server.gross), vault: String(server.vault), salapi: String(server.salapi),
      organizer: String(server.organizer), net: String(server.net) }, `${cents} at ${bps}`);
  }
  const shown = { cents: 1000, organizerFeeBps: 500, usdc: true };
  const prepared = { amountUsd: "10.00", amountStroops: "100000000", vaultFeeStroops: "1000000", salapiFeeStroops: "1000000",
    organizerFeeStroops: "5000000", netStroops: "93000000" };
  assert.equal(preparedDonationMatches(prepared, shown), true);
  assert.equal(preparedDonationMatches({ ...prepared, amountUsd: "11.00" }, shown), false, "other dollars");
  assert.equal(preparedDonationMatches({ ...prepared, amountUsd: "10" }, shown), false, "not the server's shape");
  assert.equal(preparedDonationMatches({ ...prepared, organizerFeeStroops: "6000000", netStroops: "92000000" }, shown), false, "another fee");
  assert.equal(preparedDonationMatches({ ...prepared, netStroops: "93000001" }, shown), false, "parts that do not add up");
  assert.equal(preparedDonationMatches({ ...prepared, amountStroops: "-1" }, shown), false);
  assert.equal(preparedDonationMatches(prepared, { ...shown, organizerFeeBps: 0 }), false, "the fee on screen changed");
  // An XLM cause is priced at the server's quote: its units differ from the USD rows, its shares may not.
  const xlm = { amountUsd: "10.00", amountStroops: "400000000", vaultFeeStroops: "4000000", salapiFeeStroops: "4000000",
    organizerFeeStroops: "20000000", netStroops: "372000000" };
  assert.equal(preparedDonationMatches(xlm, { ...shown, usdc: false }), true);
  assert.equal(preparedDonationMatches(xlm, shown), false, "USDC is exact");
  assert.equal(preparedDonationMatches({ ...xlm, organizerFeeStroops: "40000000", netStroops: "352000000" }, { ...shown, usdc: false }), false);
  // The screen refuses a mismatch before Confirm: the intent is given up and nothing is sent.
  const screen = source("../components/screens/CauseV2DonationScreen.tsx");
  const donate = screen.slice(screen.indexOf("const donate = async () => {"));
  assert.ok(donate.indexOf("preparedDonationMatches(result, { cents, organizerFeeBps, usdc: usdcCause })") < donate.indexOf("await send(prepared, tipUsd, passkey)"));
  assert.match(donate, /void causeV2CancelDonation\(result\.intentId\)\.catch\(\(\) => undefined\);\n\s+setRecoveryError\(t\("The prepared donation does not match this screen\. Nothing was sent\."\)\);/);
});

// K1: the donor's extra tip is typed by hand from $1, chips $1 $2 $5 $10 (Ariq, 19 Dec 2026). A tip is a Send: the server
// keeps Send's own $1 rule (usdcSendUnits) with no tip exception.
test("an extra tip is typed in USD from $1, in exact USDC units, and the server keeps Send's own range", () => {
  assert.match(source("../components/cause/DonateTipSheet.tsx"), /const DONATE_TIP_PRESETS = \["1", "2", "5", "10"\] as const;/);
  for (const chip of ["1", "2", "5", "10"]) assert.ok(donateTipDraft(chip), chip);
  assert.deepEqual(donateTipDraft("1"), { usd: "1.00", units: 10_000_000n });
  assert.deepEqual(donateTipDraft("1.25"), { usd: "1.25", units: 12_500_000n });
  for (const bad of ["", "0", "0.5", "0.99", "abc", "-1", "1.234"]) assert.equal(donateTipDraft(bad), null, bad);
  const actions = source("../app/actions.ts");
  assert.match(actions, /if \(amount < USDC_SEND_MIN_UNITS \|\| amount > USDC_SEND_MAX_UNITS\) return null;/);
  assert.match(actions, /const amountUnits = usdcSendUnits\(usd\);/);
  assert.doesNotMatch(actions + source("../lib/send-asset.ts"), /USDC_TIP_MIN_UNITS|usdcTipUnits/, "no tip exception");
  // Donate checks the balance for the donation and the tip together before anything is prepared.
  assert.match(source("../components/screens/CauseV2DonationScreen.tsx"), /usdcSpendCheck\(\{ amountUnits: usdcAmount \+ tipUnits,/);
  // Unsponsored, the tip's own transaction fee is reserved too.
  assert.match(source("../components/screens/CauseV2DonationScreen.tsx"), /feeStroops: feeSponsored \? 0n : feeAllowance \* \(tipUnits > 0n \? 2n : 1n\) \}/);
});

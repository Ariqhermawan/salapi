// Tip the organizer (owner request, 5 Dec 2026; organizer_tips, 20261205120000). The profile's Tip button opens the tip
// flow (never a cause's donate screen); the tip is a username Send whose saved review binds the tip context; a row is
// written only after the transfer is confirmed on chain, once per hash; the public history never carries a name, photo,
// wallet or hash for an Anonymous tip; and the totals add up. The server modules are the real ones, with their
// database, session and wallet reads replaced: no database, network or session is touched.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as sdk from "@stellar/stellar-sdk";
import { tipSplit } from "../lib/cause-v5-money.ts";
import * as tip from "../lib/organizer-tip.ts";
import { donateTipDraft } from "../lib/send-asset.ts";
import { anonymousTip, cardKindLabel, receiptTitle } from "../lib/activity-receipt.ts";
import { ORGANIZER_PROFILE_COPY } from "../lib/i18n/organizer-profile.ts";
import { ORGANIZER_TIP_COPY } from "../lib/i18n/organizer-tip.ts";
import { XLM_ACTIVITY_ASSET, USDC_ACTIVITY_ASSET, type WalletActivityItem } from "../lib/wallet-activity.ts";
import { appRequire } from "./app-require.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

const owner = "00000000-0000-4000-8000-000000000001";
const organizer = sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32, 41)).publicKey();
const tipper = sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32, 42)).publicKey();
const shy = sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32, 43)).publicKey();
const hash = "a".repeat(64);
const otherHash = "b".repeat(64);
const intentId = "11111111-1111-4111-8111-111111111111";

// ── The button and the flow ──────────────────────────────────────────────────────────────────────────────────────

test("the organizer profile's button is Tip, opens the tip flow (not a cause), and is hidden on your own profile and without a wallet", () => {
  const screen = read("../components/screens/OrganizerProfileScreen.tsx");
  assert.match(screen, /\{tipHref && !donor && <Link className=\{styles\.donate\} href=\{tipHref\} data-testid="organizer-tip"><RiHandHeartLine size=\{18\} aria-hidden="true" \/>\{c\("Tip"\)\}<\/Link>\}/);
  // Drawn until the tips read answers, so it never appears late and resizes Follow (owner, 13 Dec 2026); hidden once it
  // says tips cannot be told apart. The loading frame (`pending`, no wallet yet) draws it too.
  assert.match(screen, /const tipHref = preview \|\| \(!address && !pending\) \|\| ownProfile \|\| tipsReady === false \? null/);
  // A guest goes to sign-in and comes back to the tip page; everyone else opens /organizer/<handle>/tip.
  assert.match(screen, /follow\.viewer === "guest" \? `\/signin\?\$\{new URLSearchParams\(\{ next: `\/organizer\/\$\{handle\}\/tip` \}\)\}` : `\/organizer\/\$\{handle\}\/tip`/);
  assert.doesNotMatch(screen, /c\("Donate"\)|causeV2DonatePath|causeV1DonationPath|current\?\.donate/);
  // The order in the action row stays Follow, Tip, report flag.
  assert.ok(screen.indexOf("className={styles.follow}") < screen.indexOf('data-testid="organizer-tip"'));
  assert.ok(screen.indexOf('data-testid="organizer-tip"') < screen.indexOf("className={styles.flag}"));
  // The tip page signs a guest in with next back to the tip page itself (a direct link too), and reads the Send asset on
  // the server.
  const page = read("../app/organizer/[username]/tip/page.tsx");
  assert.match(page, /await requireWalletSession\(`\/organizer\/\$\{handle\}\/tip`\);/);
  assert.match(page, /if \(await viewerSendAsset\(\) === "USDC"\)/);
  assert.match(page, /resolved = await resolveUsernameWallet\(handle\);/);
  // The E2E harness organizer (e2e/organizer-tip.spec.ts) exists on the development and CI E2E servers only.
  assert.match(page, /const harnessWallet = harnessTipOrganizer\(handle\);/);
  assert.match(page, /if \(!harnessWallet && !await organizerTipsReady\(\)\) return/);
  assert.match(read("../lib/server/e2eHarness.ts"), /return causeV2HarnessEnabled\(\) && handle === HARNESS_TIP_HANDLE \? HARNESS_TIP_WALLET : null;/);
});

test("the tip screen fits a phone: a header and a Done that name no one, and a checked tip still says it went through", () => {
  // Owner check, 5 Dec 2026 (iPhone 15, 393 px): "Beri tip ke @…" clipped the header and "Back to @…" overflowed its half
  // of the receipt bar. e2e/organizer-tip.spec.ts measures both in every language.
  const screen = read("../components/screens/TipScreen.tsx");
  assert.match(screen, /: c\("Tip"\)\} backLabel=\{c\("Back"\)\}/);
  assert.doesNotMatch(screen, /c\("Tip @\{handle\}"|c\("Back to @\{handle\}"/);
  assert.deepEqual(ORGANIZER_TIP_COPY.Tip, ORGANIZER_PROFILE_COPY.Tip);
  // Owner pick (POV 7 board G4, 13 Dec 2026): a confirmed tip ends on the donation's Thank you template, not a receipt.
  // Done names no one, and a tip confirmed by "Check submitted tip" (no amount in this tab) still thanks without one.
  assert.match(screen, /return <TipThanks c=\{c\} handle=\{handle\}[^>]*amount=\{shown\}/);
  assert.doesNotMatch(screen, /WalletReceipt/);
  const thanks = read("../components/organizer/TipThanks.tsx");
  assert.match(thanks, /<ThanksBadge \/>/);
  assert.match(thanks, /data-testid="tip-done" onClick=\{onDone\}>\{c\("Done"\)\}/);
  assert.match(thanks, /\{amount && <p className=\{styles\.giftAmount\}>/);
  // Owner decision (13 Dec 2026): a USDC tip goes through the tip router, so its card says the organizer's 98% and draws
  // Salapi's column with its one fee of 2%, as the donation's does; an XLM tip (sent whole) keeps "Organizer · 100%" and no column.
  assert.match(thanks, /organizerGets \? c\("Organizer · 98%"\) : c\("Organizer · 100%"\)/);
  assert.match(thanks, /\{organizerGets && <div><small>Salapi<\/small>.*\{c\("Gets 2% of this tip"\)\}/);
  assert.match(screen, /const organizerGets = shown && done\.routed \? formatUsdcList\(tipRouterSplit\(BigInt\(done\.units\)\)\.organizer\) : null;/);
});

test("Tip reads as the owner asked in every language", () => {
  assert.deepEqual(ORGANIZER_PROFILE_COPY.Tip, ["Tip", "Beri tip", "Tặng tip"]);
  for (const [phrase, row] of [...Object.entries(ORGANIZER_PROFILE_COPY), ...Object.entries(ORGANIZER_TIP_COPY)])
    for (const [index, text] of row.entries()) {
      for (const name of phrase.match(/\{\w+\}/g) ?? []) assert.ok(text.includes(name), `${phrase} [${index}] keeps ${name}`);
      assert.ok(text.trim(), `${phrase} [${index}]`);
    }
});

test("\"Tip anonymously\" and its lines read in all 4 languages", () => {
  assert.deepEqual([...ORGANIZER_TIP_COPY["Tip anonymously"]], ["Mag-tip bilang anonymous", "Tip sebagai anonim", "Tặng tip ẩn danh"]);
  for (const key of ["@{name} and your profile photo show in @{handle}’s public tips.",
    "Your @username is hidden in @{handle}’s public tips. Stellar transactions are public."] as const)
    for (const line of ORGANIZER_TIP_COPY[key] as readonly string[]) assert.ok(line.trim() && line !== key, key);
});

test("the tip screen uses Send's amount card and presets, binds the display choice into the review, and starts with \"Tip anonymously\" unticked", () => {
  const screen = read("../components/screens/TipScreen.tsx");
  assert.match(screen, /const PRESETS = \["2", "5", "10", "20"\];/);
  assert.match(screen, /<AmountCard id="tip-amount"/);
  // Owner decision (7 Dec 2026): unticked by default, so a tipper with a @username is named; ticked is Anonymous.
  assert.match(screen, /const \[anonymous, setAnonymous\] = useState\(false\);/);
  assert.match(screen, /const named = !anonymous && !!mine;/);
  // The first review is prepared with that choice, so an unticked box asks the server for showUsername = true.
  assert.match(screen, /function reviewTip\(show: boolean = named, replacing: Review \| null = null\)/);
  assert.match(screen, /prepareOrganizerTip\(handle, [^\n]+, address, show\)/);
  assert.match(screen, /<strong>\{c\("Tip anonymously"\)\}<\/strong>/);
  // Review is a page on Donate's Review template (owner check, 13 Dec 2026: the same split as Donate, on one screen): You
  // pay, From the Salapi balance, To @organizer with their photo and what they receive, Salapi's one fee of 2%
  // (an XLM tip: a free platform fee), and Donate's send line; Confirm sits in the pinned bar.
  assert.doesNotMatch(screen, /WalletSheet/);
  assert.match(screen, /import donate from "\.\/PrototypeDonationScreen\.module\.css";/);
  assert.match(screen, /<div className=\{`\$\{donate\.screen\} \$\{donate\.review\} \$\{styles\.webTip\}`\} data-testid="tip-review" data-tip-screen="review" data-one-page="" \{\.\.\.webAttrs\(web\)\}>/);
  for (const phrase of ['cc("You pay")', 'c("From")', 'cc("Salapi balance")', 'c("To")', "photoUrl={organizerPhoto}", "donate.causeReceives", 'cc("Arrives instantly.")',
    'routedSplit ? "98%" : "100%"', '<strong>Salapi</strong><small>{cc("Platform fee")}</small>', 'formatUsdcExact(routedSplit.vault + routedSplit.salapi)}<small>2%</small>', 'c("Free")', 'cc("You send {usdc} USDC on Stellar Testnet. Network fee · Paid by Salapi."',
    '<CtaBar approves={`${review.asset} ${review.units} ${review.routed} ${feeInfo}`}><WalletButton busy={pending} disabled={pending || !mineChecked || balanceChecking} onClick={confirmTip}>{c("Confirm tip")}</WalletButton></CtaBar>'])
    assert.ok(screen.includes(phrase), phrase);
  // Its i opens Donate's platform story: all of a new tip's 2% is Salapi's. Only the receipt of a tip before 25 Dec 2026
  // says that half of it went to the aid fund.
  assert.match(screen, /<DonorFeeInfo open=\{feeInfo \? "platform" : null\} onClose=\{\(\) => setFeeInfo\(false\)\} tip="new" \/>/);
  assert.match(read("../components/cause/DonorFeeInfo.tsx"), /: tip === "new" \? f\("It pays the developers[^"]+"\)\s+: tip \? f\("Half pays the team who build Salapi[^"]+On this earlier tip, the other half goes to Salapi's disaster aid fund\./);
  assert.match(read("../components/screens/TransferActivityDetail.tsx"), /tip=\{tipParts \? receipt\.tip\?\.vaultUnits === "0" \? "new" : "old" : undefined\}/);
  // The box is the opposite of the saved review's showUsername; without a username it is disabled, with the
  // claim-username hint back to this tip.
  assert.match(screen, /checked=\{mine \? !review\.showUsername : anonymous\} disabled=\{!mine \|\| pending\}/);
  assert.match(screen, /href=\{`\/username\?\$\{new URLSearchParams\(\{ next: `\$\{profile\}\/tip` \}\)\}`\}>\{c\("Claim a username to show it\."\)\}/);
  // Changing the choice prepares the tip again: it is part of the saved review.
  // Ticking "Tip anonymously" prepares the review again with showUsername = false; unticking, with true.
  assert.match(screen, /onChange=\{event => \{ setAnonymous\(event\.target\.checked\); reviewTip\(!event\.target\.checked, review\); \}\}/);
  // A named line only when the saved review says so; Anonymous wording otherwise.
  assert.match(screen, /review\.showUsername \? c\("@\{name\} and your profile photo show in @\{handle\}’s public tips\.", \{ name: mine, handle \}\)/);
  // You can't tip yourself.
  assert.match(screen, /const self = mine === handle;/);
  assert.match(screen, /c\("You can't tip yourself\."\)/);
  // The SendScreen is untouched by tips: it never names a context.
  assert.doesNotMatch(read("../components/screens/SendScreen.tsx"), /context|organizer-tip/i);
});

test("a USDC tip while Salapi pays the network fee is not checked against the wallet's XLM, exactly as on Send", () => {
  // NETWORK_FEE_SPONSOR_MODE=on (docs/usdc-migration/FEE-SPONSORSHIP.md): a sponsored wallet holds 0 XLM, so checking the
  // fee estimate against it disabled "Review tip" with "Network fees are running low" while the server would sponsor it.
  const page = read("../app/organizer/[username]/tip/page.tsx");
  assert.match(page, /sendAsset="USDC"[^>]*networkFeeSponsored=\{networkFeeSponsored\(\)\} \/>;/);
  assert.match(page, /return <TipScreen handle=\{handle\} address=\{resolved\} harnessBalance=\{harnessBalance\} \/>;/);
  const screen = read("../components/screens/TipScreen.tsx");
  assert.match(screen, /const feeSponsored = usdcMode && networkFeeSponsored;/);
  assert.match(screen, /usdcSpendCheck\(\{ [^\n]*feeStroops: balance && !feeSponsored \? fee : 0n \}\)/);
  // Review says so in Donate's send line, and names no XLM.
  assert.match(screen, /review\.asset === "USDC" \? feeSponsored\s+\? cc\("You send \{usdc\} USDC on Stellar Testnet\. Network fee · Paid by Salapi\.", \{ usdc \}\)/);
  assert.doesNotMatch(screen, /process\.env/);
});

// ── The tip context ──────────────────────────────────────────────────────────────────────────────────────────────

test("the tip context is exactly a kind, the organizer wallet and the display choice, and must match on confirm", () => {
  assert.deepEqual(tip.tipContext(organizer, true), { kind: "tip", organizerWallet: organizer, showUsername: true });
  assert.throws(() => tip.tipContext("not-a-wallet", true));
  assert.equal(tip.parseSendContext(undefined), undefined);
  for (const bad of [null, "tip", [], { kind: "tip", organizerWallet: organizer }, { kind: "tip", organizerWallet: organizer, showUsername: true, x: 1 },
    { kind: "donate", organizerWallet: organizer, showUsername: true }, { kind: "tip", organizerWallet: "G", showUsername: true },
    { kind: "tip", organizerWallet: organizer, showUsername: 1 }]) assert.equal(tip.parseSendContext(bad), null, JSON.stringify(bad));
  const reviewed = tip.tipContext(organizer, false);
  assert.equal(tip.sendContextMatches(reviewed, reviewed, organizer), true);
  assert.equal(tip.sendContextMatches(undefined, undefined, organizer), true, "a plain Send stays a plain Send");
  assert.equal(tip.sendContextMatches(reviewed, undefined, organizer), false, "a tip is never confirmed as a plain Send");
  assert.equal(tip.sendContextMatches(undefined, reviewed, organizer), false, "a plain Send is never confirmed as a tip");
  assert.equal(tip.sendContextMatches(reviewed, tip.tipContext(organizer, true), organizer), false);
  assert.equal(tip.sendContextMatches(reviewed, reviewed, tipper), false, "the transfer must go to the organizer");
  assert.equal(tip.sendContextMatches(tip.tipContext(tipper, false), reviewed, organizer), false);
});

type ActionCalls = { prepare: unknown[][]; confirm: unknown[][]; record: unknown[]; status: string[]; receipts: string[]; consumed: unknown[][]; saved: string[] };
function tipActions(options: { handle?: string | null; confirm?: unknown; status?: unknown; receipt?: unknown; intent?: unknown; preparedHash?: string | null; record?: unknown; ready?: boolean } = {}) {
  const calls: ActionCalls = { prepare: [], confirm: [], record: [], status: [], receipts: [], consumed: [], saved: [] };
  const api = appRequire({ stubs: {
    "@/app/actions": {
      async myHandle() { return options.handle === undefined ? "reader" : options.handle; },
      async prepareUsernameSend(...args: unknown[]) { calls.prepare.push(args); return { ok: true, intentId, recipient: organizer, amountStroops: "50000000", feeStroops: "100", sender: tipper }; },
      async confirmUsernameSend(...args: unknown[]) { calls.confirm.push(args); return options.confirm ?? { ok: true, to: organizer, hash, link: `https://x/${hash}`, amountStroops: "50000000", tipId: intentId }; },
      async checkSubmittedTransaction(value: string) { calls.status.push(value); return options.status ?? { ok: true, hash: value, link: `https://x/${value}` }; },
      async checkSendReceipt(id: string) { calls.receipts.push(id); return options.receipt ?? { ok: false, pending: true, hash, error: "Pending" }; },
    },
    "@/lib/server/confirmationIntent": {
      async readConsumedConfirmationIntent(...args: unknown[]) { calls.consumed.push(args); return options.intent === undefined ? {
        id: intentId, ownerId: owner, walletAddress: tipper, transactionXdr: "saved-xdr", feeStroops: "100",
        payload: { network: "Testnet", username: "readers_club", sender: tipper, recipient: organizer, amountStroops: "50000000", context: tip.tipContext(organizer, false) },
      } : options.intent; },
    },
    "@/lib/server/actionErrors": { noteActionFailure() {} },
    "@/lib/server/organizerTips": {
      async organizerTipsReady() { return options.ready ?? true; },
      async isSavedTransaction(xdr: string, networkHash: string) { calls.saved.push(networkHash); return xdr === "saved-xdr" && networkHash === (options.preparedHash === undefined ? hash : options.preparedHash); },
      async recordOrganizerTip(input: unknown) { calls.record.push(input); return options.record === undefined ? { id: intentId } : options.record; },
    },
  } })<{
    prepareOrganizerTip(...args: unknown[]): Promise<Record<string, unknown>>;
    confirmOrganizerTip(...args: unknown[]): Promise<Record<string, unknown>>;
    checkSubmittedOrganizerTip(...args: unknown[]): Promise<Record<string, unknown>>;
  }>("@/app/organizer-tip-actions");
  return { api, calls };
}

test("a tip review passes the tip context, with the organizer as the reviewed recipient, through the username Send path", async () => {
  const { api, calls } = tipActions();
  const result = await api.prepareOrganizerTip("readers_club", "50000000", organizer, true);
  assert.deepEqual(plain(calls.prepare), [["readers_club", "50000000", organizer, { kind: "tip", organizerWallet: organizer, showUsername: true }]]);
  assert.equal(result.showUsername, true);
  // Without a verified username the tip is Anonymous whatever was asked, and the answer says so.
  const nameless = tipActions({ handle: null });
  assert.equal((await nameless.api.prepareOrganizerTip("readers_club", "50000000", organizer, true)).showUsername, false);
  assert.deepEqual(plain(nameless.calls.prepare[0][3]), { kind: "tip", organizerWallet: organizer, showUsername: false });
  // While tips cannot be told apart (the migration missing, the saved reviews unreadable), no tip is prepared at all.
  const closed = tipActions({ ready: false });
  assert.equal((await closed.api.prepareOrganizerTip("readers_club", "50000000", organizer, false)).code, "tips_unavailable");
  assert.deepEqual(closed.calls.prepare, []);
  // Bad input prepares nothing.
  for (const args of [["readers_club", "1", "G-not", true], ["readers_club", "1", organizer, "yes"], [null, "1", organizer, true]]) {
    const bad = tipActions();
    assert.equal((await bad.api.prepareOrganizerTip(...args)).ok, false);
    assert.deepEqual(bad.calls.prepare, []);
  }
});

test("Confirm records the tip on the server (app/actions.ts): this action only checks the tip and passes its id through", async () => {
  const { api, calls } = tipActions();
  const result = await api.confirmOrganizerTip(intentId, "XLM", organizer, false);
  assert.deepEqual(plain(calls.confirm), [[intentId, "XLM", { kind: "tip", organizerWallet: organizer, showUsername: false }]]);
  assert.equal(result.tipId, intentId);
  assert.deepEqual(calls.record, [], "never a second write from the client-facing action");
  // The record lives inside confirmUsernameSend, after a confirmed submission only.
  const actions = read("../app/actions.ts");
  const confirm = actions.slice(actions.indexOf("export async function confirmUsernameSend"), actions.indexOf("export async function cancelUsernameSend"));
  assert.ok(confirm.indexOf("if (result.ok) {") < confirm.indexOf("recordOrganizerTip("));
  assert.match(confirm, /recordOrganizerTip\(\{ intentId: intent\.id, ownerId: intent\.ownerId/);
  // A transfer that went somewhere else never carries a tip id; failures pass through untouched.
  const elsewhere = tipActions({ confirm: { ok: true, to: tipper, hash, link: "x", amountStroops: "1", tipId: intentId } });
  assert.equal((await elsewhere.api.confirmOrganizerTip(intentId, "XLM", organizer, true)).tipId, null);
  const pending = tipActions({ confirm: { ok: false, pending: true, hash, link: "x", error: "Pending" } });
  assert.equal((await pending.api.confirmOrganizerTip(intentId, "XLM", organizer, true)).pending, true);
  for (const args of [[intentId, "EURC", organizer, true], [intentId, "XLM", "G", true], [intentId, "XLM", organizer, "no"]]) {
    const bad = tipActions();
    assert.equal((await bad.api.confirmOrganizerTip(...args)).ok, false);
    assert.deepEqual(bad.calls.confirm, []);
  }
});

test("a pending tip is recorded by the read-only reconcile only when Stellar confirms the exact reviewed transaction", async () => {
  const { api, calls } = tipActions();
  const result = await api.checkSubmittedOrganizerTip(intentId, hash);
  assert.equal(result.ok, true); assert.equal(result.tipId, intentId);
  assert.deepEqual(plain(calls.consumed), [[intentId, "username_send"]]); assert.deepEqual(calls.receipts, [intentId]);
  assert.deepEqual(plain(calls.record), [{ intentId, ownerId: owner, tipperWallet: tipper, organizerWallet: organizer, asset: "XLM", amountUnits: "50000000",
    organizerUnits: null, showUsername: false, transactionHash: hash }]);
  // Still pending, or failed: nothing recorded.
  for (const status of [{ ok: false, pending: true, hash, error: "Pending" }, { ok: false, error: "Failed" }]) {
    const h = tipActions({ status });
    assert.equal((await h.api.checkSubmittedOrganizerTip(intentId, hash)).ok, false);
    assert.deepEqual(h.calls.record, []); assert.deepEqual(h.calls.consumed, []);
    // Every check also settles the saved receipt, or the next tip to this organizer would wait for it.
    assert.deepEqual(h.calls.receipts, [intentId]);
  }
  // Confirmed, but not the saved review's own transaction, not a tip, or no saved review: nothing recorded.
  const plainSend = { id: intentId, ownerId: owner, walletAddress: tipper, transactionXdr: "saved-xdr", feeStroops: "100",
    payload: { network: "Testnet", username: "readers_club", sender: tipper, recipient: organizer, amountStroops: "50000000" } };
  for (const setup of [{ preparedHash: otherHash }, { intent: null }, { intent: plainSend }]) {
    const h = tipActions(setup);
    const answer = await h.api.checkSubmittedOrganizerTip(intentId, hash);
    assert.equal(answer.ok, true); assert.equal(answer.tipId, null);
    assert.deepEqual(h.calls.record, [], JSON.stringify(setup));
  }
  const invalid = tipActions();
  assert.equal((await invalid.api.checkSubmittedOrganizerTip(intentId, "nope")).ok, false);
  assert.deepEqual(invalid.calls.status, []);
  // While fees are sponsored the hash Stellar confirms is the fee-bump's: that is the one checked against the saved
  // review (through the sponsor's record, lib/server/organizerTips.ts) and recorded, exactly as Confirm records it.
  const bumped = tipActions({ status: { ok: true, hash: otherHash, link: "x" }, preparedHash: otherHash });
  assert.equal((await bumped.api.checkSubmittedOrganizerTip(intentId, hash)).tipId, intentId);
  assert.deepEqual(bumped.calls.saved, [otherHash]);
  assert.equal((bumped.calls.record[0] as Row).transactionHash, otherHash);
});

// 26 Dec 2026: the hash read alone says "pending" for ever about a tip that never landed, while its receipt held the next one.
test("Check submitted tip ends with what the tip's receipt settled, and only with that", async () => {
  const status = { ok: false, pending: true, hash, error: "Unknown" };
  const expired = { ok: false, expired: true, error: "This transaction expired before it reached Testnet. Nothing was sent." };
  const gone = tipActions({ status, receipt: expired });
  assert.deepEqual(plain(await gone.api.checkSubmittedOrganizerTip(intentId, hash)), expired);
  assert.deepEqual(gone.calls.record, [], "nothing was sent, so nothing is recorded");
  const failed = { ok: false, error: `Transaction failed on Testnet. hash=${hash}` };
  assert.deepEqual(plain(await tipActions({ status, receipt: failed }).api.checkSubmittedOrganizerTip(intentId, hash)), failed);
  // Confirmed long ago, once the RPC no longer keeps it: the tip went through, and is recorded.
  const landed = tipActions({ status, receipt: { ok: true, hash, link: "x" } });
  assert.deepEqual(plain(await landed.api.checkSubmittedOrganizerTip(intentId, hash)), { ok: true, hash, link: "x", tipId: intentId });
  assert.equal(landed.calls.record.length, 1);
  // Not known, another account's, or no receipt saved: still unknown, never "not sent".
  for (const receipt of [{ ok: false, pending: true, hash: null, error: "?" }, { ok: false, foreign: true, error: "?" }, { ok: false, unsent: true, error: "?" }])
    assert.deepEqual(plain(await tipActions({ status, receipt }).api.checkSubmittedOrganizerTip(intentId, hash)), status, JSON.stringify(receipt));
  // What Stellar itself answered for the hash stands, whatever the receipt could read.
  assert.equal((await tipActions({ receipt: expired }).api.checkSubmittedOrganizerTip(intentId, hash)).ok, true);
});

// ── The server module: records, the public history and Activity ────────────────────────────────────────────────────

type Row = Record<string, unknown>;
/** The tip routers' fee receivers (their immutable configs): Salapi's two fee wallets; for the first router (13 to 25 Dec
 *  2026) the USDC Disaster Vault and Salapi's former fee wallet. */
const TIP_MAIN = "GAGOVWZZN24VU4UIGJ5KSKMGYPORXKND7IWVP7L6Y6Z5RFLSNJJXNV3F";
const TIP_SECOND = "GBPAVUXDTD5KM6WI2X4AUQGJA55J5JUPF4UI7LBKVAY4RNNW25LUK5FA";
const TIP_VAULT = "CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75";
const TIP_SALAPI = "GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT";
const CAUSE_V5 = `C${"B".repeat(55)}`;
const TIP_ROUTER = "CDOLKWJ47OHWXOBBIPKIOOKRBNHZMS4WWFBD7R67W4JIZRWBNGD2UOF2";
type ServerOptions = { rows?: Row[]; totals?: Row[]; /** A tip recorded once the first page of totals is read. */ arriving?: Row; error?: boolean; tipsError?: boolean; intentsError?: boolean; upsertError?: boolean;
  intents?: Row[]; existing?: Row | null; /** null: the usernames can't be read. */ handles?: Map<string, string> | null; configured?: boolean;
  /** NETWORK_FEE_SPONSOR_MODE on, and network_fee_sponsorships (outer_hash → inner_hash) rows or a failed read of them. */
  sponsored?: boolean; sponsorships?: Row[]; sponsorshipsError?: boolean;
  /** Cause v5: the causes the profile lists, their saved gifts and the donors who chose to be named; a table that can't be read. */
  v5?: { phase?: string; profile?: unknown; gifts?: Row[]; shown?: Row[]; broken?: "cause_campaign_v2_operations" | "cause_v2_donor_display" } };
/** The value of a PostgREST column path ("wallet_address", "payload->>recipient", "payload->context->>kind") in a row. */
function column(row: Row, path: string): unknown {
  return path.split(/->>?/).reduce<unknown>((value, key) => value && typeof value === "object" ? (value as Row)[key] : undefined, row);
}
function tipServer(options: ServerOptions = {}) {
  const calls = { upserts: [] as unknown[][], filters: [] as unknown[][], or: [] as string[], handleReads: [] as string[][], selects: [] as string[], intentReads: 0, sponsorshipReads: 0, profiles: [] as string[] };
  const admin = {
    from(table: string) {
      const given = table === "cause_campaign_v2_operations" ? options.v5?.gifts : table === "cause_v2_donor_display" ? options.v5?.shown : undefined;
      assert.ok(table === "organizer_tips" || table === "wallet_confirmation_intents" || table === "network_fee_sponsorships" || given, table);
      const intents = table === "wallet_confirmation_intents";
      const sponsorships = table === "network_fee_sponsorships";
      const filters: unknown[][] = [];
      let columns = "", before: { at: string; id: string } | null = null, pageOf = [0, Infinity];
      const answer = () => {
        calls.filters.push(filters);
        const matching = (row: Row) => filters.every(([kind, path, value]) => kind === "neq" ? column(row, path as string) !== value : kind === "eq" ? column(row, path as string) === value
          : kind === "in" ? (value as unknown[]).includes(column(row, path as string)) : kind === "not" ? column(row, path as string) !== null : true);
        if (sponsorships) {
          calls.sponsorshipReads++;
          if (options.error || options.sponsorshipsError) return { data: null, error: { code: "unavailable" } };
          return { data: (options.sponsorships ?? []).filter(matching), error: null };
        }
        if (intents) {
          calls.intentReads++;
          if (options.error || options.intentsError) return { data: null, error: { code: "unavailable" } };
          const data = (options.intents ?? []).filter(matching);
          return { data, error: null, count: data.length };
        }
        if (options.error || options.tipsError) return { data: null, error: { code: "42P01" } };
        // Only the selected columns come back, as from PostgREST: a column the server forgot to select reads as missing.
        const selected = columns.split(",").map(name => name.trim());
        const project = (rows: Row[]) => rows.map(row => Object.fromEntries(Object.entries(row).filter(([key]) => selected.includes(key))));
        if (given) return options.v5?.broken === table ? { data: null, error: { code: "57014" } } : { data: project(given.filter(matching)), error: null };
        // At most 1,000 rows a read, as Production answers.
        if (columns === "asset, amount_units") {
          const paths = filters.filter(([kind]) => kind === "order").map(([, path]) => String(path));
          const saved = [...options.totals ?? options.rows ?? [], ...pageOf[0] && options.arriving ? [options.arriving] : []]
            .sort((a, b) => paths.reduce((order, path) => order || String(a[path]).localeCompare(String(b[path])), 0));
          return { data: project(saved).slice(pageOf[0], pageOf[1]).slice(0, 1000), error: null };
        }
        const limit = Number(filters.find(([kind]) => kind === "limit")?.[1] ?? Infinity);
        return { data: project((options.rows ?? []).filter(row => !before || tip.tipOrder({ at: row.confirmed_at, id: row.id }, before) > 0)).slice(0, limit), error: null };
      };
      const chain: Record<string, unknown> = {
        select(value: string) { columns = value; calls.selects.push(value); return chain; },
        eq(path: string, value: unknown) { filters.push(["eq", path, value]); return chain; },
        neq(path: string, value: unknown) { filters.push(["neq", path, value]); return chain; },
        range(from: number, to: number) { pageOf = [from, to + 1]; return chain; },
        in(path: string, value: unknown) { filters.push(["in", path, value]); return chain; },
        not(path: string) { filters.push(["not", path]); return chain; },
        or(value: string) { calls.or.push(value); const [, at, id] = /^confirmed_at\.lt\."([^"]+)",.*id\.lt\.([0-9a-f-]+)\)$/.exec(value)!; before = { at, id }; return chain; },
        order(path: string) { filters.push(["order", path]); return chain; },
        limit(value: number) { filters.push(["limit", value]); return chain; },
        abortSignal() { return chain; },
        then(resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) { return Promise.resolve(answer()).then(resolve, reject); },
        async maybeSingle() { return options.error || options.tipsError ? { data: null, error: { code: "x" } } : { data: options.existing === undefined ? { id: "33333333-3333-4333-8333-333333333333", organizer_wallet: organizer, tipper_wallet: tipper } : options.existing, error: null }; },
        upsert(row: unknown, opts: unknown) { calls.upserts.push([row, opts]); return { abortSignal: async () => options.error || options.tipsError || options.upsertError ? { error: { code: "42P01" } } : { error: null } }; },
      };
      return chain;
    },
  };
  const api = appRequire({ stubs: {
    "@/lib/supabase/admin": { createSupabaseAdmin: () => admin }, "@/lib/supabase/env": { supabaseAdminConfigured: () => options.configured ?? true },
    "@/lib/server/walletActivityIdentity": { async readRegistryHandles(wallets: string[]) { calls.handleReads.push(wallets); if (options.handles === null) throw Error("RPC down"); return options.handles ?? new Map([[tipper, "reader"]]); } },
    "@/lib/server/stellar": { networkFeeSponsored: () => options.sponsored ?? false },
    "@/lib/server/causeOrganizer": { async publicCauseOrganizer(wallet: string) { calls.profiles.push(wallet); return { profile: options.v5?.profile ?? null }; } },
    "@/lib/server/causeDeployments": { causeDeployment: () => ({ contractId: CAUSE_V5 }) },
  }, globals: { process: { env: { SALAPI_CAUSE_V5: options.v5 ? options.v5.phase ?? "default" : "off" } } } })<{
    recordOrganizerTip(input: unknown): Promise<{ id: string } | null>;
    readOrganizerTipsPage(wallet: unknown, before?: string | null): Promise<tip.OrganizerTipsPage>;
    organizerTipsReady(): Promise<boolean>;
    attachOrganizerTips(wallet: string, items: WalletActivityItem[], ownerId?: string | null): Promise<{ items: WalletActivityItem[]; withheld: Set<string>; unread: boolean }>;
    preparedTransactionHash(xdr: string): string | null;
    isSavedTransaction(xdr: string, networkHash: string): Promise<boolean>;
  }>("@/lib/server/organizerTips");
  return { api, calls };
}

const record = { intentId, ownerId: owner, tipperWallet: tipper, organizerWallet: organizer, asset: "XLM", amountUnits: "50000000", showUsername: true, transactionHash: hash };

test("a confirmed tip is written once per transaction hash (on conflict do nothing) under its review's id, and a missing table only answers null", async () => {
  const { api, calls } = tipServer();
  assert.deepEqual(plain(await api.recordOrganizerTip(record)), { id: "33333333-3333-4333-8333-333333333333" });
  const [row, opts] = calls.upserts[0] as [Row, Row];
  assert.deepEqual(plain(opts), { onConflict: "transaction_hash", ignoreDuplicates: true });
  assert.equal(row.id, intentId, "the row id is the reviewed intent's id");
  assert.equal(row.transaction_hash, hash); assert.equal(row.tipper_owner_id, owner); assert.equal(row.show_username, true);
  assert.equal(row.amount_units, "50000000"); assert.equal(row.asset, "XLM"); assert.equal(row.organizer_wallet, organizer);
  // A repeat answers the existing row; a row for another tip under this hash is never claimed.
  assert.equal(await tipServer({ existing: { id: "x", organizer_wallet: tipper, tipper_wallet: organizer } }).api.recordOrganizerTip(record), null);
  assert.equal(await tipServer({ tipsError: true }).api.recordOrganizerTip(record), null, "until the migration is applied");
  assert.equal(await tipServer({ upsertError: true }).api.recordOrganizerTip(record), null, "an insert failure");
  assert.equal(await tipServer({ configured: false }).api.recordOrganizerTip(record), null);
  for (const bad of [{ ...record, transactionHash: "x" }, { ...record, tipperWallet: organizer }, { ...record, asset: "EURC" }, { ...record, intentId: "x" },
    { ...record, amountUnits: "0" }, { ...record, amountUnits: "1.5" }, { ...record, ownerId: "me" }, { ...record, showUsername: "yes" }]) {
    const h = tipServer();
    assert.equal(await h.api.recordOrganizerTip(bad), null, JSON.stringify(bad));
    assert.deepEqual(h.calls.upserts, []);
  }
});

test("tips are offered only while both the tips table and the saved reviews can be read", async () => {
  assert.equal(await tipServer().api.organizerTipsReady(), true);
  assert.equal(await tipServer({ tipsError: true }).api.organizerTipsReady(), false, "migration missing");
  assert.equal(await tipServer({ intentsError: true }).api.organizerTipsReady(), false, "saved reviews unreadable");
  assert.equal(await tipServer({ configured: false }).api.organizerTipsReady(), false);
  // The history (and with it the profile's Tip button) needs both too.
  assert.deepEqual(plain(await tipServer({ intentsError: true }).api.readOrganizerTipsPage(organizer)), { ok: false, code: "unavailable" });
  const profile = read("../components/screens/OrganizerProfileScreen.tsx");
  assert.match(profile, /const tipHref = preview \|\| \(!address && !pending\) \|\| ownProfile \|\| tipsReady === false \? null/);
  assert.match(profile, /const tipsReady = address && tipsRead\?\.wallet === address \? tipsRead\.ready : null;/);
  assert.match(read("../app/organizer/[username]/tip/page.tsx"), /if \(!harnessWallet && !await organizerTipsReady\(\)\) return <TipScreen handle=\{handle\} address=\{resolved\} unavailable \/>;/);
});

// ── Tips given with a donation to a Cause v5 ───────────────────────────────────────────────────────────────────────

/** $25 to cause 7 with a $2.50 tip, by a donor who chose to be named or not. */
const giftRow = (n: number, change: Row = {}): Row => ({ operation_id: `66666666-6666-4666-8666-${String(n).padStart(12, "0")}`, owner_id: owner, wallet_address: tipper, contract_id: CAUSE_V5, campaign_id: "7",
  action: "donate", status: "confirmed", transaction_hash: n.toString(16).padStart(64, "0"), amount_stroops: "250000000", payload: { kind: "cause_v5_donate", tipUnits: "25000000" },
  confirmed_at: "2026-12-05T09:30:00.5+00:00", ...change });
const named = (gift: Row, change: Row = {}): Row => ({ contract_id: CAUSE_V5, campaign_id: gift.campaign_id, transaction_hash: gift.transaction_hash, owner_id: gift.owner_id, show_username: true, ...change });
const listedCauses = (change: Row = {}) => ({ degraded: false, causes: [{ version: "v5", id: "7", title: "Books for Malaya" }, { version: "v4", id: "8", title: "An older one" }], ...change });

test("a tip given with a donation is in the history once, with its cause, and never as money the organizer has", async () => {
  const seen = giftRow(1), quiet = giftRow(2, { wallet_address: shy, confirmed_at: "2026-12-05T11:00:00+00:00" });
  const { api, calls } = tipServer({ rows: storedRows, handles: new Map([[tipper, "reader"], [shy, "shy_one"]]), v5: { profile: listedCauses(), shown: [named(seen)], gifts: [seen, quiet,
    giftRow(3, { payload: { tipUnits: "0" } }), giftRow(4, { campaign_id: "8" }), giftRow(5, { status: "submitting" }), giftRow(6, { contract_id: "C".repeat(56) }), giftRow(7, { action: "refund" }),
    // The organizer's own gift: nobody tips themselves.
    giftRow(8, { wallet_address: organizer })] } });
  const page = await api.readOrganizerTipsPage(organizer);
  assert.ok(page.ok);
  const cause = { routeId: "v5-7", title: "Books for Malaya" };
  assert.deepEqual(plain(page.tips), [
    { id: quiet.operation_id, asset: "USDC", amountUnits: "25000000", organizerUnits: null, confirmedAt: "2026-12-05T11:00:00.000Z", tipper: null, transactionHash: null, cause },
    { id: storedRows[0].id, asset: "USDC", amountUnits: "50000000", organizerUnits: null, confirmedAt: "2026-12-05T10:00:00.123Z", tipper: { username: "reader", wallet: tipper }, transactionHash: hash },
    { id: seen.operation_id, asset: "USDC", amountUnits: "25000000", organizerUnits: null, confirmedAt: "2026-12-05T09:30:00.500Z", tipper: { username: "reader", wallet: tipper }, transactionHash: seen.transaction_hash, cause },
    { id: storedRows[1].id, asset: "XLM", amountUnits: "123456789", organizerUnits: null, confirmedAt: "2026-12-05T09:00:00.000Z", tipper: null, transactionHash: null },
  ]);
  assert.deepEqual(plain(page.totals), { count: 4, xlmStroops: "123456789", usdcUnits: "100000000", partial: false });
  // Whoever did not choose to be named is nowhere in the answer, and nobody looks their name up.
  const json = JSON.stringify(page);
  for (const secret of [shy, "shy_one", String(quiet.transaction_hash)]) assert.ok(!json.includes(secret), secret);
  assert.deepEqual(plain(calls.handleReads), [[tipper]]);
  assert.deepEqual(tip.parseOrganizerTipsPage(plain(page)), plain(page));
  assert.equal(tip.parseOrganizerTipsPage({ ...plain(page), tips: [{ ...plain(page.tips[0]), cause: { routeId: "javascript:1", title: "x" } }] }).ok, false);
});

test("a donor's choice counts for their own gift only, and a choice that can't be read is Anonymous", async () => {
  const gift = giftRow(1), read = async (v5: ServerOptions["v5"]) => { const page = await tipServer({ v5: { profile: listedCauses(), gifts: [gift], shown: [named(gift)], ...v5 } }).api.readOrganizerTipsPage(organizer);
    assert.ok(page.ok); return [page.tips.map(row => row.tipper?.username ?? null), page.incomplete]; };
  assert.deepEqual(await read({}), [["reader"], undefined]);
  assert.deepEqual(await read({ shown: [] }), [[null], undefined]);
  assert.deepEqual(await read({ shown: [named(gift, { owner_id: intentId })] }), [[null], undefined], "someone else's row");
  assert.deepEqual(await read({ shown: [named(giftRow(9))] }), [[null], undefined], "another gift's");
  assert.deepEqual(await read({ broken: "cause_v2_donor_display" }), [[null], undefined]);
});

test("tips that can't be read are said to be missing beside the others, and nothing is read before everyone has Cause v5", async () => {
  for (const v5 of [{ profile: null }, { profile: listedCauses(), broken: "cause_campaign_v2_operations" as const }, { profile: listedCauses({ degraded: true, unread: ["v2", "v5"], causes: [] }) },
    // Over its cap of causes: every read worked, and an older v5 cause is left out.
    { profile: listedCauses({ partial: true, unread: [], causes: [] }) }]) {
    const page = await tipServer({ rows: storedRows, v5: { gifts: [giftRow(1)], shown: [], ...v5 } }).api.readOrganizerTipsPage(organizer);
    assert.ok(page.ok);
    assert.deepEqual([page.tips.length, page.totals.count, page.incomplete], [2, 2, true], JSON.stringify(v5));
    assert.equal((tip.parseOrganizerTipsPage(plain(page)) as { incomplete?: true }).incomplete, true);
  }
  // An older contract that can't be read hides no tip of this list, with and without a v5 cause.
  for (const [causes, tips] of [[listedCauses().causes, 3], [[], 2]] as const) {
    const page = await tipServer({ rows: storedRows, v5: { gifts: [giftRow(1)], shown: [], profile: listedCauses({ partial: true, degraded: true, unread: ["v2"], causes }) } }).api.readOrganizerTipsPage(organizer);
    assert.ok(page.ok);
    assert.deepEqual([page.tips.length, page.incomplete], [tips, undefined]);
  }
  for (const phase of ["off", "preview", ""]) {
    const { api, calls } = tipServer({ rows: storedRows, v5: { phase, profile: listedCauses(), gifts: [giftRow(1)], shown: [] } });
    const page = await api.readOrganizerTipsPage(organizer);
    assert.ok(page.ok && page.tips.length === 2 && !page.incomplete && calls.profiles.length === 0, phase);
  }
});

test("both kinds of tip share the pages: each is on exactly one, in order, also when they were given in the same instant", async () => {
  const at = (n: number) => `2026-12-05T10:00:${String(59 - Math.floor(n / 3)).padStart(2, "0")}.${n % 2 ? "5" : "500001"}+00:00`;
  const straight = Array.from({ length: 29 }, (_, n) => ({ ...storedRows[1], id: `55555555-5555-4555-8555-${String(n).padStart(12, "0")}`, confirmed_at: at(n) }))
    .sort((a, b) => tip.tipOrder({ at: a.confirmed_at, id: a.id }, { at: b.confirmed_at, id: b.id }));
  const gifts = Array.from({ length: 23 }, (_, n) => giftRow(n + 1, { confirmed_at: at(n) }));
  const { api } = tipServer({ rows: straight, v5: { profile: listedCauses(), gifts, shown: [] } });
  const ids: string[] = [], pages: number[] = [];
  for (let cursor: string | null = null; ;) {
    const page = await api.readOrganizerTipsPage(organizer, cursor);
    assert.ok(page.ok);
    ids.push(...page.tips.map(row => row.id)); pages.push(page.tips.length);
    assert.equal(page.totals.count, 52);
    if (!page.nextCursor) break;
    cursor = page.nextCursor;
  }
  assert.deepEqual(pages, [20, 20, 12]);
  const all = [...straight.map(row => ({ at: row.confirmed_at, id: row.id })), ...gifts.map(row => ({ at: row.confirmed_at, id: row.operation_id }))].sort(tip.tipOrder);
  assert.deepEqual(ids, all.map(row => row.id));
});

const storedRows: Row[] = [
  { id: "44444444-4444-4444-8444-444444444441", tipper_owner_id: owner, tipper_wallet: tipper, asset: "USDC", amount_units: "50000000",
    show_username: true, transaction_hash: hash, confirmed_at: "2026-12-05T10:00:00.123456+00:00" },
  { id: "44444444-4444-4444-8444-444444444442", tipper_owner_id: owner, tipper_wallet: shy, asset: "XLM", amount_units: "123456789",
    show_username: false, transaction_hash: otherHash, confirmed_at: "2026-12-05T09:00:00+00:00" },
];

test("the public history names a tipper only by choice, and an Anonymous tip carries no name, photo, wallet or hash", async () => {
  const { api, calls } = tipServer({ rows: storedRows, handles: new Map([[tipper, "reader"], [shy, "shy_one"]]) });
  const page = await api.readOrganizerTipsPage(organizer);
  assert.equal(page.ok, true);
  if (!page.ok) return;
  assert.deepEqual(plain(page.tips), [
    { id: storedRows[0].id, asset: "USDC", amountUnits: "50000000", organizerUnits: null, confirmedAt: "2026-12-05T10:00:00.123Z", tipper: { username: "reader", wallet: tipper }, transactionHash: hash },
    { id: storedRows[1].id, asset: "XLM", amountUnits: "123456789", organizerUnits: null, confirmedAt: "2026-12-05T09:00:00.000Z", tipper: null, transactionHash: null },
  ]);
  // Nothing about the Anonymous tipper or their transaction is in the answer at all.
  const json = JSON.stringify(page);
  assert.ok(!json.includes(shy) && !json.includes(otherHash) && !json.includes("shy_one"));
  // The registry is asked only for the tipper who chose to be shown.
  assert.deepEqual(plain(calls.handleReads), [[tipper]]);
  assert.deepEqual(plain(page.totals), { count: 2, xlmStroops: "123456789", usdcUnits: "50000000", partial: false });
  // A tipper who chose to be shown but has no verified @username (or a deleted account) is Anonymous too.
  const unnamed = await tipServer({ rows: storedRows, handles: new Map() }).api.readOrganizerTipsPage(organizer);
  assert.ok(unnamed.ok && unnamed.tips.every(row => row.tipper === null && row.transactionHash === null));
  // While the usernames can't be read, that tipper is not called Anonymous, and their wallet is not in the answer either.
  const unread = await tipServer({ rows: storedRows, handles: null }).api.readOrganizerTipsPage(organizer);
  assert.ok(unread.ok);
  assert.deepEqual(unread.tips.map(row => [row.tipper, row.transactionHash, row.nameUnread]), [[null, null, true], [null, null, undefined]]);
  assert.ok(!JSON.stringify(unread).includes(tipper) && !JSON.stringify(unread).includes(hash));
  assert.deepEqual(tip.parseOrganizerTipsPage(plain(unread)), plain(unread));
  const deleted = await tipServer({ rows: [{ ...storedRows[0], tipper_owner_id: null }] }).api.readOrganizerTipsPage(organizer);
  assert.ok(deleted.ok && deleted.tips[0].tipper === null);
  // The client-side parser refuses an answer that carries a hash for an Anonymous tip.
  assert.equal(tip.parseOrganizerTipsPage({ ...plain(page), tips: [{ ...plain(page.tips[1]), transactionHash: otherHash }] }).ok, false);
  assert.deepEqual(tip.parseOrganizerTipsPage(plain(page)), plain(page));
});

test("an organizer with more than 1,000 tips has the whole total, each tip once, also as another arrives", async () => {
  const gave = (n: number, id: string, amount_units = "20000000") => ({ asset: "USDC", amount_units, id, confirmed_at: new Date(1_796_000_000_000 + n * 1000).toISOString() });
  // Paged by id, the arriving tip (lowest id) would push the $3 one (last on the first page) onto the next, counted twice.
  const totals = Array.from({ length: 1500 }, (_, n) => gave(n, `tip-${String(1500 - n).padStart(4, "0")}`, n === 1000 ? "30000000" : undefined));
  for (const arriving of [undefined, gave(1500, "tip-0000")]) {
    const page = await tipServer({ rows: storedRows, totals, arriving }).api.readOrganizerTipsPage(organizer);
    assert.ok(page.ok);
    assert.deepEqual(plain(page.totals), { count: arriving ? 1501 : 1500, xlmStroops: "0", usdcUnits: arriving ? "30030000000" : "30010000000", partial: false });
  }
});

test("the history is newest first, paginated by a checked cursor, and hidden (unavailable) until the table exists", async () => {
  const many = Array.from({ length: tip.ORGANIZER_TIPS_PAGE_SIZE + 1 }, (_, index) => ({ ...storedRows[1],
    id: `55555555-5555-4555-8555-${String(index).padStart(12, "0")}`, confirmed_at: `2026-12-0${index < 10 ? 4 : 3}T10:00:${String(index % 60).padStart(2, "0")}+00:00` }));
  const { api, calls } = tipServer({ rows: many });
  const page = await api.readOrganizerTipsPage(organizer);
  assert.ok(page.ok);
  if (!page.ok) return;
  assert.equal(page.tips.length, tip.ORGANIZER_TIPS_PAGE_SIZE);
  assert.equal(page.nextCursor, `${many[tip.ORGANIZER_TIPS_PAGE_SIZE - 1].confirmed_at}_${many[tip.ORGANIZER_TIPS_PAGE_SIZE - 1].id}`);
  assert.ok(tip.tipCursor(page.nextCursor));
  const next = tipServer({ rows: [] });
  await next.api.readOrganizerTipsPage(organizer, page.nextCursor);
  const at = many[tip.ORGANIZER_TIPS_PAGE_SIZE - 1];
  assert.deepEqual(next.calls.or, [`confirmed_at.lt."${at.confirmed_at}",and(confirmed_at.eq."${at.confirmed_at}",id.lt.${at.id})`]);
  assert.deepEqual(calls.or, []);
  for (const bad of ["x", "2026-12-05_nope", `${at.confirmed_at}_${at.id}),or(id.gt.0`, "1".repeat(200)])
    assert.deepEqual(plain(await tipServer().api.readOrganizerTipsPage(organizer, bad)), { ok: false, code: "invalid" }, bad);
  assert.deepEqual(plain(await tipServer().api.readOrganizerTipsPage("not-a-wallet")), { ok: false, code: "invalid" });
  assert.deepEqual(plain(await tipServer({ tipsError: true }).api.readOrganizerTipsPage(organizer)), { ok: false, code: "unavailable" });
  // The public route answers 503 for "unavailable", 400 for bad input, and accepts no other query.
  const route = read("../app/api/public/organizer-tips/[wallet]/route.ts");
  assert.match(route, /status: page\.code === "invalid" \? 400 : 503/);
  assert.match(route, /\[\.\.\.query\.keys\(\)\]\.some\(key => key !== "before"\)/);
});

test("totals add up per asset, and the tip just made is listed at once for its account only, counted once", () => {
  assert.deepEqual(tip.organizerTipTotals([{ asset: "XLM", amount_units: "10" }, { asset: "USDC", amount_units: "50000000" },
    { asset: "USDC", amount_units: "25000000" }, { asset: "EURC", amount_units: "1" }, { asset: "XLM", amount_units: "x" }]),
  { count: 3, xlmStroops: "10", usdcUnits: "75000000", partial: false });
  assert.equal(tip.tipTotalText({ count: 2, xlmStroops: "0", usdcUnits: "75000000", partial: false }), "$7.50");
  assert.equal(tip.tipTotalText({ count: 2, xlmStroops: "200000000", usdcUnits: "75009999", partial: false }), "$7.50 + 20 XLM");
  assert.equal(tip.tipTotalText({ count: 0, xlmStroops: "0", usdcUnits: "0", partial: false }), "$0.00");
  // USDC rounds down to the cent on a list; XLM reads as Activity writes it.
  assert.equal(tip.tipAmountText({ asset: "USDC", amountUnits: "19999900" }), "$1.99");
  assert.equal(tip.tipAmountText({ asset: "XLM", amountUnits: "123456789" }), "12.3456789 XLM");

  const store = new Map<string, string>();
  const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); } };
  const now = Date.parse("2026-12-05T10:05:00Z");
  const entry = { intentId: "66666666-6666-4666-8666-666666666666", ownerId: owner, organizerWallet: organizer, transactionHash: hash, tipId: "66666666-6666-4666-8666-666666666666",
    tipper: null, asset: "USDC" as const, amountUnits: "50000000", confirmedAt: "2026-12-05T10:04:00.000Z" };
  tip.rememberOrganizerTip(storage, entry);
  assert.equal(tip.takeOrganizerTip(storage, organizer, "00000000-0000-4000-8000-000000000009", now), null, "another account never sees it");
  assert.equal(store.size, 0, "and it is dropped");
  tip.rememberOrganizerTip(storage, entry);
  assert.equal(tip.takeOrganizerTip(storage, tipper, owner, now), null, "another organizer's profile leaves it alone");
  const row = tip.takeOrganizerTip(storage, organizer, owner, now);
  assert.deepEqual(row, { id: entry.tipId, tipper: null, asset: "USDC", amountUnits: "50000000", organizerUnits: null, confirmedAt: entry.confirmedAt, transactionHash: null });
  assert.equal(tip.takeOrganizerTip(storage, organizer, owner, now), null, "taken once");
  const page = { ok: true as const, tips: [], totals: { count: 1, xlmStroops: "10", usdcUnits: "0", partial: false }, nextCursor: null };
  const shown = tip.withJustTipped(page, row);
  assert.deepEqual(shown.totals, { count: 2, xlmStroops: "10", usdcUnits: "50000000", partial: false });
  assert.equal(shown.tips[0].id, entry.tipId);
  assert.equal(tip.withJustTipped(shown, row), shown, "the server's row (same id) is never counted twice");
  // An Anonymous server row has no hash: the review id (the row id) is what matches it, even when Confirm's write failed.
  const unrecorded = { ...entry, tipId: null };
  tip.rememberOrganizerTip(storage, unrecorded);
  const local = tip.takeOrganizerTip(storage, organizer, owner, now)!;
  assert.equal(local.id, entry.intentId);
  const serverRow = { id: entry.intentId, tipper: null, asset: "USDC" as const, amountUnits: "50000000", organizerUnits: null, confirmedAt: entry.confirmedAt, transactionHash: null };
  const withServer = { ...page, tips: [serverRow], totals: { ...page.totals, count: 2, usdcUnits: "50000000" } };
  assert.equal(tip.withJustTipped(withServer, local), withServer, "never counted twice");
  // Too old: not listed.
  tip.rememberOrganizerTip(storage, entry);
  assert.equal(tip.takeOrganizerTip(storage, organizer, owner, now + tip.JUST_TIPPED_MAX_AGE_MS + 120_000), null);
  // Signing out forgets it.
  assert.match(read("../components/screens/SettingsScreen.tsx"), new RegExp(`removeItem\\("${tip.JUST_TIPPED_KEY.replaceAll(".", "\\.")}"\\)`));
});

const item = (overrides: Partial<WalletActivityItem>): WalletActivityItem => ({ id: "1:sac-0", hash, createdAt: "2026-12-05T10:00:00Z", direction: "sent",
  amountStroops: "50000000", asset: XLM_ACTIVITY_ASSET, fee: { status: "unavailable" }, counterparty: organizer, kind: "soroban-transfer", ...overrides });

/** A real prepared transaction from `source`, so the server computes the same hash Horizon reports for it. */
function preparedFrom(source: string, sequence: string) {
  const transaction = new sdk.TransactionBuilder(new sdk.Account(source, sequence), { fee: "100", networkPassphrase: sdk.Networks.TESTNET })
    .addOperation(sdk.Operation.payment({ destination: organizer, asset: sdk.Asset.native(), amount: "1" })).setTimeout(0).build();
  return { xdr: transaction.toXDR(), hash: Buffer.from(transaction.hash()).toString("hex") };
}
const shyTx = preparedFrom(shy, "7");
const shyIntentId = "77777777-7777-4777-8777-777777777777";
const shyOwner = "00000000-0000-4000-8000-000000000007";
/** The consumed review of shy's Anonymous $7 USDC tip to the organizer. */
const shyIntent = { id: shyIntentId, owner_id: shyOwner, wallet_address: shy, action: "username_send", consumed_at: "2026-12-05T09:59:00Z",
  transaction_xdr: shyTx.xdr, payload: { network: "Testnet", username: "readers_club", sender: shy, recipient: organizer, asset: "USDC",
    amountUnits: "70000000", context: { kind: "tip", organizerWallet: organizer, showUsername: false } } };
const shyTip = item({ id: "2:sac-0", hash: shyTx.hash, direction: "received", counterparty: shy, asset: USDC_ACTIVITY_ASSET, amountStroops: "70000000",
  fee: { status: "available", amountStroops: "100", payer: shy, paidByWallet: false, transactionHash: shyTx.hash, feeBump: false } });
/** A plain transfer from the same person, on the same page: their name may show there, never on the tip. */
const shyPlain = item({ id: "3:sac-0", hash: otherHash, direction: "received", counterparty: shy, amountStroops: "1" });
const shyRow = { id: shyIntentId, transaction_hash: shyTx.hash, organizer_wallet: organizer, tipper_wallet: shy, asset: "USDC", amount_units: "70000000", show_username: false };

test("Activity says Tip to @organizer for the tipper and Tip from @x or Anonymous for the organizer", async () => {
  const rows = [{ transaction_hash: hash, organizer_wallet: organizer, tipper_wallet: tipper, asset: "XLM", amount_units: "50000000", show_username: true }, shyRow];
  const sent = await tipServer({ rows }).api.attachOrganizerTips(tipper, [item({}), item({ id: "2:sac-0", hash: otherHash })], owner);
  assert.deepEqual(plain(sent.items.map(row => row.tip ?? null)), [{ anonymous: false }, null], "only this wallet's own tip is marked");
  assert.equal(sent.items[0].counterparty, organizer, "the tipper still sees @organizer");
  const received = await tipServer({ rows, intents: [shyIntent] }).api.attachOrganizerTips(organizer, [
    item({ direction: "received", counterparty: tipper }), shyTip, shyPlain]);
  assert.deepEqual(plain(received.items.map(row => row.tip ?? null)), [{ anonymous: false }, { anonymous: true }, null]);
  assert.deepEqual([...received.withheld], []);

  const tipped = item({ tip: { anonymous: false } });
  assert.equal(cardKindLabel(tipped, "en"), "Tip"); assert.equal(receiptTitle(tipped, "en"), "Tip");
  assert.equal(cardKindLabel(tipped, "vi"), "Tiền tip");
  assert.equal(cardKindLabel(item({}), "en"), "Sent", "a plain transfer is unchanged");
  assert.equal(anonymousTip(item({ direction: "received", tip: { anonymous: true } })), true);
  assert.equal(anonymousTip(item({ direction: "sent", tip: { anonymous: true } })), false, "the tipper still sees @organizer");
});

test("an Anonymous tip row carries no tipper wallet or fee payer, even when the same person is named elsewhere on the page", async () => {
  const { items, withheld } = await tipServer({ rows: [shyRow], intents: [shyIntent] }).api.attachOrganizerTips(organizer, [shyTip, shyPlain]);
  const [anonymous, plainRow] = items;
  // Decided per row: the tip row has no address to look a name or photo up by, on any surface.
  assert.equal(anonymous.counterparty, null);
  assert.deepEqual(plain(anonymous.fee), { status: "unavailable" });
  assert.ok(!JSON.stringify(anonymous).includes(shy));
  // The plain transfer from the same wallet keeps it, so their name can show there and only there.
  assert.equal(plainRow.counterparty, shy);
  assert.deepEqual([...withheld], []);
  // Every surface also checks the row itself, so a row that still carried the wallet would not be named either.
  const activity = read("../components/screens/ActivityScreen.tsx");
  assert.match(activity, /const counterpartIdentity = receipt\.counterparty && !hiddenTipper \?/);
  const detail = read("../components/screens/TransferActivityDetail.tsx");
  assert.match(detail, /const other = hiddenTipper \? undefined :/);
  assert.match(detail, /!context && receipt\.counterparty && !hiddenTipper \? <CopyRow/);
  // The organizer's receipt of an Anonymous tip shows no Receipt ID and no View on Stellar, and says honestly why.
  assert.match(detail, /\{!hiddenTipper \? <CopyRow label=\{t\("receiptId"\)\}/);
  assert.match(detail, /\{!hiddenTipper \? <CopyRow label=\{t\("receiptId"\)\}[^\n]*\n\s+below=\{<a className=\{styles\.stellarLine\} href=\{stellar\}/);
  assert.equal(detail.match(/href=\{stellar\}/g)?.length, 1, "View on Stellar is drawn once, inside the guarded Receipt ID row");
  assert.match(detail, /t\("anonymousTipNote"\)/);
  assert.match(read("../components/screens/ActivityReceiptSheet.tsx"), /const stellarHref = hiddenTipper \? null : explorerUrl\(receipt\.hash\);/);
  assert.match(read("../components/screens/NotificationsScreen.tsx"), /!item\.context && !anonymousTip\(item\) \? handles\.get/);
});

test("tips that could not be read are said to be unread, never taken for plain sends", async () => {
  const sent = item({}), unread = async (options: ServerOptions, rows = [sent]) => (await tipServer(options).api.attachOrganizerTips(tipper, rows, owner)).unread;
  assert.equal(await unread({ rows: [] }), false);
  assert.equal(await unread({ error: true }, []), false, "nothing to read");
  for (const options of [{ error: true }, { tipsError: true }, { intentsError: true }]) assert.equal(await unread(options), true, JSON.stringify(options));
});

test("migration missing: the saved review alone keeps an Anonymous tip anonymous, and nothing is written", async () => {
  const h = tipServer({ tipsError: true, intents: [shyIntent] });
  const { items, withheld } = await h.api.attachOrganizerTips(organizer, [shyTip, shyPlain]);
  assert.equal(items[0].counterparty, null); assert.deepEqual(plain(items[0].tip), { anonymous: true });
  assert.equal(items[1].counterparty, shy);
  assert.deepEqual([...withheld], []);
  assert.deepEqual(h.calls.upserts, [], "no reconcile into a table that cannot be read");
});

test("insert failure: the row is missing, the saved review keeps the tip anonymous, and the server reconciles the row by its hash", async () => {
  const h = tipServer({ rows: [], intents: [shyIntent] });
  const { items } = await h.api.attachOrganizerTips(organizer, [shyTip]);
  assert.equal(items[0].counterparty, null); assert.deepEqual(plain(items[0].tip), { anonymous: true });
  assert.equal(h.calls.upserts.length, 1);
  const [row, opts] = h.calls.upserts[0] as [Row, Row];
  assert.deepEqual(plain(opts), { onConflict: "transaction_hash", ignoreDuplicates: true });
  assert.deepEqual(plain(row), { id: shyIntentId, organizer_wallet: organizer, tipper_owner_id: shyOwner, tipper_wallet: shy, asset: "USDC",
    amount_units: "70000000", organizer_units: null, show_username: false, transaction_hash: shyTx.hash, confirmed_at: "2026-12-05T10:00:00.000Z" });
  // The reconcile write failing again changes nothing on screen.
  const failing = tipServer({ rows: [], intents: [shyIntent], upsertError: true });
  const again = await failing.api.attachOrganizerTips(organizer, [shyTip]);
  assert.equal(again.items[0].counterparty, null);
  // A row that says "shown" never overrides a review that says Anonymous.
  const conflict = await tipServer({ rows: [{ ...shyRow, show_username: true }], intents: [shyIntent] }).api.attachOrganizerTips(organizer, [shyTip]);
  assert.equal(conflict.items[0].counterparty, null);
});

test("pending reconcile: a tip Confirm left pending is recorded once Horizon lists the confirmed movement with the reviewed hash", async () => {
  // The tipper's Activity: their own consumed review, matched by owner, wallet and hash.
  const sentTip = item({ id: "4:sac-0", hash: shyTx.hash, direction: "sent", counterparty: organizer, asset: USDC_ACTIVITY_ASSET, amountStroops: "70000000" });
  const h = tipServer({ rows: [], intents: [shyIntent] });
  const { items } = await h.api.attachOrganizerTips(shy, [sentTip], shyOwner);
  assert.deepEqual(plain(items[0].tip), { anonymous: true });
  assert.equal(items[0].counterparty, organizer, "the tipper's own row keeps @organizer");
  assert.equal((h.calls.upserts[0] as [Row])[0].transaction_hash, shyTx.hash);
  // Another account's review is never read for this wallet.
  const stranger = tipServer({ rows: [], intents: [shyIntent] });
  const other = await stranger.api.attachOrganizerTips(shy, [sentTip], owner);
  assert.equal(other.items[0].tip, undefined); assert.deepEqual(stranger.calls.upserts, []);
  // A review whose transaction is not this movement (another hash, amount or recipient) is not this tip.
  for (const movement of [{ ...shyTip, hash: otherHash }, { ...shyTip, amountStroops: "1" }, { ...shyTip, asset: XLM_ACTIVITY_ASSET }]) {
    const mismatch = await tipServer({ rows: [], intents: [shyIntent] }).api.attachOrganizerTips(organizer, [movement]);
    assert.equal(mismatch.items[0].tip, undefined, JSON.stringify(movement).slice(0, 80));
    assert.equal(mismatch.items[0].counterparty, shy);
  }
});

test("fees sponsored: a tip known by its fee-bump's hash is matched to its review through the sponsor's record and recorded under that hash", async () => {
  // Confirm, RPC and Horizon know a sponsored tip by the fee-bump's hash; its saved review can only give the inner one.
  const signed = sdk.TransactionBuilder.fromXDR(shyTx.xdr, sdk.Networks.TESTNET) as sdk.Transaction;
  signed.sign(sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32, 43)));
  const sponsor = sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32, 45)).publicKey();
  const outer = Buffer.from(sdk.TransactionBuilder.buildFeeBumpTransaction(sponsor, "100", signed, sdk.Networks.TESTNET).hash()).toString("hex");
  assert.notEqual(outer, shyTx.hash);
  const sponsorships = [{ outer_hash: outer, inner_hash: shyTx.hash }];
  const bumped = { ...shyTip, hash: outer, fee: { status: "available" as const, amountStroops: "200", payer: sponsor, paidByWallet: false, transactionHash: outer, feeBump: true } };
  const h = tipServer({ rows: [], intents: [shyIntent], sponsored: true, sponsorships });
  const { items, withheld } = await h.api.attachOrganizerTips(organizer, [bumped, shyPlain]);
  assert.equal(items[0].counterparty, null, "an Anonymous tip Confirm left pending never names its tipper");
  assert.deepEqual(plain(items[0].tip), { anonymous: true });
  assert.equal(items[1].counterparty, shy);
  assert.deepEqual([...withheld], []);
  assert.equal(h.calls.upserts.length, 1);
  assert.equal((h.calls.upserts[0] as [Row])[0].transaction_hash, outer, "the hash Confirm, Horizon and the rows know it by");
  // The tipper's own Activity, and the pending status check.
  const sent = await tipServer({ rows: [], intents: [shyIntent], sponsored: true, sponsorships })
    .api.attachOrganizerTips(shy, [{ ...bumped, id: "4:sac-0", direction: "sent", counterparty: organizer }], shyOwner);
  assert.deepEqual(plain(sent.items[0].tip), { anonymous: true });
  assert.equal(await h.api.isSavedTransaction(shyTx.xdr, outer), true);
  assert.equal(await h.api.isSavedTransaction(shyTx.xdr, shyTx.hash), true, "not sponsored: the inner hash is the network's");
  assert.equal(await h.api.isSavedTransaction(shyTx.xdr, otherHash), false);
  assert.equal(await tipServer({ sponsored: true, sponsorships: [{ outer_hash: outer, inner_hash: otherHash }] }).api.isSavedTransaction(shyTx.xdr, outer), false,
    "a fee-bump around another transaction is not this tip");
  // While the sponsor's record cannot be read, no incoming sender on the page is named or pictured, and nothing is written.
  const unreadable = tipServer({ rows: [], intents: [shyIntent], sponsored: true, sponsorshipsError: true });
  const closed = await unreadable.api.attachOrganizerTips(organizer, [bumped, shyPlain]);
  assert.deepEqual([...closed.withheld], [shy]);
  assert.deepEqual(unreadable.calls.upserts, []);
  // With sponsorship off an unsponsored page reads nothing more, and its tips match by their own hash as before.
  const off = tipServer({ rows: [], intents: [shyIntent], sponsorships });
  assert.equal((await off.api.attachOrganizerTips(organizer, [shyTip])).items[0].counterparty, null);
  assert.equal(off.calls.sponsorshipReads, 0);
  // Switched back off (the rollback, FEE-SPONSORSHIP.md §9): a tip the network shows as a fee-bump is still matched to its
  // review through the kept record, so an Anonymous tip whose row was never written still names nobody.
  const rolledBack = tipServer({ rows: [], intents: [shyIntent], sponsorships });
  const after = await rolledBack.api.attachOrganizerTips(organizer, [bumped, shyPlain]);
  assert.equal(after.items[0].counterparty, null, "an Anonymous tip sent sponsored never names its tipper after the rollback");
  assert.deepEqual(plain(after.items[0].tip), { anonymous: true });
  assert.equal(await rolledBack.api.isSavedTransaction(shyTx.xdr, outer), true);
  // And when that record cannot be read then, the page's incoming senders are withheld, as while sponsored.
  const closedOff = await tipServer({ rows: [], intents: [shyIntent], sponsorshipsError: true }).api.attachOrganizerTips(organizer, [bumped, shyPlain]);
  assert.deepEqual([...closedOff.withheld], [shy]);
});

test("when the saved reviews cannot be read, no incoming sender on the page is named or pictured", async () => {
  const { items, withheld } = await tipServer({ rows: [], intentsError: true }).api.attachOrganizerTips(organizer, [shyTip, shyPlain,
    item({ id: "5:sac-0", hash: "c".repeat(64), direction: "sent", counterparty: tipper })]);
  assert.deepEqual([...withheld], [shy], "incoming senders only; the organizer's own sends are unaffected");
  assert.ok(items.every(row => row.tip === undefined));
  // A tip row that is readable still decides its own row.
  const named = await tipServer({ rows: [{ ...shyRow, show_username: false }], intentsError: true }).api.attachOrganizerTips(organizer, [shyTip]);
  assert.equal(named.items[0].counterparty, null);
  // walletActivity.ts drops withheld identities, and fails closed if the whole tip read throws.
  const server = read("../lib/server/walletActivity.ts");
  assert.match(server, /identities: identities\.filter\(identity => shown\.has\(identity\.address\) && !withheld\.has\(identity\.address\)\)/);
  assert.match(server, /\.catch\(\(\) => \(\{ items: withdrawals, withheld: new Set\(withdrawals\.filter\(item => item\.direction === "received"/);
});

test("the unresolved-tip lock is per account and organizer, can be cleared, and sign-out forgets it", () => {
  const a = tip.unresolvedTipKey(owner, organizer);
  assert.equal(a, `${tip.UNRESOLVED_TIP_PREFIX}${owner}:${organizer}`);
  assert.notEqual(a, tip.unresolvedTipKey("00000000-0000-4000-8000-000000000009", organizer));
  assert.notEqual(a, tip.unresolvedTipKey(owner, tipper));
  const store = new Map([[a, "{}"], [tip.unresolvedTipKey(owner, tipper), "{}"], ["other", "1"]]);
  const storage = { get length() { return store.size; }, key: (index: number) => [...store.keys()][index] ?? null, removeItem: (key: string) => { store.delete(key); } };
  tip.forgetUnresolvedTips(storage);
  assert.deepEqual([...store.keys()], ["other"]);
  const settings = read("../components/screens/SettingsScreen.tsx");
  assert.match(settings, /key\?\.startsWith\("salapi:testnet:unresolved-tip:"\)/);
  assert.ok(tip.UNRESOLVED_TIP_PREFIX.startsWith("salapi:testnet:unresolved-tip:"));
  const screen = read("../components/screens/TipScreen.tsx");
  assert.match(screen, /unresolvedKey\.current = unresolvedTipKey\(id, address\);/);
  assert.match(screen, /onClick=\{\(\) => \{ clearUnresolved\(\); setError\(""\); \}\}>\{c\("I checked my wallet history\. Clear this notice"\)\}/);
  assert.match(screen, /c\("Shown as Anonymous in Salapi\. Stellar transactions are public\."\)/);
});

test("the hash bound on reconcile is the prepared transaction's own: signing does not change it", () => {
  const { api } = tipServer();
  const source = sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32, 44));
  const transaction = new sdk.TransactionBuilder(new sdk.Account(source.publicKey(), "1"), { fee: "100", networkPassphrase: sdk.Networks.TESTNET })
    .addOperation(sdk.Operation.payment({ destination: organizer, asset: sdk.Asset.native(), amount: "1" })).setTimeout(30).build();
  const unsigned = transaction.toXDR();
  const expected = Buffer.from(transaction.hash()).toString("hex");
  transaction.sign(source);
  assert.equal(api.preparedTransactionHash(unsigned), expected);
  assert.equal(Buffer.from(transaction.hash()).toString("hex"), expected);
  assert.equal(api.preparedTransactionHash("not-xdr"), null);
});

// ── The tip router (owner decision, 13 Dec 2026): 1% Disaster Vault, 1% Salapi, the rest to the organizer ─────────────

test("the router's split matches the contract: 1% each, rounded half up, and the organizer gets the rest", () => {
  assert.deepEqual(tip.tipRouterSplit(50_000_000n), { organizer: 49_000_000n, vault: 500_000n, salapi: 500_000n });
  assert.deepEqual(tip.tipRouterSplit(10_000_000n), { organizer: 9_800_000n, vault: 100_000n, salapi: 100_000n });
  assert.deepEqual(tip.tipRouterSplit(50n), { organizer: 48n, vault: 1n, salapi: 1n }, "0.5 rounds up, as Cause v2's rounded_fee");
  assert.deepEqual(tip.tipRouterSplit(49n), { organizer: 49n, vault: 0n, salapi: 0n });
  // What reached the organizer is known only for a USDC tip whose saved review named the router.
  assert.equal(tip.tipOrganizerUnits("USDC", "50000000", TIP_ROUTER), "49000000");
  for (const [asset, units, router] of [["XLM", "50000000", TIP_ROUTER], ["USDC", "50000000", undefined], ["USDC", "49", TIP_ROUTER], ["USDC", "5.0", TIP_ROUTER]])
    assert.equal(tip.tipOrganizerUnits(asset, units, router), null, JSON.stringify([asset, units, router]));
});

test("what a tip comes to for each reads as cents that add up to it, and is a Cause v5's own split too (owner, 26 Dec 2026)", () => {
  const { tipFigures } = appRequire()<typeof import("../components/cause/DonateTipSheet.tsx")>("@/components/cause/DonateTipSheet");
  assert.deepEqual(tipFigures(0n), { organizer: "$0.00", salapi: "$0.00" }, "before an amount");
  for (const [usd, organizerGets, salapi] of [["1", "$0.98", "$0.02"], ["2", "$1.96", "$0.04"], ["1.49", "$1.46", "$0.03"], ["10", "$9.80", "$0.20"], ["1234.56", "$1,209.86", "$24.70"]])
    assert.deepEqual(tipFigures(donateTipDraft(usd)!.units), { organizer: organizerGets, salapi }, usd);
  const cents = (figure: string) => { assert.match(figure, /^\$[\d,]+\.\d\d$/); return Number(figure.replace(/\D/g, "")); };
  for (let tipped = 100; tipped <= 30_000; tipped++) {
    const units = BigInt(tipped) * 100_000n, figures = tipFigures(units);
    assert.equal(cents(figures.organizer) + cents(figures.salapi), tipped);
    assert.ok(cents(figures.salapi) >= 2, "a tip never reads as if nothing went to Salapi");
    assert.deepEqual(tipSplit(units), tip.tipRouterSplit(units), "one split, the router's and Cause v5's, for every whole cent");
  }
});

test("the tipper's routed tip is one Activity row: the whole tip, with its fee parts, Salapi's alone since 25 Dec 2026; the organizer sees their 98%", async () => {
  const routedTx = preparedFrom(tipper, "11");
  const usdc = (overrides: Partial<WalletActivityItem>) => item({ hash: routedTx.hash, asset: USDC_ACTIVITY_ASSET, ...overrides });
  const toOrganizer = usdc({ id: "9:sac-2", amountStroops: "49000000" });
  const toVault = usdc({ id: "9:sac-0", amountStroops: "500000", counterparty: TIP_VAULT });
  const toSalapi = usdc({ id: "9:sac-1", amountStroops: "500000", counterparty: TIP_SALAPI });
  const other = item({ id: "8:sac-0", hash: otherHash });
  const row = { transaction_hash: routedTx.hash, organizer_wallet: organizer, tipper_wallet: tipper, asset: "USDC", amount_units: "50000000",
    organizer_units: "49000000", show_username: true };
  const sent = await tipServer({ rows: [row] }).api.attachOrganizerTips(tipper, [toVault, toSalapi, toOrganizer, other], owner);
  assert.deepEqual(plain(sent.items.map(entry => [entry.id, entry.amountStroops, entry.tip ?? null])), [
    ["9:sac-2", "50000000", { anonymous: false, vaultUnits: "500000", salapiUnits: "500000" }],
    ["8:sac-0", "50000000", null],
  ]);
  // The same tip through today's router: both parts are Salapi's and the Vault got nothing.
  const toSecond = usdc({ id: "9:sac-0", amountStroops: "500000", counterparty: TIP_SECOND });
  const toMain = usdc({ id: "9:sac-1", amountStroops: "500000", counterparty: TIP_MAIN });
  const now = await tipServer({ rows: [row] }).api.attachOrganizerTips(tipper, [toSecond, toMain, toOrganizer, other], owner);
  assert.deepEqual(plain(now.items.map(entry => [entry.id, entry.amountStroops, entry.tip ?? null])),
    [["9:sac-2", "50000000", { anonymous: false, vaultUnits: "0", salapiUnits: "1000000" }], ["8:sac-0", "50000000", null]]);
  // Receivers of two different routers are not one tip's fees.
  const mixed = await tipServer({ rows: [row] }).api.attachOrganizerTips(tipper, [toSecond, toSalapi, toOrganizer], owner);
  assert.equal(mixed.items.length, 3);
  // A fee transfer missing from the page (or of another amount): no fold, the organizer's part stays a plain tip row.
  const split = await tipServer({ rows: [row] }).api.attachOrganizerTips(tipper, [toVault, toOrganizer], owner);
  assert.deepEqual(plain(split.items.map(entry => [entry.id, entry.amountStroops, entry.tip ?? null])),
    [["9:sac-0", "500000", null], ["9:sac-2", "49000000", { anonymous: false }]]);
  // The organizer's own movement is the 98%: matched by organizer_units, never the gross amount.
  const received = await tipServer({ rows: [row] }).api.attachOrganizerTips(organizer,
    [usdc({ id: "9:sac-2", direction: "received", counterparty: tipper, amountStroops: "49000000" })]);
  assert.deepEqual(plain(received.items[0].tip), { anonymous: false });
  assert.equal(received.items[0].amountStroops, "49000000");
  // The Salapi fee wallet's movement in the same transaction is never taken for the tip.
  const feeOnly = await tipServer({ rows: [row] }).api.attachOrganizerTips(tipper, [toSalapi], owner);
  assert.equal(feeOnly.items[0].tip, undefined);
});

// Owner report, 28 Dec 2026: with nine tips among the last 30 transactions, the oldest one was past the 30th row, stayed
// three rows, and the page of 32 was refused by the app, so the whole history read as an error.
test("every tip of a full page is one row, and an Anonymous tip stays Anonymous however far down it is", async () => {
  const hashes = Array.from({ length: 30 }, (_, index) => index.toString(16).padStart(64, "0"));
  const usdc = (txHash: string, part: number, amountStroops: string, counterparty: string) =>
    item({ id: `${txHash.slice(-3)}:sac-${part}`, hash: txHash, asset: USDC_ACTIVITY_ASSET, amountStroops, counterparty });
  const rows = hashes.map(transaction_hash => ({ transaction_hash, organizer_wallet: organizer, tipper_wallet: tipper, asset: "USDC", amount_units: "50000000",
    organizer_units: "49000000", show_username: true }));
  const page = hashes.flatMap(txHash => [usdc(txHash, 0, "500000", TIP_SECOND), usdc(txHash, 1, "500000", TIP_MAIN), usdc(txHash, 2, "49000000", organizer)]);
  const sent = await tipServer({ rows }).api.attachOrganizerTips(tipper, page, owner);
  assert.deepEqual(sent.items.map(entry => [entry.hash, entry.amountStroops]), hashes.map(txHash => [txHash, "50000000"]));

  const above = hashes.slice(0, 29).flatMap((txHash, index) => [0, 1].map(part => item({ id: `${index}:sac-${part}`, hash: txHash, direction: "received", counterparty: shy })));
  const { items } = await tipServer({ rows: [shyRow], intents: [shyIntent] }).api.attachOrganizerTips(organizer, [...above, shyTip]);
  assert.equal(items.at(-1)!.counterparty, null, "the 59th row is still an Anonymous tip");
});

test("a routed tip whose row is missing is reconciled from its saved review with what reached the organizer", async () => {
  const routedTx = preparedFrom(tipper, "12");
  const intent = { id: intentId, owner_id: owner, wallet_address: tipper, action: "username_send", consumed_at: "2026-12-13T09:59:00Z",
    transaction_xdr: routedTx.xdr, payload: { network: "Testnet", username: "readers_club", sender: tipper, recipient: organizer, asset: "USDC",
      amountUnits: "50000000", context: { kind: "tip", organizerWallet: organizer, showUsername: false }, tipRouter: TIP_ROUTER } };
  const h = tipServer({ rows: [], intents: [intent] });
  await h.api.attachOrganizerTips(tipper, [item({ id: "9:sac-2", hash: routedTx.hash, asset: USDC_ACTIVITY_ASSET, amountStroops: "49000000" })], owner);
  const [written] = h.calls.upserts[0] as [Row];
  assert.equal(written.amount_units, "50000000"); assert.equal(written.organizer_units, "49000000");
  // recordOrganizerTip refuses a split that is not below the tip, or on XLM.
  for (const bad of [{ asset: "USDC", organizerUnits: "50000000" }, { asset: "XLM", organizerUnits: "49000000" }, { asset: "USDC", organizerUnits: "4.9" }]) {
    const refused = tipServer();
    assert.equal(await refused.api.recordOrganizerTip({ ...record, amountUnits: "50000000", ...bad }), null, JSON.stringify(bad));
    assert.deepEqual(refused.calls.upserts, []);
  }
});

test("the tipper's tip receipt opens the organizer's page, not a plain Send; a received tip still offers Send to the tipper", () => {
  const detail = read("../components/screens/TransferActivityDetail.tsx");
  assert.match(detail, /const organizerHref = !incoming && receipt\.tip && other\?\.handle \? `\/organizer\/\$\{other\.handle\}` : null;/);
  assert.match(detail, /const sendAgain = !context && !receipt\.grant && !organizerHref && other\?\.handle \?/);
  assert.match(detail, /: organizerHref \? \{ href: organizerHref, label: t\("viewOrganizer"\) \}\n\s+: sendAgain \?/);
  assert.match(read("../lib/i18n/activity-receipts.ts"), /viewOrganizer: \["View organizer", "Tingnan ang organizer", "Lihat penggalang dana", "Xem người tổ chức"\]/);
});

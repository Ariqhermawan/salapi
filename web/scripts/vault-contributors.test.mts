import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { vaultContributorWallets, withVaultContributors } from "../lib/vault-contributors.ts";
import { publicAccountPhotoPath } from "../lib/public-account-photo.ts";
import { rememberVaultContribution, steadyVaultMonths, withConfirmedVaultContributions } from "../lib/vault-confirmed-contributions.ts";

const NAMED = "GDWVRT5HPEDYTMXHMWZITNIINH7I6IHD2MBP34O6LD5USML5HOQSIQOA";
const NO_PHOTO = "GB6XLEXOABYM65LSYLSNJAXXLCGE7FMQ3PZYGGJBCYS673DWNKHCCVDC";
const UNNAMED = "GCVWWHS6SF33JMHY7TX34JH52ZXOIWUEXFXGJLA56U6RYPGLNWI5MAA4";
const VERSION = "abcdefghijklmnop";

const events = [
  { id: "1", kind: "contribution", counterparty: NAMED },
  { id: "2", kind: "contribution", counterparty: NO_PHOTO },
  { id: "3", kind: "contribution", counterparty: NAMED },
  { id: "4", kind: "contribution", counterparty: UNNAMED },
  { id: "5", kind: "contribution", counterparty: NAMED, causeId: "3" },
  { id: "6", kind: "payout", counterparty: NAMED },
];

test("only direct contributions are looked up, each wallet once, newest first", () => {
  assert.deepEqual(vaultContributorWallets(events), [NAMED, NO_PHOTO, UNNAMED]);
  assert.deepEqual(vaultContributorWallets([{ kind: "contribution", counterparty: null }]), []);
});

test("a registry-named contributor shows as @username with their public photo; others keep the short address", () => {
  const handles = new Map([[NAMED, "tiefanggita"], [NO_PHOTO, "evansfta"]]);
  const photos = new Map([[NAMED, publicAccountPhotoPath(NAMED, VERSION)]]);
  const rows = withVaultContributors(events, handles, photos);
  assert.deepEqual(rows[0].contributor, { handle: "tiefanggita", photoUrl: `/api/public/account-photo/${NAMED}?v=${VERSION}` });
  assert.deepEqual(rows[1].contributor, { handle: "evansfta", photoUrl: null }, "no photo: initials");
  assert.equal(rows[2].contributor?.handle, "tiefanggita");
  assert.equal(rows[3].contributor, undefined, "no registered @username: no name and no face");
  assert.equal(rows[4].contributor, undefined, "a cause's 1% fee is never a person");
  assert.equal(rows[5].contributor, undefined, "payouts are partners, not contributors");
});

test("a malformed handle or a photo URL of another shape is never shown", () => {
  const rows = withVaultContributors(events, new Map([[NAMED, "Not A Handle"], [NO_PHOTO, "evansfta"]]),
    new Map([[NO_PHOTO, "https://lh3.googleusercontent.com/raw"]]));
  assert.equal(rows[0].contributor, undefined);
  assert.deepEqual(rows[1].contributor, { handle: "evansfta", photoUrl: null });
});

test("the Vault feed resolves contributors on the server and the row renders @username with the photo", () => {
  const actions = readFileSync(new URL("../lib/server/disasterV4Events.ts", import.meta.url), "utf8");
  const server = readFileSync(new URL("../lib/server/vaultContributors.ts", import.meta.url), "utf8");
  const controls = readFileSync(new URL("../components/DisasterControls.tsx", import.meta.url), "utf8");
  assert.match(actions, /const events = await withVaultContributorIdentities\(activity\.events\);/);
  assert.match(actions, /\{ ok: true as const, \.\.\.activity, events,/);
  // One two-way registry batch; photos only for the wallets it names.
  assert.match(server, /readRegistryHandles\(wallets, /);
  assert.match(server, /const named = wallets\.filter\(wallet => handles\.has\(wallet\)\);/);
  assert.match(server, /readPublicAccountPhotos\(named\)/);
  assert.match(controls, /contributor \? `@\$\{contributor\.handle\}` : shortAddress\(event\.counterparty\)/);
  assert.match(controls, /<AccountAvatar name=\{contributor\.handle\} photoUrl=\{contributor\.photoUrl\} size=\{36\} alt="" \/>/);
});

test("a contribution this tab confirmed shows on top, counted once, until the edge-cached feed lists it", () => {
  const hash = "a".repeat(64);
  const at = Date.UTC(2026, 11, 13, 3, 0, 0);
  rememberVaultContribution("usdc-v4", { hash, link: `https://stellar.expert/explorer/testnet/tx/${hash}`, amount: "1000000000",
    wallet: NAMED, contributor: { handle: "nek_ijah", photoUrl: null }, at });
  const stale = { ok: true as const, events: [{ hash: "b".repeat(64), kind: "contribution" }], counts: { contributions: 20, payouts: 1 } };
  const shown = withConfirmedVaultContributions("usdc-v4", stale, at + 5_000);
  assert.equal(shown.counts.contributions, 21);
  assert.equal(shown.counts.payouts, 1);
  assert.deepEqual(shown.events[0], { id: `confirmed:${hash}`, ledger: 0, hash, link: `https://stellar.expert/explorer/testnet/tx/${hash}`,
    action: "Contribution", kind: "contribution", counterparty: NAMED, amount: "1000000000", time: "2026-12-13T03:00:00.000Z",
    contributor: { handle: "nek_ijah", photoUrl: null } });
  // Once the feed lists the same transaction it is the feed's row, never a second one.
  const caughtUp = { ...stale, events: [{ hash, kind: "contribution" }, ...stale.events], counts: { contributions: 21, payouts: 1 } };
  assert.equal(withConfirmedVaultContributions("usdc-v4", caughtUp, at + 5_000), caughtUp);
  // Another vault, or a row the feed never listed after two minutes, adds nothing.
  assert.equal(withConfirmedVaultContributions("legacy-v4", stale, at + 5_000), stale);
  assert.equal(withConfirmedVaultContributions("usdc-v4", stale, at + 120_000), stale);
});

test("the receipt shows at confirm and Activity lists the contribution without waiting for the edge copy", () => {
  const screen = readFileSync(new URL("../components/screens/TransparencyScreen.tsx", import.meta.url), "utf8");
  const controls = readFileSync(new URL("../components/DisasterControls.tsx", import.meta.url), "utf8");
  const actions = readFileSync(new URL("../app/disaster-v4-actions.ts", import.meta.url), "utf8");
  assert.match(screen, /rememberVaultContribution\(vaultKey, \{ hash, link, amount: result\.amountUnits, wallet: result\.wallet,/);
  assert.match(screen, /void readVault\(\)\.then\(balance => setDone\(shown => shown\?\.hash === hash/);
  assert.match(screen, /vaultBalanceStroops=\{receiptBalance\}/);
  assert.match(controls, /setFeed\(current => withConfirmed\(vaultKey, next\)/);
  assert.match(actions, /wallet: signer\.publicKey, contributor: await contributor/);
});

test("a partial months answer never lowers a month already shown; a complete one is taken as it is", () => {
  const month = (name: string, collected: string) => ({ month: name, collectedUnits: collected, giftUnits: collected,
    causeFeeUnits: "0", tipFeeUnits: "0", openingUnits: "0", gifts: 1, paidOutUnits: "0" });
  // 16 Dec 2026: $853.95 shown, then a read without the live window answered the stored rows alone, $835.95.
  const shown = { ok: true as const, partial: false, causeFees: null, months: [month("2026-12", "8539500000"), month("2026-11", "100")] };
  const partial = { ok: true as const, partial: true, causeFees: null, months: [month("2026-12", "8359500000"), month("2026-11", "100")] };
  const steady = steadyVaultMonths(shown, partial);
  assert.equal(steady.months[0].collectedUnits, "8539500000");
  assert.equal(steady.partial, true, "the answer still says it may be low");
  // A partial answer that is higher (a new gift) is shown; a month the shown answer lacked is shown as read.
  const higher = { ...partial, months: [month("2027-01", "5"), month("2026-12", "8549500000")] };
  assert.deepEqual(steadyVaultMonths(shown, higher).months.map(row => row.collectedUnits), ["5", "8549500000"]);
  // A complete answer is the truth, even lower; nothing shown yet takes the partial answer as it is.
  const complete = { ...partial, partial: false };
  assert.equal(steadyVaultMonths(shown, complete), complete);
  assert.equal(steadyVaultMonths(null, partial), partial);
  const controls = readFileSync(new URL("../components/DisasterControls.tsx", import.meta.url), "utf8");
  assert.match(controls, /const nextMonths = read\?\.ok \? steadyVaultMonths\(shown\?\.ok \? shown : null, read\) : null;/);
  assert.match(controls, /if \(nextMonths\) \{ keptMonths\.set\(vaultKey, nextMonths\); setMonths\(nextMonths\); \}/);
  // Until this tab has one complete answer, a partial one is not the month's total (the 7-day count shows instead).
  assert.match(controls, /if \(read\?\.ok && !read\.partial\) completeMonths\.add\(vaultKey\);/);
  assert.match(controls, /const monthRows = !months\?\.ok \|\| \(months\.partial && !completeMonths\.has\(vaultKey\)\) \? \[\] :/);
  // A first read that fails or comes back partial is read once more after RETRY_MS, never in a loop.
  assert.match(controls, /const RETRY_MS = 4_000;/);
  assert.match(controls, /const initialLoad = setTimeout\(\(\) => void refresh\(\)\.then\(whole => \{\n\s+if \(!whole\) retry = setTimeout\(\(\) => void refresh\(\), RETRY_MS\);\n\s+\}\), 0\);/);
  assert.match(controls, /clearTimeout\(retry\);/);
  assert.equal(controls.split("RETRY_MS").length, 3);
});

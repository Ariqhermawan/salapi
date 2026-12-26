import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import ts from "typescript";
import { DISASTER_VAULT_COPY } from "../lib/i18n/disaster-vault.ts";

const screen = readFileSync(new URL("../components/screens/TransparencyScreen.tsx", import.meta.url), "utf8");
const vaultCss = readFileSync(new URL("../components/screens/VaultScreen.module.css", import.meta.url), "utf8");
const controls = readFileSync(new URL("../components/DisasterControls.tsx", import.meta.url), "utf8");
const pending = readFileSync(new URL("../components/vault/VaultPoolPending.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../components/screens/VaultsRevamp.module.css", import.meta.url), "utf8");
const parts = readFileSync(new URL("../components/VaultParts.tsx", import.meta.url), "utf8");
const partsCss = readFileSync(new URL("../components/VaultParts.module.css", import.meta.url), "utf8");
const actions = readFileSync(new URL("../app/disaster-v4-actions.ts", import.meta.url), "utf8");

test("v4 every contribution phase uses the single-navigation-reserve layout", () => {
  // The Vault/Activity view keeps the shared screen layout; the amount and
  // receipt steps are source short screens that fill the frame (`.short-body`).
  assert.equal((screen.match(/styles\.disasterScreen/g) ?? []).length, 1);
  assert.match(css, /\.disasterScreen\s*\{\s*padding: 16px 20px;/);
  assert.match(screen, /<div className=\{parts\.flow\} data-testid="vault-contribute-amount">/, "the web popup waits for this step (lib/web-view.ts FRAME_READY)");
  assert.match(screen, /<div className=\{parts\.flowHost\}[^>]*>/);
  assert.match(partsCss, /:global\(\.sl-main\):has\(\.flow\) > :global\(\.sl-state-enter\)/);
});

test("v4 explains the shared fund with a small safe illustration and live contract rules", () => {
  assert.match(screen, /<h1>Disaster Vault<\/h1>/);
  assert.match(controls, /Contributions gather in one shared Testnet fund, separate from personal wallets/);
  // Owner pick K6 (board R2, 20 Dec 2026): IN and OUT cards and the guard list under the pool, no info sheet; the loaded
  // card and the one waiting for the pool (also the route's loading frame) share them.
  for (const phrase of ["IN", "OUT", "of every cause gift, once it is paid out", "to two aid groups when a disaster hits, half each",
    "Guarded by 3 Salapi leaders", "2 of 3 sign each payout, then a wait", "Partner NGOs", "None signed yet · logo and profile once signed"]) {
    assert.ok(pending.includes(`copy("${phrase}")`), phrase);
    assert.ok(phrase in DISASTER_VAULT_COPY, `${phrase} is translated`);
  }
  assert.match(pending, /<strong>1%<\/strong>/);
  assert.match(pending, /<strong>20%<\/strong>/);
  // No guardian address under the pool until Ariq names them at a new vault deploy (plan-v42, 13 Dec 2026).
  assert.doesNotMatch(pending, /\bG[A-Z2-7]{55}\b|stellar\.expert|config\.signers/);
  // The rows open nothing, so no chevron (owner, 20 Dec 2026: "Hapus panahnya").
  assert.doesNotMatch(pending, /RiArrowRightSLine|rowChev/);
  // The web page keeps its Aid groups strip in place of the partners row.
  assert.match(vaultCss, /:global\(\[data-web-vault\]\) \.keeps > \[data-partners\] \{ display: none; \}/);
  assert.match(controls, /<VaultFacts copy=\{copy\} \/>/);
  assert.doesNotMatch(controls, /VaultSheet|infoOpen|RiInformationFill/);
  assert.match(controls, /Create an urgent cause/);
  assert.match(controls, /Direct gifts and 1% Cause v2 fees/);
  assert.match(screen, /<ScreenHeaderBar title=\{copy\("Contribute"\)\}/);
  assert.match(screen, /aria-label="Contribution destination"/);
  assert.match(controls, /disaster-vault-empty\.webp/);
  assert.ok(statSync(new URL("../public/illustrations/disaster-vault-empty.webp", import.meta.url)).size < 250_000);
  assert.match(controls, /<ol className=\{styles\.vaultSteps\}>/);
  assert.match(controls, /pool\.config\.timelock_ledgers/);
  assert.equal((controls.match(/pool\.config\.cap_bps \/ 100/g) ?? []).length, 2);
  assert.match(controls, /Two of the three different signer wallets/);
  assert.match(controls, /Two approvals can pause or resume payouts/);
  assert.match(controls, /Approving a request\s+does not reserve it/);
  assert.match(controls, /do not mean independent key custody/);
});

test("v4 success receipt requires a verified Testnet hash and refreshes the pool before showing its balance", () => {
  assert.match(screen, /result\.ok && \/\^\[a-f0-9\]\{64\}\$\/i\.test\(result\.hash\)/);
  assert.match(screen, /const balance = await readVault\(\);\s*setDone\(\{ link: result\.link, hash: result\.hash, amountStroops: result\.amountStroops, amountUsd: result\.amountUsd, balance \}\);\s*setPhase\("done"\)/);
  assert.match(screen, /<VaultContributionReceipt hash=\{done\.hash\} link=\{done\.link\} amountStroops=\{done\.amountStroops\} amountUsd=\{done\.amountUsd\}/);
  // The balance under the receipt is the pool read after the write, never the one from before it; once that read has
  // answered, a later Realtime read that is higher moves it (board J1, owner 13 Dec 2026), and the gift rolls in once.
  assert.match(screen, /const receiptBalance = typeof done\.balance === "string" && livePool !== null && BigInt\(livePool\) > BigInt\(done\.balance\) \? livePool : done\.balance;/);
  assert.match(screen, /vaultBalanceStroops=\{receiptBalance\} onDone=\{finish\} asset=\{done\.asset\} fresh \/>/);
  // Board J1 (owner pick, 13 Dec 2026): one card thanks the giver over the Vault tab's moving piggy bank and holds the
  // vault's balance on the landing's waves, rolling (MoneyFlow); a card says what the vault does; the rows and a share sheet.
  assert.match(parts, /copy\("Thank you!"\)/);
  assert.match(parts, /You gave \{amount\} to the Disaster Vault/);
  assert.match(parts, /The vault now holds \{amount\}/);
  assert.match(parts, /<VaultPiggyScene funded \/>/);
  assert.match(parts, /<VaultBalance copy=\{copy\}/);
  assert.match(readFileSync(new URL("../components/vault/VaultBalance.tsx", import.meta.url), "utf8"), /<SilkDrift className=\{styles\.balanceWaves\} \/>/);
  assert.match(parts, /<MoneyFlow value=\{formatUsdcList\(shown\)\} \/>/);
  for (const rule of ["1% of every cause donation lands here once it is paid out.", "When a disaster hits, 20% of the vault goes to two aid groups there, half each.",
    "Give again any time with Contribute, or donate straight to a disaster."]) assert.ok(parts.includes(`copy("${rule}")`), rule);
  assert.doesNotMatch(parts, /VaultGiftCard|doodle-coins\.png" alt="" \/>\s*<\/div>/, "no second poster and no doodle: the receipt fits one screen");
  assert.match(parts, /<VaultGiftShareSheet amount=\{amountLabel\}/);
  for (const row of ["Amount", "Status", "Receipt ID"]) assert.match(parts, new RegExp(`label=\\{copy\\("${row}"\\)\\}`));
  assert.match(parts, /\{copy\("Confirmed"\)\} · Stellar Testnet/, "status and network share one row");
  assert.match(parts, /formatStroops\(amountStroops\)/, "the receipt keeps the exact stroop amount");
});

test("guests sign in before contributing; the server signs only with the owner's own wallet", () => {
  const page = readFileSync(new URL("../app/vault/contribute/page.tsx", import.meta.url), "utf8");
  assert.match(page, /if \(supabaseConfigured\(\) && !\(await currentUserId\(\)\)\) redirect\(`\/signin\?\$\{new URLSearchParams\(\{ next: here \}\)\}`\)/);
  const contribute = actions.slice(actions.indexOf("export async function disasterV4Contribute"), actions.indexOf("export async function disasterV4ContributionReceipt"));
  assert.match(contribute, /await getAuthenticatedSigner\(\)/);
  assert.doesNotMatch(contribute, /getSigner\(\)/, "no shared demo signer fallback for a guest");
  assert.match(contribute, /getMarketPrices\(\{ forceRefresh: true \}\)/);
  assert.match(contribute, /marketUsdToStroops\(amountUsd/);
  assert.match(contribute, /readAccountSpending\(signer\.publicKey\)/);
  assert.doesNotMatch(actions, /import \{[^}]*\bgetSigner\b[^}]*\} from "@\/lib\/server\/userWallet"/);
});

test("the contribute step follows the source amount screen", () => {
  assert.match(screen, /const PRESETS = \["2", "5", "10", "20"\]/);
  // The amount starts empty; back from adding money it is the amount that was left (useKept).
  assert.match(screen, /const \[left\] = useState\(\(\) => initialPhase === "amount" \? takeKept\("\/vault\/contribute"\) : null\);\s*const typed = useLocalAmount\(usdc, left \?\? undefined\);\s*const amount = typed\.usd;/);
  assert.match(screen, /copy\("Amount · USD"\)/);
  assert.match(screen, /copy\("From your balance"\)/);
  assert.match(screen, /copy\("Enter \$1 or more\."\)/);
  assert.match(screen, /That is more than your Salapi balance of \{amount\}\./);
  assert.match(screen, /copy\("Your balance is under \$1"\)/);
  // Add money goes through the Top up mark (this path with its query), so Top up comes back by popping to it, and the
  // typed amount is handed back once (useKept).
  assert.match(screen, /const addMoney = useAddMoney\(\(\) => typed\.carried\);/);
  // Owner decision (14 Dec 2026): the amount step opens Review contribution, and only its Confirm sends.
  assert.match(screen, /onClick=\{\(\) => \{ setErr\(""\); if \(typed\.settle\(\) === null\) return; typed\.hold\(\); setPhase\("review"\); \}\}>\s*\{copy\("Review contribution"\)\}/);
  assert.match(screen, /pending \? copy\("Contributing…"\) : copy\("Confirm contribution"\)/);
  assert.equal(screen.match(/onClick=\{contribute\}/g)?.length, 1, "only the Review step's Confirm sends");
  // The spendable balance comes from the shared read, or the dev/CI harness balance (null in production).
  assert.match(screen, /useSpendingBalance\(initialPhase === "amount" \? "\/api\/account\/spending" : null, harnessBalance\)/);
  // Over the spendable balance: the reserve, the fee or the balance is named, with the limit; quick amounts above it are off.
  assert.match(screen, /spendShortfall\(amountStroops, spendable, feeAllowance\)/);
  // Quick amounts and the limit leave room for the network fee: a fixed ceiling until the server names the exact fee.
  assert.match(screen, /const feeAllowance = serverShortfall\?\.feeStroops \? BigInt\(serverShortfall\.feeStroops\) : NETWORK_FEE_ESTIMATE_STROOPS;/);
  assert.match(screen, /> usableStroops;/);
  assert.match(screen, /lineForShortfall\(locale, shortfall, usdPerXlm,/);
  assert.match(screen, /disabled=\{pending \|\| presetOff\(value\)\}/);
  assert.match(screen, /isInsufficientBalance\(result\)/);
  assert.match(screen, /<ShortDoodle kind="vault" \/>/);
  assert.doesNotMatch(screen, /Contribute anonymously/, "no identity to anonymise yet");
});

test("the success route reads the receipt from the chain for the contributing wallet only", () => {
  const route = readFileSync(new URL("../app/vault/success/[id]/page.tsx", import.meta.url), "utf8");
  // [C3] Any pinned vault: the receipt's own contract picks the vault, and the pool shown is that vault's.
  assert.match(route, /disasterV4ContributionReceipt\(id, ANY_PINNED_VAULT\)/);
  assert.match(route, /disasterV4State\(receipt\.vaultKey\)/);
  assert.doesNotMatch(route, /redirect\(`\/tx\//);
  const receipt = actions.slice(actions.indexOf("export async function disasterV4ContributionReceipt"));
  assert.match(receipt, /invocation\.functionName\.toString\(\) !== "contribute"/);
  assert.match(receipt, /from !== viewer/);
  assert.match(receipt, /tx\.source !== from/);
});

test("row H splits the vault into Vault, Disasters, Progress and Activity, keeping guardian actions and proof intact", () => {
  // Owner decision (12 Dec 2026, row H): four tabs on the screen; the controls draw one public part each, or the guardian view.
  assert.match(screen, /\{VAULT_TABS\.map\(tab => \(/);
  assert.match(screen, /aria-selected=\{view === tab\}/);
  assert.doesNotMatch(screen, /This local preview/, "no local-preview wording in production");
  assert.match(controls, /type Tab = "vault" \| "balance" \| "progress" \| "activity";/);
  assert.match(controls, /if \(tab !== "vault"\) return \(/);
  assert.match(controls, /\{tab === "balance" && <>/);
  assert.match(controls, /\{tab === "progress" && moneySent\(/);
  assert.match(controls, /\{tab === "activity" && <>/);
  assert.match(controls, /aria-label="Payout requests"/);
  assert.doesNotMatch(controls, /useSearchParams|Filter activity/, "no inner tabs or activity filter: the screen owns the tabs");
  assert.match(screen, /<DisasterControls pool=\{pool\} vaultKey=\{vaultKey\} onRefresh=\{refresh\} tab="balance"/);
  assert.match(screen, /<DisasterControls pool=\{pool\} vaultKey=\{vaultKey\} onRefresh=\{refresh\} tab="progress"/);
  // Each tab reads only what it shows, and the poll is slower and pauses in a hidden tab.
  assert.match(controls, /tab === "vault" \? disasterV4Proposals\(before, vaultKey\) : Promise\.resolve\(null\)/);
  // Perf round 3: the feed is a public GET that starts beside the pool's Server Action, never gated on the pool.
  assert.match(controls, /tab !== "vault" \? readVaultEvents\(vaultKey, liveQuery\(live\)\) : Promise\.resolve\(null\)/);
  assert.match(controls, /fetch\(`\/api\/public\/disaster-vault\/events\?vault=\$\{encodeURIComponent\(vaultKey\)\}\$\{at\}`/);
  assert.match(controls, /const proposalsGate = tab === "vault" \? contractId : "activity";/);
  assert.match(controls, /\}, \[proposalsGate, before, tab, vaultKey, live\]\);/);
  assert.match(controls, /if \(document\.hidden\) return;[\s\S]*\}, 30_000\);/);
  assert.match(controls, /event\.kind === "payout"/);
  assert.match(controls, /Two of the three different signer wallets must approve it/);
  assert.match(controls, /wait \{ledgers\} ledgers[\s\S]*ledgers: pool\.config\.timelock_ledgers/);
  // Board H3 (owner 13 Dec 2026, "money sent tapi gaada"): the running disasters under Not sent yet, and Money sent
  // with only the transfers that happened, each test payout with its proof on Stellar, or "No payouts yet".
  assert.match(controls, /<h2 id="vault-not-sent" className=\{vault\.sectionTitle\}>\{copy\("Not sent yet"\)\}<\/h2>\s*<ul className=\{`\$\{parts\.card\} \$\{vault\.sentList\}`\}>\{sentRows\}<\/ul>/);
  assert.match(controls, /<h2 id="vault-money-sent" className=\{vault\.sectionTitle\}>\{copy\("Money sent"\)\}<\/h2>\s*<ul className=\{`\$\{parts\.card\} \$\{vault\.sentList\}`\}>\{rows\}<\/ul>/);
  assert.match(controls, /: payoutEvents\.length === 0 \? <li><p className=\{styles\.activityEmpty\}>/);
  assert.match(controls, /t\("Test payout · \{day\}", \{ day: dayOf\(event\) \}\)/);
  assert.match(controls, /copy\("To 1 test wallet, not an aid group\."\) : wallets > 1 \? t\("To \{n\} test wallets, not aid groups\.", \{ n: wallets \}\)/);
  assert.match(controls, /<a href=\{event\.link\} target="_blank" rel="noopener noreferrer">\{copy\("See it on Stellar"\)\}<\/a>/);
  assert.doesNotMatch(controls, /\/ngo\/\$\{partner\.wallet\}|copy\("Test wallet"\)/, "a test payout never links a test wallet as if it were a partner");
  // Board H4: the week's gifts, then "Latest gifts" with each row's day and time.
  assert.match(controls, /<h3>\{copy\("Latest gifts"\)\}<\/h3><span>\{copy\("Newest first"\)\}<\/span>/);
  assert.match(controls, /count === 1 \? "1 gift in the last \{days\} days" : "\{n\} gifts in the last \{days\} days"/);
  assert.match(controls, /causeFee \? t\("1% cause fee · \{time\}", \{ time: whenOf\(event\) \}\) : tipFee \? copy\("1% of a tip · \{time\}"\)\.replace\("\{time\}", \(\) => whenOf\(event\)\) : whenOf\(event\)/);
  // The tip router's 1% (13 Dec 2026) names no tipper: "A tip", never a wallet or @name, even for a named tip.
  assert.match(controls, /: tipFee \? copy\("A tip"\) : contributor \?/);
  // Loading is not a failure.
  assert.match(controls, /const loading = !pool;/);
  assert.match(controls, /D3 report, controls and acceptance evidence/);
});

test("D3 balance, history, proposal archive, and the original settlement controls remain separate", () => {
  const page = readFileSync(new URL("../app/vault/legacy-d3/page.tsx", import.meta.url), "utf8");
  const archive = readFileSync(new URL("../app/vault/legacy-d3/LegacyD3Archive.tsx", import.meta.url), "utf8");
  const settlement = readFileSync(new URL("../components/LegacyD3Settlement.tsx", import.meta.url), "utf8");
  assert.match(screen, /href="\/vault\/legacy-d3"/);
  assert.match(page, /await disasterLegacyArchive\(\)/);
  assert.match(page, /<LegacyD3Archive archive=\{archive\} dollarsOnly=\{dollarsOnly\} nowValues=\{nowValues\} eventValues=\{eventValues\} \/>/);
  assert.match(archive, /^"use client";/, "the words follow the reader's language on the client");
  // The quote's freshness check reads the clock, so today's figures arrive worked out: none is redone in hydration.
  assert.doesNotMatch(archive, /xlmNowFigure|Date\.now/);
  assert.match(archive, /Original pool balance/);
  assert.match(archive, /Unsettled D3 proposals/);
  assert.match(archive, /Recent D3 activity/);
  assert.match(settlement, /disasterPropose/);
  assert.match(settlement, /disasterApprove/);
  assert.match(settlement, /disasterExecute/);
  assert.match(settlement, /useUnresolvedSubmission\("disaster:d3"\)/);
  assert.doesNotMatch(settlement, /disasterV4/);
});

test("Disaster Vault never presents preview balances, events, NGO assignments, or writes as live", () => {
  for (const source of [screen, controls]) {
    assert.doesNotMatch(source, /previewPool|PREVIEW_DISASTER|PREVIEW_EVENT_COPY|sample-contribution|sample-payout|Preview contribution/);
  }
  // The payout card rounds to two decimals; the guardian review states where the odd stroop goes, exactly.
  assert.match(readFileSync(new URL("../components/DisasterPartnersV4.tsx", import.meta.url), "utf8"), /Any odd stroop goes to the second wallet\./);
  // Until the pool is read and verified, Contribute is drawn disabled (VaultPoolPending), in the page and its loading frame.
  assert.match(controls, /if \(\(!pool \|\| !pool\.ok\) && tab !== "vault"\) \{[\s\S]*?<VaultPoolPending copy=\{copy\} failed=\{!loading\} \/>/);
  assert.match(pending, /\$\{vault\.bankButton\}`\} disabled>\{copy\("Contribute"\)\}/);
  assert.match(readFileSync(new URL("../components/route-loading/VaultLoading.tsx", import.meta.url), "utf8"), /<VaultPoolPending copy=\{copy\} \/>/);
});

test("guardian partner setup keeps a stable disclosure and wallet input IDs", () => {
  const partners = readFileSync(new URL("../components/DisasterPartnersV4.tsx", import.meta.url), "utf8");
  assert.match(partners, /<details id="disaster-partner-staging"/);
  assert.match(partners, /<summary id="disaster-partner-staging-toggle">/);
  assert.match(partners, /id="disaster-partner-first"/);
  assert.match(partners, /id="disaster-partner-second"/);
});

test("Progress is one screen: no NGO directory or payout card, and old directory links still open it", () => {
  const screen = readFileSync(new URL("../components/screens/TransparencyScreen.tsx", import.meta.url), "utf8");
  // Owner (13 Dec 2026, board H3): Money sent, then the aid groups' updates; guardians alone get more below.
  assert.doesNotMatch(screen, /DisasterNgoDirectory|payout-info-title|copy\("How the vault pays out"\)/);
  assert.match(screen, /copy\("Two aid groups get 20% of the vault for this disaster\. Its proof will show under Money sent\."\)/);
  // Not sent yet rows open nothing: a row that leads to the cause read as if money had gone to it.
  assert.match(screen, /<div className=\{vault\.sentRow\}>\s*<MediaImg src=\{disaster\.coverSrc\}/);
  // Vault, Disasters and Progress are one screen each: only Activity, the list that scrolls, carries the credit footer.
  assert.match(screen, /\{view === "activity" \? <footer className=\{styles\.footer\}>/);
  assert.match(screen, /params\.delete\("cat"\)/);
});

test("partner acceptance links restore the disaster reference and retain wallet identity boundaries", () => {
  const partners = readFileSync(new URL("../components/DisasterPartnersV4.tsx", import.meta.url), "utf8");
  const screen = readFileSync(new URL("../components/screens/TransparencyScreen.tsx", import.meta.url), "utf8");
  assert.match(screen, /initialReference=\{partnerLink \?\? \(featured \? partnerReference\(featured\) : null\)\}/);
  assert.match(screen, /scrollToOnLoad=\{!!partnerLink\}/);
  assert.match(screen, /const partnerLink = searchParams\.get\("partner"\);/);
  assert.match(partners, /disasterV4PartnerAssignment\(reference, vaultKey\)/);
  // The acceptance link names the vault's own partner path; the XLM vault keeps `/vault?partner=` while it is current.
  assert.match(partners, /\$\{partnerPath\}\$\{encodeURIComponent\(releaseId\)\}/);
  assert.match(partners, /partnerPath = "\/vault\?partner="/);
  assert.match(screen, /partnerPath=\{vaultPartnerPath\(vaultKey, rollout\)\}/);
  assert.match(partners, /Sign in with one of the assigned partner wallets to accept/);
  assert.match(partners, /ledger records wallet addresses; this view does not identify an organization from its wallet/);
});

test("the live Vault response comes from the indexed v2 publication catalog and is bound back to Stellar", () => {
  const screen = readFileSync(new URL("../components/screens/TransparencyScreen.tsx", import.meta.url), "utf8");
  const action = readFileSync(new URL("../app/disaster-v4-actions.ts", import.meta.url), "utf8");
  const cause = readFileSync(new URL("../lib/server/causeCampaignV2.ts", import.meta.url), "utf8");
  // The running disaster is a public GET beside the pool's Server Action (Server Actions run one at a time).
  const route = readFileSync(new URL("../app/api/public/cause-campaign-v2/featured-disaster/route.ts", import.meta.url), "utf8");
  // [C19] The feed and the cause link follow the vault's own cause deployment (v2 for CB76, v3 for the USDC vault).
  assert.match(screen, /readFeaturedDisaster\(causeKey\)/);
  assert.match(screen, /const causeHref = \(disaster: FeaturedDisaster\) => `\/cause\/\$\{disaster\.routeId\}`;/);
  assert.match(action, /publicCauseV2FeaturedDisaster\(\)/);
  // The route names its namespace; the shared handler reads that deployment's featured disaster ([C19]: the vault its fees fund).
  assert.match(route, /causeFeaturedDisasterGET\(request, "v2"\)/);
  assert.match(readFileSync(new URL("../lib/server/causePublicRoutes.ts", import.meta.url), "utf8"), /publicCauseV2FeaturedDisaster\(deployment\)/);
  assert.match(cause, /readPublishedCauseV2CatalogMetadata\(contractId/);
  assert.match(cause, /campaign\.metadataHash !== record\.metadataHash/);
  assert.match(cause, /photo\.sha256 === file\.sha256/);
  assert.doesNotMatch(screen, /Bantayan Island|Tulong Cebu Relief|Bangon Marikina/);
});

test("Cause v2 Vault activity requires both its release record and matching native transfer to v4", () => {
  const action = readFileSync(new URL("../lib/server/disasterV4Events.ts", import.meta.url), "utf8");
  const scanner = readFileSync(new URL("../lib/server/disasterV4Activity.ts", import.meta.url), "utf8");
  // One scan per (vault, cause, SAC) triple from the registries: the cause whose fees fund the vault, in its token.
  assert.match(action, /causeDeployment\(vault\.causeKey\)\?\.contractId/);
  assert.match(action, /readDisasterV4Activity\(new rpc\.Server\(RPC_URL[\s\S]*vaultId: id, causeV2Id: causeV2, causeV4Id: causeV4, sacId: vault\.tokenSac/);
  assert.doesNotMatch(action, /latestLedger - 720/, "the feed reads the whole RPC window, not the last hour");
  assert.match(scanner, /topics: \[\[sym\("released"\), "\*", "\*"\]\]/);
  assert.match(scanner, /topics: \[\[sym\("transfer"\), addr\(from\), addr\(vaultId\), "\*"\]\]/);
  assert.match(scanner, /return description \? \[\{ event, description: causeKey \? \{ \.\.\.description, causeKey \} : description, from \}\] : \[\];/);
  // K14: the split-claims contract's releases are read too, each fee checked against its own contract's transfer.
  assert.match(scanner, /\.\.\.causeFees\(releases\.events, causeV2Id\), \.\.\.\(causeV4Id \? causeFees\(splitReleases\.events, causeV4Id, "v4"\) : \[\]\)/);
  // The tip router's 1%: its `tipped` event, checked against the tipper's own transfer to the vault in the same ledger.
  assert.match(scanner, /topics: \[\[sym\("tipped"\), "\*", "\*"\]\]/);
  assert.match(scanner, /describeTipVaultFee\(scValToNative\(event\.topic\[1\]\), scValToNative\(event\.value\)\)/);
  assert.match(scanner, /amount\.toString\(\) === description\.amount/);
  assert.match(scanner, /describeCauseVaultRelease/);
});

test("ops and guardian controls render only for a configured guardian", () => {
  const partners = readFileSync(new URL("../components/DisasterPartnersV4.tsx", import.meta.url), "utf8");
  assert.match(screen, /export function isGuardian\(pool: Pool \| null\)/);
  assert.match(screen, /pool\.config\.signers\.includes\(pool\.viewer\)/);
  assert.match(screen, /\{pool\?\.ok && \(guardian \|\| partnerLink\) \? <div className=\{vault\.guardian\}>/);
  assert.match(screen, /\{guardian \? <details className=\{`\$\{styles\.controlsDisclosure\}/);
  assert.match(partners, /\{guardian \? <form className=\{styles\.referenceForm\}/);
  assert.match(partners, /readOnly aria-readonly="true"/);
  assert.match(actions, /currentWalletPublicKey\(\)\.catch\(\(\) => null\)\]\);/);
  assert.doesNotMatch(partners, /QA partner wallets/);
});

test("a contribution checks the amount and then the amount with its network fee, and answers a shortfall with a typed code", () => {
  const contribute = actions.slice(actions.indexOf("export async function disasterV4Contribute"), actions.indexOf("export async function disasterV4ContributionReceipt"));
  assert.match(contribute, /const beforeFee = spendShortfall\(amount, spending\.balance\);\n\s*if \(beforeFee\) return insufficientBalanceResult\(beforeFee\);/);
  assert.match(contribute, /spendShortfall\(amount, spending\.balance, BigInt\(prepared\.feeStroops\)\)/);
  // A simulation that fails after the amount fitted names the fee, with no limit at or above the amount.
  assert.match(contribute, /insufficientBalanceResult\(unknownFeeShortfall\(spending\.balance\)\)/);
  // The transaction whose fee was checked is the one signed.
  assert.match(contribute, /submitPreparedContractCallAs\(signer\.secret, prepared\.transactionXdr,/);
  assert.doesNotMatch(contribute, /invokeAs\(/);
  // A failed submit rereads the wallet and maps decoded result codes; a trapped call that no longer fits is a balance answer.
  assert.match(contribute, /submitFailure\(result\.error, \{ amountStroops: amount, feeStroops: BigInt\(prepared\.feeStroops\), balance: fresh\?\.ok \? fresh\.balance : null \}\)/);
  assert.doesNotMatch(contribute, /\{ ok: false as const, error: result\.error \}/, "a rejected submission is never passed through raw");
});

test("the original D3 page and its guardian controls read in all four languages", () => {
  const rows = DISASTER_VAULT_COPY as Record<string, readonly string[]>;
  const holes = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(match => match[0]).sort().join();
  for (const path of ["../app/vault/legacy-d3/LegacyD3Archive.tsx", "../components/LegacyD3Settlement.tsx"]) {
    const source = readFileSync(new URL(path, import.meta.url), "utf8");
    const phrases = [...source.matchAll(/\bt\("([^"]+)"/g)].map(match => match[1]);
    assert.ok(phrases.length > 20, path);
    for (const phrase of phrases) {
      const row = rows[phrase];
      assert.ok(row && row.length === 3 && row.every(text => text.trim()), `${path}: ${phrase}`);
      for (const text of row) assert.equal(holes(text), holes(phrase), `${phrase} → ${text}`);
    }
    // No English sentence left outside the table.
    assert.doesNotMatch(source, />\s*[A-Z][a-z]+ [a-z]+[^<{]*</, path);
  }
  // The event names a D3 row can carry (lib/disaster.ts, kinds other than "other").
  for (const action of ["Contribution", "Payout", "Pair payout"]) assert.ok(rows[action], action);
});

test("Activity leads with this month's total, opens past months, and shows each cause donation's 1% on the way", () => {
  // Owner, 13 Dec 2026: "total terkumpul bulan <Bulan>", reset every month, with a month history the viewer can open.
  assert.match(controls, /fetch\(`\/api\/public\/disaster-vault\/months\?vault=\$\{encodeURIComponent\(vaultKey\)\}\$\{at\}`/);
  assert.match(controls, /<details className=\{vault\.monthSummary\}>/);
  assert.match(controls, /t\("\{amount\} collected in \{month\}"/);
  // A contribution this tab just confirmed counts at once, as its row shows at once.
  assert.match(controls, /event\.id\.startsWith\("confirmed:"\)/);
  // Only a fee still held by its cause shows as on the way; one that arrived is the vault's own "1% cause fee" row and a
  // returned one never comes. Neither is counted in the month.
  assert.match(controls, /causeFees\.filter\(fee => fee\.status === "on_the_way"\)/);
  assert.match(controls, /fee\.donor \?\? copy\("Anonymous"\)/);
  // Without the months (route down, local preview), Activity keeps its 7-day count.
  assert.match(controls, /!monthRows\.length \? activitySummary\(art\)/);
  // Each month is its name and total, then one small box per figure (owner, 13 Dec 2026: not one wrapped line).
  assert.match(controls, /<dl className=\{vault\.monthStats\}>/);
  // A 1% row: the named donor's face on the cause's cover; Anonymous keeps the hand and no photo.
  assert.match(controls, /data-cover=\{fee\.causeCover \? "" : undefined\}/);
  assert.match(controls, /\? <AccountAvatar name=\{fee\.donor\.replace\(\/\^@\/, ""\)\} photoUrl=\{fee\.donorPhotoUrl\} size=\{36\} alt="" \/> : <RiHandHeartLine/);
});

test("Vault, Disasters and Progress fit one screen at every height; Activity scrolls", () => {
  // The stylesheet's shorter tier also covers a mouse (the computer handset and the landing frame are under 844 px).
  assert.match(vaultCss, /@media \(max-height: 830px\), \(pointer: fine\) \{/);
  // Shorter still, the panel is drawn smaller (never under 80%) until nothing scrolls.
  assert.match(screen, /const onePage = phase === "view" && view !== "activity";\s*useOnePageFit\(panelRef, onePage, view\);/);
  // What 80% cannot fit (many running disasters) keeps its full size and scrolls.
  const hook = ts.transpile(readFileSync(new URL("../lib/ui/useOnePageFit.ts", import.meta.url), "utf8"), { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
  /** The zoom of a 600 px panel that sticks out by `over` px at full size, and by `left` px once it is drawn smaller. */
  const zoomOf = (over: number, left = 0) => {
    const zoom: { zoom?: string } = {}, panel = { offsetHeight: 600, style: { set zoom(value: string) { zoom.zoom = value; }, removeProperty: () => { delete zoom.zoom; } } };
    const scroller = { clientHeight: 500, scrollTop: over, get scrollHeight() { const out = zoom.zoom ? left : over; this.scrollTop = Math.min(this.scrollTop, out); return 500 + out; } }, exports: { useOnePageFit?: (ref: object, on: boolean) => void } = {};
    new Function("exports", "require", "document", "ResizeObserver", hook)(exports, () => ({ useLayoutEffect: (run: () => void) => run() }), { getElementById: () => scroller }, class { observe() {} });
    exports.useOnePageFit!({ current: panel }, true);
    if (!zoom.zoom) assert.equal(scroller.scrollTop, over, "a page that keeps its size stays where the person scrolled to");
    return zoom.zoom;
  };
  assert.deepEqual([zoomOf(0), zoomOf(60)], [undefined, "0.898"]);
  // The sum says 0.765, but at 80% fewer lines wrap (27 Dec 2026: a failed withdrawal on 360x640 scrolled, or not, by chance).
  assert.deepEqual([zoomOf(140), zoomOf(140, 8)], ["0.8", undefined]);
  assert.match(screen, /<div ref=\{panelRef\} role="tabpanel"/);
  // Owner (13 Dec 2026, "layarnya masi ada gerak dikit lalu sempurna"): the loading frame fits the same way and holds the
  // news's place, the page holds it until the news is read, and the pending figure is the figure's own 32 px.
  const loading = readFileSync(new URL("../components/route-loading/VaultLoading.tsx", import.meta.url), "utf8");
  assert.match(loading, /useOnePageFit\(panelRef, view === "vault"\);/);
  assert.match(loading, /<VaultNewsPending slots=\{vaultNewsSlots\("v3"\)\} \/>/);
  assert.match(screen, /\{!featuredResponse \? <VaultNewsPending slots=\{vaultNewsSlots\(causeKey\)\} \/>/);
  assert.match(vaultCss, /\.loadingLine \{ display: block; width: 140px; height: 32px; margin: 0 auto;/);
  assert.match(vaultCss, /\.bankCard \.bankTop \.bankAmount \{ display: flex; height: 32px;[^}]*line-height: 32px;/);
});

test("the vault is live and switches without a server wait (owner, 13 Dec 2026)", async () => {
  // Money that comes in anywhere moves the landing snapshot; the vault follows it over Realtime and reads the pool again.
  assert.match(screen, /supabase\.channel\("vault-live-pool"\)\s*\.on\("postgres_changes", \{ event: "UPDATE", schema: "public", table: "landing_stats_snapshot" \}/);
  assert.match(screen, /setLiveAt\(at\);\s*void refresh\(\);/);
  assert.match(screen, /return \(\) => \{ void supabase\.removeChannel\(channel\); \};/);
  // Activity and the pool card read their lists again on each change; the month total rolls like the pool.
  assert.match(screen, /onContribute=\{onContribute\} live=\{liveAt\} \/>/);
  assert.match(screen, /tab="activity"\s*plainCauseLabel=\{plainCauseLabel\} live=\{liveAt\} \/>/);
  assert.match(controls, /\}, \[refresh, onRefresh, live\]\);/);
  assert.match(controls, /<>\{before\}<MoneyFlow value=\{total\(units\)\} \/>\{after\}<\/>/);
  for (const [, ...translations] of [["en", ...DISASTER_VAULT_COPY["{amount} collected in {month}"]]])
    for (const line of translations) assert.match(line, /\{amount\}/);
  // A tab is a view the screen reads in the browser: no server round trip, and a gift's Done lands on it the same way.
  assert.match(screen, /window\.history\.replaceState\(null, "", `\$\{basePath\}\$\{query \? `\?\$\{query\}` : ""\}`\);/);
  assert.doesNotMatch(screen, /router\.replace\(`\$\{basePath\}/);
  const { FLOW_EXITS } = await import("../lib/flow-exit.ts");
  assert.equal(FLOW_EXITS.vault("/vault?tab=activity").viewQuery, true);
  assert.equal(FLOW_EXITS.donate("v3-4").viewQuery, undefined);
  assert.equal(FLOW_EXITS.verify("/you").viewQuery, undefined);
  const exit = readFileSync(new URL("../lib/ui/useExitFlow.ts", import.meta.url), "utf8");
  assert.match(exit, /if \(exit\.viewQuery\) window\.history\.replaceState\(null, "", dest\); else router\.replace\(dest\);/);
});

test("Send feedback keeps only a checked about", async () => {
  const { feedbackAbout } = await import("../lib/feedback-about.ts");
  const { StrKey } = await import("@stellar/stellar-sdk");
  const g = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 7));
  assert.equal(feedbackAbout("ngo"), "ngo");
  assert.equal(feedbackAbout(`ngo:${g}`), `ngo:${g}`);
  assert.equal(feedbackAbout(`payment:${"a1".repeat(32)}`), `payment:${"a1".repeat(32)}`);
  for (const bad of [undefined, "", "ngo:", "payment:", `payment:${"a1".repeat(32)} hi`, "payment:abc", "ngo:GABC", `ngo:${g} hi`, `cause:${g}`, "NGO", ["ngo", "ngo"], `ngo:${g.toLowerCase()}`])
    assert.equal(feedbackAbout(bad as string | string[] | undefined), undefined, String(bad));
  const ngo = readFileSync(new URL("../components/screens/DisasterRecipientScreen.tsx", import.meta.url), "utf8");
  // The live flag opens the NGO ReportSheet (below); the Testnet example profile still sends feedback.
  assert.match(ngo, /router\.push\("\/you\/feedback\?about=ngo"\)/);
  const page = readFileSync(new URL("../app/you/feedback/page.tsx", import.meta.url), "utf8");
  assert.match(page, /about=\{feedbackAbout\(about\)\}/);
  const sheet = readFileSync(new URL("../components/screens/YouFeedbackScreen.tsx", import.meta.url), "utf8");
  assert.match(sheet, /\[p\.techScreen, ngo \? `\/ngo\/\$\{ngo\}` : "\/you\/feedback"\]/);
  assert.match(sheet, /About: NGO/);
  assert.match(sheet, /aboutLine \? \[\.\.\.facts, aboutLine\] : facts/);
});

test("Report this NGO opens the source ReportSheet and saves against the NGO wallet, with no cause", async () => {
  const { isReportScopeId, isVaultNgoReport, validCauseReportEvidencePath, purgeCauseReportCandidates, VAULT_REPORT_SCOPE } = await import("../lib/cause-reports.ts");
  const { causeReportAlert } = await import("../lib/ops-messages.ts");
  const { StrKey } = await import("@stellar/stellar-sdk");
  const g = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 7));
  const reporter = "00000000-0000-4000-8000-000000000001";
  const photo = "00000000-0000-4000-8000-000000000002.jpg";
  assert.equal(VAULT_REPORT_SCOPE, "vault");
  assert.equal(isReportScopeId("vault"), true);
  assert.equal(isReportScopeId("v3-4"), true);
  for (const bad of ["Vault", "vault-1", "ngo", ""]) assert.equal(isReportScopeId(bad), false, bad);
  assert.equal(isVaultNgoReport("vault", "ngo", g), true);
  assert.equal(isVaultNgoReport("vault", "organizer", g), false);
  assert.equal(isVaultNgoReport("vault", "ngo", g.toLowerCase()), false);
  assert.equal(isVaultNgoReport("7", "ngo", g), false);
  assert.equal(validCauseReportEvidencePath(`${reporter}/vault/${photo}`, reporter, "vault"), true);
  assert.equal(validCauseReportEvidencePath(`${reporter}/vault/${photo}`, reporter, "7"), false);
  // The 90-day evidence retention purges an NGO report as it does a cause report.
  const removed: string[][] = [];
  const due = await purgeCauseReportCandidates([{ id: "00000000-0000-4000-8000-000000000003", reporter_id: reporter, cause_id: "vault",
    status: "resolved", evidence_paths: [`${reporter}/vault/${photo}`], evidence_purge_after: "2026-01-01T00:00:00.000Z" }], new Date("2026-12-14T00:00:00Z"),
  async paths => { removed.push(paths); return true; }, async () => true);
  assert.deepEqual(removed, [[`${reporter}/vault/${photo}`]]);
  assert.equal(due.failed, 0);
  const alert = causeReportAlert({ reportId: "r", causeId: "vault", subjectType: "ngo", subjectId: g, reason: "scam", details: "long enough text", username: null, photos: 1, at: new Date(0) });
  assert.match(alert, new RegExp(`NGO Disaster Vault: ${g}`));
  assert.doesNotMatch(alert, /Cause: vault/);

  const ngo = readFileSync(new URL("../components/screens/DisasterRecipientScreen.tsx", import.meta.url), "utf8");
  assert.match(ngo, /aria-label=\{copy\("Report this NGO"\)\} aria-haspopup="dialog" onClick=\{\(\) => void openReport\(\)\}/);
  assert.match(ngo, /<CauseV1ReportSheet layer=\{reportLayer\} open=\{Boolean\(reportLayer\)\} causeId=\{VAULT_REPORT_SCOPE\} ngoWallet=\{address\}/);
  assert.match(ngo, /query\.set\("report", "1"\)/, "a guest signs in and comes back to the sheet");
  const sheet = readFileSync(new URL("../components/screens/CauseV1DetailScreen.tsx", import.meta.url), "utf8");
  assert.match(sheet, /ngoWallet \? "Report this NGO"/);
  assert.match(sheet, /if \(input\.ngoWallet\) \{\n    form\.set\("subjectType", "ngo"\);\n    form\.set\("subjectId", input\.ngoWallet\);/);
  const server = readFileSync(new URL("../lib/server/causeReports.ts", import.meta.url), "utf8");
  assert.match(server, /causeId === VAULT_REPORT_SCOPE \? vaultNgoSubjectFor\(form\) : await causeSubject\(form, causeId\)/);
  assert.match(server, /StrKey\.isValidEd25519PublicKey\(ids\[0\]\)/);

  const migration = readFileSync(new URL("../supabase/migrations/20261214120000_cause_reports_vault_ngo.sql", import.meta.url), "utf8");
  assert.match(migration, /^begin;$/m);
  assert.match(migration, /^commit;$/m);
  assert.ok(migration.includes("cause_id <> 'vault' or (subject_type = 'ngo' and subject_id ~ '^G[A-Z2-7]{55}$')"));
  assert.ok(migration.includes("p_cause_id = 'vault' and (p_subject_type <> 'ngo' or p_subject_id !~ '^G[A-Z2-7]{55}$')"));
  assert.ok(migration.includes("grant execute on function public.submit_cause_report(uuid, text, text, text, text, text, text[]) to service_role;"));
  // Widening only: no row is changed or removed.
  assert.doesNotMatch(migration.replace(/^--.*$/gm, ""), /\b(delete from|update public|truncate|drop table|alter column)\b/i);
});

test("a Vault read that fails says a plain sentence in four languages, never the error's own text", () => {
  const archive = readFileSync(new URL("../app/vault/legacy-d3/LegacyD3Archive.tsx", import.meta.url), "utf8");
  for (const source of [screen, controls, archive]) {
    assert.doesNotMatch(source, /\{(?:pool \? )?(?:pool|list)\.error\b/, "\"fetch failed\" or a contract code reached the screen here");
    assert.match(source, /copy\("The Vault could not be read right now\. Try again in a moment\."\)/);
  }
  for (const phrase of ["The Vault could not be read right now. Try again in a moment.", "The payout requests could not be loaded. Refresh before you approve or pay anything."] as const)
    assert.equal(new Set([phrase, ...DISASTER_VAULT_COPY[phrase]]).size, 4);
});

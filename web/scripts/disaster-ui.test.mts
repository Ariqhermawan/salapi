import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";

const screen = readFileSync(new URL("../components/screens/TransparencyScreen.tsx", import.meta.url), "utf8");
const controls = readFileSync(new URL("../components/DisasterControls.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../components/screens/VaultsRevamp.module.css", import.meta.url), "utf8");

test("v4 every contribution phase uses the single-navigation-reserve layout", () => {
  assert.equal((screen.match(/styles\.disasterScreen/g) ?? []).length, 4);
  assert.match(css, /\.disasterScreen\s*\{\s*padding: 16px 20px;/);
});

test("v4 explains the shared fund with a small safe illustration and live contract rules", () => {
  assert.match(screen, /<h1>Disaster Vault<\/h1>/);
  assert.match(controls, /Contributions gather in one shared Testnet fund, separate from personal wallets/);
  assert.match(screen, /New Cause v2 donations include a 1% Vault fee in the amount entered/);
  assert.match(controls, /Cause v2 donations include a 1% Vault fee in the entered total/);
  assert.match(controls, /Create an urgent cause/);
  assert.match(controls, /Direct deposits and Cause v2 fees/);
  assert.match(screen, /<h1>Contribute<\/h1>/);
  assert.match(screen, /aria-label="Contribution destination"/);
  assert.match(controls, /disaster-vault-empty\.webp/);
  assert.ok(statSync(new URL("../public/illustrations/disaster-vault-empty.webp", import.meta.url)).size < 250_000);
  assert.match(controls, /<ol className=\{styles\.vaultSteps\}>/);
  assert.match(controls, /pool\.config\.timelock_ledgers/);
  assert.equal((controls.match(/pool\.config\.cap_bps \/ 100/g) ?? []).length, 3);
  assert.match(controls, /Two of the three different signer wallets/);
  assert.match(controls, /Two approvals can pause or resume payouts/);
  assert.match(controls, /Approving a request\s+does not reserve it/);
  assert.match(controls, /do not mean independent key custody/);
});

test("v4 success receipt requires a verified Testnet hash and refreshes the pool before showing its balance", () => {
  assert.match(screen, /result\.ok && \/\^\[a-f0-9\]\{64\}\$\/i\.test\(result\.hash\)/);
  assert.match(screen, /await refresh\(\);\s*setDone\(\{ link: result\.link, hash: result\.hash, amount: .*?amountLabel: label \}\);\s*setPhase\("done"\)/);
  assert.match(screen, /<code className=\{styles\.receiptHash\}>\{done\.hash\}<\/code>/);
  assert.match(screen, /done\.amountLabel/);
  assert.match(screen, /<VaultGiftCard amount=\{done\.amount\}/);
  assert.match(screen, /<VaultGiftShareSheet amount=\{done\.amount\} url=\{done\.link\}/);
});

test("v4 groups the vault and activity view while keeping guardian actions and proof intact", () => {
  assert.match(controls, /\{ id: "vault", label: "Vault" \}/);
  assert.match(controls, /\{ id: "activity", label: "Activity" \}/);
  assert.equal((controls.match(/tab === "vault"/g) ?? []).length, 2);
  assert.match(controls, /tab === "activity"/);
  assert.match(controls, /aria-label="Payout requests"/);
  assert.match(controls, /useSearchParams/);
  assert.match(controls, /params\.set\("tab", "activity"\)/);
  assert.match(controls, /aria-label="Filter activity"/);
  assert.match(controls, /event\.kind === "payout"/);
  assert.match(controls, /Two of the three different signer wallets must approve it/);
  assert.match(controls, /wait \{pool\.config\.timelock_ledgers\}/);
  assert.match(controls, /<h2 id="vault-activity-heading">Activity<\/h2>/);
  assert.match(controls, /<strong>Partner payouts<\/strong>/);
  assert.match(controls, /<h3>Contributions<\/h3>/);
  assert.match(controls, /D3 report, controls and acceptance evidence/);
});

test("D3 balance, history, proposal archive, and the original settlement controls remain separate", () => {
  const archive = readFileSync(new URL("../app/vault/legacy-d3/page.tsx", import.meta.url), "utf8");
  const settlement = readFileSync(new URL("../components/LegacyD3Settlement.tsx", import.meta.url), "utf8");
  assert.match(screen, /href="\/vault\/legacy-d3"/);
  assert.match(archive, /disasterLegacyArchive/);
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
  assert.match(screen, /Once two assigned partner wallets accept/);
  assert.match(screen, /locks the destinations and amounts into one proposal/);
  assert.match(screen, /odd stroop to second wallet/);
  assert.match(controls, /disabled=\{!pool\?\.ok \|\| !onContribute\}/);
});

test("guardian partner setup keeps a stable disclosure and wallet input IDs", () => {
  const partners = readFileSync(new URL("../components/DisasterPartnersV4.tsx", import.meta.url), "utf8");
  assert.match(partners, /<details id="disaster-partner-staging"/);
  assert.match(partners, /<summary id="disaster-partner-staging-toggle">/);
  assert.match(partners, /id="disaster-partner-first"/);
  assert.match(partners, /id="disaster-partner-second"/);
});

test("the Vault route keeps the source NGO directory with no unverified catalog entries", () => {
  const directory = readFileSync(new URL("../components/screens/DisasterNgoDirectory.tsx", import.meta.url), "utf8");
  const screen = readFileSync(new URL("../components/screens/TransparencyScreen.tsx", import.meta.url), "utf8");
  assert.match(screen, /<DisasterNgoDirectory \/>/);
  assert.match(screen, /params\.delete\("cat"\)/);
  assert.match(directory, /No official registry entry is linked to an organization-held Testnet wallet/);
  assert.match(directory, /https:\/\/kaagapay\.dswd\.gov\.ph\/#beneficiaries/);
  assert.match(directory, /Wallet acceptance alone does not verify an NGO or aid delivery/);
  assert.doesNotMatch(directory, /DISASTER_NGOS|disasterNgosIn/);
});

test("partner acceptance links restore the disaster reference and retain wallet identity boundaries", () => {
  const partners = readFileSync(new URL("../components/DisasterPartnersV4.tsx", import.meta.url), "utf8");
  const screen = readFileSync(new URL("../components/screens/TransparencyScreen.tsx", import.meta.url), "utf8");
  assert.match(screen, /initialReference=\{searchParams\.get\("partner"\) \?\? featured\?\.id \?\? null\}/);
  assert.match(screen, /scrollToOnLoad=\{!!searchParams\.get\("partner"\)\}/);
  assert.match(partners, /disasterV4PartnerAssignment\(reference\)/);
  assert.match(partners, /\/vault\?partner=\$\{encodeURIComponent\(releaseId\)\}/);
  assert.match(partners, /Sign in with one of the assigned partner wallets to accept/);
  assert.match(partners, /ledger records wallet addresses; this view does not identify an organization from its wallet/);
});

test("the live Vault response comes from the indexed v2 publication catalog and is bound back to Stellar", () => {
  const screen = readFileSync(new URL("../components/screens/TransparencyScreen.tsx", import.meta.url), "utf8");
  const action = readFileSync(new URL("../app/disaster-v4-actions.ts", import.meta.url), "utf8");
  const cause = readFileSync(new URL("../lib/server/causeCampaignV2.ts", import.meta.url), "utf8");
  assert.match(screen, /disasterV4FeaturedResponse\(\)/);
  assert.match(screen, /href=\{`\/cause\/v2-\$\{featured\.id\}`\}/);
  assert.match(action, /publicCauseV2FeaturedDisaster\(\)/);
  assert.match(cause, /readPublishedCauseV2CatalogMetadata\(contractId/);
  assert.match(cause, /campaign\.metadataHash !== record\.metadataHash/);
  assert.match(cause, /photo\.sha256 === file\.sha256/);
  assert.doesNotMatch(screen, /Bantayan Island|Tulong Cebu Relief|Bangon Marikina/);
});

test("Cause v2 Vault activity requires both its release record and matching native transfer to v4", () => {
  const action = readFileSync(new URL("../app/disaster-v4-actions.ts", import.meta.url), "utf8");
  assert.match(action, /causeCampaignV2Id\(\)/);
  assert.match(action, /topics: \[\[sc\.sym\("released"\)/);
  assert.match(action, /sc\.addr\(causeV2\)[\s\S]*sc\.addr\(id\)[\s\S]*sc\.sym\("native"\)/);
  assert.match(action, /amount\.toString\(\) !== description\.amount/);
  assert.match(action, /describeCauseVaultRelease/);
});

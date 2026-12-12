import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { vaultContributorWallets, withVaultContributors } from "../lib/vault-contributors.ts";
import { publicAccountPhotoPath } from "../lib/public-account-photo.ts";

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

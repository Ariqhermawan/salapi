import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decryptSecret, encryptSecret, keyedFingerprint } from "../lib/server/walletCrypto.ts";

const scope = {
  contract: "CAI2KBQW6ZCM7TNJVT3UXC5IW6VLBN4DFDORNICWMQFJM7NVLBSKV3Y2",
  room: 42,
  round: 3,
  signer: "GCAI2KBQW6ZCM7TNJVT3UXC5IW6VLBN4DFDORNICWMQFJM7NVLBSKV3Y2",
};
const context = (value: typeof scope) =>
  `salapi:arisan:v42:draw-secret:v1:${value.contract}:${value.room}:${value.round}:${value.signer}`;

test("v4.2 draw ciphertext is authenticated to deployment, room, round, and signer", () => {
  const previous = process.env.WALLET_ENC_KEY;
  process.env.WALLET_ENC_KEY = Buffer.alloc(32, 23).toString("base64");
  try {
    const secret = Buffer.alloc(32, 91).toString("base64");
    const cipher = encryptSecret(secret, context(scope));
    assert.equal(decryptSecret(cipher, context(scope)), secret);
    for (const changed of [
      { ...scope, contract: `${scope.contract.slice(0, -1)}3` },
      { ...scope, room: scope.room + 1 },
      { ...scope, round: scope.round + 1 },
      { ...scope, signer: `${scope.signer.slice(0, -1)}3` },
    ]) {
      assert.throws(() => decryptSecret(cipher, context(changed)));
    }
    assert.throws(() => decryptSecret(cipher));
  } finally {
    if (previous === undefined) delete process.env.WALLET_ENC_KEY;
    else process.env.WALLET_ENC_KEY = previous;
  }
});

test("v4.2 draw secret storage is service-only, insert-once, and scoped by signer and round", () => {
  const migration = readFileSync(new URL("../supabase/migrations/20261130141000_arisan_v42_draw_secrets.sql", import.meta.url), "utf8");
  assert.match(migration, /primary key \(contract_id, room_id, round, signer_wallet\)/i);
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /revoke all on public\.arisan_v42_draw_secrets from public, anon, authenticated/i);
  assert.match(migration, /grant select, insert, delete on public\.arisan_v42_draw_secrets to service_role/i);
  assert.match(migration, /for all to anon, authenticated using \(false\) with check \(false\)/i);
  assert.match(migration, /on conflict\(contract_id,room_id,round,signer_wallet\) do nothing/i);
  assert.doesNotMatch(migration.split("-- Reuse the existing signed-envelope worker")[0], /for update/i);
  assert.match(migration, /security invoker set search_path = ''/i);
  assert.match(migration, /grant execute on function public\.arisan_v42_draw_secret_get_or_create[^;]+ to service_role/i);
  assert.match(migration, /create function public\.arisan_v42_keepalive_claim/i);
  assert.match(migration, /contract_id=p_contract and room_kind='upfront'/i);
  assert.match(migration, /grant execute on function public\.arisan_v42_keepalive_claim\(text,text,uuid\) to service_role/i);
});

test("v4.2 terms disclose server prediction and selective-abort trust", () => {
  const screen = readFileSync(new URL("../components/screens/ArisanRoomScreen.tsx", import.meta.url), "utf8");
  assert.match(screen, /server-generated secret/i);
  assert.match(screen, /calculate the exact winner, and delay or withhold the draw/i);
  assert.match(screen, /not an independently unbiased lottery/i);
});

test("a keyed fingerprint is stable, differs per purpose, value and key, and never shows the value", () => {
  const previous = process.env.WALLET_ENC_KEY;
  process.env.WALLET_ENC_KEY = Buffer.alloc(32, 23).toString("base64");
  try {
    const one = keyedFingerprint("usdc-grant-identity", "google:1");
    assert.match(one, /^[a-f0-9]{64}$/);
    assert.equal(keyedFingerprint("usdc-grant-identity", "google:1"), one);
    assert.notEqual(keyedFingerprint("usdc-grant-identity", "google:2"), one);
    assert.notEqual(keyedFingerprint("other", "google:1"), one);
    process.env.WALLET_ENC_KEY = Buffer.alloc(32, 24).toString("base64");
    assert.notEqual(keyedFingerprint("usdc-grant-identity", "google:1"), one);
  } finally {
    if (previous === undefined) delete process.env.WALLET_ENC_KEY;
    else process.env.WALLET_ENC_KEY = previous;
  }
});

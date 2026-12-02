import assert from "node:assert/strict";
import test from "node:test";
import { Keypair } from "@stellar/stellar-sdk";
import {
  federationDomain,
  federationOptionsResponse,
  lookupFederationAccount,
  stellarToml,
} from "../lib/stellar-federation.ts";

const accountId = Keypair.random().publicKey();
const domain = "salapi.app";
const request = (query: string) => new Request(`https://${domain}/api/federation?${query}`);
const dependencies = (resolve: (username: string) => Promise<unknown>) => ({
  domain,
  resolve,
  isPublicKey: (value: string) => value === accountId,
  isNotFound: (error: unknown) => error instanceof Error && /Error\(Contract, #3\)/.test(error.message),
});

test("publishes Testnet SEP-1 metadata for the configured federation domain", () => {
  assert.equal(federationDomain("https://salapi.app/path"), domain);
  assert.equal(federationDomain("https://salapi.app", "FED.SALAPI.APP"), "fed.salapi.app");
  const toml = stellarToml(domain);
  assert.match(toml, /VERSION = "2\.7\.0"/);
  assert.match(toml, /NETWORK_PASSPHRASE = "Test SDF Network ; September 2015"/);
  assert.match(toml, /FEDERATION_SERVER = "https:\/\/salapi\.app\/api\/federation"/);
});

test("returns registry-backed SEP-2 username results with CORS and no cache", async () => {
  const resolved: string[] = [];
  const response = await lookupFederationAccount(request("type=name&q=OldAlias*SALAPI.app"), dependencies(async username => {
    resolved.push(username);
    return accountId;
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(resolved, ["oldalias"]);
  assert.deepEqual(await response.json(), { stellar_address: "oldalias*salapi.app", account_id: accountId });
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("rejects malformed, duplicate, unsupported, and foreign-domain lookups before registry access", async () => {
  let calls = 0;
  const deps = dependencies(async () => { calls += 1; return accountId; });
  for (const query of [
    "type=address&q=alice*salapi.app",
    "type=name&q=ab*salapi.app",
    "type=name&q=alice*other.app",
    "type=name&type=name&q=alice*salapi.app",
    "type=name&q=alice*salapi.app&extra=1",
  ]) {
    const response = await lookupFederationAccount(request(query), deps);
    assert.equal(response.status, 400, query);
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
  assert.equal(calls, 0);
});

test("maps missing registry entries to 404 and RPC failures to 503", async () => {
  const missing = await lookupFederationAccount(request("type=name&q=alice*salapi.app"), dependencies(async () => {
    throw new Error("Error(Contract, #3)");
  }));
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { detail: "No account is registered for this username." });

  const unavailable = await lookupFederationAccount(request("type=name&q=alice*salapi.app"), dependencies(async () => {
    throw new Error("RPC timed out");
  }));
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.headers.get("access-control-allow-origin"), "*");
});

test("answers federation preflight with the same public CORS policy", () => {
  const response = federationOptionsResponse();
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-methods"), "GET, OPTIONS");
});

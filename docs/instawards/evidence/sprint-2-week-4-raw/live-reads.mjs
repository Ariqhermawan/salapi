// Reads the live SEP-1/SEP-2 service and the pilot contract's fixed settings. It signs nothing and needs no key or sign-in.
// Run it from web/, whose lockfile pins the Stellar SDK:
//   node ../docs/instawards/evidence/sprint-2-week-4-raw/live-reads.mjs
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const { Account, Contract, Federation, Networks, StellarToml, StrKey, TransactionBuilder, nativeToScVal, rpc, scValToNative } =
  createRequire(`${process.cwd()}/package.json`)("@stellar/stellar-sdk");
const DOMAIN = "salapi.app", PILOT = "CCW7XFL27DOAO3NKW6YCXSTEIPVEJJHR3Q5PFWIINFXU2375LJP64RJB";
const REGISTRY = "CDDINUQXTF6SHZN2ZJ36IT7P4YOJ3OZN3H6LTYHVCQ35YYO7YTAWM4G3";
// Account A of the two recorded Sends: the address the return Send paid (send-b-to-a.json).
const ACCOUNT_A = "GALOFVMOP4WTLHZ57DUZOVRIR2NSQ26VQRV4EI5UDZPHP4D72AS2D5K7";

const server = new rpc.Server("https://soroban-testnet.stellar.org");
async function read(contract, method, ...args) {
  const source = new Account("GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF", "0"); // nobody's account: reads are only simulated
  const tx = new TransactionBuilder(source, { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(new Contract(contract).call(method, ...args)).setTimeout(60).build();
  const answer = await server.simulateTransaction(tx);
  if (!answer.result) throw new Error(`${method} could not be read: ${answer.error}`);
  return scValToNative(answer.result.retval);
}
const check = (label, ok) => { console.log(`${ok ? "PASS" : "FAIL"}  ${label}`); if (!ok) process.exitCode = 1; };

const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
const network = await server.getNetwork();
console.log(`${new Date().toISOString()}  ${network.passphrase}, protocol ${network.protocolVersion}, SDK ${lock.packages["node_modules/@stellar/stellar-sdk"].version}\n`);

const toml = await StellarToml.Resolver.resolve(DOMAIN);
console.log(`SEP-1  https://${DOMAIN}/.well-known/stellar.toml\n${JSON.stringify(toml, null, 2)}`);
check("the file names Testnet and an https federation server", toml.NETWORK_PASSPHRASE === Networks.TESTNET && toml.FEDERATION_SERVER.startsWith("https://"));

console.log("\nSEP-2, through the SDK's federation client");
const name = await read(REGISTRY, "username_of", nativeToScVal(ACCOUNT_A, { type: "address" })); // a participant's name: used, never printed
const found = await Federation.Server.resolve(`${name}*${DOMAIN}`);
check("account A's name resolves to account A, the address the return Send paid", found.account_id === ACCOUNT_A && StrKey.isValidEd25519PublicKey(found.account_id));

console.log("\nSEP-2, request by request");
async function ask(label, query, status) {
  const response = await fetch(`${toml.FEDERATION_SERVER}?${query}`), body = await response.json();
  const fields = Object.keys(body).join(", "), cors = response.headers.get("access-control-allow-origin");
  check(`${label}: ${response.status}, CORS ${cors}, ${status === 200 ? `only ${fields}` : JSON.stringify(body)}`, response.status === status && cors === "*");
}
await ask("a registered name", `type=name&q=${name}*${DOMAIN}`, 200);
await ask("an unknown name", `type=name&q=no_such_zz9*${DOMAIN}`, 404);
await ask("another domain", "type=name&q=alice*example.com", 400);
await ask("no domain", "type=name&q=alice", 400);
await ask("a name that is too short", `type=name&q=ab*${DOMAIN}`, 400);
await ask("type=id", `type=id&q=${ACCOUNT_A}`, 400);

console.log(`\nPilot contract ${PILOT}`);
const wasm = await server.getContractWasmByContractId(PILOT);
console.log(`version ${await read(PILOT, "version")}\nsettings ${JSON.stringify(await read(PILOT, "settings"), null, 2)}\nWASM ${wasm.length} bytes, sha256 ${createHash("sha256").update(wasm).digest("hex")}`);

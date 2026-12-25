// Reads the live SEP-1/SEP-2 service, one name registration and the pilot contract's fixed settings. It signs nothing and
// needs no key or sign-in.
// Run it from web/, whose lockfile pins the Stellar SDK:
//   node ../docs/instawards/evidence/sprint-2-week-4-raw/live-reads.mjs
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const { Account, Address, Contract, Federation, Keypair, Networks, StellarToml, StrKey, TransactionBuilder, nativeToScVal, rpc, scValToNative } =
  createRequire(`${process.cwd()}/package.json`)("@stellar/stellar-sdk");
const DOMAIN = "salapi.app", PILOT = "CCW7XFL27DOAO3NKW6YCXSTEIPVEJJHR3Q5PFWIINFXU2375LJP64RJB";
const REGISTRY = "CDDINUQXTF6SHZN2ZJ36IT7P4YOJ3OZN3H6LTYHVCQ35YYO7YTAWM4G3";
// Account A of the two recorded Sends: the address the return Send paid (send-b-to-a in ../sprint-2-week-4-d4-testnet.json).
const ACCOUNT_A = "GALOFVMOP4WTLHZ57DUZOVRIR2NSQ26VQRV4EI5UDZPHP4D72AS2D5K7";
// The transaction in which account A took its name.
const HORIZON = "https://horizon-testnet.stellar.org", REGISTRATION = "17c8a52f48b11281f43fc6c82ba4c2b2a6cc9e82ad3f1c8f7c9d39ebc0cba8b1";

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

console.log(`\nThe registration of account A's name\n  https://stellar.expert/explorer/testnet/tx/${REGISTRATION}`);
const horizon = async path => (await fetch(`${HORIZON}/${path}`)).json();
const record = await horizon(`transactions/${REGISTRATION}`), ledger = await horizon(`ledgers/${record.ledger}`);
const registration = TransactionBuilder.fromXDR(record.envelope_xdr, Networks.TESTNET), { invokeContract: call } = registration.operations[0].func;
const [owner, taken] = call.args.map(scValToNative);
console.log(`  ledger ${record.ledger}, protocol ${ledger.protocol_version}, closed ${record.created_at}`);
check(`it called ${call.functionName} on the username registry ${REGISTRY} and succeeded`, record.successful && registration.operations.length === 1
  && `${call.functionName}` === "register" && Address.fromScAddress(call.contractAddress).toString() === REGISTRY);
check("account A took the name for itself, with its own signature and no other", owner === ACCOUNT_A && registration.source === ACCOUNT_A
  && registration.signatures.length === 1 && Keypair.fromPublicKey(ACCOUNT_A).verify(registration.hash(), registration.signatures[0].signature));
check("the public lookup resolves the name in that transaction to account A", (await Federation.Server.resolve(`${taken}*${DOMAIN}`)).account_id === ACCOUNT_A && taken === name);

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

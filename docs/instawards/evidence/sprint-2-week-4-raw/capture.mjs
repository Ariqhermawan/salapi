// Prints the public record of Stellar Testnet transactions as JSON: hash, ledger, protocol version, fee, and every USDC
// balance the transaction changed, before and after, and the events its contracts published. Read only, and it needs no packages, keys or sign-in:
//   node capture.mjs <hash> [<hash> ...] > run.json
// RPC keeps a transaction for about seven days, so run it soon after the transaction.
const RPC = "https://soroban-testnet.stellar.org", HORIZON = "https://horizon-testnet.stellar.org";
const USDC_SAC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

async function json(url, init) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.json();
}

/** One ledger entry's USDC balance in units (7 decimals): a wallet's trustline, or a contract's balance in the token. */
function usdcBalance(data) {
  const line = data?.trustline, code = line?.asset?.credit_alphanum4;
  if (code?.asset_code === "USDC" && code.issuer === USDC_ISSUER) return [line.account_id, BigInt(line.balance)];
  const entry = data?.contract_data, key = entry?.key?.vec;
  if (entry?.contract !== USDC_SAC || key?.[0]?.symbol !== "Balance") return null;
  const amount = entry.val?.map?.find(field => field.key?.symbol === "amount")?.val?.i128;
  if (amount === undefined) throw new Error("A contract's USDC balance could not be read.");
  return [key[1].address, BigInt(amount)];
}

function usdcChanges(meta) {
  const found = new Map();
  for (const operation of Object.values(meta)[0].operations) for (const change of operation.changes) {
    const [kind, entry] = Object.entries(change)[0];
    const read = usdcBalance(entry?.data);
    if (!read) continue;
    // "state" is the value before a change, so the first one seen is the balance the transaction started with.
    const [address, units] = read, seen = found.get(address);
    found.set(address, { before: seen ? seen.before : kind === "state" ? units : 0n, after: units });
  }
  return [...found].filter(([, { before, after }]) => before !== after).map(([address, { before, after }]) => ({
    address, beforeUnits: `${before}`, afterUnits: `${after}`, deltaUnits: `${after - before}` }));
}

/** A contract value as plain JSON: {"symbol":"created"} is "created", a map of named fields is an object. */
function plain(value) {
  if (typeof value === "string") return value;
  const [kind, inner] = Object.entries(value)[0];
  if (kind === "vec") return inner.map(plain);
  if (kind === "map") return Object.fromEntries(inner.map(field => [plain(field.key), plain(field.val)]));
  return inner;
}
const contractEvents = events => events.contractEventsJson.flat().map(({ contract_id, body }) => ({
  contract: contract_id, topics: body.v0.topics.map(plain), data: plain(body.v0.data) }));

async function capture(hash) {
  if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error(`Not a transaction hash: ${hash}`);
  const { result: seen, error } = await json(RPC, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: { hash, xdrFormat: "json" } }) });
  if (error || seen?.status !== "SUCCESS") throw new Error(`${hash}: RPC says ${error?.message ?? seen?.status}`);
  const tx = await json(`${HORIZON}/transactions/${hash}`), ledger = await json(`${HORIZON}/ledgers/${seen.ledger}`);
  if (tx.ledger !== seen.ledger || tx.successful !== true) throw new Error(`${hash}: RPC and Horizon disagree`);
  const usdc = usdcChanges(seen.resultMetaJson);
  return { hash, innerHash: tx.inner_transaction?.hash ?? null, successful: tx.successful, ledger: tx.ledger, closedAt: tx.created_at,
    protocolVersion: ledger.protocol_version, source: tx.source_account, feePayer: tx.fee_account, feeChargedStroops: tx.fee_charged,
    usdc, usdcSumUnits: `${usdc.reduce((sum, change) => sum + BigInt(change.deltaUnits), 0n)}`,
    events: contractEvents(seen.events), envelopeXdr: tx.envelope_xdr, resultXdr: tx.result_xdr };
}

const hashes = process.argv.slice(2);
if (!hashes.length) throw new Error("Give at least one transaction hash.");
const transactions = [];
for (const hash of hashes) transactions.push(await capture(hash));
console.log(JSON.stringify({ capturedAt: new Date().toISOString(), rpc: RPC, horizon: HORIZON, network: "Stellar Testnet", transactions }, null, 2));

// Server-only Stellar layer. Signs + submits REAL testnet transactions with
// the managed demo signer (testnet, no real value, SOW §13 managed-wallet
// model). Never import from a Client Component.

import {
  rpc,
  Keypair,
  Contract,
  Asset,
  Memo,
  Operation,
  TransactionBuilder,
  Transaction,
  Networks,
  BASE_FEE,
  nativeToScVal,
  scValToNative,
  Address,
  Account,
  xdr,
  StrKey,
  SorobanDataBuilder,
} from "@stellar/stellar-sdk";
import { bufferedFundingResourceFee, FUNDING_FEE_LIMIT_ERROR, transactionFeeWithinCap, validTransactionFee } from "@/lib/arisan-funding-fees";
import { pesosToStroopsExact } from "@/lib/money";
import { STELLAR_TESTNET_USDC, USDC_TESTNET_SAC, usdcToUnitsExact, usdcUnitsToAmount } from "@/lib/usdc";
import { disasterV4ContractId } from "@/lib/disaster-v4-contract";
import { isLocalPreview } from "@/lib/local-preview";
import { transactionResultCodes } from "@/lib/stellar-result-codes";
import { getTestnetNativeBalance } from "@/lib/server/walletReadiness";

export const RPC_URL =
  process.env.STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org";
export const HORIZON = "https://horizon-testnet.stellar.org";
export const FRIENDBOT = "https://friendbot.stellar.org";
export const STELLAR_BASE_FEE_STROOPS = BASE_FEE;

// Deployed on testnet, see docs/operations/deployments.md.
export const CONTRACTS = {
  donationCampaign: "CC6D7P35SVCNZLOKTHKDNH4S2ZELYHBP5UO3IWADFORKEF7BCSBY37FU",
  recurringCampaign: "CDI6V4XTDDDAVW5GLJE6JOZ4AZO3TWCUJ54ZWYOTQFUNX4HXIJVPKK24",
  causeCampaignV1: "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD",
  causeCampaignV2: "CABBME6VEIDBDUKDBRFIUMN7F2SP53LUR5MC5YALRVZVAMZTCEH2RD6Z",
  usernameRegistry: "CDDINUQXTF6SHZN2ZJ36IT7P4YOJ3OZN3H6LTYHVCQ35YYO7YTAWM4G3",
  scheduledArisan: "CC6FH4DNOCXAZM5Z6BTZ7G6IJKPLACXUZRW4I5QCZEHRNRYRNLYYEMAL",
  arisanRoomsPrototype: "CAMVA5XVOO4ZXYHI7JDOV3G6YEHBVWN4XJPQBQJDQE2PC4V3NQWNCSTM",
  tokenXlmSac: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  /** Circle Testnet USDC SAC (CBIELTK6…DAMA), the token of the USDC deployments. Re-exported, never a second literal. */
  tokenUsdcSac: USDC_TESTNET_SAC,
  /**
   * Cause v2 · USDC (WASM 5ac646be…d851, the CABBME… bytecode; route prefix and API namespace `v3`). Deployed 4 Dec 2026
   * in tx cb84e9c9…b4ce with token = the USDC SAC, vault = disasterV4Usdc, salapi = GBNLHGO5…7SAT and the CABBME…
   * attestor key; read back 27 PASS (docs/operations/deployments.md). Immutable: a different id is a new code change.
   */
  causeCampaignV3Usdc: "CAJB74NEZWTK5HIDNXIY3R5CCSZQ74IPWRCESQMK2BZCC7JUOV35TLBH",
  /**
   * Disaster Vault v4 · USDC (WASM 001feb5e…8f74). Deployed 4 Dec 2026 in tx 56ee5ac8…4883 with the three CB76 guardians,
   * token = the USDC SAC, cap_bps 2000, timelock_ledgers 20; starts paused (docs/operations/deployments.md).
   */
  disasterV4Usdc: "CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75",
} as const;

// Cosmetic peso framing, testnet XLM has no value (crypto invisible UX).
export const PESO_PER_XLM = 6.5;

/** Backwards-compatible PHP boundary; callers should pass a decimal string. */
export function pesosToStroops(pesos: string): bigint {
  const stroops = pesosToStroopsExact(pesos);
  if (stroops == null) throw new Error("Invalid peso amount");
  return stroops;
}
export function stroopsToPesos(stroops: bigint): number {
  return (Number(stroops) / 1e7) * PESO_PER_XLM;
}
export function fmtPeso(pesos: number): string {
  return "₱" + pesos.toLocaleString("en-PH", { maximumFractionDigits: 2 });
}

function server(timeout?: number) {
  return new rpc.Server(RPC_URL, timeout === undefined ? {} : { timeout });
}

const CONFIRMATION_TTL_SECONDS = 120;

export type PreparedContractCall = {
  transactionXdr: string;
  feeStroops: string;
  maxTime: string;
};

export type PreparedContractCallExpectation = {
  source: string;
  contractId: string;
  method: string;
  args: xdr.ScVal[];
  feeStroops?: string;
};

export type PreparedContractCallsExpectation = {
  source: string;
  contractId: string;
  calls: Array<Pick<PreparedContractCallExpectation, "method" | "args">>;
  feeStroops?: string;
};

export type PreparedNativePaymentExpectation = {
  source: string;
  destination: string;
  amountStroops: string;
  memoType: "none" | "text" | "id";
  memo: string;
  feeStroops?: string;
};

export type PreparedNativePayment = {
  transactionXdr: string;
  feeStroops: string;
  maxTime: string;
};

export type PreparedUsdcPaymentExpectation = {
  source: string;
  destination: string;
  amountUnits: string;
  feeDestination: string;
  feeUnits: string;
  memoType: "none" | "text" | "id";
  memo: string;
  feeStroops?: string;
};

export type PreparedUsdcPayment = {
  transactionXdr: string;
  feeStroops: string;
  maxTime: string;
};

function stroopsAsXlm(stroops: string): string {
  const amount = BigInt(stroops);
  const whole = amount / 10_000_000n;
  const fraction = (amount % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

function parsedPreparedNativePayment(
  transactionXdr: string,
  expected: PreparedNativePaymentExpectation,
): Transaction {
  if (typeof transactionXdr !== "string" || transactionXdr.length > 128_000)
    throw new Error("The prepared withdrawal is invalid. Review it again.");
  const transaction = TransactionBuilder.fromXDR(transactionXdr, Networks.TESTNET);
  if (!(transaction instanceof Transaction) || transaction.source !== expected.source
    || transaction.operations.length !== 1 || !transaction.timeBounds
    || Number(transaction.timeBounds.maxTime) <= Math.floor(Date.now() / 1000))
    throw new Error("The prepared withdrawal expired or changed. Review it again.");
  if (expected.feeStroops !== undefined && transaction.fee !== expected.feeStroops)
    throw new Error("The prepared withdrawal fee changed. Review it again.");
  const operation = transaction.operations[0];
  if (operation.type !== "payment" || operation.source !== undefined
    || operation.destination !== expected.destination || operation.amount !== stroopsAsXlm(expected.amountStroops)
    || !operation.asset.isNative())
    throw new Error("The prepared transaction does not match the reviewed XLM withdrawal.");
  const memoValue = transaction.memo.value;
  const memoText = typeof memoValue === "string" ? memoValue
    : Buffer.isBuffer(memoValue) ? memoValue.toString("utf8") : null;
  const memoMatches = expected.memoType === "none"
    ? transaction.memo.type === "none"
    : expected.memoType === "text"
      ? transaction.memo.type === "text" && memoText === expected.memo
      : transaction.memo.type === "id" && transaction.memo.value === BigInt(expected.memo).toString();
  if (!memoMatches) throw new Error("The prepared withdrawal memo changed. Review it again.");
  return transaction;
}

function parsedPreparedUsdcPayment(
  transactionXdr: string,
  expected: PreparedUsdcPaymentExpectation,
): Transaction {
  if (typeof transactionXdr !== "string" || transactionXdr.length > 128_000)
    throw new Error("The prepared withdrawal is invalid. Review it again.");
  const transaction = TransactionBuilder.fromXDR(transactionXdr, Networks.TESTNET);
  if (!(transaction instanceof Transaction) || transaction.networkPassphrase !== Networks.TESTNET
    || transaction.source !== expected.source || transaction.operations.length !== 2 || !transaction.timeBounds
    || Number(transaction.timeBounds.maxTime) <= Math.floor(Date.now() / 1000))
    throw new Error("The prepared withdrawal expired or changed. Review it again.");
  if (expected.feeStroops !== undefined && transaction.fee !== expected.feeStroops)
    throw new Error("The prepared withdrawal fee changed. Review it again.");
  const amount = /^[1-9]\d{0,18}$/.test(expected.amountUnits) ? BigInt(expected.amountUnits) : 0n;
  if (amount <= 0n || amount > 9_223_372_036_854_775_807n) throw new Error("The reviewed USDC amount is invalid.");
  const feeAmount = /^[1-9]\d{0,18}$/.test(expected.feeUnits) ? BigInt(expected.feeUnits) : 0n;
  if (feeAmount <= 0n || feeAmount >= amount || feeAmount > 9_223_372_036_854_775_807n)
    throw new Error("The reviewed USDC fee is invalid.");
  const payments = transaction.operations;
  const assetPayment = (operation: Transaction["operations"][number], destination: string, units: bigint) =>
    operation.type === "payment" && operation.source === undefined && operation.destination === destination
    && usdcToUnitsExact(operation.amount) === units && !operation.asset.isNative()
    && operation.asset.code === STELLAR_TESTNET_USDC.code && operation.asset.issuer === STELLAR_TESTNET_USDC.issuer;
  if (payments.some(operation => operation.type !== "payment") || payments[0].type !== "payment" || payments[1].type !== "payment"
    || !assetPayment(payments[0], expected.destination, amount - feeAmount)
    || !assetPayment(payments[1], expected.feeDestination, feeAmount))
    throw new Error("The prepared transaction does not match the reviewed USDC withdrawal.");
  const memoValue = transaction.memo.value;
  const memoText = typeof memoValue === "string" ? memoValue
    : Buffer.isBuffer(memoValue) ? memoValue.toString("utf8") : null;
  const memoMatches = expected.memoType === "none"
    ? transaction.memo.type === "none"
    : expected.memoType === "text"
      ? transaction.memo.type === "text" && memoText === expected.memo
      : transaction.memo.type === "id" && transaction.memo.value === BigInt(expected.memo).toString();
  if (!memoMatches) throw new Error("The prepared withdrawal memo changed. Review it again.");
  return transaction;
}

function parsedPreparedContractCall(
  transactionXdr: string,
  expected: PreparedContractCallExpectation,
): Transaction {
  return parsedPreparedContractCalls(transactionXdr, { ...expected, calls: [{ method: expected.method, args: expected.args }] });
}

function parsedPreparedContractCalls(
  transactionXdr: string,
  expected: PreparedContractCallsExpectation,
): Transaction {
  if (typeof transactionXdr !== "string" || transactionXdr.length > 128_000)
    throw new Error("The prepared transaction is invalid. Review the action again.");
  const transaction = TransactionBuilder.fromXDR(transactionXdr, Networks.TESTNET);
  if (!(transaction instanceof Transaction) || transaction.source !== expected.source
    || !Array.isArray(expected.calls) || expected.calls.length < 1 || expected.calls.length > 5
    || transaction.operations.length !== expected.calls.length || !transaction.timeBounds
    || Number(transaction.timeBounds.maxTime) <= Math.floor(Date.now() / 1000))
    throw new Error("The prepared transaction expired or changed. Review the action again.");
  if (expected.feeStroops !== undefined && transaction.fee !== expected.feeStroops)
    throw new Error("The prepared transaction fee changed. Review the action again.");
  for (const [index, step] of expected.calls.entries()) {
    if (!/^[a-z][a-z0-9_]{0,31}$/.test(step.method) || !Array.isArray(step.args))
      throw new Error("The prepared transaction does not match this action.");
    const operation = transaction.operations[index];
    if (operation.type !== "invokeHostFunction" || operation.source !== undefined
      || operation.func.type !== "hostFunctionTypeInvokeContract")
      throw new Error("The prepared transaction does not match this action.");
    const invocation = operation.func.invokeContract;
    const contract = Address.fromScAddress(invocation.contractAddress).toString();
    const args = invocation.args.map(value => value.toXdr("base64"));
    if (contract !== expected.contractId || invocation.functionName.toString() !== step.method
      || args.length !== step.args.length
      || args.some((value, argIndex) => value !== step.args[argIndex].toXdr("base64")))
      throw new Error("The prepared transaction does not match the reviewed action.");
  }
  return transaction;
}

/** Compute the final signed hash so a sensitive operation can persist its recovery key before submission. */
export function preparedContractCallHashAs(
  secret: string,
  transactionXdr: string,
  expected: PreparedContractCallExpectation,
): string {
  if (isLocalPreview) throw new Error("Local preview cannot sign Testnet transactions.");
  const keypair = Keypair.fromSecret(secret);
  if (keypair.publicKey() !== expected.source) throw new Error("The signed-in wallet changed. Review the action again.");
  const transaction = parsedPreparedContractCall(transactionXdr, expected);
  transaction.sign(keypair);
  return Buffer.from(transaction.hash()).toString("hex");
}

/** Compute the signed hash for an exact atomic set of contract calls. */
export function preparedContractCallsHashAs(
  secret: string,
  transactionXdr: string,
  expected: PreparedContractCallsExpectation,
): string {
  if (isLocalPreview) throw new Error("Local preview cannot sign Testnet transactions.");
  const keypair = Keypair.fromSecret(secret);
  if (keypair.publicKey() !== expected.source) throw new Error("The signed-in wallet changed. Review the action again.");
  const transaction = parsedPreparedContractCalls(transactionXdr, expected);
  transaction.sign(keypair);
  return Buffer.from(transaction.hash()).toString("hex");
}

/** Build the exact unsigned contract transaction that the user will review. */
export async function prepareContractCallAs(
  source: string,
  contractId: string,
  method: string,
  args: xdr.ScVal[] = [],
): Promise<PreparedContractCall> {
  return prepareContractCallsAs(source, contractId, [{ method, args }]);
}

/** Build an atomic Testnet transaction with several calls to one contract. */
export async function prepareContractCallsAs(
  source: string,
  contractId: string,
  calls: Array<Pick<PreparedContractCallExpectation, "method" | "args">>,
): Promise<PreparedContractCall> {
  if (isLocalPreview) throw new Error("Local preview cannot prepare Testnet transactions.");
  if (!StrKey.isValidEd25519PublicKey(source) || !StrKey.isValidContract(contractId)
    || !Array.isArray(calls) || calls.length < 1 || calls.length > 5
    || calls.some(call => !call || !/^[a-z][a-z0-9_]{0,31}$/.test(call.method) || !Array.isArray(call.args)))
    throw new Error("The transaction request is invalid.");
  const srv = server();
  const network = await srv.getNetwork();
  if (network.passphrase !== Networks.TESTNET)
    throw new Error("The configured Stellar RPC is not connected to Testnet.");
  const sourceAccount = await srv.getAccount(source);
  const transaction = new TransactionBuilder(sourceAccount, {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  });
  for (const call of calls) transaction.addOperation(new Contract(contractId).call(call.method, ...call.args));
  const prepared = await srv.prepareTransaction(transaction.setTimeout(CONFIRMATION_TTL_SECONDS).build());
  const preparedXdr = prepared.toXDR();
  const verified = parsedPreparedContractCalls(preparedXdr, { source, contractId, calls });
  if (!/^[1-9]\d{0,15}$/.test(verified.fee))
    throw new Error("The network fee could not be verified.");
  return {
    transactionXdr: preparedXdr,
    feeStroops: verified.fee,
    maxTime: verified.timeBounds!.maxTime,
  };
}

/** Build the exact unsigned native XLM payment shown in the withdrawal review. */
export async function prepareNativePaymentAs(
  source: string,
  destination: string,
  amountStroops: string,
  memoType: "none" | "text" | "id",
  memo: string,
): Promise<PreparedNativePayment> {
  if (isLocalPreview) throw new Error("Local preview cannot prepare Testnet transactions.");
  if (!StrKey.isValidEd25519PublicKey(source) || !StrKey.isValidEd25519PublicKey(destination)
    || !/^[1-9]\d{0,15}$/.test(amountStroops) || BigInt(amountStroops) > 10_000_000_000_000_000n
    || typeof memo !== "string"
    || (memoType === "text" && Buffer.byteLength(memo, "utf8") > 28)
    || (memoType === "id" && (!/^(?:0|[1-9]\d{0,19})$/.test(memo) || BigInt(memo) > 18_446_744_073_709_551_615n))
    || (memoType === "none" && memo !== "") || (memo !== "" && memoType === "none"))
    throw new Error("The withdrawal details are invalid.");
  const srv = server();
  const network = await srv.getNetwork();
  if (network.passphrase !== Networks.TESTNET)
    throw new Error("The configured Stellar RPC is not connected to Testnet.");
  const sourceAccount = await srv.getAccount(source);
  const builder = new TransactionBuilder(sourceAccount, {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  }).addOperation(Operation.payment({
    destination,
    asset: Asset.native(),
    amount: stroopsAsXlm(amountStroops),
  }));
  if (memoType === "text") builder.addMemo(Memo.text(memo));
  else if (memoType === "id") builder.addMemo(Memo.id(memo));
  const transaction = builder.setTimeout(CONFIRMATION_TTL_SECONDS).build();
  const preparedXdr = transaction.toXDR();
  const verified = parsedPreparedNativePayment(preparedXdr, { source, destination, amountStroops, memoType, memo });
  if (!/^[1-9]\d{0,15}$/.test(verified.fee))
    throw new Error("The network fee could not be verified.");
  return { transactionXdr: preparedXdr, feeStroops: verified.fee, maxTime: verified.timeBounds!.maxTime };
}

/** Build the exact unsigned Circle-issued Testnet USDC payment shown in review. */
export async function prepareUsdcPaymentAs(
  source: string,
  destination: string,
  amountUnits: string,
  feeDestination: string,
  feeUnits: string,
  memoType: "none" | "text" | "id",
  memo: string,
): Promise<PreparedUsdcPayment> {
  if (isLocalPreview) throw new Error("Local preview cannot prepare Testnet transactions.");
  if (!StrKey.isValidEd25519PublicKey(source) || !StrKey.isValidEd25519PublicKey(destination)
    || !StrKey.isValidEd25519PublicKey(feeDestination) || source === destination || source === feeDestination
    || destination === feeDestination || !/^[1-9]\d{0,18}$/.test(amountUnits) || !/^[1-9]\d{0,18}$/.test(feeUnits)
    || BigInt(amountUnits) > 9_223_372_036_854_775_807n || BigInt(feeUnits) >= BigInt(amountUnits)
    || typeof memo !== "string"
    || memoType === "none" && memo !== ""
    || memoType === "text" && Buffer.byteLength(memo, "utf8") > 28
    || memoType === "id" && (!/^(?:0|[1-9]\d{0,19})$/.test(memo) || BigInt(memo) > 18_446_744_073_709_551_615n))
    throw new Error("The withdrawal details are invalid.");
  const srv = server();
  const network = await srv.getNetwork();
  if (network.passphrase !== Networks.TESTNET)
    throw new Error("The configured Stellar RPC is not connected to Testnet.");
  const sourceAccount = await srv.getAccount(source);
  const builder = new TransactionBuilder(sourceAccount, {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  });
  const asset = new Asset(STELLAR_TESTNET_USDC.code, STELLAR_TESTNET_USDC.issuer);
  builder.addOperation(Operation.payment({ destination, asset, amount: usdcUnitsToAmount((BigInt(amountUnits) - BigInt(feeUnits)).toString()) }));
  builder.addOperation(Operation.payment({ destination: feeDestination, asset, amount: usdcUnitsToAmount(feeUnits) }));
  if (memoType === "text") builder.addMemo(Memo.text(memo));
  else if (memoType === "id") builder.addMemo(Memo.id(memo));
  const preparedXdr = builder.setTimeout(CONFIRMATION_TTL_SECONDS).build().toXDR();
  const verified = parsedPreparedUsdcPayment(preparedXdr, { source, destination, amountUnits, feeDestination, feeUnits, memoType, memo });
  if (!/^[1-9]\d{0,15}$/.test(verified.fee)) throw new Error("The network fee could not be verified.");
  return { transactionXdr: preparedXdr, feeStroops: verified.fee, maxTime: verified.timeBounds!.maxTime };
}

/** Add the Circle USDC trustline when the user asks for it (Enable USDC), signed and paid by their own wallet. The
 *  100 USDC grant adds the same trustline server-side, sponsored by the treasury inside the grant transaction
 *  (lib/server/usdcGrants.ts, DESIGN §1.6); Enable USDC stays for every wallet the grant does not reach. */
export async function setupUsdcTrustlineAs(secret: string, source: string): Promise<TxResult> {
  if (isLocalPreview) return { ok: false, error: "Local preview cannot set up Testnet trustlines." };
  if (!StrKey.isValidEd25519PublicKey(source)) return { ok: false, error: "The saved wallet is invalid." };
  try {
    const srv = server();
    const network = await srv.getNetwork();
    if (network.passphrase !== Networks.TESTNET)
      return { ok: false, error: "The configured Stellar RPC is not connected to Testnet." };
    const keypair = Keypair.fromSecret(secret);
    if (keypair.publicKey() !== source) return { ok: false, error: "The signed-in wallet changed. Try again." };
    const account = await srv.getAccount(source);
    const transaction = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: Networks.TESTNET,
    }).addOperation(Operation.changeTrust({ asset: new Asset(STELLAR_TESTNET_USDC.code, STELLAR_TESTNET_USDC.issuer) }))
      .setTimeout(CONFIRMATION_TTL_SECONDS).build();
    if (transaction.operations.length !== 1 || transaction.source !== source
      || transaction.operations[0].type !== "changeTrust"
      || !(transaction.operations[0].line instanceof Asset)
      || transaction.operations[0].line.code !== STELLAR_TESTNET_USDC.code
      || transaction.operations[0].line.issuer !== STELLAR_TESTNET_USDC.issuer)
      return { ok: false, error: "The Testnet USDC trustline could not be prepared safely." };
    transaction.sign(keypair);
    return await submitAndConfirm(srv, transaction);
  } catch {
    return { ok: false, error: "USDC setup could not be confirmed. Refresh the wallet state before trying again." };
  }
}

/** Sign and submit the exact prepared envelope after its owner confirms it. */
export async function submitPreparedContractCallAs(
  secret: string,
  transactionXdr: string,
  expected: PreparedContractCallExpectation,
): Promise<TxResult> {
  if (isLocalPreview) return { ok: false, error: "Local preview cannot submit transactions." };
  try {
    const srv = server();
    const network = await srv.getNetwork();
    if (network.passphrase !== Networks.TESTNET)
      throw new Error("The configured Stellar RPC is not connected to Testnet.");
    const kp = Keypair.fromSecret(secret);
    if (kp.publicKey() !== expected.source)
      return { ok: false, error: "The signed-in wallet changed. Review the transaction again." };
    const transaction = parsedPreparedContractCall(transactionXdr, expected);
    transaction.sign(kp);
    return await submitAndConfirm(srv, transaction);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "The prepared transaction could not be signed." };
  }
}

/** Sign and submit only the exact prepared sequence of Testnet contract calls. */
export async function submitPreparedContractCallsAs(
  secret: string,
  transactionXdr: string,
  expected: PreparedContractCallsExpectation,
): Promise<TxResult> {
  if (isLocalPreview) return { ok: false, error: "Local preview cannot submit transactions." };
  try {
    const srv = server();
    const network = await srv.getNetwork();
    if (network.passphrase !== Networks.TESTNET)
      throw new Error("The configured Stellar RPC is not connected to Testnet.");
    const kp = Keypair.fromSecret(secret);
    if (kp.publicKey() !== expected.source)
      return { ok: false, error: "The signed-in wallet changed. Review the transaction again." };
    const transaction = parsedPreparedContractCalls(transactionXdr, expected);
    transaction.sign(kp);
    return await submitAndConfirm(srv, transaction);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "The prepared transaction could not be signed." };
  }
}

/** Sign and submit only the exact native XLM payment confirmed by its owner. */
export async function submitPreparedNativePaymentAs(
  secret: string,
  transactionXdr: string,
  expected: PreparedNativePaymentExpectation,
): Promise<TxResult> {
  if (isLocalPreview) return { ok: false, error: "Local preview cannot submit transactions." };
  try {
    const srv = server();
    const network = await srv.getNetwork();
    if (network.passphrase !== Networks.TESTNET)
      throw new Error("The configured Stellar RPC is not connected to Testnet.");
    const kp = Keypair.fromSecret(secret);
    if (kp.publicKey() !== expected.source)
      return { ok: false, error: "The signed-in wallet changed. Review the withdrawal again." };
    const transaction = parsedPreparedNativePayment(transactionXdr, expected);
    transaction.sign(kp);
    return await submitAndConfirm(srv, transaction);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "The prepared withdrawal could not be signed." };
  }
}

/** Sign and submit only the exact Circle-issued Testnet USDC payment confirmed by its owner. */
export async function submitPreparedUsdcPaymentAs(
  secret: string,
  transactionXdr: string,
  expected: PreparedUsdcPaymentExpectation,
): Promise<TxResult> {
  if (isLocalPreview) return { ok: false, error: "Local preview cannot submit transactions." };
  try {
    const srv = server();
    const network = await srv.getNetwork();
    if (network.passphrase !== Networks.TESTNET)
      throw new Error("The configured Stellar RPC is not connected to Testnet.");
    const keypair = Keypair.fromSecret(secret);
    if (keypair.publicKey() !== expected.source)
      return { ok: false, error: "The signed-in wallet changed. Review the withdrawal again." };
    const transaction = parsedPreparedUsdcPayment(transactionXdr, expected);
    transaction.sign(keypair);
    return await submitAndConfirm(srv, transaction);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "The prepared USDC withdrawal could not be signed." };
  }
}

export function demoKeypair(): Keypair {
  const s = process.env.SALAPI_DEMO_SECRET;
  if (!s) throw new Error("SALAPI_DEMO_SECRET missing (.env.local)");
  return Keypair.fromSecret(s);
}
export function demoPublic(): string {
  return process.env.SALAPI_DEMO_PUBLIC ?? demoKeypair().publicKey();
}

export const sc = {
  addr: (a: string) => new Address(a).toScVal(),
  i128: (v: bigint) => nativeToScVal(v, { type: "i128" }),
  u32: (v: number) => nativeToScVal(v, { type: "u32" }),
  u64: (v: bigint | number) => nativeToScVal(BigInt(v), { type: "u64" }),
  str: (v: string) => nativeToScVal(v, { type: "string" }),
  sym: (s: string) => nativeToScVal(s, { type: "symbol" }),
  bytes: (v: Uint8Array) => xdr.ScVal.scvBytes(Buffer.from(v)),
  bool: (v: boolean) => nativeToScVal(v),
  // Unit variant of a Soroban contract enum (e.g. Cadence::Weekly).
  // Encoded as a vec containing a single symbol = variant name.
  unitVariant: (variant: string) =>
    xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(variant)]),
};

/** Actual native XLM balance. Provider failures and absent accounts are errors. */
export async function getNativeBalance(pub: string): Promise<bigint> {
  return getTestnetNativeBalance(pub);
}

/** Read-only contract call (simulation, no submit, no signing). */
export async function readContract(
  contractId: string,
  method: string,
  args: xdr.ScVal[] = [],
  timeout?: number,
): Promise<unknown> {
  const srv = server(timeout);
  const acct = new Account(StrKey.encodeEd25519PublicKey(Buffer.alloc(32)), "0");
  const tx = new TransactionBuilder(acct, {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(new Contract(contractId).call(method, ...args))
    .setTimeout(30)
    .build();
  const sim = await srv.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  const ret = (sim as rpc.Api.SimulateTransactionSuccessResponse).result
    ?.retval;
  return ret ? scValToNative(ret) : null;
}

export type TxResult = { ok: true; hash: string; value: unknown } | {
  ok: false;
  error: string;
  pending?: false;
  hash?: string;
} | {
  ok: false;
  error: string;
  pending: true;
  hash: string;
};

function unconfirmedTransaction(hash: string): TxResult {
  return { ok: false, pending: true, hash,
    error: `Transaction status is unknown. Do not resubmit. Check Testnet hash ${hash}.` };
}

function confirmedTransaction(hash: string, result: rpc.Api.GetTransactionResponse): TxResult {
  if (result.status === "SUCCESS")
    return { ok: true, hash, value: result.returnValue != null ? scValToNative(result.returnValue) : null };
  // Result-code names only (txFailed, opUnderfunded, invokeHostFunctionTrapped…), never the raw XDR; callers map them.
  if (result.status === "FAILED")
    return { ok: false, hash, error: `Transaction failed on Testnet (${transactionResultCodes(result.resultXdr).join(", ") || "unknown"}). hash=${hash}` };
  return unconfirmedTransaction(hash);
}

/** Reconcile one known envelope. This never signs, prepares, or resubmits. */
export async function submittedTransactionStatus(hash: string): Promise<TxResult> {
  if (isLocalPreview) return { ok: false, error: "Local preview cannot query submitted transactions." };
  if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash))
    return { ok: false, error: "Invalid transaction hash" };
  try {
    return confirmedTransaction(hash, await server().getTransaction(hash));
  } catch {
    return unconfirmedTransaction(hash);
  }
}

async function submitAndConfirm(
  srv: rpc.Server,
  transaction: Parameters<rpc.Server["sendTransaction"]>[0],
): Promise<TxResult> {
  // Preserve the signed identity even if the submission response is lost. A
  // fresh transaction is NOT a safe retry of an unknown accepted envelope.
  const hash = Buffer.from(transaction.hash()).toString("hex");
  try {
    const sent = await srv.sendTransaction(transaction);
    if (sent.status === "ERROR")
      return { ok: false, hash, error: `Transaction rejected by Testnet (${transactionResultCodes(sent.errorResult).join(", ") || "unknown"}). hash=${hash}` };
    let result = await srv.getTransaction(hash);
    for (let i = 0; i < 30 && result.status === "NOT_FOUND"; i++) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      result = await srv.getTransaction(hash);
    }
    return confirmedTransaction(hash, result);
  } catch {
    // The call may have reached the network before failing locally.
    return unconfirmedTransaction(hash);
  }
}

/** Build, sign with the demo signer, submit, and await a testnet tx. */
export async function invoke(
  contractId: string,
  method: string,
  args: xdr.ScVal[] = []
): Promise<TxResult> {
  if (isLocalPreview) return { ok: false, error: "Local preview cannot submit transactions." };
  try {
    const srv = server();
    const kp = demoKeypair();
    const source = await srv.getAccount(kp.publicKey());
    const built = new TransactionBuilder(source, {
      fee: BASE_FEE,
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(new Contract(contractId).call(method, ...args))
      .setTimeout(60)
      .build();

    const prepared = await srv.prepareTransaction(built);
    prepared.sign(kp);
    return await submitAndConfirm(srv, prepared);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export const txLink = (h: string) =>
  `https://stellar.expert/explorer/testnet/tx/${h}`;

// ── Paluwagan demo circle (provisioned by scripts/wsl-paluwagan-setup.sh) ──
export function paluwaganId(): string | null {
  return process.env.PALUWAGAN_CONTRACT ?? null;
}
export function smartSavingsId(): string | null {
  const id = process.env.SMARTSAVINGS_CONTRACT?.trim();
  return id && StrKey.isValidContract(id) ? id : null;
}
export function arisanRoomsId(): string | null {
  const id = (process.env.ARISAN_ROOMS_PROTOTYPE_CONTRACT ?? CONTRACTS.arisanRoomsPrototype).trim();
  return StrKey.isValidContract(id) ? id : null;
}
/** New v4.2 deployment. Keep the prior address configured independently so
 * old invite links and their already-funded escrows remain readable/settleable. */
export function arisanRoomsV42Id(): string | null {
  const id = process.env.ARISAN_ROOMS_V42_CONTRACT?.trim();
  if (!id || !StrKey.isValidContract(id) || id === arisanRoomsId()) return null;
  return id;
}
/** Only accept an explicit room deployment from the configured immutable IDs. */
export function arisanRoomContractId(requested?: unknown): string | null {
  const legacy = arisanRoomsId();
  const v42 = arisanRoomsV42Id();
  if (requested === undefined || requested === null || requested === "") return legacy;
  if (typeof requested !== "string" || !StrKey.isValidContract(requested)) return null;
  return requested === legacy || requested === v42 ? requested : null;
}

// One server-side source for actions, public state, and the documentation page.
// No legacy fallback: an unset/incorrect D3 deployment must fail closed.
export function disasterId(): string | null {
  const id = process.env.DISASTER_CONTRACT?.trim();
  return id && StrKey.isValidContract(id) ? id : null;
}

// Pair-payout v4 is separate from D3. Empty config uses the verified Testnet
// deployment; malformed overrides fail closed, and each action validates v4 + SAC.
export function disasterV4Id(): string | null {
  return disasterV4ContractId(process.env.DISASTER_V4_CONTRACT);
}

// Public, versioned D4 Testnet deployment. An explicit environment override is
// supported, but never falls back when malformed. Every action verifies v4 + SAC.
export function donationCampaignId(): string | null {
  const id = (process.env.DONATION_CAMPAIGN_CONTRACT ?? CONTRACTS.donationCampaign).trim();
  return StrKey.isValidContract(id) ? id : null;
}
// Separate immutable D5 deployment; never let a D4 override double as D5.
export function recurringCampaignId(): string | null {
  const id = (process.env.RECURRING_CAMPAIGN_CONTRACT ?? CONTRACTS.recurringCampaign).trim();
  return StrKey.isValidContract(id) && id !== donationCampaignId() ? id : null;
}
// Separate v1 contract: its immutable fee policy and lifecycle do not match D4/D5.
export function causeCampaignV1Id(): string | null {
  const id = (process.env.CAUSE_CAMPAIGN_V1_CONTRACT ?? CONTRACTS.causeCampaignV1).trim();
  return StrKey.isValidContract(id) ? id : null;
}
// Separate immutable v2 deployment; never fall back to or submit v1 actions.
export function causeCampaignV2Id(): string | null {
  // Cause v2 is pinned to the deployment that implements release_testnet;
  // legacy Vercel env values must not select the older v2 contract.
  const id = CONTRACTS.causeCampaignV2;
  return id && StrKey.isValidContract(id) && id !== causeCampaignV1Id() ? id : null;
}
export const FRIENDS = [
  {
    label: "Teman A",
    pub: () => process.env.FRIEND1_PUBLIC ?? "",
    secret: () => process.env.FRIEND1_SECRET ?? "",
  },
  {
    label: "Teman B",
    pub: () => process.env.FRIEND2_PUBLIC ?? "",
    secret: () => process.env.FRIEND2_SECRET ?? "",
  },
];

/** Like invoke(), but signed by an arbitrary secret (used for demo friends). */
export async function invokeAs(
  secret: string,
  contractId: string,
  method: string,
  args: xdr.ScVal[] = [],
  options?: { maxFeeStroops: string; bufferRefundableResourceFee?: boolean },
): Promise<TxResult> {
  if (isLocalPreview) return { ok: false, error: "Local preview cannot submit transactions." };
  if (options && (!validTransactionFee(options.maxFeeStroops)
    || (options.bufferRefundableResourceFee !== undefined && typeof options.bufferRefundableResourceFee !== "boolean")))
    return { ok: false, error: "Invalid server transaction fee policy. Nothing was signed or submitted." };
  try {
    const srv = server();
    const kp = Keypair.fromSecret(secret);
    const source = await srv.getAccount(kp.publicKey());
    const built = new TransactionBuilder(source, {
      fee: BASE_FEE,
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(new Contract(contractId).call(method, ...args))
      .setTimeout(60)
      .build();
    let prepared = await srv.prepareTransaction(built);
    if (options) {
      if (!transactionFeeWithinCap(prepared.fee, options.maxFeeStroops))
        return { ok: false, error: FUNDING_FEE_LIMIT_ERROR };
      if (options.bufferRefundableResourceFee) {
        const envelope = prepared.toEnvelope();
        if (envelope.type !== "envelopeTypeTx") return { ok: false, error: FUNDING_FEE_LIMIT_ERROR };
        const transactionExt = envelope.v1.tx.ext;
        if (transactionExt.type !== "sorobanData") return { ok: false, error: FUNDING_FEE_LIMIT_ERROR };
        const data = transactionExt.sorobanData;
        const buffered = bufferedFundingResourceFee(data.resourceFee.toString());
        if (!buffered) return { ok: false, error: FUNDING_FEE_LIMIT_ERROR };
        const sorobanData = new SorobanDataBuilder(data).setResourceFee(buffered).build();
        // cloneFrom preserves sequence, operation auth and time bounds. Use
        // inclusion BASE_FEE, not prepared.fee, or resources get counted twice.
        prepared = TransactionBuilder.cloneFrom(prepared, {
          fee: BASE_FEE, sorobanData, networkPassphrase: Networks.TESTNET,
        }).build();
      }
      if (!transactionFeeWithinCap(prepared.fee, options.maxFeeStroops))
        return { ok: false, error: FUNDING_FEE_LIMIT_ERROR };
      prepared.toXDR(); // Validate the entire unsigned envelope before signing.
    }
    prepared.sign(kp);
    return await submitAndConfirm(srv, prepared);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

// ── Fee sponsorship (gasless via fee-bump, CAP-0015) ──────────────────────────
// L6 advanced feature. A dedicated sponsor account pays the network fee so the
// user's wallet pays nothing — gas disappears from the user account entirely,
// deepening the crypto-invisible model. Opt-in: with no SALAPI_SPONSOR_SECRET
// set, invokeSponsored() falls back to the normal user-paid invokeAs() (logged,
// never silent), so current production behavior is unchanged until a sponsor is
// provisioned + Friendbot-funded. See rise-in/L6-ADVANCED-FEATURE-DESIGN.md.

function sponsorKeypair(): Keypair | null {
  const s = process.env.SALAPI_SPONSOR_SECRET;
  return s ? Keypair.fromSecret(s) : null;
}

/** Public key of the fee sponsor, or null when sponsorship is not configured. */
export function sponsorPublic(): string | null {
  const sk = sponsorKeypair();
  if (sk) return sk.publicKey();
  return process.env.SALAPI_SPONSOR_PUBLIC ?? null;
}

/** Sponsor gas-budget health: its native XLM balance, or null when unconfigured. */
export async function sponsorBalance(): Promise<bigint | null> {
  const pub = sponsorPublic();
  return pub ? getNativeBalance(pub) : null;
}

/**
 * Like invokeAs(), but the network fee is paid by the sponsor via a fee-bump:
 * the USER stays the operation source (contract require_auth() still passes on
 * the user, on-chain attribution unchanged) while the SPONSOR pays the fee. The
 * user can hold zero XLM and still transact — the textbook gasless UX.
 *
 * Ordering matters: prepare + user-sign the inner tx FIRST (prepareTransaction
 * mutates Soroban fees/footprint), THEN wrap it in the fee-bump, THEN
 * sponsor-sign the outer envelope.
 */
export async function invokeSponsored(
  userSecret: string,
  contractId: string,
  method: string,
  args: xdr.ScVal[] = []
): Promise<TxResult> {
  if (isLocalPreview) return { ok: false, error: "Local preview cannot submit transactions." };
  const sk = sponsorKeypair();
  if (!sk) {
    console.warn(
      "[invokeSponsored] SALAPI_SPONSOR_SECRET not set; using user-paid invokeAs()"
    );
    return invokeAs(userSecret, contractId, method, args);
  }
  try {
    const srv = server();
    const userKp = Keypair.fromSecret(userSecret);
    const source = await srv.getAccount(userKp.publicKey());
    const inner = new TransactionBuilder(source, {
      fee: BASE_FEE,
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(new Contract(contractId).call(method, ...args))
      .setTimeout(60)
      .build();
    const prepared = await srv.prepareTransaction(inner); // Soroban prep on inner
    prepared.sign(userKp); // user signs the inner envelope

    // Wrap as a fee-bump: the sponsor pays. The outer fee must cover the inner
    // (Soroban resource) fee; over-paying on testnet is harmless (sponsor pays).
    const outerFee = (BigInt(prepared.fee) * 2n).toString();
    const bump = TransactionBuilder.buildFeeBumpTransaction(
      sk,
      outerFee,
      prepared,
      Networks.TESTNET
    );
    bump.sign(sk); // sponsor signs the outer envelope

    return await submitAndConfirm(srv, bump);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

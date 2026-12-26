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
  FeeBumpTransaction,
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
   * Cause v3 · USDC (K14; WASM 0e749fd2…fcc2, version() 3; route prefix and API namespace `v4`). The Cause v2 ABI with
   * the organizer fee claimed apart (`claim_fee`, `fee_claims`). Deployed 20 Dec 2026 in tx f0b78a7d…724f with the same
   * token, vault, salapi and attestor as causeCampaignV3Usdc; read back 27 PASS (docs/operations/deployments.md).
   */
  causeCampaignV4Usdc: "CAMC4NZIL7OVKXDYA3A6CUHK2LG6VUMZFTVBHVKM7V62ASY2Z7VEPV55",
  /**
   * Cause v5 · USDC (withdraw anytime, held organizer income, admin freeze; WASM 5a7a3e64…bc3, version() 5). Deployed
   * 24 Dec 2026 in tx 667f24b9…24ac with the same token and salapi as causeCampaignV4Usdc, a second Salapi wallet where
   * those name the Disaster Vault (a 2% Salapi fee), an attestor key of its own (GDUBGYHO…JLJO,
   * CAUSE_CAMPAIGN_V5_ATTESTOR_SECRET) and admin GDAFWO…RLCI; read back PASS (docs/operations/deployments.md).
   */
  causeCampaignV5Usdc: "CD6VO6I6M3AASKKJDYS3E2DBGR367F4G27Q43Z3P7IRR43TS6OADWDIL",
  /**
   * Disaster Vault v4 · USDC (WASM 001feb5e…8f74). Deployed 4 Dec 2026 in tx 56ee5ac8…4883 with the three CB76 guardians,
   * token = the USDC SAC, cap_bps 2000, timelock_ledgers 20; starts paused (docs/operations/deployments.md).
   */
  disasterV4Usdc: "CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75",
  /**
   * Tip router (contracts/tip-router, WASM e22f349f…606b): a USDC tip pays Salapi's 2% and the rest to the organizer in
   * one call. The 2% is 1% to each of Salapi's two fee wallets (owner decision, 25 Dec 2026).
   * Deployed 25 Dec 2026 in tx 31cd9014…2639; config() read back PASS (docs/operations/deployments.md). No admin: immutable.
   */
  tipRouterUsdc: "CDOLKWJ47OHWXOBBIPKIOOKRBNHZMS4WWFBD7R67W4JIZRWBNGD2UOF2",
  /** The first tip router (13 to 25 Dec 2026): its tips paid 1% to disasterV4Usdc and 1% to Salapi. Read for those tips
   *  only (the Vault's feed); no new tip names it. */
  tipRouterUsdcV1: "CCU6V62OGXL7NVNJLHRS7UHGU6G7P3H566HRLD7CPMEE7X5MYBQM5CZW",
  /** Sprint 2 settlement pilot (contracts/sprint2-campaign, WASM e2079050…ba6f). Deployed 25 Dec 2026 in tx 84843727…10a4
   *  (docs/operations/deployments.md). Pinned for the TTL keeper, which also runs without the app's settings; the page
   *  itself opens by SPRINT2_SETTLEMENT_CONTRACT, which must name this id. */
  settlementPilotUsdc: "CCW7XFL27DOAO3NKW6YCXSTEIPVEJJHR3Q5PFWIINFXU2375LJP64RJB",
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

/** How long a read prewarmSubmission() started may stand in for the live read. Each is used once. */
const WARM_READ_MS = 5_000;
let warmNetwork: { at: number; passphrase: Promise<string | null> } | null = null;

/** The RPC's network passphrase: the prewarmed read when it is fresh and answered, else a live read. */
async function rpcPassphrase(srv: rpc.Server): Promise<string> {
  const warm = warmNetwork;
  warmNetwork = null;
  const passphrase = warm && Date.now() - warm.at <= WARM_READ_MS ? await warm.passphrase : null;
  return passphrase ?? (await srv.getNetwork()).passphrase;
}

/**
 * Starts the reads a confirmed write needs before it signs (the RPC's network and, while fees are sponsored, the
 * sponsor's balance) so they run during the caller's own steps instead of after them. What is checked and refused is
 * unchanged: a read older than WARM_READ_MS, or one that failed, is simply made again.
 */
export function prewarmSubmission(): void {
  if (isLocalPreview) return;
  warmNetwork = { at: Date.now(), passphrase: server().getNetwork().then(network => network.passphrase, () => null) };
  const sponsor = networkFeeSponsor();
  if (sponsor.state === "on")
    import("@/lib/server/networkFeeSponsor").then(policy => policy.warmSponsorBalance(sponsor.publicKey), () => {});
}

/** While fees are sponsored, a review starts the network base reserve read the sponsor check keeps for an hour
 *  (lib/server/networkFeeSponsor.ts), so the Confirm after it rarely waits on Horizon for it. */
function warmSponsorBaseReserve(): void {
  if (networkFeeSponsor().state !== "on") return;
  import("@/lib/server/networkFeeSponsor").then(policy => policy.warmBaseReserve()).catch(() => {});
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

/** The prepared memo is exactly the reviewed one. SDK 17 reads MEMO_TEXT back from XDR as a plain Uint8Array, not a
 *  Buffer, so text is compared as UTF-8 bytes (ArrayBuffer.isView also holds across realms). */
function preparedMemoMatches(memo: Memo, expectedType: "none" | "text" | "id", expected: string): boolean {
  const { type, value } = memo;
  if (expectedType === "none") return type === "none";
  if (expectedType === "text") return type === "text" && (typeof value === "string" ? value
    : ArrayBuffer.isView(value) ? Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString("utf8") : null) === expected;
  return type === "id" && value === BigInt(expected).toString();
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
  if (!preparedMemoMatches(transaction.memo, expected.memoType, expected.memo))
    throw new Error("The prepared withdrawal memo changed. Review it again.");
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

/** Compute the final signed hash so a sensitive operation can persist its recovery key before submission. While network
 *  fees are sponsored it is the fee-bump's hash, the one the network and the submission answer know the write by. */
/**
 * Who signs a user's inner transaction: the key Salapi holds for the wallet (its secret, as before), or, for a wallet
 * whose owner moved it to a passkey, the signature the owner's Turnkey key (`signer`, the account's signer with weight)
 * already made over this exact transaction's hash on wallet.salapi.app (docs/noncustodial-wallet/DESIGN.md §3). For the
 * second kind the server holds no key: it only checks the signature, which must verify for this transaction.
 */
export type UserSigning = string | PasskeySignature;
export type PasskeySignature = { account: string; signer: string; signature: string };

/** The account a UserSigning signs for. Throws on an invalid secret, as Keypair does. */
function accountOf(signing: UserSigning): string {
  return typeof signing === "string" ? Keypair.fromSecret(signing).publicKey() : signing.account;
}

/** Adds the wallet's signature. A passkey signature that does not verify for this transaction's hash throws
 *  (addSignature checks it against the signer key), so nothing is ever sent with it. */
function signAs(transaction: Transaction, signing: UserSigning): void {
  if (typeof signing === "string") { transaction.sign(Keypair.fromSecret(signing)); return; }
  if (!StrKey.isValidEd25519PublicKey(signing.signer) || signing.signer === signing.account)
    throw new Error("The passkey signature does not match this transaction. Nothing was sent.");
  try { transaction.addSignature(signing.signer, signing.signature); }
  catch { throw new Error("The passkey signature does not match this transaction. Nothing was sent."); }
}

/** Whether `signature` (base64, 64 bytes) is `signer`'s ed25519 signature over this prepared transaction's hash: what
 *  wallet.salapi.app sends back before Confirm. False for anything that does not parse. */
export function verifiesPreparedTransaction(transactionXdr: string, signer: string, signature: string): boolean {
  try {
    if (!StrKey.isValidEd25519PublicKey(signer) || !/^[A-Za-z0-9+/]{86}==$/.test(signature)) return false;
    const parsed = TransactionBuilder.fromXDR(transactionXdr, Networks.TESTNET);
    if (!(parsed instanceof Transaction)) return false;
    return Keypair.fromPublicKey(signer).verify(parsed.hash(), Buffer.from(signature, "base64"));
  } catch { return false; }
}

export function preparedContractCallHashAs(
  signing: UserSigning,
  transactionXdr: string,
  expected: PreparedContractCallExpectation,
): string {
  if (isLocalPreview) throw new Error("Local preview cannot sign Testnet transactions.");
  if (accountOf(signing) !== expected.source) throw new Error("The signed-in wallet changed. Review the action again.");
  const transaction = parsedPreparedContractCall(transactionXdr, expected);
  signAs(transaction, signing);
  return networkHashOf(transaction);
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
  return networkHashOf(transaction);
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

/**
 * The source account a review builds on, read beside the RPC's network instead of after it (one round trip, not two).
 * The network is still checked first: a wrong network refuses before the account's answer is used, as before.
 */
async function testnetSourceAccount(srv: rpc.Server, source: string) {
  const account = srv.getAccount(source);
  account.catch(() => {}); // Awaited below unless the network check refuses first.
  if ((await srv.getNetwork()).passphrase !== Networks.TESTNET)
    throw new Error("The configured Stellar RPC is not connected to Testnet.");
  return account;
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
  warmSponsorBaseReserve();
  const srv = server();
  const sourceAccount = await testnetSourceAccount(srv, source);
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
  const sourceAccount = await testnetSourceAccount(srv, source);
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
    const sponsor = networkFeeSponsor();
    if (sponsor.state === "unavailable") return { ok: false, error: NETWORK_FEE_SPONSOR_UNAVAILABLE };
    const account = await srv.getAccount(source);
    if (sponsor.state === "on") {
      // CAP-33: the sponsor takes on the line's base reserve and, through the fee-bump, its fee. The user signs the
      // inner transaction (its sequence, its changeTrust); the sponsor signs only the exact three-operation shape.
      const sponsored = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
        .addOperation(Operation.beginSponsoringFutureReserves({ sponsoredId: source, source: sponsor.publicKey }))
        .addOperation(Operation.changeTrust({ asset: new Asset(STELLAR_TESTNET_USDC.code, STELLAR_TESTNET_USDC.issuer) }))
        .addOperation(Operation.endSponsoringFutureReserves({}))
        .setTimeout(CONFIRMATION_TTL_SECONDS).build();
      if (!sponsoredTrustlineShape(sponsored, source, sponsor.publicKey))
        return { ok: false, error: "The Testnet USDC trustline could not be prepared safely." };
      sponsored.sign(keypair);
      sponsored.sign(sponsor.keypair);
      return await submitUserSigned(srv, sponsored, { kind: "trustline", newReserves: 1, sponsor });
    }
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
  signing: UserSigning,
  transactionXdr: string,
  expected: PreparedContractCallExpectation,
): Promise<TxResult> {
  if (isLocalPreview) return { ok: false, error: "Local preview cannot submit transactions." };
  try {
    const srv = server();
    if (await rpcPassphrase(srv) !== Networks.TESTNET)
      throw new Error("The configured Stellar RPC is not connected to Testnet.");
    if (accountOf(signing) !== expected.source)
      return { ok: false, error: "The signed-in wallet changed. Review the transaction again." };
    const transaction = parsedPreparedContractCall(transactionXdr, expected);
    signAs(transaction, signing);
    return await submitUserSigned(srv, transaction);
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
    if (await rpcPassphrase(srv) !== Networks.TESTNET)
      throw new Error("The configured Stellar RPC is not connected to Testnet.");
    const kp = Keypair.fromSecret(secret);
    if (kp.publicKey() !== expected.source)
      return { ok: false, error: "The signed-in wallet changed. Review the transaction again." };
    const transaction = parsedPreparedContractCalls(transactionXdr, expected);
    transaction.sign(kp);
    return await submitUserSigned(srv, transaction);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "The prepared transaction could not be signed." };
  }
}

/** Sign and submit only the exact Circle-issued Testnet USDC payment confirmed by its owner. */
export async function submitPreparedUsdcPaymentAs(
  signing: UserSigning,
  transactionXdr: string,
  expected: PreparedUsdcPaymentExpectation,
): Promise<TxResult> {
  if (isLocalPreview) return { ok: false, error: "Local preview cannot submit transactions." };
  try {
    const srv = server();
    if (await rpcPassphrase(srv) !== Networks.TESTNET)
      throw new Error("The configured Stellar RPC is not connected to Testnet.");
    if (accountOf(signing) !== expected.source)
      return { ok: false, error: "The signed-in wallet changed. Review the withdrawal again." };
    const transaction = parsedPreparedUsdcPayment(transactionXdr, expected);
    signAs(transaction, signing);
    return await submitUserSigned(srv, transaction);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "The prepared USDC withdrawal could not be signed." };
  }
}

/** A Cause v5 cause wallet's signed exchange payment (lib/server/causeWallet.ts signs it): the hash the network will know
 *  it by, saved before it is submitted. Throws when the network fee cannot be sponsored; then nothing may be sent. */
export function signedPaymentHash(signed: Transaction): string {
  return networkHashOf(signed);
}

/** Submits exactly that signed payment, once, and waits for its outcome. */
export async function submitSignedPayment(signed: Transaction): Promise<TxResult> {
  if (isLocalPreview) return { ok: false, error: "Local preview cannot submit transactions." };
  try {
    const srv = server();
    if (await rpcPassphrase(srv) !== Networks.TESTNET)
      throw new Error("The configured Stellar RPC is not connected to Testnet.");
    return await submitUserSigned(srv, signed);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "The payment could not be sent." };
  }
}

/** An account's current sequence number on the RPC. Throws when it cannot be read. */
export async function readAccountSequence(address: string): Promise<bigint> {
  return BigInt((await server().getAccount(address)).sequenceNumber());
}

/** Account deletion (owner decision 12 Dec 2026): send the wallet's whole Testnet USDC balance back to the treasury
 *  before its key is erased, signed by that wallet, its fee paid by the sponsor when sponsorship is on. */
export async function sweepUsdcToTreasuryAs(secret: string, treasury: string, amountUnits: bigint): Promise<TxResult> {
  if (isLocalPreview) return { ok: false, error: "Local preview cannot submit transactions." };
  try {
    const wallet = Keypair.fromSecret(secret);
    if (!StrKey.isValidEd25519PublicKey(treasury) || treasury === wallet.publicKey() || amountUnits <= 0n)
      return { ok: false, error: "The treasury transfer details are invalid." };
    const srv = server();
    const transaction = new TransactionBuilder(await testnetSourceAccount(srv, wallet.publicKey()), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.payment({
        destination: treasury,
        asset: new Asset(STELLAR_TESTNET_USDC.code, STELLAR_TESTNET_USDC.issuer),
        amount: usdcUnitsToAmount(amountUnits.toString()),
      }))
      .setTimeout(CONFIRMATION_TTL_SECONDS).build();
    transaction.sign(wallet);
    return await submitUserSigned(srv, transaction);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "The treasury transfer could not be sent." };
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

/** `hash` is the hash the network knows the transaction by: the fee-bump's own hash when Salapi paid the fee, with
 *  `innerHash` then naming the user-signed transaction inside it. */
export type TxResult = { ok: true; hash: string; value: unknown; innerHash?: string } | {
  ok: false;
  error: string;
  pending?: false;
  hash?: string;
  innerHash?: string;
} | {
  ok: false;
  error: string;
  pending: true;
  hash: string;
  innerHash?: string;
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

/** The raw RPC answer for one known envelope, for receipt verification (lib/transaction-receipt.ts). Never signs,
 *  prepares or resubmits. Null when RPC cannot be reached, which callers keep as unresolved. */
export async function readTransactionForReceipt(hash: string): Promise<rpc.Api.GetTransactionResponse | null> {
  if (isLocalPreview || typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash)) return null;
  try { return await server().getTransaction(hash); }
  catch { return null; }
}

/** Leeway between two Horizon answers that may come from different nodes, one of them minutes behind. */
const EXPIRY_MARGIN_SECONDS = 300;

/**
 * How a transaction ended that RPC does not know and that is past its last valid second. Horizon keeps every Testnet
 * transaction, by its own hash and by the one inside a fee bump, so once it has a ledger from after that second, a hash
 * it does not know was never included and never can be. Null while Horizon cannot say so.
 */
async function expiredTransaction(hash: string, maxTime: number): Promise<TxResult | null> {
  const read = (path: string) => fetch(`${HORIZON}${path}`, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(4_000) });
  const root = await read("/");
  // Read before the hash, so the answer about the hash covers at least this ledger.
  const newest = root.ok ? Date.parse(String((await root.json() as { history_latest_ledger_closed_at?: unknown }).history_latest_ledger_closed_at)) / 1000 : NaN;
  if (!(newest > maxTime + EXPIRY_MARGIN_SECONDS)) return null;
  const response = await read(`/transactions/${hash}`);
  const found = await response.json() as { type?: unknown; successful?: unknown; fee_bump_transaction?: { hash?: unknown } };
  // Horizon's own "not found": a 404 from anything in front of it says nothing about the transaction.
  if (response.status === 404 && String(found.type).endsWith("/not_found"))
    return { ok: false, hash, error: "This transaction expired before it reached Testnet. Nothing was sent." };
  const outer = found.fee_bump_transaction?.hash;
  const own = typeof outer === "string" && /^[a-f0-9]{64}$/.test(outer) ? outer : hash;
  if (found.successful === true) return { ok: true, hash: own, value: null, ...(own === hash ? {} : { innerHash: hash }) };
  return found.successful === false ? { ok: false, hash: own, error: `Transaction failed on Testnet (unknown). hash=${own}` } : null;
}

/** Reconcile one known envelope. This never signs, prepares, or resubmits. With `maxTime`, the envelope's last valid
 *  second (preparedMaxTime in lib/transaction-receipt.ts), one that can no longer land is told as expired, not as pending
 *  for ever. */
export async function submittedTransactionStatus(hash: string, maxTime?: number | null): Promise<TxResult> {
  if (isLocalPreview) return { ok: false, error: "Local preview cannot query submitted transactions." };
  if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash))
    return { ok: false, error: "Invalid transaction hash" };
  try {
    const result = await server().getTransaction(hash);
    if (result.status === "NOT_FOUND" && maxTime && Number(result.latestLedgerCloseTime) > maxTime) {
      const ended = await expiredTransaction(hash, maxTime).catch(() => null);
      if (ended) return ended;
    }
    // While fees are sponsored, a saved hash may be the user-signed inner transaction of a fee-bump. Testnet's RPC knows it
    // and repeats the hash it was asked for; the payment's own hash, which Horizon lists it by, is the envelope's.
    if (result.status !== "NOT_FOUND" && result.feeBump) {
      const outer = envelopeHash(TransactionBuilder.fromXDR(result.envelopeXdr, Networks.TESTNET));
      if (outer !== hash) return { ...confirmedTransaction(outer, result), innerHash: hash };
    }
    // An RPC that knows only the fee-bump's own hash: Horizon maps one to the other. Nothing is ever resubmitted from here.
    if (result.status === "NOT_FOUND" && networkFeeSponsor().state !== "off") {
      const outer = await feeBumpHashForInner(hash);
      if (outer) return { ...confirmedTransaction(outer, await server().getTransaction(outer)), innerHash: hash };
    }
    return confirmedTransaction(hash, result);
  } catch {
    return unconfirmedTransaction(hash);
  }
}

/** Status reads every 300 ms (the public RPC rate-limits below ~250 ms) for at most 30 s after the send, the budget the
 *  earlier 30 reads a second apart had; the read count is only a ceiling for a clock that does not move. */
const CONFIRM_POLL_MS = 300;
const CONFIRM_WAIT_MS = 30_000;
const CONFIRM_MAX_POLLS = 100;
/** TRY_AGAIN_LATER: the node did not take the envelope. The same envelope (same hash) is offered again, never a new one. */
const RESEND_ATTEMPTS = 3;
const RESEND_PAUSE_MS = 1_000;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function submitAndConfirm(
  srv: rpc.Server,
  transaction: Parameters<rpc.Server["sendTransaction"]>[0],
): Promise<TxResult> {
  // Preserve the signed identity even if the submission response is lost. A
  // fresh transaction is NOT a safe retry of an unknown accepted envelope.
  const hash = Buffer.from(transaction.hash()).toString("hex");
  try {
    let sent = await srv.sendTransaction(transaction);
    for (let i = 0; i < RESEND_ATTEMPTS && sent.status === "TRY_AGAIN_LATER"; i++) {
      await pause(RESEND_PAUSE_MS);
      sent = await srv.sendTransaction(transaction);
    }
    if (sent.status === "ERROR")
      return { ok: false, hash, error: `Transaction rejected by Testnet (${transactionResultCodes(sent.errorResult).join(", ") || "unknown"}). hash=${hash}` };
    if (sent.status === "TRY_AGAIN_LATER") return unconfirmedTransaction(hash);
    const deadline = Date.now() + CONFIRM_WAIT_MS;
    let result = await srv.getTransaction(hash);
    for (let polls = 0; result.status === "NOT_FOUND" && polls < CONFIRM_MAX_POLLS && Date.now() < deadline; polls++) {
      await pause(CONFIRM_POLL_MS);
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

/** Like invoke(), but signed by an arbitrary secret (used for demo friends). While network fees are sponsored the
 *  signed transaction goes out inside the sponsor's fee-bump, unless `fee.sourcePays` keeps a server-held account
 *  (the Cause attestor) paying its own fee. */
export async function invokeAs(
  secret: string,
  contractId: string,
  method: string,
  args: xdr.ScVal[] = [],
  options?: { maxFeeStroops: string; bufferRefundableResourceFee?: boolean },
  fee?: { sourcePays: true },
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
    return fee?.sourcePays ? await submitAndConfirm(srv, prepared) : await submitUserSigned(srv, prepared);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}


// ── Network fee sponsorship (CAP-15 fee-bump, CAP-33 sponsored reserves) ─────
// docs/usdc-migration/FEE-SPONSORSHIP.md. NETWORK_FEE_SPONSOR_MODE is server-only and set in Vercel Production only.
// Unset, or anything but `on`, is `off`: every write is then signed, paid and submitted by the user's own wallet exactly
// as before, and nothing below reads Horizon, the database or a sponsor key. With `on`, the user's custodial key still
// signs the inner transaction (its sequence number, its operations, contract require_auth); Salapi's fee-sponsor
// account wraps it in a fee-bump and pays the fee, and pays the reserves of new wallets and Enable USDC trustlines.
// A sponsorship that cannot be given (sponsor misconfigured or low, the wallet's daily limit, a fee above the cap) is
// refused before anything is submitted. It never falls back to charging the user.

export const NETWORK_FEE_SPONSOR_UNAVAILABLE = "Salapi can't cover the network fee right now. Nothing was sent. Try again later.";
export const NETWORK_FEE_SPONSOR_DAILY_LIMIT = "You've reached today's limit of transactions with the network fee paid by Salapi. Nothing was sent. Try again tomorrow.";
export const NETWORK_FEE_SPONSOR_FEE_CAP = "The network fee for this transaction is higher than Salapi covers. Nothing was sent.";
/** The highest outer fee the sponsor offers for one envelope unless NETWORK_FEE_SPONSOR_MAX_FEE_STROOPS says less or more
 *  (at most 100 XLM, also the most network_fee_sponsorships records). 0.25 XLM: owner decision 8 Dec 2026 (FEE-SPONSORSHIP.md Q2); the priciest USDC write on Testnet in the
 *  7 days before (Cause v3 create) cost 0.082 XLM. */
export const DEFAULT_SPONSOR_MAX_FEE_STROOPS = 2_500_000n;

export type NetworkFeeSponsor =
  | { state: "off" }
  | { state: "unavailable" }
  | { state: "on"; keypair: Keypair; publicKey: string; maxFeeStroops: bigint };
type ActiveSponsor = Extract<NetworkFeeSponsor, { state: "on" }>;

/**
 * The switch and the sponsor key, read from the environment on every call (no cache: a redeploy changes them).
 * `unavailable` means the switch is on but the sponsor cannot be used: a Preview or Development deployment (Production
 * only, like the grant variables), a missing or malformed NETWORK_FEE_SPONSOR_SECRET, or one that does not derive
 * NETWORK_FEE_SPONSOR_PUBLIC when that is set. Writes then refuse cleanly.
 */
export function networkFeeSponsor(env: Record<string, string | undefined> = process.env): NetworkFeeSponsor {
  if ((env.NETWORK_FEE_SPONSOR_MODE ?? "").trim().toLowerCase() !== "on") return { state: "off" };
  if (env.VERCEL_ENV && env.VERCEL_ENV !== "production") return { state: "unavailable" };
  let keypair: Keypair;
  try { keypair = Keypair.fromSecret((env.NETWORK_FEE_SPONSOR_SECRET ?? "").trim()); }
  catch { return { state: "unavailable" }; }
  const publicKey = keypair.publicKey();
  const expected = (env.NETWORK_FEE_SPONSOR_PUBLIC ?? "").trim();
  if (!StrKey.isValidEd25519PublicKey(publicKey) || (expected && expected !== publicKey)) return { state: "unavailable" };
  const cap = (env.NETWORK_FEE_SPONSOR_MAX_FEE_STROOPS ?? "").trim();
  const maxFeeStroops = /^[1-9]\d{0,9}$/.test(cap) && BigInt(cap) <= 1_000_000_000n ? BigInt(cap) : DEFAULT_SPONSOR_MAX_FEE_STROOPS;
  return { state: "on", keypair, publicKey, maxFeeStroops };
}

/** Whether a new user-signed write costs the user no XLM fee: true whenever the switch is on (a write the sponsor
 *  cannot cover is refused, never charged to the user). The fee checks and the "Paid by Salapi" fee rows read this. */
export function networkFeeSponsored(env: Record<string, string | undefined> = process.env): boolean {
  return networkFeeSponsor(env).state !== "off";
}

class SponsorRefusal extends Error {}

function envelopeHash(transaction: Transaction | FeeBumpTransaction): string {
  return Buffer.from(transaction.hash()).toString("hex");
}

/**
 * The sponsor's fee-bump of a signed inner transaction. Deterministic: the outer inclusion fee per operation is the
 * network minimum (BASE_FEE), plus the inner transaction's own Soroban resource fee, so the hash computed before a
 * write is saved is the hash that is submitted (the inner signatures are deterministic Ed25519). A fee above the cap is
 * refused. The outer envelope is returned unsigned: the sponsor signs only after the policy check.
 */
function sponsoredFeeBump(inner: Transaction, sponsor: ActiveSponsor): FeeBumpTransaction {
  let bump: FeeBumpTransaction;
  try { bump = TransactionBuilder.buildFeeBumpTransaction(sponsor.publicKey, BASE_FEE, inner, Networks.TESTNET); }
  catch { throw new SponsorRefusal(NETWORK_FEE_SPONSOR_FEE_CAP); }
  if (!/^[1-9]\d{0,15}$/.test(bump.fee) || BigInt(bump.fee) > sponsor.maxFeeStroops) throw new SponsorRefusal(NETWORK_FEE_SPONSOR_FEE_CAP);
  return bump;
}

/** The hash the network will know a signed user transaction by: its fee-bump's while fees are sponsored, else its own.
 *  Throws (nothing is saved or sent) when the switch is on and the sponsor cannot be used. */
function networkHashOf(signedInner: Transaction): string {
  const sponsor = networkFeeSponsor();
  if (sponsor.state === "off") return envelopeHash(signedInner);
  if (sponsor.state === "unavailable") throw new Error(NETWORK_FEE_SPONSOR_UNAVAILABLE);
  try { return envelopeHash(sponsoredFeeBump(signedInner, sponsor)); }
  catch (error) { throw new Error(error instanceof SponsorRefusal ? error.message : NETWORK_FEE_SPONSOR_UNAVAILABLE); }
}

type SponsoredEnvelope = {
  walletAddress: string; sponsorPublic: string; outerHash: string; innerHash: string;
  feeStroops: bigint; newReserves: number; kind: "fee_bump" | "account" | "trustline" | "signer";
};

/** The sponsor floor and the wallet's daily limit (lib/server/networkFeeSponsor.ts), checked and recorded before the
 *  sponsor signs. Loaded only while the switch is on, so `off` never touches Horizon or the database for it. */
async function authorizeSponsorship(envelope: SponsoredEnvelope): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const policy = await import("@/lib/server/networkFeeSponsor");
    const answer = await policy.authorizeSponsoredEnvelope(envelope);
    if (answer.ok) return { ok: true };
    return { ok: false, error: answer.reason === "daily_limit" ? NETWORK_FEE_SPONSOR_DAILY_LIMIT : NETWORK_FEE_SPONSOR_UNAVAILABLE };
  } catch (error) {
    console.error("[fee-sponsor] check failed:", error instanceof Error ? error.message.slice(0, 200) : "unknown error");
    return { ok: false, error: NETWORK_FEE_SPONSOR_UNAVAILABLE };
  }
}

async function feeBumpHashForInner(innerHash: string): Promise<string | null> {
  try { return await (await import("@/lib/server/networkFeeSponsor")).feeBumpHashForInner(innerHash); }
  catch { return null; }
}

/**
 * Submits a transaction the user's wallet has signed. `off`: exactly as before. `on`: wrapped in the sponsor's
 * fee-bump, recorded (outer and inner hash) under the wallet's daily limit, signed by the sponsor, submitted once and
 * reconciled by the fee-bump's hash; `innerHash` names the user's transaction inside it. An unknown outcome stays
 * pending on that hash and is never resubmitted (the inner sequence number lets only one envelope of it land anyway).
 */
async function submitUserSigned(
  srv: rpc.Server,
  signedInner: Transaction,
  sponsored: { kind: "fee_bump" | "trustline" | "signer"; newReserves: number; sponsor?: NetworkFeeSponsor } = { kind: "fee_bump", newReserves: 0 },
): Promise<TxResult> {
  const sponsor = sponsored.sponsor ?? networkFeeSponsor();
  if (sponsor.state === "off") return submitAndConfirm(srv, signedInner);
  if (sponsor.state === "unavailable") return { ok: false, error: NETWORK_FEE_SPONSOR_UNAVAILABLE };
  let bump: FeeBumpTransaction;
  try { bump = sponsoredFeeBump(signedInner, sponsor); }
  catch (error) { return { ok: false, error: error instanceof SponsorRefusal ? error.message : NETWORK_FEE_SPONSOR_UNAVAILABLE }; }
  const innerHash = envelopeHash(signedInner);
  const authorized = await authorizeSponsorship({
    walletAddress: signedInner.source, sponsorPublic: sponsor.publicKey, outerHash: envelopeHash(bump), innerHash,
    feeStroops: BigInt(bump.fee), newReserves: sponsored.newReserves, kind: sponsored.kind,
  });
  if (!authorized.ok) return { ok: false, error: authorized.error };
  bump.sign(sponsor.keypair);
  return { ...await submitAndConfirm(srv, bump), innerHash };
}

// ── Moving a wallet to a passkey (docs/noncustodial-wallet/DESIGN.md §7) ──────────────────────────────────────────
// Step 1, signed by the key Salapi holds at its owner's request: the sponsor takes on the reserve of the owner's
// Turnkey key K, added as the account's signer with weight 1. Step 2, signed by K on wallet.salapi.app: the master
// key's weight goes to 0, so from then on only K signs for the account, and Salapi's key does nothing on chain.

/** The only add-signer shape the sponsor co-signs: begin (sponsor → wallet), setOptions adding K with weight 1 and
 *  nothing else, end; source the wallet, no memo, a time bound. */
function passkeySignerShape(transaction: Transaction, wallet: string, signer: string, sponsorPublic: string): boolean {
  const [begin, set, end] = transaction.operations;
  const added = set?.type === "setOptions" ? set.signer as { ed25519PublicKey?: string; weight?: number } | undefined : undefined;
  return transaction.source === wallet && transaction.operations.length === 3 && transaction.memo.type === "none"
    && !!transaction.timeBounds && Number(transaction.timeBounds.maxTime) > 0 && signer !== wallet && signer !== sponsorPublic
    && begin?.type === "beginSponsoringFutureReserves" && begin.source === sponsorPublic && begin.sponsoredId === wallet
    && set?.type === "setOptions" && set.source === undefined && added?.ed25519PublicKey === signer && added.weight === 1
    && set.masterWeight === undefined && set.lowThreshold === undefined && set.medThreshold === undefined
    && set.highThreshold === undefined && set.homeDomain === undefined && set.setFlags === undefined
    && set.clearFlags === undefined && set.inflationDest === undefined
    && end?.type === "endSponsoringFutureReserves" && end.source === undefined;
}

/** Step 1: adds K as a signer of the wallet's account, the sponsor carrying its reserve and fee. Signed with the key
 *  Salapi holds, which is still the account's master key at this point. */
export async function addPasskeySignerAs(secret: string, signer: string): Promise<TxResult> {
  if (isLocalPreview) return { ok: false, error: "Local preview cannot change Testnet accounts." };
  if (!StrKey.isValidEd25519PublicKey(signer)) return { ok: false, error: "The passkey key is invalid." };
  const sponsor = networkFeeSponsor();
  if (sponsor.state === "unavailable") return { ok: false, error: NETWORK_FEE_SPONSOR_UNAVAILABLE };
  try {
    const keypair = Keypair.fromSecret(secret);
    const source = keypair.publicKey();
    if (signer === source) return { ok: false, error: "The passkey key is invalid." };
    const srv = server();
    if (await rpcPassphrase(srv) !== Networks.TESTNET) throw new Error("The configured Stellar RPC is not connected to Testnet.");
    if (sponsor.state !== "on") {
      // Sponsorship off (Testnet before the switch): the wallet carries the signer's reserve and fee itself.
      const own = new TransactionBuilder(await testnetSourceAccount(srv, source), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
        .addOperation(Operation.setOptions({ signer: { ed25519PublicKey: signer, weight: 1 } }))
        .setTimeout(CONFIRMATION_TTL_SECONDS).build();
      const [only] = own.operations;
      if (own.operations.length !== 1 || only?.type !== "setOptions" || only.masterWeight !== undefined)
        return { ok: false, error: "The passkey step could not be prepared safely." };
      own.sign(keypair);
      return await submitAndConfirm(srv, own);
    }
    const transaction = new TransactionBuilder(await testnetSourceAccount(srv, source), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.beginSponsoringFutureReserves({ sponsoredId: source, source: sponsor.publicKey }))
      .addOperation(Operation.setOptions({ signer: { ed25519PublicKey: signer, weight: 1 } }))
      .addOperation(Operation.endSponsoringFutureReserves({}))
      .setTimeout(CONFIRMATION_TTL_SECONDS).build();
    if (!passkeySignerShape(transaction, source, signer, sponsor.publicKey))
      return { ok: false, error: "The passkey step could not be prepared safely." };
    transaction.sign(keypair);
    transaction.sign(sponsor.keypair);
    return await submitUserSigned(srv, transaction, { kind: "signer", newReserves: 1, sponsor });
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "The passkey step could not be sent." };
  }
}

/** Undoes step 1 at the owner's request: K's weight goes to 0, which removes it, with the key Salapi holds. The network
 *  refuses it once step 2 has landed: that key has no weight then. */
export async function removePasskeySignerAs(secret: string, signer: string): Promise<TxResult> {
  if (isLocalPreview) return { ok: false, error: "Local preview cannot change Testnet accounts." };
  try {
    const keypair = Keypair.fromSecret(secret);
    if (!StrKey.isValidEd25519PublicKey(signer) || signer === keypair.publicKey()) return { ok: false, error: "The passkey key is invalid." };
    const srv = server();
    if (await rpcPassphrase(srv) !== Networks.TESTNET) throw new Error("The configured Stellar RPC is not connected to Testnet.");
    const transaction = new TransactionBuilder(await testnetSourceAccount(srv, keypair.publicKey()), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.setOptions({ signer: { ed25519PublicKey: signer, weight: 0 } }))
      .setTimeout(CONFIRMATION_TTL_SECONDS).build();
    transaction.sign(keypair);
    return await submitUserSigned(srv, transaction);
  } catch (error) {
    console.error("[passkey-wallet] undo:", error);
    return { ok: false, error: "The passkey step could not be sent." };
  }
}

/** The only master-off shape: one setOptions on the wallet setting masterWeight 0 and nothing else. */
function masterKeyOffShape(transaction: Transaction, wallet: string): boolean {
  const [set] = transaction.operations;
  return transaction.source === wallet && transaction.operations.length === 1 && transaction.memo.type === "none"
    && set?.type === "setOptions" && set.source === undefined && set.masterWeight === 0 && set.signer === undefined
    && set.lowThreshold === undefined && set.medThreshold === undefined && set.highThreshold === undefined
    && set.homeDomain === undefined && set.setFlags === undefined && set.clearFlags === undefined && set.inflationDest === undefined;
}

/** Step 2, prepared unsigned for K to sign its hash: the master key's weight to 0. */
export async function prepareMasterKeyOff(wallet: string): Promise<{ ok: true; transactionXdr: string } | { ok: false; error: string }> {
  if (isLocalPreview) return { ok: false, error: "Local preview cannot change Testnet accounts." };
  if (!StrKey.isValidEd25519PublicKey(wallet)) return { ok: false, error: "The wallet address is invalid." };
  try {
    const srv = server();
    const transaction = new TransactionBuilder(await testnetSourceAccount(srv, wallet), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.setOptions({ masterWeight: 0 }))
      .setTimeout(CONFIRMATION_TTL_SECONDS).build();
    return masterKeyOffShape(transaction, wallet) ? { ok: true, transactionXdr: transaction.toXDR() }
      : { ok: false, error: "The passkey step could not be prepared safely." };
  } catch { return { ok: false, error: "The passkey step could not be prepared." }; }
}

/** Step 2: sent with K's signature only (fee-bumped by the sponsor). Refused unless it is exactly the master-off shape,
 *  unexpired and unsigned as returned, so the signature can only ever switch Salapi's key off. */
export async function submitMasterKeyOff(transactionXdr: string, signing: PasskeySignature): Promise<TxResult> {
  if (isLocalPreview) return { ok: false, error: "Local preview cannot change Testnet accounts." };
  try {
    if (typeof transactionXdr !== "string" || transactionXdr.length > 4_000) throw new Error("bad");
    const parsed = TransactionBuilder.fromXDR(transactionXdr, Networks.TESTNET);
    if (!(parsed instanceof Transaction)) throw new Error("bad");
    const now = Math.floor(Date.now() / 1000);
    const maxTime = Number(parsed.timeBounds?.maxTime ?? 0);
    if (!masterKeyOffShape(parsed, signing.account) || parsed.signatures.length !== 0 || maxTime <= now
      || maxTime > now + CONFIRMATION_TTL_SECONDS + 5 || Number(parsed.timeBounds?.minTime) !== 0
      || !/^[1-9]\d{0,6}$/.test(parsed.fee) || BigInt(parsed.fee) > 10_000n)
      return { ok: false, error: "The passkey step does not match what was prepared. Nothing was sent." };
    const srv = server();
    if (await rpcPassphrase(srv) !== Networks.TESTNET) throw new Error("The configured Stellar RPC is not connected to Testnet.");
    signAs(parsed, signing);
    return await submitUserSigned(srv, parsed);
  } catch (error) {
    return { ok: false, error: error instanceof Error && error.message !== "bad" ? error.message : "The passkey step does not match what was prepared. Nothing was sent." };
  }
}

export type PasskeyCustody = { masterWeight: number; signerWeight: number; maxThreshold: number; otherSigners: number };

/** The account's signers and thresholds from Horizon, to decide a move is complete: master weight 0, K with weight at
 *  least every threshold, and no other key with weight. Null when the account cannot be read. */
export async function readPasskeyCustody(wallet: string, signer: string): Promise<PasskeyCustody | null> {
  if (!StrKey.isValidEd25519PublicKey(wallet) || !StrKey.isValidEd25519PublicKey(signer)) return null;
  try {
    const response = await fetch(`${HORIZON}/accounts/${wallet}`, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
    if (!response.ok) return null;
    const body = await response.json() as { signers?: Array<{ key?: string; weight?: number }>; thresholds?: Record<string, number> };
    if (!Array.isArray(body.signers) || !body.signers.length) return null;
    const signers = body.signers, weight = (key: string) => signers.find(entry => entry.key === key)?.weight ?? 0;
    const thresholds = body.thresholds ?? {};
    return { masterWeight: weight(wallet), signerWeight: weight(signer),
      otherSigners: signers.filter(entry => entry.key !== wallet && entry.key !== signer && entry.weight !== 0).length,
      maxThreshold: Math.max(thresholds.low_threshold ?? 0, thresholds.med_threshold ?? 0, thresholds.high_threshold ?? 0) };
  } catch { return null; }
}

/** The only Enable USDC shape the sponsor co-signs: begin (sponsor → this wallet), the wallet's changeTrust to Circle
 *  Testnet USDC at the default limit, end; transaction source the wallet, no memo, a time bound. */
function sponsoredTrustlineShape(transaction: Transaction, wallet: string, sponsorPublic: string): boolean {
  const [begin, trust, end] = transaction.operations;
  return transaction.source === wallet && transaction.operations.length === 3 && transaction.memo.type === "none"
    && !!transaction.timeBounds && Number(transaction.timeBounds.maxTime) > 0
    && begin?.type === "beginSponsoringFutureReserves" && begin.source === sponsorPublic && begin.sponsoredId === wallet
    && trust?.type === "changeTrust" && trust.source === undefined && trust.line instanceof Asset
    && trust.line.code === STELLAR_TESTNET_USDC.code && trust.line.issuer === STELLAR_TESTNET_USDC.issuer
    && trust.limit === "922337203685.4775807"
    && end?.type === "endSponsoringFutureReserves" && end.source === undefined;
}

/**
 * Creates a new wallet's Stellar account with its reserves sponsored (CAP-33), for NETWORK_FEE_SPONSOR_MODE=on, where
 * Mainnet has no Friendbot: begin (sponsor → wallet), createAccount with a 0 XLM starting balance, end (signed by the
 * wallet). The sponsor is the transaction source and pays the fee, so the wallet never holds XLM. Answers like the
 * faucet does (lib/server/walletReadiness.ts): Horizon alone decides whether the account is ready. A second creation of
 * the same account cannot land (op_already_exists).
 */
export async function createSponsoredAccountAs(secret: string): Promise<"accepted" | "refused" | "unknown"> {
  if (isLocalPreview) return "refused";
  const sponsor = networkFeeSponsor();
  if (sponsor.state !== "on") return "refused";
  let transaction: Transaction;
  let srv: rpc.Server;
  let wallet: Keypair;
  try {
    wallet = Keypair.fromSecret(secret);
    if (wallet.publicKey() === sponsor.publicKey) return "refused";
    srv = server();
    if ((await srv.getNetwork()).passphrase !== Networks.TESTNET) return "refused";
    transaction = new TransactionBuilder(await srv.getAccount(sponsor.publicKey), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.beginSponsoringFutureReserves({ sponsoredId: wallet.publicKey() }))
      .addOperation(Operation.createAccount({ destination: wallet.publicKey(), startingBalance: "0" }))
      .addOperation(Operation.endSponsoringFutureReserves({ source: wallet.publicKey() }))
      .setTimeout(CONFIRMATION_TTL_SECONDS).build();
    const [begin, create, end] = transaction.operations;
    if (transaction.source !== sponsor.publicKey || transaction.operations.length !== 3
      || begin?.type !== "beginSponsoringFutureReserves" || begin.source !== undefined || begin.sponsoredId !== wallet.publicKey()
      || create?.type !== "createAccount" || create.source !== undefined || create.destination !== wallet.publicKey() || create.startingBalance !== "0.0000000"
      || end?.type !== "endSponsoringFutureReserves" || end.source !== wallet.publicKey()
      || !/^[1-9]\d{0,15}$/.test(transaction.fee) || BigInt(transaction.fee) > sponsor.maxFeeStroops) return "refused";
  } catch { return "unknown"; }
  const hash = envelopeHash(transaction);
  const authorized = await authorizeSponsorship({ walletAddress: wallet.publicKey(), sponsorPublic: sponsor.publicKey,
    outerHash: hash, innerHash: hash, feeStroops: BigInt(transaction.fee), newReserves: 2, kind: "account" });
  if (!authorized.ok) return "refused";
  transaction.sign(sponsor.keypair);
  transaction.sign(wallet);
  const result = await submitAndConfirm(srv, transaction);
  return result.ok ? "accepted" : result.pending ? "unknown" : "refused";
}

/** @deprecated The earlier opt-in fee-bump (SALAPI_SPONSOR_SECRET) fell back to the user's own fee silently. It is now
 *  invokeAs, which sponsors through NETWORK_FEE_SPONSOR_MODE and refuses instead of falling back. */
export async function invokeSponsored(
  userSecret: string,
  contractId: string,
  method: string,
  args: xdr.ScVal[] = [],
): Promise<TxResult> {
  return invokeAs(userSecret, contractId, method, args);
}

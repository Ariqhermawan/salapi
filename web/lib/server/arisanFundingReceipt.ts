import "server-only";

import { Address, FeeBumpTransaction, Networks, Transaction, TransactionBuilder, rpc, scValToNative, StrKey } from "@stellar/stellar-sdk";
import { MAX_FUNDING_SHARE_STROOPS, type FundingCadence } from "@/lib/arisan-funding";
import { RPC_URL } from "@/lib/server/stellar";

export type FundingCreateReceipt = {
  host: string;
  code: string;
  name: string;
  memberTarget: number;
  shareStroops: string;
  cadence: FundingCadence;
  fundingDeadline: number;
  scheduledFirstDrawAt?: number;
  scheduledIntervalDays?: number;
};

/** Query only the original envelope. No preparation, custody access or send. */
export async function readArisanFundingReceipt(hash: string): Promise<rpc.Api.GetTransactionResponse | null> {
  if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash)) return null;
  try { return await new rpc.Server(RPC_URL, { timeout: 15000 }).getTransaction(hash); }
  catch { return null; }
}

/** This is only a receipt decoder. The action independently checks current
 * candidate capability, verified ownership, and the room's immutable terms.
 */
export function verifyArisanFundingCreateReceipt(response: rpc.Api.GetTransactionResponse | null,
  hash: string, contractId: string, wallet: string): FundingCreateReceipt | null {
  try {
    if (!response || response.status !== "SUCCESS" || response.txHash !== hash
      || !/^[a-f0-9]{64}$/.test(hash) || !StrKey.isValidContract(contractId)
      || !StrKey.isValidEd25519PublicKey(wallet) || !Number.isSafeInteger(response.ledger)
      || response.ledger <= 0 || response.ledger > 0xffff_ffff) return null;
    const outer = TransactionBuilder.fromXDR(response.envelopeXdr.toXdr("base64"), Networks.TESTNET);
    if (Buffer.from(outer.hash()).toString("hex") !== hash || response.feeBump !== (outer instanceof FeeBumpTransaction)) return null;
    const tx = outer instanceof FeeBumpTransaction ? outer.innerTransaction : outer;
    if (!(tx instanceof Transaction) || tx.source !== wallet || tx.operations.length !== 1) return null;
    const result = response.resultXdr.result;
    if (outer instanceof FeeBumpTransaction) {
      if (result.type !== "txFeeBumpInnerSuccess"
        || result.innerResultPair.result.result.type !== "txSuccess"
        || !Buffer.from(result.innerResultPair.transactionHash.toBytes()).equals(Buffer.from(tx.hash()))) return null;
    } else if (result.type !== "txSuccess") return null;
    const executionResult = result.type === "txFeeBumpInnerSuccess" ? result.innerResultPair.result.result : result;
    if (executionResult.type !== "txSuccess") return null;
    const execution = executionResult;
    const operationResults = execution.results;
    if (operationResults.length !== 1 || operationResults[0].type !== "opInner"
      || operationResults[0].tr.type !== "invokeHostFunction"
      || operationResults[0].tr.invokeHostFunctionResult.type !== "invokeHostFunctionSuccess") return null;
    const operation = tx.operations[0];
    if (operation.type !== "invokeHostFunction" || (operation.source && operation.source !== wallet)
      || operation.func.type !== "hostFunctionTypeInvokeContract") return null;
    const invocation = operation.func.invokeContract;
    const method = invocation.functionName.toString();
    if (Address.fromScAddress(invocation.contractAddress).toString() !== contractId
      || (method !== "create_installment_room" && method !== "create_scheduled_room")) return null;
    const args = invocation.args;
    const scheduled = method === "create_scheduled_room";
    const expectedTypes = ["scvAddress", "scvSymbol", "scvString", "scvU32", "scvI128",
      ...(scheduled ? ["scvU64", "scvU64", "scvU64"] : ["scvVec", "scvU64"])];
    if (args.length !== expectedTypes.length || args.some((arg, index) => arg.type !== expectedTypes[index])) return null;
    if (Address.fromScVal(args[0]).toString() !== wallet) return null;
    const code = scValToNative(args[1]), name = scValToNative(args[2]), memberTarget = scValToNative(args[3]);
    const share = scValToNative(args[4]), rawCadence = scheduled || args[5].type !== "scvVec" ? null : args[5].vec, deadline = scValToNative(args[scheduled ? 7 : 6]);
    if (typeof code !== "string" || !/^[A-HJ-NP-Z2-9]{6}$/.test(code) || typeof name !== "string"
      || !name.trim() || Buffer.byteLength(name, "utf8") > 80 || typeof memberTarget !== "number"
      || !Number.isInteger(memberTarget) || memberTarget < 3 || memberTarget > 20
      || typeof share !== "bigint" || share <= 0n || share > BigInt(MAX_FUNDING_SHARE_STROOPS)
      || (!scheduled && (!rawCadence || rawCadence.length !== 1 || rawCadence[0].type !== "scvSymbol"))
      || typeof deadline !== "bigint" || deadline <= 0n || deadline > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    if (scheduled) {
      const interval = scValToNative(args[5]), first = scValToNative(args[6]);
      if (typeof interval !== "bigint" || interval < 86400n || interval > 365n * 86400n || interval % 86400n !== 0n
        || typeof first !== "bigint" || first <= deadline || first > BigInt(Number.MAX_SAFE_INTEGER)) return null;
      return { host: wallet, code, name, memberTarget, shareStroops: share.toString(), cadence: interval === 30n * 86400n ? "Monthly" : "Weekly",
        fundingDeadline: Number(deadline), scheduledFirstDrawAt: Number(first), scheduledIntervalDays: Number(interval / 86400n) };
    }
    const cadence = scValToNative(rawCadence![0]);
    if (cadence !== "Weekly" && cadence !== "Biweekly" && cadence !== "Monthly") return null;
    return { host: wallet, code, name, memberTarget, shareStroops: share.toString(), cadence,
      fundingDeadline: Number(deadline) };
  } catch { return null; }
}

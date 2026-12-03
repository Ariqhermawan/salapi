"use server";

import { Address, FeeBumpTransaction, Networks, StrKey, Transaction, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { causeCampaignV2Id, disasterId, disasterV4Id, readContract, invokeAs, sc, txLink, stroopsToPesos, fmtPeso, RPC_URL, CONTRACTS } from "@/lib/server/stellar";
import { currentWalletPublicKey, getAuthenticatedSigner } from "@/lib/server/userWallet";
import { disasterError, disasterProposalId, requireDisasterMembership, describeCauseVaultRelease, describeDisasterEvent } from "@/lib/disaster";
import { marketUsdToStroops, pesosToStroopsExact } from "@/lib/money";
import { getMarketPrices } from "@/lib/server/marketPrices";
import { readAccountSpending } from "@/lib/server/accountSpending";
import { isLocalPreview } from "@/lib/local-preview";
import { publicCauseV2FeaturedDisaster } from "@/lib/server/causeCampaignV2";

type Config = { signers: string[]; token: string; cap_bps: number; timelock_ledgers: number };
type Assignment = { first: string; second: string; first_accepted: boolean; second_accepted: boolean };
type Status = { balance: bigint; spent_24h: bigint; cap: bigint; allowance: bigint; paused: boolean; epoch: bigint; ledger: number; next_id: bigint };
type Proposal = { id: bigint; proposer: string; action: unknown; approvals: string[]; ready_ledger: number | null; executed: boolean; epoch: bigint };
const MAX_AMOUNT = pesosToStroopsExact("1000000000")!;

function validReleaseId(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/.test(value);
}
function address(value: unknown): value is string {
  return typeof value === "string" && StrKey.isValidEd25519PublicKey(value);
}
async function deployment() {
  const id = disasterV4Id();
  if (!id) throw new Error("Disaster Vault v4 is awaiting deployment configuration");
  const [version, raw] = await Promise.all([readContract(id, "version"), readContract(id, "config")]);
  const cfg = raw as Config;
  if (version !== 4 || !cfg || !Array.isArray(cfg.signers) || cfg.signers.length !== 3
    || !cfg.signers.every(address) || new Set(cfg.signers).size !== 3 || cfg.token !== CONTRACTS.tokenXlmSac
    || cfg.cap_bps !== 2000 || cfg.timelock_ledgers !== 20)
    throw new Error("Configured contract does not match the Disaster Vault v4 Testnet controls");
  return { id, cfg };
}
function validStatus(raw: unknown): raw is Status {
  const value = raw as Partial<Status> | null;
  return !!value && typeof value.balance === "bigint" && value.balance >= 0n
    && typeof value.spent_24h === "bigint" && value.spent_24h >= 0n
    && typeof value.cap === "bigint" && value.cap >= 0n && typeof value.allowance === "bigint"
    && value.allowance >= 0n && typeof value.paused === "boolean" && typeof value.epoch === "bigint"
    && Number.isSafeInteger(value.ledger) && typeof value.next_id === "bigint";
}

export async function disasterV4State() {
  if (isLocalPreview) return { ok: false as const, error: "Local preview does not read the live disaster pool." };
  try {
    const { id, cfg } = await deployment();
    // The viewer is a read-only lookup: it never provisions a wallet. The UI
    // uses it only to decide whether guardian controls are shown; every
    // guardian write re-checks membership on the server.
    const [raw, viewer] = await Promise.all([readContract(id, "status"), currentWalletPublicKey().catch(() => null)]);
    if (!validStatus(raw)) throw new Error("Disaster Vault state is unavailable");
    const pesos = stroopsToPesos(raw.balance);
    return { ok: true as const, contractId: id, legacyContractId: disasterId(), config: cfg, viewer, pesos, pesoLabel: fmtPeso(pesos), active: !raw.paused,
      status: { ...raw, balance: raw.balance.toString(), spent_24h: raw.spent_24h.toString(), cap: raw.cap.toString(),
        allowance: raw.allowance.toString(), epoch: raw.epoch.toString(), next_id: raw.next_id.toString() } };
  } catch (error) { return { ok: false as const, error: error instanceof Error ? error.message : "Disaster Vault v4 is unavailable" }; }
}

/** Returns only an active Disaster relief cause whose metadata is bound to its on-chain v2 record. */
export async function disasterV4FeaturedResponse() {
  return publicCauseV2FeaturedDisaster();
}

function projectProposal(input: unknown, signers: string[]) {
  const p = input as Partial<Proposal> | null;
  const uint = (v: unknown) => typeof v === "bigint" && v >= 0n && v <= (1n << 64n) - 1n;
  const a = p?.action;
  if (!p || !uint(p.id) || !address(p.proposer) || !Array.isArray(p.approvals) || p.approvals.length > 3
    || !p.approvals.every((who) => address(who) && signers.includes(who)) || new Set(p.approvals).size !== p.approvals.length
    || typeof p.executed !== "boolean" || !uint(p.epoch)
    || !(p.ready_ledger === null || typeof p.ready_ledger === "number" && Number.isSafeInteger(p.ready_ledger) && p.ready_ledger >= 0)
    || !Array.isArray(a)) throw new Error("Disaster Vault proposal data is unavailable");
  const id = p.id as bigint;
  const proposer = p.proposer as string;
  const approvals = p.approvals as string[];
  const readyLedger = p.ready_ledger as number | null;
  const executed = p.executed as boolean;
  const epoch = p.epoch as bigint;
  const kind = a[0];
  if ((kind === "Pause" || kind === "Unpause") && a.length === 1)
    return { id: id.toString(), proposer, kind, recipient: null, amount: null, releaseId: null,
      first: null, second: null, firstAmount: null, secondAmount: null, approvals, readyLedger,
      executed, epoch: epoch.toString() };
  if (kind === "AssignPartners" && a.length === 4 && validReleaseId(a[1]) && address(a[2]) && address(a[3]) && a[2] !== a[3])
    return { id: id.toString(), proposer, kind, recipient: null, amount: null, releaseId: a[1], first: a[2], second: a[3],
      firstAmount: null, secondAmount: null, approvals, readyLedger, executed, epoch: epoch.toString() };
  if (kind === "Release" && a.length === 6 && validReleaseId(a[1]) && address(a[2]) && typeof a[3] === "bigint" && a[3] > 0n
    && address(a[4]) && a[2] !== a[4] && typeof a[5] === "bigint" && a[5] > 0n) {
    const amount = a[3] + a[5];
    if (amount >= 1n << 127n) throw new Error("Disaster Vault proposal data is unavailable");
    return { id: id.toString(), proposer, kind, recipient: null, amount: amount.toString(), releaseId: a[1],
      first: a[2], second: a[4], firstAmount: a[3].toString(), secondAmount: a[5].toString(), approvals,
      readyLedger, executed, epoch: epoch.toString() };
  }
  throw new Error("Disaster Vault proposal data is unavailable");
}

export async function disasterV4Proposals(before = "0") {
  if (isLocalPreview) return { ok: false as const, error: "Local preview does not read live disaster proposals." };
  try {
    const cursor = disasterProposalId(before, true);
    const { id, cfg } = await deployment();
    const [raw, viewer] = await Promise.all([readContract(id, "proposals", [sc.u64(cursor), sc.u32(20)]), currentWalletPublicKey()]);
    if (!Array.isArray(raw) || raw.length > 20) throw new Error("Disaster Vault proposal data is unavailable");
    return { ok: true as const, proposals: raw.map((p) => projectProposal(p, cfg.signers)), viewer };
  } catch (error) { return { ok: false as const, error: error instanceof Error ? error.message : "Proposals unavailable" }; }
}

export async function disasterV4PartnerAssignment(releaseId: string) {
  if (!validReleaseId(releaseId)) return { ok: false as const, error: "Enter a valid disaster reference." };
  if (isLocalPreview) return { ok: false as const, error: "Local preview does not read live partner assignments." };
  try {
    const { id } = await deployment();
    const [raw, viewer, released] = await Promise.all([readContract(id, "partner_assignment", [sc.str(releaseId)]),
      currentWalletPublicKey(), readContract(id, "was_released", [sc.str(releaseId)])]);
    if (typeof released !== "boolean") throw new Error("Disaster Vault assignment is unavailable");
    if (raw == null) return { ok: true as const, assignment: null, viewer, released };
    const assignment = raw as Assignment;
    if (!assignment || !address(assignment.first) || !address(assignment.second) || assignment.first === assignment.second
      || typeof assignment.first_accepted !== "boolean" || typeof assignment.second_accepted !== "boolean")
      throw new Error("Disaster Vault assignment is unavailable");
    return { ok: true as const, assignment, viewer, released };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Partner assignments unavailable";
    if (/Error\(Contract,\s*#19\)/.test(message))
      return { ok: true as const, assignment: null, viewer: await currentWalletPublicKey(), released: false };
    return { ok: false as const, error: message };
  }
}

export async function disasterV4Events() {
  if (isLocalPreview) return { ok: false as const, error: "Local preview does not read live disaster events." };
  try {
    const { id } = await deployment();
    const causeV2 = causeCampaignV2Id();
    if (!causeV2) throw new Error("Cause v2 is unavailable");
    const server = new rpc.Server(RPC_URL);
    const { latestLedger, oldestLedger } = await server.getHealth();
    const startLedger = Math.max(oldestLedger, latestLedger - 720);
    const transferTopics = [[
      sc.sym("transfer").toXDR("base64"),
      sc.addr(causeV2).toXDR("base64"),
      sc.addr(id).toXDR("base64"),
      sc.sym("native").toXDR("base64"),
    ]];
    const [poolEvents, causeReleases, vaultTransfers] = await Promise.all([
      server.getEvents({ startLedger, filters: [{ type: "contract", contractIds: [id] }], limit: 100 }),
      server.getEvents({ startLedger, filters: [{ type: "contract", contractIds: [causeV2], topics: [[sc.sym("released").toXDR("base64"), "*", "*"]] }], limit: 100 }),
      server.getEvents({ startLedger, filters: [{ type: "contract", contractIds: [CONTRACTS.tokenXlmSac], topics: transferTopics }], limit: 100 }),
    ]);
    const releasedFees = new Map<string, NonNullable<ReturnType<typeof describeCauseVaultRelease>>>();
    for (const event of causeReleases.events) {
      if (event.type !== "contract" || event.inSuccessfulContractCall === false || event.topic.length < 3
        || String(scValToNative(event.topic[0])) !== "released") continue;
      const description = describeCauseVaultRelease(
        scValToNative(event.topic[1]), scValToNative(event.topic[2]), scValToNative(event.value),
      );
      if (description) releasedFees.set(event.txHash, description);
    }
    const causeFeeEvents = vaultTransfers.events.flatMap(event => {
      if (event.type !== "contract" || event.inSuccessfulContractCall === false || event.topic.length < 4
        || String(scValToNative(event.topic[0])) !== "transfer"
        || String(scValToNative(event.topic[1])) !== causeV2
        || String(scValToNative(event.topic[2])) !== id
        || String(scValToNative(event.topic[3])) !== "native") return [];
      const description = releasedFees.get(event.txHash);
      const amount = scValToNative(event.value);
      // The cause event and actual SAC transfer share one successful transaction.
      if (!description || typeof amount !== "bigint" || amount.toString() !== description.amount) return [];
      return [{ id: event.id, ledger: event.ledger, hash: event.txHash, link: txLink(event.txHash),
        ...description, time: event.ledgerClosedAt }];
    });
    const directEvents = poolEvents.events.filter((e) => e.type === "contract" && e.inSuccessfulContractCall !== false).map((e) => {
      const action = String(scValToNative(e.topic[0]));
      const value = scValToNative(e.value);
      const detail = describeDisasterEvent(action, value, e.topic[1] ? scValToNative(e.topic[1]) : null);
      return { id: e.id, ledger: e.ledger, hash: e.txHash, link: txLink(e.txHash), ...detail, time: e.ledgerClosedAt };
    });
    const events = [...directEvents, ...causeFeeEvents]
      .sort((a, b) => b.ledger - a.ledger || b.id.localeCompare(a.id)).slice(0, 100);
    return { ok: true as const, events };
  } catch { return { ok: false as const, error: "Recent event feed is unavailable. Contract/proposal state remains authoritative." }; }
}

const MIN_CONTRIBUTION_CENTS = 100n;
const MAX_CONTRIBUTION_CENTS = 100_000_000_00n;

/** "5", "5.5" or "5.50" dollars as integer cents, without floating point. */
function contributionCents(value: unknown): bigint | null {
  if (typeof value !== "string" || !/^\d{1,9}(?:\.\d{1,2})?$/.test(value.trim())) return null;
  const [whole, fraction = ""] = value.trim().split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

/**
 * A personal contribution, signed only by the signed-in owner's own wallet.
 * Guests never fall back to the shared demo signer (plan-v42: personal
 * contributions are bound to the owner's wallet). The USD amount the person
 * typed is converted with a fresh market quote on the server, and the result
 * is checked against their available balance before anything is signed.
 */
export async function disasterV4Contribute(input: { amountUsd: string }) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit contributions." };
  try {
    const amountUsd = typeof input?.amountUsd === "string" ? input.amountUsd.trim() : "";
    const cents = contributionCents(amountUsd);
    if (cents === null || cents < MIN_CONTRIBUTION_CENTS || cents > MAX_CONTRIBUTION_CENTS)
      return { ok: false as const, error: "Enter $1 or more." };
    // Authenticated only: a missing session is refused, never signed as a guest.
    const signer = await getAuthenticatedSigner();
    const { id } = await deployment();
    const quote = await getMarketPrices({ forceRefresh: true });
    if (quote.status !== "fresh")
      return { ok: false as const, error: "A current XLM/USD quote is unavailable. No contribution was submitted." };
    const amount = marketUsdToStroops(amountUsd, quote.assets.xlm.prices.usd);
    if (amount == null || amount <= 0n || amount > MAX_AMOUNT)
      return { ok: false as const, error: "The USD amount could not be converted to XLM. No contribution was submitted." };
    const spending = await readAccountSpending(signer.publicKey);
    if (!spending.ok || !/^\d{1,20}$/.test(spending.balance.availableStroops))
      return { ok: false as const, error: "Your available balance could not be confirmed. No contribution was submitted." };
    if (amount > BigInt(spending.balance.availableStroops))
      return { ok: false as const, error: "That is more than your Salapi balance. No contribution was submitted." };
    const result = await invokeAs(signer.secret, id, "contribute", [sc.addr(signer.publicKey), sc.i128(amount)]);
    return result.ok ? { ok: true as const, hash: result.hash, link: txLink(result.hash), amountStroops: amount.toString(), amountUsd }
      : result.pending ? { ok: false as const, pending: true as const, hash: result.hash, link: txLink(result.hash), error: result.error }
      : { ok: false as const, error: disasterError(result.error) };
  } catch (error) { return { ok: false as const, error: error instanceof Error ? error.message : "Contribution failed" }; }
}

/**
 * Read-only receipt for one confirmed Vault contribution. It decodes the
 * original envelope and returns it only when the signed-in owner's wallet is
 * the contributor, so a receipt link never shows someone else's gift as theirs.
 */
export async function disasterV4ContributionReceipt(hash: string) {
  if (isLocalPreview || typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash))
    return { ok: false as const, code: "not-found" as const };
  const viewer = await currentWalletPublicKey().catch(() => null);
  if (!viewer) return { ok: false as const, code: "unauthenticated" as const };
  try {
    const { id } = await deployment();
    const response = await new rpc.Server(RPC_URL, { timeout: 15000 }).getTransaction(hash);
    if (response.status !== "SUCCESS" || response.txHash !== hash) return { ok: false as const, code: "not-found" as const };
    const outer = TransactionBuilder.fromXDR(response.envelopeXdr.toXDR("base64"), Networks.TESTNET);
    if (outer.hash().toString("hex") !== hash) return { ok: false as const, code: "not-found" as const };
    const tx = outer instanceof FeeBumpTransaction ? outer.innerTransaction : outer;
    if (!(tx instanceof Transaction) || tx.operations.length !== 1) return { ok: false as const, code: "not-found" as const };
    const operation = tx.operations[0];
    if (operation.type !== "invokeHostFunction" || operation.func.switch().name !== "hostFunctionTypeInvokeContract")
      return { ok: false as const, code: "not-found" as const };
    const invocation = operation.func.invokeContract();
    const args = invocation.args();
    if (Address.fromScAddress(invocation.contractAddress()).toString() !== id
      || invocation.functionName().toString() !== "contribute" || args.length !== 2)
      return { ok: false as const, code: "not-found" as const };
    const from = scValToNative(args[0]);
    const amount = scValToNative(args[1]);
    if (typeof from !== "string" || from !== viewer || (operation.source && operation.source !== from)
      || tx.source !== from || typeof amount !== "bigint" || amount <= 0n)
      return { ok: false as const, code: "not-found" as const };
    const time = typeof response.createdAt === "number" ? response.createdAt : Number(response.createdAt);
    return { ok: true as const, hash, link: txLink(hash), amountStroops: amount.toString(),
      ledger: response.ledger, time: Number.isFinite(time) ? time : null };
  } catch { return { ok: false as const, code: "unavailable" as const }; }
}

async function guardianAction(method: "propose" | "propose_release" | "approve" | "execute", args: xdr.ScVal[]) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit signer actions." };
  try {
    const signer = await getAuthenticatedSigner();
    const { id, cfg } = await deployment();
    requireDisasterMembership(signer.publicKey, cfg.signers, signer.demo);
    const result = await invokeAs(signer.secret, id, method, [sc.addr(signer.publicKey), ...args]);
    return result.ok ? { ok: true as const, hash: result.hash, link: txLink(result.hash) }
      : result.pending ? { ok: false as const, pending: true as const, hash: result.hash, link: txLink(result.hash), error: result.error }
      : { ok: false as const, error: disasterError(result.error) };
  } catch (error) { return { ok: false as const, error: error instanceof Error ? error.message : "Signer action failed" }; }
}

export async function disasterV4ProposeAssignment(releaseId: string, first: string, second: string) {
  if (!validReleaseId(releaseId) || !address(first) || !address(second) || first === second)
    return { ok: false as const, error: "Enter a disaster reference and two distinct Stellar wallets." };
  const action = xdr.ScVal.scvVec([sc.sym("AssignPartners"), sc.str(releaseId), sc.addr(first), sc.addr(second)]);
  return guardianAction("propose", [action]);
}
export async function disasterV4ProposeRelease(releaseId: string) {
  if (!validReleaseId(releaseId)) return { ok: false as const, error: "Enter a valid disaster reference." };
  return guardianAction("propose_release", [sc.str(releaseId)]);
}
export async function disasterV4Control(action: "Pause" | "Unpause") {
  if (action !== "Pause" && action !== "Unpause") return { ok: false as const, error: "Invalid vault control action" };
  return guardianAction("propose", [xdr.ScVal.scvVec([nativeToScVal(action, { type: "symbol" })])]);
}
export async function disasterV4Approve(id: string) {
  try { return await guardianAction("approve", [sc.u64(disasterProposalId(id))]); }
  catch { return { ok: false as const, error: "Invalid proposal ID" }; }
}
export async function disasterV4Execute(id: string) {
  try { return await guardianAction("execute", [sc.u64(disasterProposalId(id))]); }
  catch { return { ok: false as const, error: "Invalid proposal ID" }; }
}
export async function disasterV4AcceptPartner(releaseId: string) {
  if (!validReleaseId(releaseId)) return { ok: false as const, error: "Enter a valid disaster reference." };
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit partner acceptance." };
  try {
    const signer = await getAuthenticatedSigner();
    const { id } = await deployment();
    const result = await invokeAs(signer.secret, id, "accept_partner", [sc.addr(signer.publicKey), sc.str(releaseId)]);
    return result.ok ? { ok: true as const, hash: result.hash, link: txLink(result.hash) }
      : result.pending ? { ok: false as const, pending: true as const, hash: result.hash, link: txLink(result.hash), error: result.error }
      : { ok: false as const, error: disasterError(result.error) };
  } catch (error) { return { ok: false as const, error: error instanceof Error ? error.message : "Partner acceptance failed" }; }
}

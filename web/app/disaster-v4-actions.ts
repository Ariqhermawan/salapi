"use server";

import { Address, FeeBumpTransaction, Networks, StrKey, Transaction, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { disasterId, readContract, invokeAs, prepareContractCallAs, prewarmSubmission, submitPreparedContractCallAs, sc, txLink, stroopsToPesos, fmtPeso, RPC_URL } from "@/lib/server/stellar";
import { noteActionFailure } from "@/lib/server/actionErrors";
import { currentWalletPublicKey, getAuthenticatedSigner, type Signer } from "@/lib/server/userWallet";
import { disasterError, disasterProposalId, requireDisasterMembership } from "@/lib/disaster";
import { readDisasterV4Events } from "@/lib/server/disasterV4Events";
import { withVaultContributorIdentities } from "@/lib/server/vaultContributors";
import { marketUsdToStroops, pesosToStroopsExact } from "@/lib/money";
import { getMarketPrices } from "@/lib/server/marketPrices";
import { readAccountBalances, readAccountSpending } from "@/lib/server/accountSpending";
import { insufficientBalanceResult, spendShortfall, stellarBalanceFailure, stellarFailure, submitFailure, unknownFeeShortfall } from "@/lib/spend-check";
import { isLocalPreview } from "@/lib/local-preview";
import { refreshLandingStatsAfter } from "@/lib/server/landingStats";
import { publicCauseV2FeaturedDisaster } from "@/lib/server/causeCampaignV2";
import { disasterV4Deployment, disasterV4DeploymentRead, validDisasterV4Status } from "@/lib/server/disasterV4Pool";
import { pinnedVaultDeployments, vaultDeploymentForAction, type VaultDeployment } from "@/lib/server/vaultDeployments";
import { requireVaultShown, vaultShown } from "@/lib/server/vaultShown";
import { viewerVaultKey } from "@/lib/server/vaultViewer";
import { usdcLineState, vaultOwnLineRefusal, vaultPartnerLineRefusal } from "@/lib/server/vaultUsdcLines";
import { ANY_PINNED_VAULT, VAULT_HIDDEN } from "@/lib/vault-key";
import { MAX_CONTRIBUTION_CENTS, MAX_USDC_CONTRIBUTION_UNITS, MIN_CONTRIBUTION_CENTS, VAULT_CHANGED, VAULT_CLOSED, vaultUsdcFailure, vaultUsdcLineRefusal,
  vaultUsdcPayoutFailure, type VaultUsdcLineRefusal } from "@/lib/vault-usdc";
import { usdCentsToUsdcUnits } from "@/lib/usdc-money";
import { usdcBalanceUnavailableResult, usdcShortfallResult, usdcSpendCheck } from "@/lib/usdc-spend-check";

type Assignment = { first: string; second: string; first_accepted: boolean; second_accepted: boolean };
type Proposal = { id: bigint; proposer: string; action: unknown; approvals: string[]; ready_ledger: number | null; executed: boolean; epoch: bigint };
const MAX_AMOUNT = pesosToStroopsExact("1000000000")!;

function validReleaseId(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/.test(value);
}
function address(value: unknown): value is string {
  return typeof value === "string" && StrKey.isValidEd25519PublicKey(value);
}
/**
 * [C3] Every vault action names its vault by key (`legacy-v4` | `usdc-v4`, lib/vault-key.ts). The key is resolved by
 * lib/server/vaultDeployments.ts, a missing or unknown key is refused, and the contract is checked against that vault's
 * Testnet controls (shared with the public pool read, lib/server/disasterV4Pool.ts). A client never sends a contract id.
 * While the Vault is off every action but the receipt below is refused here, guardians' and partners' too.
 */
async function deployment(vaultKey: unknown) {
  await requireVaultShown();
  return disasterV4Deployment(vaultDeploymentForAction(vaultKey));
}
/** The same check for the public reads below (pool, feed, partner assignment): one verified read a minute, never for a write. */
async function readDeployment(vaultKey: unknown) {
  await requireVaultShown();
  return disasterV4DeploymentRead(vaultDeploymentForAction(vaultKey));
}
const validStatus = validDisasterV4Status;

export async function disasterV4State(vaultKey: unknown) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview does not read the live disaster pool." };
  try {
    const { id, cfg, vault } = await readDeployment(vaultKey);
    // The viewer is a read-only lookup: it never provisions a wallet. The UI
    // uses it only to decide whether guardian controls are shown; every
    // guardian write re-checks membership on the server.
    const [raw, viewer] = await Promise.all([readContract(id, "status"), currentWalletPublicKey().catch(() => null)]);
    if (!validStatus(raw)) throw new Error("Disaster Vault state is unavailable");
    // The cosmetic peso figure belongs to the XLM vault only; a USDC pool is dollars, exactly (PR-10).
    const pesos = vault.asset === "XLM" ? stroopsToPesos(raw.balance) : null;
    return { ok: true as const, vaultKey: vault.key, asset: vault.asset, contractId: id, legacyContractId: disasterId(), config: cfg, viewer,
      ...(pesos === null ? {} : { pesos, pesoLabel: fmtPeso(pesos) }), active: !raw.paused,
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

export async function disasterV4Proposals(before: string, vaultKey: unknown) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview does not read live disaster proposals." };
  try {
    const cursor = disasterProposalId(before, true);
    const { id, cfg } = await readDeployment(vaultKey);
    const [raw, viewer] = await Promise.all([readContract(id, "proposals", [sc.u64(cursor), sc.u32(20)]), currentWalletPublicKey()]);
    if (!Array.isArray(raw) || raw.length > 20) throw new Error("Disaster Vault proposal data is unavailable");
    return { ok: true as const, proposals: raw.map((p) => projectProposal(p, cfg.signers)), viewer };
  } catch (error) { return { ok: false as const, error: error instanceof Error ? error.message : "Proposals unavailable" }; }
}

export async function disasterV4PartnerAssignment(releaseId: string, vaultKey: unknown) {
  if (!validReleaseId(releaseId)) return { ok: false as const, error: "Enter a valid disaster reference." };
  if (isLocalPreview) return { ok: false as const, error: "Local preview does not read live partner assignments." };
  try {
    const { id, vault } = await readDeployment(vaultKey);
    const [raw, viewer, released] = await Promise.all([readContract(id, "partner_assignment", [sc.str(releaseId)]),
      currentWalletPublicKey(), readContract(id, "was_released", [sc.str(releaseId)])]);
    if (typeof released !== "boolean") throw new Error("Disaster Vault assignment is unavailable");
    if (raw == null) return { ok: true as const, assignment: null, viewer, released };
    const assignment = raw as Assignment;
    if (!assignment || !address(assignment.first) || !address(assignment.second) || assignment.first === assignment.second
      || typeof assignment.first_accepted !== "boolean" || typeof assignment.second_accepted !== "boolean")
      throw new Error("Disaster Vault assignment is unavailable");
    // [C19] On the USDC vault an assigned partner sees whether its own wallet can receive the payout (Enable USDC).
    const viewerLine = vault.asset === "USDC" && viewer && (assignment.first === viewer || assignment.second === viewer)
      ? await usdcLineState(viewer).catch(() => "unavailable" as const) : null;
    return { ok: true as const, assignment, viewer, released, ...(viewerLine ? { viewerLine } : {}) };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Partner assignments unavailable";
    if (/Error\(Contract,\s*#19\)/.test(message))
      return { ok: true as const, assignment: null, viewer: await currentWalletPublicKey(), released: false };
    return { ok: false as const, error: message };
  }
}

/** The vault's recent events. Also served as a GET (app/api/public/disaster-vault/events), which the vault page uses. */
export async function disasterV4Events(vaultKey: unknown) {
  if (!await vaultShown()) return { ok: false as const, error: VAULT_CLOSED };
  return readDisasterV4Events(vaultKey);
}


/** "5", "5.5" or "5.50" dollars as integer cents, without floating point. */
function contributionCents(value: unknown): bigint | null {
  if (typeof value !== "string" || !/^\d{1,9}(?:\.\d{1,2})?$/.test(value.trim())) return null;
  const [whole, fraction = ""] = value.trim().split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

/**
 * A USDC contribution (DESIGN.md PR-10, §1.4, §1.5): the dollars typed are exact units (`cents × 100,000`), with no
 * market quote. The amount draws on the wallet's USDC line and the network fee on its XLM, each checked on its own
 * (usdcSpendCheck), first without the fee, then with the exact fee of the transaction that is signed. A simulation or
 * submission failure never goes through the guardian copy (`disasterError`) [R5]: both lines are read again
 * (vaultUsdcFailure). No peso figure is returned.
 */
async function contributeUsdc(signer: Signer, id: string, cents: bigint, amountUsd: string) {
  const amount = usdCentsToUsdcUnits(cents);
  if (amount <= 0n || amount > MAX_USDC_CONTRIBUTION_UNITS) return { ok: false as const, error: "Enter $1 or more." };
  // The network and sponsor reads the submit needs run while the balances are read and the call is prepared.
  prewarmSubmission();
  const balances = await readAccountBalances(signer.publicKey);
  if (!balances.ok || !balances.usdc || !/^\d{1,20}$/.test(balances.balance.availableStroops)) {
    noteActionFailure("vault_gift.prepare", `Wallet balance read failed: ${balances.ok ? "no USDC line" : balances.code}`);
    return usdcBalanceUnavailableResult();
  }
  const beforeFee = usdcSpendCheck({ amountUnits: amount, usdc: balances.usdc, xlm: balances.balance, feeStroops: 0n });
  if (!beforeFee.ok) return usdcShortfallResult(beforeFee);
  const args = [sc.addr(signer.publicKey), sc.i128(amount)];
  const reread = async () => {
    const fresh = await readAccountBalances(signer.publicKey).catch(() => null);
    return fresh?.ok ? { usdc: fresh.usdc ?? null, xlm: fresh.balance } : { usdc: null, xlm: null };
  };
  let prepared: Awaited<ReturnType<typeof prepareContractCallAs>>;
  try { prepared = await prepareContractCallAs(signer.publicKey, id, "contribute", args); }
  catch (error) {
    noteActionFailure("vault_gift.prepare", error);
    return vaultUsdcFailure(error instanceof Error ? error.message : "", { amountUnits: amount, feeStroops: 0n, ...await reread() });
  }
  // While Salapi pays network fees (FEE-SPONSORSHIP.md) the contributor's XLM pays none: only the USDC amount is checked.
  const feeStroops = balances.networkFeeSponsored ? 0n : BigInt(prepared.feeStroops);
  const withFee = usdcSpendCheck({ amountUnits: amount, usdc: balances.usdc, xlm: balances.balance, feeStroops });
  if (!withFee.ok) return usdcShortfallResult(withFee);
  // The contributor's public @username and photo, as the feed names them, read while the transaction confirms, so the
  // Activity tab can list the contribution at once (lib/vault-confirmed-contributions.ts). Best effort, never holds it.
  const contributor = withVaultContributorIdentities([{ kind: "contribution", counterparty: signer.publicKey }])
    .then(([row]) => row?.contributor ?? null, () => null);
  const sent = await submitPreparedContractCallAs(signer.secret, prepared.transactionXdr,
    { source: signer.publicKey, contractId: id, method: "contribute", args, feeStroops: prepared.feeStroops });
  if (sent.ok) {
    refreshLandingStatsAfter({ add: { kind: "vault", contractId: id, units: amount } });
    return { ok: true as const, asset: "USDC" as const, hash: sent.hash, link: txLink(sent.hash), amountUnits: amount.toString(), amountUsd,
      wallet: signer.publicKey, contributor: await contributor };
  }
  if (sent.pending) return { ok: false as const, pending: true as const, hash: sent.hash, link: txLink(sent.hash), error: sent.error };
  noteActionFailure("vault_gift.confirm", sent.error);
  return vaultUsdcFailure(sent.error, { amountUnits: amount, feeStroops, ...await reread() });
}

/**
 * A personal contribution, signed only by the signed-in owner's own wallet.
 * Guests never fall back to the shared demo signer (plan-v42: personal
 * contributions are bound to the owner's wallet). The USD amount the person
 * typed is converted with a fresh market quote on the server, and the result
 * is checked against their available balance before anything is signed.
 * [C9] The page names its vault: one that is no longer this viewer's current vault is refused before anything is read,
 * never converted. The USDC vault takes exact USDC (contributeUsdc); the XLM vault is exactly as before.
 */
export async function disasterV4Contribute(input: { amountUsd: string; vaultKey: unknown }) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit contributions." };
  // Hidden (lib/vault-key.ts): refused before anything is read or signed. A gift already sent keeps its receipt below.
  if (VAULT_HIDDEN) return { ok: false as const, error: VAULT_CLOSED };
  try {
    const amountUsd = typeof input?.amountUsd === "string" ? input.amountUsd.trim() : "";
    const cents = contributionCents(amountUsd);
    if (cents === null || cents < MIN_CONTRIBUTION_CENTS || cents > MAX_CONTRIBUTION_CENTS)
      return { ok: false as const, error: "Enter $1 or more." };
    // Authenticated only: a missing session is refused, never signed as a guest.
    const signer = await getAuthenticatedSigner();
    const named = vaultDeploymentForAction(input?.vaultKey);
    if (named.key !== await viewerVaultKey()) return { ok: false as const, error: VAULT_CHANGED };
    const { id, vault } = await disasterV4Deployment(named);
    if (vault.asset === "USDC") return await contributeUsdc(signer, id, cents, amountUsd);
    const quote = await getMarketPrices({ forceRefresh: true });
    if (quote.status !== "fresh")
      return { ok: false as const, error: "A current XLM/USD quote is unavailable. No contribution was submitted." };
    const amount = marketUsdToStroops(amountUsd, quote.assets.xlm.prices.usd);
    if (amount == null || amount <= 0n || amount > MAX_AMOUNT)
      return { ok: false as const, error: "The USD amount could not be converted to XLM. No contribution was submitted." };
    const spending = await readAccountSpending(signer.publicKey);
    if (!spending.ok || !/^\d{1,20}$/.test(spending.balance.availableStroops))
      return { ok: false as const, error: "Your available balance could not be confirmed. No contribution was submitted." };
    // Spendable is the native balance less Stellar's minimum reserve and liabilities. The amount is checked first,
    // then the amount with the network fee the contributor pays, on the exact transaction that will be signed.
    const beforeFee = spendShortfall(amount, spending.balance);
    if (beforeFee) return insufficientBalanceResult(beforeFee);
    const args = [sc.addr(signer.publicKey), sc.i128(amount)];
    let prepared: Awaited<ReturnType<typeof prepareContractCallAs>>;
    try { prepared = await prepareContractCallAs(signer.publicKey, id, "contribute", args); }
    catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (stellarBalanceFailure(message))
        return insufficientBalanceResult(unknownFeeShortfall(spending.balance));
      noteActionFailure("vault_gift.prepare", error);
      return { ok: false as const, error: /Error\(Contract,/.test(message) ? disasterError(message) : stellarFailure(message).error };
    }
    const withFee = spendShortfall(amount, spending.balance, BigInt(prepared.feeStroops));
    if (withFee) return insufficientBalanceResult(withFee);
    const result = await submitPreparedContractCallAs(signer.secret, prepared.transactionXdr,
      { source: signer.publicKey, contractId: id, method: "contribute", args, feeStroops: prepared.feeStroops });
    if (result.ok) return { ok: true as const, hash: result.hash, link: txLink(result.hash), amountStroops: amount.toString(), amountUsd };
    if (result.pending) return { ok: false as const, pending: true as const, hash: result.hash, link: txLink(result.hash), error: result.error };
    noteActionFailure("vault_gift.confirm", result.error);
    // A rejected or failed submission never shows network codes. The wallet is read again: a Soroban balance failure
    // arrives as a trapped call, so "the amount and fee no longer fit" is decided from what is spendable now.
    const fresh = await readAccountSpending(signer.publicKey).catch(() => null);
    const failure = submitFailure(result.error, { amountStroops: amount, feeStroops: BigInt(prepared.feeStroops), balance: fresh?.ok ? fresh.balance : null });
    if ("code" in failure) return failure;
    return { ok: false as const, error: /Error\(Contract,/.test(result.error) ? disasterError(result.error) : failure.error };
  } catch (error) {
    noteActionFailure("vault_gift", error);
    return { ok: false as const, error: stellarFailure(error instanceof Error ? error.message : "Contribution failed").error };
  }
}

/**
 * Read-only receipt for one confirmed Vault contribution. It decodes the
 * original envelope and returns it only when the signed-in owner's wallet is
 * the contributor, so a receipt link never shows someone else's gift as theirs.
 * [C3] `vaultKey` names one vault, or ANY_PINNED_VAULT: the envelope's own contract is matched against every pinned
 * vault, so an XLM receipt link keeps working after the flip, and the answer carries that vault's key and asset.
 */
export async function disasterV4ContributionReceipt(hash: string, vaultKey: unknown) {
  if (isLocalPreview || typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash))
    return { ok: false as const, code: "not-found" as const };
  const viewer = await currentWalletPublicKey().catch(() => null);
  if (!viewer) return { ok: false as const, code: "unauthenticated" as const };
  try {
    const candidates: VaultDeployment[] = vaultKey === ANY_PINNED_VAULT ? pinnedVaultDeployments() : [vaultDeploymentForAction(vaultKey)];
    const response = await new rpc.Server(RPC_URL, { timeout: 15000 }).getTransaction(hash);
    if (response.status !== "SUCCESS" || response.txHash !== hash) return { ok: false as const, code: "not-found" as const };
    const outer = TransactionBuilder.fromXDR(response.envelopeXdr.toXdr("base64"), Networks.TESTNET);
    if (Buffer.from(outer.hash()).toString("hex") !== hash) return { ok: false as const, code: "not-found" as const };
    const tx = outer instanceof FeeBumpTransaction ? outer.innerTransaction : outer;
    if (!(tx instanceof Transaction) || tx.operations.length !== 1) return { ok: false as const, code: "not-found" as const };
    const operation = tx.operations[0];
    if (operation.type !== "invokeHostFunction" || operation.func.type !== "hostFunctionTypeInvokeContract")
      return { ok: false as const, code: "not-found" as const };
    const invocation = operation.func.invokeContract;
    const args = invocation.args;
    const contractId = Address.fromScAddress(invocation.contractAddress).toString();
    const match = candidates.find(entry => entry.contractId === contractId);
    if (!match || invocation.functionName.toString() !== "contribute" || args.length !== 2)
      return { ok: false as const, code: "not-found" as const };
    // The matched vault is checked against its Testnet controls, as the single-vault read always did.
    const { vault } = await disasterV4Deployment(match);
    const from = scValToNative(args[0]);
    const amount = scValToNative(args[1]);
    if (typeof from !== "string" || from !== viewer || (operation.source && operation.source !== from)
      || tx.source !== from || typeof amount !== "bigint" || amount <= 0n)
      return { ok: false as const, code: "not-found" as const };
    const time = typeof response.createdAt === "number" ? response.createdAt : Number(response.createdAt);
    return { ok: true as const, hash, link: txLink(hash), vaultKey: vault.key, asset: vault.asset, amountStroops: amount.toString(),
      ledger: response.ledger, time: Number.isFinite(time) ? time : null };
  } catch { return { ok: false as const, code: "unavailable" as const }; }
}

type PartnerPrecheck = (id: string, vault: VaultDeployment) => Promise<VaultUsdcLineRefusal | null>;
/** A USDC vault action's own answer for a failed submission, instead of the vault copy (null: the vault copy applies). */
type UsdcFailure = (error: string, vault: VaultDeployment) => Promise<{ ok: false; error: string } | VaultUsdcLineRefusal | null>;

async function guardianAction(method: "propose" | "propose_release" | "approve" | "execute", args: xdr.ScVal[], vaultKey: unknown,
  precheck?: PartnerPrecheck, usdcFailure?: UsdcFailure) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit signer actions." };
  try {
    const signer = await getAuthenticatedSigner();
    // Membership is checked against the named vault's own signers.
    const { id, cfg, vault } = await deployment(vaultKey);
    requireDisasterMembership(signer.publicKey, cfg.signers, signer.demo);
    // [C19] On the USDC vault, both partner wallets must be able to receive USDC before a guardian signs (typed copy,
    // nothing traps). The XLM vault pays native XLM and is never checked.
    if (precheck && vault.asset === "USDC") {
      const refused = await precheck(id, vault);
      if (refused) return refused;
    }
    const result = await invokeAs(signer.secret, id, method, [sc.addr(signer.publicKey), ...args]);
    if (result.ok) return { ok: true as const, hash: result.hash, link: txLink(result.hash) };
    if (result.pending) return { ok: false as const, pending: true as const, hash: result.hash, link: txLink(result.hash), error: result.error };
    // [R5] A USDC payout's nested SAC errors share the vault's numbers: its own answer, never the vault copy.
    const own = usdcFailure && vault.asset === "USDC" ? await usdcFailure(result.error, vault) : null;
    return own ?? { ok: false as const, error: disasterError(result.error) };
  } catch (error) { return { ok: false as const, error: error instanceof Error ? error.message : "Signer action failed" }; }
}

export async function disasterV4ProposeAssignment(releaseId: string, first: string, second: string, vaultKey: unknown) {
  if (!validReleaseId(releaseId) || !address(first) || !address(second) || first === second)
    return { ok: false as const, error: "Enter a disaster reference and two distinct Stellar wallets." };
  const action = xdr.ScVal.scvVec([sc.sym("AssignPartners"), sc.str(releaseId), sc.addr(first), sc.addr(second)]);
  return guardianAction("propose", [action], vaultKey, (_id, vault) => vaultPartnerLineRefusal(vault, [first, second]));
}
export async function disasterV4ProposeRelease(releaseId: string, vaultKey: unknown) {
  if (!validReleaseId(releaseId)) return { ok: false as const, error: "Enter a valid disaster reference." };
  return guardianAction("propose_release", [sc.str(releaseId)], vaultKey, async (id, vault) => {
    let raw: unknown;
    try { raw = await readContract(id, "partner_assignment", [sc.str(releaseId)]); }
    catch (error) {
      // No assignment (#19): the contract answers that itself. Anything else could not be checked.
      if (error instanceof Error && /Error\(Contract,\s*#19\)/.test(error.message)) return null;
      return vaultUsdcLineRefusal("partner", "unavailable", null);
    }
    const assignment = raw as Partial<Assignment> | null;
    if (!assignment || !address(assignment.first) || !address(assignment.second)) return vaultUsdcLineRefusal("partner", "unavailable", null);
    return vaultPartnerLineRefusal(vault, [assignment.first, assignment.second]);
  });
}
export async function disasterV4Control(action: "Pause" | "Unpause", vaultKey: unknown) {
  if (action !== "Pause" && action !== "Unpause") return { ok: false as const, error: "Invalid vault control action" };
  return guardianAction("propose", [xdr.ScVal.scvVec([nativeToScVal(action, { type: "symbol" })])], vaultKey);
}
export async function disasterV4Approve(id: string, vaultKey: unknown) {
  try { return await guardianAction("approve", [sc.u64(disasterProposalId(id))], vaultKey); }
  catch { return { ok: false as const, error: "Invalid proposal ID" }; }
}
/**
 * [C19] A pair payout on the USDC vault pays both partners: each must hold an authorized USDC line with room for its
 * share when it executes. [R5] If Stellar still refuses it, both lines are read again and the answer is typed (frozen,
 * no trustline, limit full) or the generic payout line, never the vault copy that the nested SAC numbers collide with.
 * A control proposal (Pause/Unpause) moves no token, so its vault errors keep their vault copy.
 */
export async function disasterV4Execute(id: string, vaultKey: unknown) {
  let proposalId: bigint;
  try { proposalId = disasterProposalId(id); }
  catch { return { ok: false as const, error: "Invalid proposal ID" }; }
  let release: { wallets: [string, string]; amounts: [bigint, bigint] } | null = null;
  const precheck: PartnerPrecheck = async (contractId, vault) => {
    let raw: unknown;
    try { raw = await readContract(contractId, "proposal", [sc.u64(proposalId)]); }
    catch { return vaultUsdcLineRefusal("partner", "unavailable", null); }
    const action = (raw as Partial<Proposal> | null)?.action;
    if (!Array.isArray(action)) return vaultUsdcLineRefusal("partner", "unavailable", null);
    if (action[0] !== "Release") return null;
    if (action.length !== 6 || !address(action[2]) || !address(action[4]) || typeof action[3] !== "bigint" || typeof action[5] !== "bigint")
      return vaultUsdcLineRefusal("partner", "unavailable", null);
    release = { wallets: [action[2], action[4]], amounts: [action[3], action[5]] };
    return vaultPartnerLineRefusal(vault, release.wallets, release.amounts);
  };
  const usdcFailure: UsdcFailure = async (error, vault) => {
    const paid = release as { wallets: [string, string]; amounts: [bigint, bigint] } | null;
    if (!paid) return null;
    return await vaultPartnerLineRefusal(vault, paid.wallets, paid.amounts) ?? vaultUsdcPayoutFailure(error, disasterError);
  };
  try { return await guardianAction("execute", [sc.u64(proposalId)], vaultKey, precheck, usdcFailure); }
  catch { return { ok: false as const, error: "Invalid proposal ID" }; }
}
export async function disasterV4AcceptPartner(releaseId: string, vaultKey: unknown) {
  if (!validReleaseId(releaseId)) return { ok: false as const, error: "Enter a valid disaster reference." };
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit partner acceptance." };
  try {
    const signer = await getAuthenticatedSigner();
    const { id, vault } = await deployment(vaultKey);
    // [C19] On the USDC vault a partner accepts only with a wallet that can receive the payout (Enable USDC first).
    const refused = await vaultOwnLineRefusal(vault, signer.publicKey);
    if (refused) return refused;
    const result = await invokeAs(signer.secret, id, "accept_partner", [sc.addr(signer.publicKey), sc.str(releaseId)]);
    return result.ok ? { ok: true as const, hash: result.hash, link: txLink(result.hash) }
      : result.pending ? { ok: false as const, pending: true as const, hash: result.hash, link: txLink(result.hash), error: result.error }
      : { ok: false as const, error: disasterError(result.error) };
  } catch (error) { return { ok: false as const, error: error instanceof Error ? error.message : "Partner acceptance failed" }; }
}

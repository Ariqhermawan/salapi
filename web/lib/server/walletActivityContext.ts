import "server-only";
import { Account, Address, BASE_FEE, Contract, FeeBumpTransaction, nativeToScVal, Networks, rpc, scValToNative, StrKey, TransactionBuilder, type xdr } from "@stellar/stellar-sdk";
import { arisanRoomsId, CONTRACTS, disasterId, donationCampaignId, recurringCampaignId, paluwaganId, smartSavingsId, RPC_URL } from "./stellar";
import { causeDeployment } from "./causeDeployments";
import { causeV5Phase } from "./causeV5Rollout";
import { vaultDeployment } from "./vaultDeployments";
import { readCircleDiscoveryMappings } from "./circlesTestnet";
import { CATALOG_SNAPSHOT_SECONDS, publicCatalogSnapshot } from "./publicCatalogSnapshot";
import { readDonationCoverPublications, verifiedDonationCover, type DonationCoverPublication } from "./activityDonationCovers";
import { isInternalD4Title } from "../campaign-discovery";
import { validatedCircleTestnetCampaign } from "../circles/testnet";
import { SEED_CIRCLES } from "../circles/seed";
import { tipSplit } from "../cause-v5-money";
import type { WalletActivityContext, WalletActivityItem } from "../wallet-activity";
import type { Campaign } from "../campaign";
import type { VaultKey } from "../vault-key";

type Deployments = { campaign: string | null; recurringCampaign: string | null; arisan: string | null; disaster: string | null; disasterV4: string | null; paluwagan: string | null; savings: string | null; causeV1?: string | null; causeV2?: string | null;
  /** The USDC deployments, the contracts here whose movements are Circle USDC, not XLM: the Disaster Vault `usdc-v4`
   *  and the USDC Cause deployments (route prefixes `v3` and `v4`). */
  disasterV4Usdc?: string | null; causeV3?: string | null; causeV4?: string | null;
  /** Cause v5 (withdraw anytime, USDC), or null while SALAPI_CAUSE_V5 is `off`. */
  causeV5?: string | null };
type ContractActivityContextType = Exclude<WalletActivityContext["type"], "wallet-withdrawal">;
// The Vault v4 and cause ids come from the registries (lib/server/vaultDeployments.ts, causeDeployments.ts). PR-10 adds
// the USDC vault (`usdc-v4`) with its asset check: a USDC movement is read only against a USDC deployment (that vault and
// the `v3` cause deployment), and an XLM one never is.
const deployments = (): Deployments => ({ campaign: donationCampaignId(), recurringCampaign: recurringCampaignId(), arisan: arisanRoomsId(), disaster: disasterId(),
  disasterV4: vaultDeployment("legacy-v4")?.contractId ?? null, disasterV4Usdc: vaultDeployment("usdc-v4")?.contractId ?? null,
  paluwagan: paluwaganId(), savings: smartSavingsId(),
  causeV1: causeDeployment("v1")?.contractId ?? null, causeV2: causeDeployment("v2")?.contractId ?? null,
  causeV3: causeDeployment("v3")?.contractId ?? null, causeV4: causeDeployment("v4")?.contractId ?? null,
  causeV5: causeV5Phase() === "off" ? null : causeDeployment("v5")?.contractId ?? null });
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const title = (value: unknown): string | null => typeof value === "string" && value.trim().length > 0 && value.length <= 200 && !/[\u0000-\u001f\u007f]/.test(value) ? value.trim() : null;

/** Do not classify by an address alone: refunds and payouts share contracts.
 * Joined Horizon evidence is already read from the fixed Testnet provider. A
 * missing/mismatched envelope leaves the original confirmed movement intact. */
export function activityContextFromRecord(item: WalletActivityItem, record: unknown, viewer: string, configured: Deployments = deployments()): WalletActivityContext | undefined {
  try {
    if (item.kind !== "soroban-transfer" || (item.asset.code !== "XLM" && item.asset.code !== "USDC") || !object(record) || record.transaction_successful !== true
      || record.transaction_hash !== item.hash || !object(record.transaction)) return;
    const joined = record.transaction;
    if (joined.successful !== true || joined.hash !== item.hash || typeof joined.envelope_xdr !== "string" || joined.envelope_xdr.length > 200_000) return;
    const outer = TransactionBuilder.fromXDR(joined.envelope_xdr, Networks.TESTNET);
    const tx = outer instanceof FeeBumpTransaction ? outer.innerTransaction : outer;
    if (Buffer.from(outer.hash()).toString("hex") !== item.hash && Buffer.from(tx.hash()).toString("hex") !== item.hash) return;
    if (tx.operations.length !== 1) return;
    const operation = tx.operations[0];
    if (operation.type !== "invokeHostFunction" || operation.func.type !== "hostFunctionTypeInvokeContract") return;
    const invocation = operation.func.invokeContract, contractId = Address.fromScAddress(invocation.contractAddress).toString();
    if (item.counterparty !== contractId || !StrKey.isValidContract(contractId)) return;
    // The asset each contract moves: USDC only for the USDC vault and the USDC cause deployment, XLM for every other here.
    const usdcVault = !!configured.disasterV4Usdc && contractId === configured.disasterV4Usdc;
    const usdcCause = !!configured.causeV3 && contractId === configured.causeV3 || !!configured.causeV4 && contractId === configured.causeV4;
    const causeV5 = !!configured.causeV5 && contractId === configured.causeV5;
    if ((item.asset.code === "USDC") !== (usdcVault || usdcCause || causeV5)) return;
    const method = invocation.functionName.toString(), args = invocation.args;
    const source = operation.source ?? tx.source;
    if (record.source_account !== source) return;
    const addr = (index: number) => args[index]?.type === "scvAddress" ? Address.fromScVal(args[index]).toString() : null;
    const id = (index: number, kind: "scvU32" | "scvU64") => {
      if (args[index]?.type !== kind) return null;
      const value = String(scValToNative(args[index]));
      return /^[1-9]\d{0,19}$/.test(value) ? value : null;
    };
    const amount = (index: number) => args[index]?.type === "scvI128" && String(scValToNative(args[index])) === item.amountStroops;
    const sent = item.direction === "sent" && source === viewer;
    const received = item.direction === "received";
    const context = (type: ContractActivityContextType, referenceId: string | null = null, name: string | null = null): WalletActivityContext => ({ type, contractId, referenceId, title: name });
    if (contractId === configured.recurringCampaign) {
      const campaign = id(0, "scvU64");
      if (!campaign) return;
      if (method === "donate" && sent && args.length === 3 && addr(1) === viewer && amount(2)) return context("campaign-donation", `r${campaign}`);
      if (method === "refund" && received && args.length === 2 && addr(1) === viewer) return context("campaign-refund", `r${campaign}`);
      if (method === "release" && received && args.length === 1) return context("campaign-payout", `r${campaign}`);
    }
    if (contractId === configured.campaign) {
      const campaign = id(0, "scvU64");
      if (!campaign) return;
      if (method === "donate" && sent && args.length === 3 && addr(1) === viewer && amount(2)) return context("campaign-donation", campaign);
      if (method === "refund" && received && args.length === 2 && addr(1) === viewer) return context("campaign-refund", campaign);
      if (method === "release" && received && args.length === 1) return context("campaign-payout", campaign);
    }
    if (contractId === configured.arisan) {
      const room = id(0, "scvU32");
      if (room && method === "finalize_draw" && received && args.length === 2 && addr(1) === source) return context("arisan-win", room);
      if (room && method === "deposit_room" && sent && args.length === 3 && addr(1) === viewer && amount(2)) return context("arisan-funding", room);
      if (room && method === "join_room" && sent && args.length === 3 && addr(2) === viewer) return context("arisan-funding", room);
      if (sent && method === "create_room" && addr(0) === viewer && args.length === 8
        && args[2].type === "scvString") return context("arisan-funding", null, title(scValToNative(args[2])));
      if (room && received && ["leave_room", "cancel_room", "emergency_dissolve"].includes(method) && args.length === 2 && addr(1) === source) return context("arisan-refund", room);
    }
    if (contractId === configured.disaster || contractId === configured.disasterV4 || usdcVault) {
      if (method === "contribute" && sent && args.length === 2 && addr(0) === viewer && amount(1)) return context("disaster-contribution");
      if (method === "execute" && received && args.length === 2 && addr(0) === source && id(1, "scvU64")) return context("disaster-payout", id(1, "scvU64"));
    }
    if (contractId === configured.paluwagan) {
      if (method === "contribute" && sent && args.length === 1 && addr(0) === viewer) return context("paluwagan-funding");
      if (method === "payout" && received && args.length === 0) return context("paluwagan-payout");
    }
    if (contractId === configured.savings) {
      if (method === "deposit" && sent && args.length === 2 && addr(0) === viewer && amount(1)) return context("savings-deposit");
      if (method === "withdraw" && received && args.length === 1 && addr(0) === viewer) return context("savings-withdrawal");
    }
    if (causeV5) {
      const campaign = id(0, "scvU64");
      if (!campaign) return;
      const cause = (type: ContractActivityContextType): WalletActivityContext => ({ type, contractId, referenceId: campaign, title: null, causeVersion: 5 });
      if (method === "donate" && sent && args.length === 4 && addr(1) === viewer) {
        // One payment, up to three transfers: the gift and the tip's held part to the contract, the tip's 1% and 1% apart.
        const { gift, tip } = giftArgs(args);
        return gift + tipSplit(tip).organizer === BigInt(item.amountStroops) ? cause("campaign-donation") : undefined;
      }
      if (method === "refund" && received && args.length === 2 && addr(1) === viewer) return cause("campaign-refund");
      if (method === "claim_income" && received && args.length === 1) return cause("campaign-payout");
    }
    // Cause v1, v2 and the USDC v3 deployment share D4's donate/refund call shape but are separate immutable deployments
    // with their own routes. Without this a donation reads as "Sent" to a contract wallet (a USDC v3 gift did until 7 Dec).
    const causeVersion = configured.causeV4 && contractId === configured.causeV4 ? 4 : usdcCause ? 3 : configured.causeV2 && contractId === configured.causeV2 ? 2
      : configured.causeV1 && contractId === configured.causeV1 ? 1 : null;
    if (causeVersion) {
      const campaign = id(0, "scvU64");
      if (!campaign) return;
      const cause = (type: ContractActivityContextType): WalletActivityContext => ({ type, contractId, referenceId: campaign, title: null, causeVersion });
      if (method === "donate" && sent && args.length === 3 && addr(1) === viewer && amount(2)) return cause("campaign-donation");
      if (method === "refund" && received && args.length === 2 && addr(1) === viewer) return cause("campaign-refund");
      // K14 (v4): the organizer fee reaches its creator in its own claim_fee call, a payout like the release.
      if ((method === "release" || method === "release_testnet" || method === "claim_fee") && received) return cause("campaign-payout");
    }
  } catch { /* Purpose is optional; never hide a verified asset movement. */ }
}

function giftArgs(args: xdr.ScVal[]): { gift: bigint; tip: bigint } {
  const [gift, tip] = [args[2], args[3]].map(value => value?.type === "scvI128" ? BigInt(String(scValToNative(value))) : -1n);
  if (gift <= 0n || tip < 0n) throw Error("Not a Cause v5 gift");
  return { gift, tip };
}

/**
 * A Cause v5 gift with a tip is one row: the whole payment, once the tip's two 1% transfers to Salapi of
 * that same operation are on the page with exactly those amounts. The contract makes no other transfer from the donor.
 */
function foldGiftTips(items: WalletActivityItem[], byId: Map<string, Record<string, unknown>>): WalletActivityItem[] {
  const folded = new Set<string>();
  const operationOf = (item: WalletActivityItem) => item.id.split(":")[0];
  const rows = items.map(item => {
    const { context } = item;
    if (context?.type !== "campaign-donation" || context.causeVersion !== 5) return item;
    try {
      const { envelope_xdr: envelope } = byId.get(operationOf(item))!.transaction as { envelope_xdr: string };
      const outer = TransactionBuilder.fromXDR(envelope, Networks.TESTNET), tx = outer instanceof FeeBumpTransaction ? outer.innerTransaction : outer;
      const [operation] = tx.operations;
      if (operation.type !== "invokeHostFunction" || operation.func.type !== "hostFunctionTypeInvokeContract") return item;
      const { gift, tip } = giftArgs(operation.func.invokeContract.args), { vault, salapi } = tipSplit(tip);
      const fees = items.filter(other => other.id !== item.id && other.direction === "sent" && operationOf(other) === operationOf(item));
      if (tip === 0n || fees.map(fee => fee.amountStroops).sort().join() !== [vault, salapi].filter(part => part > 0n).map(String).sort().join()) return item;
      for (const fee of fees) folded.add(fee.id);
      return { ...item, amountStroops: (gift + tip).toString(), context: { ...context, tipUnits: tip.toString() } };
    } catch { return item; }
  });
  return folded.size ? rows.filter(item => !folded.has(item.id)) : rows;
}

/**
 * DESIGN.md PR-10 follow-up: once this viewer's current vault is the USDC one, `/vault` shows it, so CB76's (XLM)
 * contribution and payout rows are marked `archivedVault` and open CB76's archive (`/vault/legacy-v4`, see
 * activityContextHref). While CB76 is still current (the rollout off, or a viewer the switch has not picked) the items
 * come back untouched. The USDC vault's rows, and the older single-admin vault's, are never marked.
 */
export function markArchivedVaultRows(items: WalletActivityItem[], currentVault: VaultKey, configured: Deployments = deployments()): WalletActivityItem[] {
  const legacy = configured.disasterV4;
  if (currentVault !== "usdc-v4" || !legacy) return items;
  return items.map(item => item.context && item.context.type !== "wallet-withdrawal" && item.context.type.startsWith("disaster-")
    && item.context.contractId === legacy ? { ...item, context: { ...item.context, archivedVault: "legacy-v4" as const } } : item);
}

export function attachActivityContexts(items: WalletActivityItem[], records: unknown[], viewer: string): WalletActivityItem[] {
  const byId = new Map(records.filter(object).map(record => [String(record.id), record]));
  const configured = deployments();
  const rows = items.map(item => {
    const context = activityContextFromRecord(item, byId.get(item.id.split(":")[0]), viewer, configured);
    return context ? { ...item, context } : item;
  });
  return configured.causeV5 ? foldGiftTips(rows, byId) : rows;
}

// A campaign's or room's public on-chain record, kept per instance for a minute, so pages that share a cause read it
// once. No longer than the shared snapshot below: an organizer can edit a title or a cover, and a copy older than the
// drop that follows (dropCatalogSnapshots) would be kept for every server again. It holds nothing about the viewer (the simulation's
// source account does not change the answer), and a failed read is never kept: the next request asks again.
const CONTEXT_SNAPSHOT_TTL_MS = CATALOG_SNAPSHOT_SECONDS * 1000;
const CONTEXT_SNAPSHOT_MAX = 256;
// Title reads in flight at once for one Activity page. Every campaign or room on the page is read (a page holds at most
// WALLET_ACTIVITY_PAGE_SIZE rows); until 14 Dec 2026 only the newest eight were, so an older gift read "Cause #53".
const CONTEXT_READS_AT_ONCE = 6;
const contextSnapshots = new Map<string, { at: number; value: Promise<unknown> }>();
function cachedContextSnapshot(key: string, read: () => Promise<unknown>): Promise<unknown> {
  const now = Date.now();
  const cached = contextSnapshots.get(key);
  if (cached && now - cached.at < CONTEXT_SNAPSHOT_TTL_MS) return cached.value;
  const entry = { at: now, value: read() };
  entry.value.catch(() => { if (contextSnapshots.get(key) === entry) contextSnapshots.delete(key); });
  contextSnapshots.delete(key);
  if (contextSnapshots.size >= CONTEXT_SNAPSHOT_MAX) contextSnapshots.delete(contextSnapshots.keys().next().value as string);
  contextSnapshots.set(key, entry);
  return entry.value;
}

/** Public titles only. Independent from registry/photos, parallel (CONTEXT_READS_AT_ONCE at a time),
 * with one 2-second deadline. No extra getAccount call, signing or submission.
 * An unavailable title still displays the receipt-derived campaign/room ID.
 * Repeat reads of one campaign or room are answered from cachedContextSnapshot. */
export async function readActivityContextTitles(items: WalletActivityItem[]): Promise<WalletActivityItem[]> {
  return (await resolveActivityContextTitles(items))(items);
}

/** The contract, the campaign's or room's number there, whether it is a campaign, and its Cause version. */
type ContextRef = [contractId: string, referenceId: string, campaign: boolean, causeVersion: 1 | 2 | 3 | 4 | 5 | null];
/** What a row says of its campaign or room, never an amount: a kept copy can be older than a minute. */
type ContextLabel = { title?: string; circleId?: string; organizerFeeBps?: number; category?: string; coverSrc?: string; organizer?: string };
/** Any account can be the source of a read-only simulation: nothing about the viewer is in it. */
const READ_SOURCE = StrKey.encodeEd25519PublicKey(Buffer.alloc(32));

/** The labels of one page's campaigns and rooms (`refs`: ContextRef[] as JSON, newest row first), in the shared public snapshot: one Stellar
 *  read each, six at a time, was about a second of every opening of Activity (30 Dec 2026). After a minute the last labels
 *  answer at once while they are read again. Labels that could not all be read go to this page and are never kept. */
const contextLabels = publicCatalogSnapshot(["activity-labels", "1"], readContextLabels);

/**
 * readActivityContextTitles in two steps: read the titles of these items' contexts, then apply them to any later
 * version of the same rows. Activity reads the titles beside its withdrawal and tip lookups; those only label rows that
 * have no campaign or room context, so the titles read here apply unchanged to their output.
 */
export async function resolveActivityContextTitles(items: WalletActivityItem[]): Promise<(rows: WalletActivityItem[]) => WalletActivityItem[]> {
  const refs = new Map<string, ContextRef>();
  for (const { context } of items) if (context && context.type !== "wallet-withdrawal" && context.referenceId && /^(campaign|arisan)-/.test(context.type))
    refs.set(`${context.contractId}:${context.referenceId}`, [context.contractId, context.referenceId, context.type.startsWith("campaign-"), context.causeVersion ?? null]);
  const labels = new Map(refs.size ? (await contextLabels(JSON.stringify([...refs.values()]))).labels : []);
  return rows => rows.map(item => {
    if (!item.context || item.context.type === "wallet-withdrawal") return item;
    const label = labels.get(`${item.context.contractId}:${item.context.referenceId}`);
    return { ...item, context: { ...item.context, ...label, title: label?.title ?? item.context.title } };
  });
}

async function readContextLabels(refs: string): Promise<{ ok: boolean; labels: [string, ContextLabel][] }> {
  const candidates = new Map((JSON.parse(refs) as ContextRef[]).map(([contractId, referenceId, campaign, causeVersion]) => [`${contractId}:${referenceId}`, { contractId, referenceId, campaign, causeVersion }]));
  /** Whether everything these labels are made of could be read. */
  let whole = true;
  const names = new Map<string, string>(), organizers = new Map<string, string>(), snapshots = new Map<string, unknown>(), deadline = Date.now() + 2_000;
  const terms = new Map<string, { organizerFeeBps?: number; category?: string }>();
  // Discovery metadata is not linkage proof. It is checked against the full
  // immutable contract config below, never inferred from a QA-looking title.
  const configured = deployments();
  const mappingsRead = [...candidates.values()].some(context => context.campaign && context.contractId === configured.campaign)
    ? readCircleDiscoveryMappings().catch(() => null) : null;
  let next = 0;
  const pending = [...candidates.entries()];
  // A Cause donation's, refund's or payout's cover: the published rows of these campaigns, read beside the campaigns themselves (one
  // batched read per deployment, kept like the campaign snapshots) and verified against them below.
  const coverScope = new Map<string, string[]>();
  for (const [, context] of pending) if (context.causeVersion)
    coverScope.set(context.contractId, [...coverScope.get(context.contractId) ?? [], context.referenceId]);
  const coversRead: Promise<Map<string, DonationCoverPublication>> = Promise.all([...coverScope].map(([contractId, ids]) =>
    (cachedContextSnapshot(`covers:${contractId}:${[...new Set(ids)].sort().join(",")}`, () => readDonationCoverPublications(contractId, ids)) as Promise<DonationCoverPublication[]>)
      .then(rows => rows.map(row => [`${contractId}:${row.campaignId}`, row] as const), () => { whole = false; return []; })))
    .then(lists => new Map(lists.flat()));
  await Promise.all(Array.from({ length: Math.min(CONTEXT_READS_AT_ONCE, pending.length) }, async () => {
    while (next < pending.length && Date.now() < deadline) {
      const [key, context] = pending[next++];
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const campaign = context.campaign;
        const recurring = campaign && context.contractId === configured.recurringCampaign;
        const campaignId = recurring
          ? context.referenceId.match(/^r([1-9]\d{0,19})$/)?.[1] ?? null
          : context.referenceId;
        if (campaign && (!campaignId || ![configured.campaign, configured.recurringCampaign, configured.causeV1, configured.causeV2, configured.causeV3, configured.causeV4, configured.causeV5].includes(context.contractId))) continue;
        const argument = campaign ? nativeToScVal(BigInt(campaignId!), { type: "u64" })
          : nativeToScVal(Number(context.referenceId), { type: "u32" });
        const remaining = Math.max(1, deadline - Date.now());
        const snapshot = cachedContextSnapshot(`${campaign ? "campaign" : "room"}:${key}`, async () => {
          const transaction = new TransactionBuilder(new Account(READ_SOURCE, "0"), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
            .addOperation(new Contract(context.contractId).call(campaign ? "campaign" : "get_room", argument)).setTimeout(30).build();
          const response = await new rpc.Server(RPC_URL, { timeout: remaining }).simulateTransaction(transaction);
          if (!rpc.Api.isSimulationSuccess(response) || !response.result) throw Error("Context unavailable");
          return scValToNative(response.result.retval);
        });
        const raw = await Promise.race([snapshot, new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(Error("Context deadline")), remaining);
        })]);
        if (Date.now() >= deadline) { whole = false; continue; }
        snapshots.set(key, raw);
        const matches = object(raw) && (campaign ? String(raw.id) === campaignId : typeof raw.host === "string" && StrKey.isValidEd25519PublicKey(raw.host));
        const name = matches ? title(raw[campaign ? "title" : "name"]) : null;
        // A D4 cause's internal label is never shown: its verified link below names it, else (no link, or links that could
        // not be read) the row says "Cause #36".
        if (name && !(context.contractId === configured.campaign && object(raw) && object(raw.config) && isInternalD4Title({ id: campaignId!, title: name,
          config: { creator: raw.config.creator, funding_deadline: String(raw.config.funding_deadline) } as Campaign["config"] }))) names.set(key, name);
        if (matches && context.causeVersion && object(raw.config) && typeof raw.config.creator === "string" && StrKey.isValidEd25519PublicKey(raw.config.creator)) organizers.set(key, raw.config.creator);
        // Cause v1/v2 lock the organizer fee at launch, so a donation's fee split can be derived
        // exactly from the campaign's own immutable config, never guessed.
        if (matches && context.causeVersion && object(raw.config)) {
          const bps = Number(raw.config.organizer_fee_bps);
          const category = typeof raw.category === "string" && raw.category.length <= 40 ? raw.category : undefined;
          // A v5 gift is not split when it is given, so its row carries no fee to split it by.
          if (context.causeVersion === 5) { if (category) terms.set(key, { category }); }
          else if (Number.isInteger(bps) && bps >= 0 && bps <= 500 && bps % 50 === 0) terms.set(key, { organizerFeeBps: bps, ...(category ? { category } : {}) });
        }
      } catch { whole = false; /* Honest campaign/room ID fallback, never a guessed cause. */ }
      finally { if (timer) clearTimeout(timer); }
    }
  }));
  if (next < pending.length) whole = false;
  const covers = new Map<string, string>();
  if (coverScope.size) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const publications = await Promise.race([coversRead, new Promise<Map<string, DonationCoverPublication>>(resolve => {
      timer = setTimeout(() => { whole = false; resolve(new Map()); }, Math.max(0, deadline - Date.now()));
    })]).finally(() => clearTimeout(timer));
    for (const [key, context] of pending) {
      if (!context.causeVersion || !snapshots.has(key)) continue;
      const cover = verifiedDonationCover(context.causeVersion, context.contractId, snapshots.get(key), publications.get(key));
      if (cover) covers.set(key, cover);
    }
  }
  const linked = new Map<string, { name: string; circleId: string }>();
  const mappings = await mappingsRead;
  if (mappingsRead && !mappings) whole = false;
  for (const mapping of mappings ?? []) {
    const key = `${donationCampaignId()}:${mapping.campaignId}`;
    if (!validatedCircleTestnetCampaign(snapshots.get(key), mapping, CONTRACTS.tokenXlmSac)) continue;
    const circle = SEED_CIRCLES.find(circle => circle.id === mapping.circleId);
    if (circle) linked.set(key, { name: circle.title, circleId: circle.id });
  }
  return { ok: whole, labels: pending.map(([key]) => {
    const circle = linked.get(key), title = circle?.name ?? names.get(key), cover = covers.get(key), organizer = organizers.get(key);
    return [key, { ...(title ? { title } : {}), ...(circle ? { circleId: circle.circleId } : {}), ...terms.get(key), ...(cover ? { coverSrc: cover } : {}), ...(organizer ? { organizer } : {}) }];
  }) };
}

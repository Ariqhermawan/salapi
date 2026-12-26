import { Address, scValToNative, xdr } from "@stellar/stellar-sdk";
import { accountSegment, markTeam, type AdminAuthUser } from "./admin-users.ts";
import { tipSplit } from "./cause-v5-money.ts";
import { activityXlmToStroops, USDC_TESTNET_ISSUER, USDC_TESTNET_SAC } from "./wallet-activity.ts";

/** The landing hero's four figures, counted from Stellar Testnet (owner decision, 2 Dec 2026: real Testnet counts
 *  replace the sample figures, and the "Sample figures" note goes). A figure with no reliable source is null, and the
 *  landing leaves it out rather than show a stand-in. */
export type LandingStats = {
  /** Distinct organizer wallets behind the public causes. */
  organizers: number | null;
  /** Public causes: what the Causes catalog lists (Cause v5 once SALAPI_CAUSE_V5 is `default`; unlisted causes are left out). */
  causes: number | null;
  /** Testnet XLM donated to those causes, in stroops (an integer string). Null once the phase is `default`. */
  raisedStroops: string | null;
  /** Once the phase is `default` (owner decision, 7 Dec 2026: no XLM figure after the flip), the landing's raised figure
   *  is the Testnet USDC donated to the listed USDC causes, in seven-decimal units, exact dollars. Absent before. */
  raisedUsdcUnits?: string | null;
  /** Beside the USDC figure only: the Testnet USDC Salapi users sent one another (Send and organizer tips), confirmed
   *  on-chain, in seven-decimal units. Null when it could not be read in full; the landing then shows donations alone. */
  sentUsdcUnits?: string | null;
  /** Beside the USDC figure only: the Testnet USDC Salapi wallets gave the public Disaster Vault directly, exact, in
   *  seven-decimal units. Null when it could not be read in full; the landing then shows donations alone. */
  vaultUsdcUnits?: string | null;
  /** Distinct donor wallets: confirmed Salapi donations to those causes, never fewer than one cause's own count. */
  donors: number | null;
  /** Sign-ups (owner, 10 Dec 2026): accounts the admin panel and the daily digest count as real or team, so no
   *  simulation, load-test or test-email account. The count only; read apart from the figures above. */
  signups: number | null;
};

export type LandingStatsCause = { contractId: string; id: string; creatorWallet: string; total: string; donorCount: number;
  /** The cause's token; absent is XLM (every cause before USDC). A USDC total is never added to an XLM one. */
  asset?: "XLM" | "USDC" };
export type LandingDonation = { contractId: string; campaignId: string; wallet: string;
  /** The tip given in the same payment (Cause v5), gross, in units. */
  tip?: string };

const STROOPS = /^(?:0|[1-9]\d{0,38})$/;
const WALLET = /^G[A-Z2-7]{55}$/;

/** A volume figure plus an amount the app just confirmed, or null when the figure is not a count yet (the full count
 *  right after sets it). Units are exact (7 decimals), never floats. */
export function addVolumeUnits(current: unknown, units: bigint): string | null {
  return typeof current === "string" && STROOPS.test(current) && units > 0n ? (BigInt(current) + units).toString() : null;
}

/** Count the public causes. Throws on a malformed row so a bad read never turns into a wrong figure. */
export function summarizeLandingCauses(causes: LandingStatsCause[]): Omit<LandingStats, "donors" | "signups"> & { causeDonorFloor: number } {
  const keys = new Set<string>();
  const organizers = new Set<string>();
  let raised = 0n;
  let usdc = 0n;
  let floor = 0;
  for (const cause of causes) {
    if (!WALLET.test(cause.creatorWallet) || !STROOPS.test(cause.total)
      || !Number.isSafeInteger(cause.donorCount) || cause.donorCount < 0) throw new Error("Invalid public cause.");
    const key = `${cause.contractId}:${cause.id}`;
    if (keys.has(key)) continue;
    keys.add(key);
    organizers.add(cause.creatorWallet);
    if (cause.asset === "USDC") usdc += BigInt(cause.total);
    else raised += BigInt(cause.total);
    floor = Math.max(floor, cause.donorCount);
  }
  // Only a count that holds a USDC cause carries a USDC figure, so a count of XLM causes reads exactly as before.
  return { organizers: organizers.size, causes: keys.size, raisedStroops: raised.toString(),
    ...(causes.some(cause => cause.asset === "USDC") ? { raisedUsdcUnits: usdc.toString() } : {}), causeDonorFloor: floor };
}

/** Accounts whose admin segment is real or team (`accountSegment`). A team account counts, whether the server's list or a mark
 *  in the panel says so; an account marked as a test in the panel does not. */
export function countSignups(users: readonly AdminAuthUser[], teamIds: ReadonlySet<string>): number {
  return markTeam(users, teamIds).filter(user => ["real", "team"].includes(accountSegment(user))).length;
}

/** Distinct donor wallets among confirmed donations to the public causes. A wallet counts once, whatever it gave to. */
export function countLandingDonors(causes: LandingStatsCause[], donations: LandingDonation[], causeDonorFloor: number): number {
  const visible = new Set(causes.map(cause => `${cause.contractId}:${cause.id}`));
  const wallets = new Set<string>();
  for (const donation of donations) {
    if (WALLET.test(donation.wallet) && visible.has(`${donation.contractId}:${donation.campaignId}`)) wallets.add(donation.wallet);
  }
  return Math.max(wallets.size, causeDonorFloor);
}

/** The organizers' part of the tips given with a donation to the public causes. Cause v5 takes gift and tip in one call, so
 *  no Send holds them. Null when one cannot be read, so a bad read never becomes a figure. */
export function sumDonationTips(causes: LandingStatsCause[], donations: LandingDonation[]): bigint | null {
  const visible = new Set(causes.map(cause => `${cause.contractId}:${cause.id}`));
  let total = 0n;
  for (const { contractId, campaignId, tip } of donations) {
    if (tip === undefined || !visible.has(`${contractId}:${campaignId}`)) continue;
    if (!STROOPS.test(tip)) return null;
    total += tipSplit(BigInt(tip)).organizer;
  }
  return total;
}

// Owner decision (10 Dec 2026, landing q1): the landing's amount also counts user-to-user USDC Sends confirmed on
// Stellar Testnet, never the sign-up grant, a referral reward, a payout, refund or withdrawal, XLM or a sponsor's fee.
// Two calls qualify: a direct USDC SAC `transfer` (a Send), and a `tip` through the tip router, for what reached the
// organizer. A donation calls its cause contract, a withdrawal is a classic payment, a grant or referral comes from the
// treasury, which is no Salapi wallet.
const SEND_CONTRACT = new Address(USDC_TESTNET_SAC).toScVal().toXDR("base64");
const SEND_METHOD = xdr.ScVal.scvSymbol("transfer").toXDR("base64");
const TIP_METHOD = xdr.ScVal.scvSymbol("tip").toXDR("base64");

/** The organizer a router `tip(from, to, amount)` call names. */
const tipRecipient = (parameters: unknown) => Address.fromScVal(xdr.ScVal.fromXDR(String((parameters as Array<{ value?: unknown } | null>)[3]?.value), "base64")).toString();

/** The exact USDC units `sender` sent to other Salapi wallets in these Horizon `/payments` records, tips through
 *  any of `tipRouters` included (the live one and the one before it). Throws on a record it cannot read, so a partial read never becomes a figure. */
export function sumSalapiUsdcSends(records: unknown[], sender: string, salapiWallets: ReadonlySet<string>, tipRouters: readonly string[]): bigint {
  const routers = new Set<unknown>(tipRouters.map(router => new Address(router).toScVal().toXDR("base64")));
  let total = 0n;
  for (const record of records) {
    if (!record || typeof record !== "object") throw new Error("Invalid payment record.");
    const raw = record as Record<string, unknown>;
    if (raw.transaction_successful === false) continue;
    if (raw.transaction_successful !== true) throw new Error("Unconfirmed payment record.");
    if (raw.type !== "invoke_host_function") continue;
    const [contract, method] = Array.isArray(raw.parameters) ? raw.parameters as Array<Record<string, unknown> | null> : [];
    if (contract?.type !== "Address" || method?.type !== "Sym") continue;
    const tip = routers.has(contract.value) && method.value === TIP_METHOD;
    if (!tip && (contract.value !== SEND_CONTRACT || method.value !== SEND_METHOD)) continue;
    const changes = raw.asset_balance_changes;
    // The router pays its two 1% shares first (none on a tiny tip) and the organizer last (contracts/tip-router).
    if (!Array.isArray(changes) || (tip ? changes.length < 1 || changes.length > 3 : changes.length !== 1)) throw new Error("Unexpected USDC transfer record.");
    const change = changes.at(-1) as Record<string, unknown> | null;
    if (tip && change?.to !== tipRecipient(raw.parameters)) throw new Error("Unexpected tip record.");
    if (change?.type !== "transfer" || change.asset_code !== "USDC" || change.asset_issuer !== USDC_TESTNET_ISSUER) continue;
    if (change.from !== sender || change.to === sender || typeof change.to !== "string" || !salapiWallets.has(change.to)) continue;
    const units = activityXlmToStroops(change.amount);
    if (!units) throw new Error("Invalid USDC amount.");
    total += BigInt(units);
  }
  return total;
}

// Owner (10 Dec 2026): a Disaster Vault contribution adds to the landing's volume like a donation or a Send. The vault
// keeps each wallet's direct contributions in one persistent entry, DataKey::Contribution(wallet), that only ever adds
// (contracts/disaster-v4 `contribute`): payouts and the 1% a cause donation sends the vault never touch it, so the sum
// is exact and nothing is counted twice.
/** getLedgerEntries reads at most 200 keys at once. */
const LEDGER_KEYS_PER_READ = 200;

export function vaultContributionKey(vault: string, wallet: string): xdr.LedgerKey {
  return xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
    contract: new Address(vault).toScAddress(),
    key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Contribution"), new Address(wallet).toScVal()]),
    durability: xdr.ContractDataDurability.persistent,
  }));
}

export type ReadLedgerEntries = (keys: xdr.LedgerKey[]) => Promise<{ entries: ReadonlyArray<{ key: xdr.LedgerKey; val: xdr.LedgerEntryData }> }>;

/** The exact units these wallets gave `vault` directly, one ledger read per 200 wallets; a wallet with no entry never
 *  contributed. Throws on an answer it cannot account for, so a partial read never becomes a figure. */
export async function sumVaultContributions(vault: string, wallets: readonly string[], read: ReadLedgerEntries): Promise<bigint> {
  let total = 0n;
  for (let start = 0; start < wallets.length; start += LEDGER_KEYS_PER_READ) {
    const keys = wallets.slice(start, start + LEDGER_KEYS_PER_READ).map(wallet => vaultContributionKey(vault, wallet));
    const requested = new Set(keys.map(key => key.toXDR("base64")));
    const { entries } = await read(keys);
    if (!Array.isArray(entries) || entries.length > keys.length) throw new Error("Invalid contribution read.");
    const seen = new Set<string>();
    for (const entry of entries) {
      const id = entry.key.toXDR("base64");
      if (!requested.has(id) || seen.has(id)) throw new Error("Unexpected contribution entry.");
      seen.add(id);
      if (entry.val.type !== "contractData" || entry.key.type !== "contractData") throw new Error("Mismatched contribution entry.");
      const data = entry.val.contractData, key = entry.key.contractData;
      if (!data.contract.equals(key.contract) || !data.key.equals(key.key) || data.durability.value !== key.durability.value
        || data.val.type !== "scvI128") throw new Error("Mismatched contribution entry.");
      const amount = scValToNative(data.val);
      if (typeof amount !== "bigint" || amount < 0n) throw new Error("Invalid contribution amount.");
      total += amount;
    }
  }
  return total;
}

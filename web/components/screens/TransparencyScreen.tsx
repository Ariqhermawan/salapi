"use client";

import { useCallback, useEffect, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { RiArrowRightSLine, RiCameraLine, RiHandHeartLine, RiLoader4Line, RiMoneyDollarCircleLine, RiTimeLine } from "@remixicon/react";
import { useGoBack } from "@/lib/ui/useGoBack";
import { useExitFlow } from "@/lib/ui/useExitFlow";
import { takeKept, useAddMoney } from "@/lib/ui/come-back";
import { FLOW_EXITS } from "@/lib/flow-exit";
import { VAULT_TABS, vaultTabFromParams, type VaultTab } from "@/lib/vault-flow";
import { disasterV4State, disasterV4Contribute, type disasterV4PartnerAssignment } from "@/app/disaster-v4-actions";
import { VAULT_FACTS, vaultPartnerPath, type VaultKey } from "@/lib/vault-key";
import { readFeaturedDisaster, FEATURED_DISASTER_UNAVAILABLE, type FeaturedDisaster, type FeaturedDisasterResult } from "@/lib/featured-disaster";
import { useT } from "@/components/I18nProvider";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { disasterVaultCopy } from "@/lib/i18n/disaster-vault";
import { Ico, PoweredByStellar } from "@/components/ui/kit";
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { vaultShareLabel } from "@/lib/vault-activity-amounts";
import { formatMarketValue, validateMarketPrices } from "@/lib/market-prices";
import { marketUsdToStroops } from "@/lib/money";
import { splitStroopsEqually } from "@/lib/split-stroops";
import { spendingUsdc, useSpendingBalance } from "@/lib/ui/useSpendingBalance";
import type { AvailableBalance } from "@/lib/available-balance";
import { isInsufficientBalance, NETWORK_FEE_ESTIMATE_STROOPS, spendLimit, spendShortfall } from "@/lib/spend-check";
import { balanceMessage } from "@/lib/i18n/insufficient-balance";
import { shortfallLine as lineForShortfall, usdcShortfallLine, type ShortfallFigures, type UsdcShortfallFigures } from "@/lib/ui/shortfall-line";
import { formatUsdcAvailable, formatUsdcList, usdCentsToUsdcUnits, USDC_UNITS_PER_DOLLAR } from "@/lib/usdc-money";
import { isUsdcShortfall, usdcSpendCheck } from "@/lib/usdc-spend-check";
import { VAULT_CHANGED } from "@/lib/vault-usdc";
import { rememberVaultContribution } from "@/lib/vault-confirmed-contributions";
import DisasterControls from "@/components/DisasterControls";
import DisasterPartnersV4 from "@/components/DisasterPartnersV4";
import DisasterNgoDirectory from "@/components/screens/DisasterNgoDirectory";
import { FieldHint, ListRow, PinnedBar, Rows, ScreenHeaderBar, ShortDoodle, TwoLine, VaultContributionReceipt, vaultPartStyles as parts } from "@/components/VaultParts";
import MediaImg from "@/components/ui/MediaImg";
import styles from "./VaultsRevamp.module.css";
import vault from "./VaultScreen.module.css";
import { useUnresolvedSubmission } from "@/lib/ui/useUnresolvedSubmission";
import { knownOwner, readCached, vaultPoolKey, writeCached } from "@/lib/ui/private-cache";
import { privateCacheOwner } from "@/lib/ui/private-read";
import SubmissionStatusPanel from "@/components/ui/SubmissionStatusPanel";
import AmountTapArea from "@/components/ui/AmountTapArea";
import { SkeletonLine, SkeletonRows } from "@/components/ui/LoadingSkeleton";
import { useXlmDollarsOnly } from "@/components/XlmDisplayProvider";

// The D4 evidence appendix lives in the Cause archive screen, which carries the Stellar SDK and reads its own event
// feed. It sits in a closed disclosure at the foot of the page, so it is fetched and read when that is opened, not with
// the Vault's first screen.
const CampaignEvidence = dynamic(() => import("@/components/screens/CampaignScreen").then(module => module.CampaignEvidence));

/** A disclosure whose body mounts the first time it is opened (and stays mounted after). */
function DeferredDetails({ className, summary, note, children }: { className: string; summary: string; note?: ReactNode; children: ReactNode }) {
  const [opened, setOpened] = useState(false);
  return <details className={className} onToggle={event => { if (event.currentTarget.open) setOpened(true); }}>
    <summary>{summary}</summary>
    {note}
    {opened ? children : null}
  </details>;
}

const EXPLORER = "https://stellar.expert/explorer/testnet";
const LEGACY_DISASTER_CONTRACT =
  "CCKQ3UVBZ75KSZDO6IPA5U6PFARJG4PLRGN2SAIW5RAGQ6K4B7ZDWBUZ";
const CONTRACTS = [
  { name: "base-vault (fixed, Testnet smoke instance)", id: "CCHYLXQ7A6GC7M27GOKGTRKMOSGKCURCVGABXYDQMYJXGKHQ2UMGMJKT" },
  { name: "base-vault (historical, pre-fix)", id: "CBC6BTKW5VA6Y2XH6WP4IEPWDZ7TBPYSIIOZQMTEH62N62NFT4F4VYDD" },
  { name: "username-registry", id: "CDDINUQXTF6SHZN2ZJ36IT7P4YOJ3OZN3H6LTYHVCQ35YYO7YTAWM4G3" },
  { name: "Historical disaster (single admin)", id: LEGACY_DISASTER_CONTRACT },
  { name: "paluwagan", id: "CCXNSK6IGPSB4QGUSNB2EFZWYV53NKVX5AV3XSJANCDDD7TULGQSY37X" },
  { name: "smart-savings", id: "CBQBUAOP3T235Q2U63XNC2NQVNAOXQL2KHWALO6FTIOJS46NTKIZJ5WI" },
  { name: "donation-campaign (D4)", id: "CC6D7P35SVCNZLOKTHKDNH4S2ZELYHBP5UO3IWADFORKEF7BCSBY37FU" },
  { name: "recurring-campaign v5 (D5 default Testnet deployment)", id: "CDI6V4XTDDDAVW5GLJE6JOZ4AZO3TWCUJ54ZWYOTQFUNX4HXIJVPKK24" },
  { name: "arisan-rooms", id: "CDAUA3TN4PRJFVHWBITT2DZMCY24DEZRA4NQLZLEX5CKL6AOA6RLII4S" },
];
const TRAIL = [
  { step: "Deploy disaster vault", hash: "1bed6a16e6b6b2a8fddf3c8e247764f77f80bc18f58cd019bec225e60d891d12" },
  { step: "Register @juandelacruz", hash: "00d0861463b124d7ec83b1cb5ef65f4b13579167127b8acede5c01362f8bf913" },
  { step: "Initialize(admin, token)", hash: "f49b815b47b052ba12f288c64c1e11e336b9a6a1afaf5d359db08b928e20beb1" },
  { step: "Contribute 5 XLM", plain: "Contribute", hash: "618dedd72dd1ba49f7432dc33e237007da5280c857d00e4eff6164247ad0cd66" },
  { step: "set_disaster(true)", hash: "7ecdeaf152745257b1d0f619503f6f59971068ad1a3bf7dd8499a08295608d0a" },
  { step: "Disburse 2 XLM", plain: "Disburse", hash: "1115f685287faf7b508e97d378df5f4ccb1ccc302d007b2190776ad0c986a837" },
];
/** Source presets: $2, $5, $10 and $20. The amount starts empty. */
const PRESETS = ["2", "5", "10", "20"];
type Pool = Awaited<ReturnType<typeof disasterV4State>>;
type FeaturedResponse = FeaturedDisasterResult;
/** `balance` is the pool read after the write: undefined while that read runs, null if it failed. */
type Done = { link: string; hash: string; amountStroops: string; amountUsd: string; asset?: "USDC"; balance?: string | null };
/** The server's answer for one amount (it adds the network fee and rereads the wallet); a new amount clears it. */
type ServerShortfall = ShortfallFigures & { amount: string };
/** The USDC vault's server answer for one amount: which line blocks it (USDC, its trustline, or the XLM fee). */
type ServerUsdcShortfall = UsdcShortfallFigures & { amount: string };

/** Dollar text typed in the amount field, as integer cents (no floating point). */
function centsOf(text: string): number | null {
  if (!/^\d{1,6}(?:\.\d{0,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

/** The pool this account last read for this vault (lib/ui/private-cache.ts, dropped by any money write): a soft
 *  navigation draws it at once instead of an empty vault. The same account read it, so its guardian role is its own;
 *  every guardian action is checked again on the server. */
function keptPool(vaultKey: string): Pool | null {
  const owner = knownOwner();
  const kept = owner ? readCached<Pool>(owner, vaultPoolKey(vaultKey))?.value : null;
  return kept?.ok && kept.vaultKey === vaultKey ? kept : null;
}

export function isGuardian(pool: Pool | null) {
  return !!pool?.ok && typeof pool.viewer === "string" && pool.config.signers.includes(pool.viewer);
}

type PartnerAssignmentResult = Awaited<ReturnType<typeof disasterV4PartnerAssignment>>;
const PARTNERS_UNAVAILABLE: PartnerAssignmentResult = { ok: false, error: "Partner assignments unavailable" };

/** The running response's partner assignment (app/api/vault/partner-assignment): the Server Action's own answer. */
async function readPartnerAssignment(reference: string, vaultKey: VaultKey, signal: AbortSignal): Promise<PartnerAssignmentResult> {
  try {
    const response = await fetch(`/api/vault/partner-assignment?${new URLSearchParams({ vault: vaultKey, ref: reference })}`, {
      credentials: "same-origin", cache: "no-store", redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    });
    const value: unknown = await response.json();
    return value && typeof value === "object" && typeof (value as { ok?: unknown }).ok === "boolean"
      ? value as PartnerAssignmentResult : PARTNERS_UNAVAILABLE;
  } catch { return PARTNERS_UNAVAILABLE; }
}

/** Source DisasterPartners for the running disaster: the two assigned partner wallets side by side. */
function FeaturedPartnerStatus({ reference, vaultKey }: { reference: string; vaultKey: VaultKey }) {
  const { locale } = useT();
  const copy = disasterVaultCopy(locale);
  const [result, setResult] = useState<PartnerAssignmentResult | null>(null);
  useEffect(() => {
    // A GET, not the Server Action: Server Actions run one at a time, so this read waited for the pool's to finish.
    const request = new AbortController();
    void readPartnerAssignment(reference, vaultKey, request.signal).then(value => { if (!request.signal.aborted) setResult(value); });
    return () => request.abort();
  }, [reference, vaultKey]);

  const assignment = result?.ok ? result.assignment : null;
  return <section className={vault.partners} aria-label="Assigned disaster response partners">
    <h3>{!result ? copy("Assigned partners") : assignment ? copy("Assigned partners") : copy("No partners assigned yet")}</h3>
    {!result ? <p role="status">{copy("Checking the on-chain assignment…")}</p>
      : !result.ok ? <p role="status">{copy(result.error)}</p>
        : result.released ? <p role="status">{copy("The two-wallet payout for this response has already been released.")}</p>
          : !assignment ? <p>{copy("The Salapi team chooses the two partners for this disaster.")}</p>
            : <div className={vault.partnerCols}>
              {[assignment.first, assignment.second].map((wallet, index) => {
                const accepted = index === 0 ? assignment.first_accepted : assignment.second_accepted;
                return <Link key={wallet} className={vault.partnerCol} href={`/ngo/${wallet}`}>
                  <span className={vault.partnerColTop}><span className={vault.partnerMark} aria-hidden="true">{index + 1}</span><RiArrowRightSLine size={18} aria-hidden="true" /></span>
                  <strong>{copy("Partner wallet {n}").replace("{n}", String(index + 1))}</strong>
                  <small>{wallet.slice(0, 7)}…{wallet.slice(-5)}</small>
                  <b data-accepted={accepted}>{accepted ? copy("Accepted") : copy("Pending")}</b>
                </Link>;
              })}
            </div>}
  </section>;
}

const DATE_LOCALES = { en: "en-GB", tl: "fil-PH", id: "id-ID", vi: "vi-VN" } as const;

/** "21 Dec" while a cause still takes donations (an active Funding cause's deadline is ahead); otherwise null. */
function closingDay(disaster: FeaturedDisaster, locale: keyof typeof DATE_LOCALES) {
  return disaster.state === "Funding" && disaster.fundingDeadline
    ? new Date(Number(disaster.fundingDeadline) * 1000).toLocaleDateString(DATE_LOCALES[locale], { day: "numeric", month: "short" })
    : null;
}

/** Row H (owner, 12 Dec 2026): one running disaster cause, opening its cause page. Its donations go to its own
 *  beneficiary by stage; the vault's share is separate and shows on Progress. No goal or progress bar. */
function DisasterCard({ disaster, href, raised, closes, copy }: {
  disaster: FeaturedDisaster; href: string; raised: string; closes: string | null; copy: (phrase: string) => string;
}) {
  return <Link className={vault.dCard} href={href}>
    <MediaImg src={disaster.coverSrc} className={vault.dCover} alt="" sizes="(max-width: 639px) 92vw, (pointer: coarse) 92vw, 380px" minWidth={384} />
    <div className={vault.dBody}>
      {disaster.organizer || closes ? <div className={vault.dMeta}>
        <span>{disaster.organizer ? copy("By {name}").replace("{name}", `@${disaster.organizer}`) : null}</span>
        {closes ? <span><RiTimeLine size={14} aria-hidden="true" />{copy("Closes {date}").replace("{date}", closes)}</span> : null}
      </div> : null}
      <div><h3 className="sl-cause-title">{disaster.title}</h3><p className={vault.place}>{disaster.location}</p></div>
      {/* Where the vault's share is in its path; only the first step has happened for any disaster so far. */}
      <ol className={vault.steps} aria-label={copy("Steps")}>
        <li aria-current="step"><span><RiHandHeartLine size={16} aria-hidden="true" /></span>{copy("Donations")}</li>
        <li><span><RiMoneyDollarCircleLine size={16} aria-hidden="true" /></span>{copy("Money sent")}</li>
        <li><span><RiCameraLine size={16} aria-hidden="true" /></span>{copy("Updates")}</li>
      </ol>
      <p className={vault.dRaised}>{copy("{amount} raised").replace("{amount}", raised)}</p>
    </div>
  </Link>;
}

export default function TransparencyScreen({ vaultKey, initialPhase = "view", from, harnessBalance = null, archive = false,
  contribute: contributeOffered = true, rollout = false }: {
  /** The vault this screen reads and acts on, chosen by the server route [C3]; never a contract id. */
  vaultKey: VaultKey;
  initialPhase?: "view" | "amount"; from?: string;
  /** Dev/CI E2E harness only (the route passes null in production): a set spendable balance instead of the wallet read. */
  harnessBalance?: AvailableBalance | null;
  /** `/vault/legacy-v4`: the XLM vault once the viewer's current vault is the USDC one. It takes no contributions. */
  archive?: boolean;
  /** Whether this is the viewer's current vault, the only one Contribute goes to [C9]. */
  contribute?: boolean;
  /** Whether the USDC rollout is on for this request (`preview` or `default`). While it is off, CB76 reads exactly as
   *  before: "Cause v2 #N" fee rows and `/vault?partner=` acceptance links. */
  rollout?: boolean;
}) {
  const submission = useUnresolvedSubmission("disaster:v4");
  // What this vault is in, and whose causes fund it (lib/vault-key.ts; the server registry agrees, a test checks it).
  const { asset, causeKey } = VAULT_FACTS[vaultKey];
  const usdc = asset === "USDC";
  // Owner decision (7 Dec 2026): a viewer whose money is USDC sees no XLM amount, only the network fee. `/vault/legacy-v4`
  // is shown only to such a viewer, and the XLM vault anywhere else follows the viewer (lib/server/xlmDisplay.ts).
  const viewerDollarsOnly = useXlmDollarsOnly();
  const basePath = archive ? "/vault/legacy-v4" : "/vault";
  // #209 → PR-10: "Cause #N" under the rollout, and always on the USDC vault (users never see "v3").
  const plainCauseLabel = rollout || usdc;
  const { currency, locale } = useT();
  const copy = disasterVaultCopy(locale);
  const { prices } = useMarketPrices();
  const router = useRouter();
  const searchParams = useSearchParams();
  const view = vaultTabFromParams(searchParams);
  const goBack = useGoBack(initialPhase === "amount" ? (from ?? "/vault") : "/");
  const exitFlow = useExitFlow();
  const spending = useSpendingBalance(initialPhase === "amount" ? "/api/account/spending" : null, harnessBalance);
  const [pool, setPool] = useState<Pool | null>(() => keptPool(vaultKey));
  const [featuredResponse, setFeaturedResponse] = useState<FeaturedResponse | null>(null);
  const [phase, setPhase] = useState<"view" | "amount" | "done">(initialPhase);
  const [controlsOpen, setControlsOpen] = useState(false);
  // The amount starts empty; back from adding money it is what was left (src/lib/comeBack.ts useKept).
  const [amount, setAmount] = useState(() => initialPhase === "amount" ? takeKept("/vault/contribute")?.amount ?? "" : "");
  const [serverShortfall, setServerShortfall] = useState<ServerShortfall | null>(null);
  const [serverUsdcShortfall, setServerUsdcShortfall] = useState<ServerUsdcShortfall | null>(null);
  // Add money goes through the Top up mark (this path with its query), so Top up comes back by popping to it, and the
  // typed amount is handed back once.
  const addMoney = useAddMoney(() => ({ amount }));
  const [done, setDone] = useState<Done | null>(null);
  const [err, setErr] = useState("");
  const [transitionPending, start] = useTransition();
  const pending = transitionPending || submission.locked;
  const equalShares = pool?.ok ? splitStroopsEqually(pool.status.cap) : null;
  const featured = featuredResponse?.ok ? featuredResponse.featured : null;
  const disasters = featuredResponse?.ok ? featuredResponse.disasters : [];
  const guardian = isGuardian(pool);
  const partnerLink = searchParams.get("partner");
  // Every pool read is kept for the next visit, the one after this screen's own Contribute too (owner decision 7, 10 Dec
  // 2026): Done opens /vault on the balance read after the write. A read that started before a money write (any tab)
  // dropped the key is never kept (lib/ui/private-cache.ts), so a balance from before the write is never drawn.
  // Reads the pool and the running disaster; answers the pool balance it read (null when that read failed).
  const readVault = useCallback(async () => {
    // The pool (with the viewer's guardian role) is a Server Action; the running disaster is a public GET. Server
    // Actions run one at a time, so the feed is not one of them: each section fills as soon as its own read finishes.
    // [C19] The running disaster from the causes whose fees fund this vault (Cause v2 for CB76, the USDC deployment for usdc-v4).
    const feed = readFeaturedDisaster(causeKey).then(setFeaturedResponse, () => setFeaturedResponse({ ok: false, error: FEATURED_DISASTER_UNAVAILABLE }));
    const owner = privateCacheOwner().catch(() => null);
    const since = Date.now();
    const state = disasterV4State(vaultKey).then(next => {
      setPool(next);
      // Kept for the next visit only if no money write (any tab) dropped it while this read ran.
      if (next.ok) void owner.then(account => writeCached(account, vaultPoolKey(vaultKey), next, { since }));
      return next.ok ? next.status.balance : null;
    }, () => {
      setPool({ ok: false, error: "The pool couldn't be loaded. Please try again." });
      return null;
    });
    await Promise.allSettled([state, feed]);
    return state;
  }, [vaultKey, causeKey]);
  const refresh = useCallback(async () => { await readVault(); }, [readVault]);
  useEffect(() => {
    const initialLoad = setTimeout(() => void refresh(), 0);
    return () => clearTimeout(initialLoad);
  }, [refresh]);

  // Amount step: USD typed by the person, its live XLM estimate, and their balance.
  const quote = validateMarketPrices(prices);
  const usdPerXlm = quote.status === "unavailable" ? null : quote.assets.xlm.prices.usd;
  const cents = centsOf(amount);
  const amountStroops = usdPerXlm && cents !== null && cents > 0 ? marketUsdToStroops(amount, usdPerXlm) : null;
  const oneDollarStroops = usdPerXlm ? marketUsdToStroops("1", usdPerXlm) : null;
  // Spendable is the native balance less Stellar's minimum reserve and liabilities (/api/account/spending).
  const spendable = spending.status === "ready" && spending.value ? spending.value.balance : null;
  const available = spendable ? BigInt(spendable.availableStroops) : null;
  const balanceUsd = available !== null ? formatMarketValue(available.toString(), prices, "en") : null;
  const short = available !== null && oneDollarStroops !== null && available < oneDollarStroops;
  // The amount and the network fee on top must fit: before the server prepares it, a fixed ceiling stands for the fee.
  const feeAllowance = serverShortfall?.feeStroops ? BigInt(serverShortfall.feeStroops) : NETWORK_FEE_ESTIMATE_STROOPS;
  const usableStroops = spendable ? spendLimit(spendable, feeAllowance) : null;
  const shortfall: ShortfallFigures | null = cents === null || cents < 100 ? null
    : (spendable && amountStroops !== null ? spendShortfall(amountStroops, spendable, feeAllowance) : null) ?? (serverShortfall?.amount === amount ? serverShortfall : null);
  const amountError = amount === "" || cents === null ? null
    : cents < 100 ? "too-small" as const
      : shortfall ? "insufficient" as const : null;
  // "That is more than your Salapi balance of $X (≈ Y XLM).", or the reserve or the fee when that keeps it out of reach.
  const shortfallLine = shortfall ? lineForShortfall(locale, shortfall, usdPerXlm,
    limit => copy("That is more than your Salapi balance of {amount}.").replace("{amount}", limit)) : null;
  // A quick amount above what can be spent with the fee is off, so no tap leads straight to an error (AmountCard max).
  const presetOffXlm = (value: string) => usableStroops !== null && !!usdPerXlm && (marketUsdToStroops(value, usdPerXlm) ?? 0n) > usableStroops;
  const canContributeXlm = !pending && pool?.ok === true && cents !== null && cents >= 100 && amountError === null
    && amountStroops !== null && available !== null;

  // The USDC vault (PR-10): the dollars typed are exact USDC units, with no quote and no XLM estimate. The amount draws
  // on the USDC line and the network fee on XLM, each checked on its own (usdcSpendCheck); the fee never lowers the
  // USDC limit, and a missing or frozen line is named before anything is sent.
  const usdcLine = usdc && spending.status === "ready" && spending.value ? spendingUsdc(spending.value) : null;
  const usdcAvailable = usdcLine ? BigInt(usdcLine.availableUnits) : null;
  const amountUnits = usdc && cents !== null && cents > 0 ? usdCentsToUsdcUnits(BigInt(cents)) : null;
  // Salapi pays the network fee (FEE-SPONSORSHIP.md): the contributor's XLM is not checked for it, and the fee row says so.
  const feeSponsored = usdc && spending.status === "ready" && spending.value?.networkFeeSponsored === true;
  const usdcFee = feeSponsored ? 0n : serverUsdcShortfall?.feeStroops ? BigInt(serverUsdcShortfall.feeStroops) : NETWORK_FEE_ESTIMATE_STROOPS;
  const usdcCheck = (() => {
    if (amountUnits === null || !usdcLine || !spendable) return null;
    // A figure the rule cannot read (past i64) is no answer here; the server checks again before anything is signed.
    try { return usdcSpendCheck({ amountUnits, usdc: usdcLine, xlm: spendable, feeStroops: usdcFee }); } catch { return null; }
  })();
  const usdcGap: UsdcShortfallFigures | null = !usdc || cents === null || cents < 100 ? null
    : (usdcCheck && !usdcCheck.ok ? usdcCheck : null) ?? (serverUsdcShortfall?.amount === amount ? serverUsdcShortfall : null);
  const usdcBlocked = !!usdcLine && (!usdcLine.trustline || !usdcLine.authorized);
  const usdcShort = !!usdcLine && !usdcBlocked && usdcAvailable !== null && usdcAvailable < USDC_UNITS_PER_DOLLAR;
  const usdcAmountError = amount === "" || cents === null ? null : cents < 100 ? "too-small" as const : usdcGap ? "insufficient" as const : null;
  const usdcLineText = usdcGap ? usdcShortfallLine(locale, usdcGap,
    { balanceLine: limit => copy("That is more than your Salapi balance of {amount}.").replace("{amount}", limit) }) : null;
  // A quick amount above the USDC available is off; the XLM fee is its own line, so it never takes a preset away.
  const presetOff = (value: string) => usdc ? usdcAvailable !== null && BigInt(value) * USDC_UNITS_PER_DOLLAR > usdcAvailable : presetOffXlm(value);
  const canContribute = contributeOffered && (usdc
    ? !pending && pool?.ok === true && cents !== null && cents >= 100 && usdcAmountError === null && amountUnits !== null && !!usdcLine && !!spendable
    : canContributeXlm);

  function contribute() {
    if (!canContribute) return;
    const amountUsd = amount.endsWith(".") ? amount.slice(0, -1) : amount;
    start(async () => {
      setErr("");
      try {
        const result = await submission.run(() => disasterV4Contribute({ amountUsd, vaultKey }));
        if (!result) { await refresh(); return; }
        if (result.ok && "amountUnits" in result) {
          if (/^[a-f0-9]{64}$/i.test(result.hash) && result.link === `https://stellar.expert/explorer/testnet/tx/${result.hash}`
            && /^[1-9]\d{0,18}$/.test(result.amountUnits)) {
            // The receipt shows as soon as the chain confirms; its "vault now holds" line waits for the pool read after
            // the write (its place kept, never the balance from before). Activity lists the contribution at once.
            const { hash, link } = result;
            setDone({ link, hash, amountStroops: result.amountUnits, amountUsd: result.amountUsd, asset: "USDC" });
            setPhase("done");
            spending.refresh();
            rememberVaultContribution(vaultKey, { hash, link, amount: result.amountUnits, wallet: result.wallet,
              contributor: result.contributor, at: Date.now() });
            void readVault().then(balance => setDone(shown => shown?.hash === hash ? { ...shown, balance } : shown));
            return;
          }
          setErr(copy("The contribution response could not be verified. Refresh the pool and check activity before trying again."));
          await refresh();
          return;
        }
        if (!result.ok && isUsdcShortfall(result)) {
          // The server's check includes the exact network fee and rereads both lines: its answer goes under the amount.
          setServerUsdcShortfall({ amount, reason: result.reason, availableUnits: result.availableUnits,
            xlmAvailableStroops: result.xlmAvailableStroops, feeStroops: result.feeStroops });
          spending.refresh();
          return;
        }
        // [C9] The vault this page was rendered for is no longer this viewer's current one: nothing was sent.
        if (!result.ok && result.error === VAULT_CHANGED) router.refresh();
        if (result.ok && /^[a-f0-9]{64}$/i.test(result.hash)
          && result.link === `https://stellar.expert/explorer/testnet/tx/${result.hash}`
          && /^[1-9]\d{0,18}$/.test(result.amountStroops)) {
          // Read the post-confirmation contract balance before showing the receipt.
          const balance = await readVault();
          setDone({ link: result.link, hash: result.hash, amountStroops: result.amountStroops, amountUsd: result.amountUsd, balance });
          setPhase("done");
          spending.refresh();
          return;
        }
        if (!result.ok && isInsufficientBalance(result)) {
          // The server's check includes the network fee: its answer, with its limit, goes under the amount.
          setServerShortfall({ amount, reason: result.reason, spendableStroops: result.spendableStroops, limitStroops: result.limitStroops,
            reserveStroops: result.reserveStroops, feeStroops: result.feeStroops });
          spending.refresh();
          return;
        }
        setErr(result.ok
          ? copy("The contribution response could not be verified. Refresh the pool and check activity before trying again.")
          : balanceMessage(locale, copy(result.error)));
      } catch {
        setErr(copy("The connection was interrupted. Check the public pool and your activity before retrying; the contribution may have been submitted."));
      }
      await refresh();
    });
  }

  function selectVaultTab(tab: VaultTab) {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("tab");
    params.delete("filter");
    params.delete("cat");
    params.delete("ngo");
    // An explicit vault (`?vault=usdc-v4`) is served to a partner only with its reference, so the two stay together;
    // without one, a tab switch drops the partner link as before.
    if (!params.has("vault")) params.delete("partner");
    params.set("tab", tab);
    const query = params.toString();
    router.replace(`${basePath}${query ? `?${query}` : ""}`, { scroll: false });
  }
  const finish = () => {
    setDone(null);
    // Done pops back to the screen that opened Contribute (the vault, an NGO) instead of stacking it again, so
    // Back from there never reopens Contribute (prototype: the receipt replaced Contribute, Done went back).
    if (initialPhase === "amount") exitFlow(FLOW_EXITS.vault(from ?? "/vault?tab=activity"), { refresh: true });
    else setPhase("view");
  };

  if (phase === "done" && done)
    return (
      <div className={parts.flowHost}>
        <SubmissionStatusPanel guard={submission} onRefresh={refresh} />
        <VaultContributionReceipt hash={done.hash} link={done.link} amountStroops={done.amountStroops} amountUsd={done.amountUsd}
          vaultBalanceStroops={done.balance} onDone={finish} asset={done.asset} />
      </div>
    );
  if (phase === "amount") {
    const balanceValue = spending.status === "loading" ? <span role="status">{copy("Checking…")}</span>
      : usdc ? (usdcLine ? formatUsdcAvailable(usdcLine.availableUnits) : copy("Unavailable"))
        : balanceUsd ? `≈ ${balanceUsd}` : available !== null ? `${formatXlmDisplay(available.toString())} XLM` : copy("Unavailable");
    // One set of figures per vault: the USDC vault's line, or the XLM spendable rule as before.
    const isShort = usdc ? usdcShort : short;
    const empty = usdc ? usdcAvailable === 0n : available === 0n;
    const shownError = usdc ? usdcAmountError : amountError;
    const shownReason = usdc ? usdcGap?.reason : shortfall?.reason;
    const shownLine = usdc ? usdcLineText : shortfallLine;
    // Add money tops up what the amount draws on; a fee shortfall points to Salapi support, and a missing line needs Enable USDC.
    const offerAddMoney = shownError === "insufficient" && (!usdc || usdcGap?.reason === "balance");
    const offerEnableUsdc = usdc && (usdcGap?.reason === "no_trustline" || (!!usdcLine && !usdcLine.trustline));
    return (
      <div className={parts.flow}>
        <SubmissionStatusPanel guard={submission} onRefresh={refresh} />
        <ScreenHeaderBar title={copy("Contribute")} backLabel={copy("Back")} disabled={pending}
          onBack={() => { if (pending) return; if (initialPhase === "amount") goBack(); else setPhase("view"); }} />
        <div className={parts.shortBody}>
          {isShort ? <div className={`${parts.card} ${parts.cardPad}`}>
            <div className={parts.empty}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className={parts.emptyArt} src="/illustrations/empty-wallet.png" alt="" />
              <h2>{empty ? copy("Your wallet is empty") : copy("Your balance is under $1")}</h2>
              <p>{empty ? copy("Add money to contribute to the vault.") : copy("Contributions start at $1. Add money to give to the vault.")}</p>
            </div>
          </div> : <section className={`${parts.card} ${parts.amountCard}`} aria-label={copy("Contribution amount")}>
            <label htmlFor="disaster-contribution">{copy("Amount · USD")}</label>
            <AmountTapArea className={parts.amountInput}>
              <span aria-hidden="true">$</span>
              <input id="disaster-contribution" inputMode="decimal" autoComplete="off" placeholder="0" value={amount} disabled={pending}
                style={{ width: `${Math.max(1, amount.length) + 0.4}ch` }}
                onChange={event => { if (/^\d{0,6}(?:\.\d{0,2})?$/.test(event.target.value)) { setAmount(event.target.value); setErr(""); } }} />
            </AmountTapArea>
            <span className={parts.amountSub}>
              {!usdc && amountStroops !== null ? <>≈ {formatXlmDisplay(amountStroops.toString(), 2)} XLM</> : null}
              {/* A USDC contributor sees no XLM (owner decision, 7 Dec 2026); "Paid by Salapi" only while Salapi pays the fee. */}
              {feeSponsored && !shownError ? <span data-testid="vault-usdc-fee-sponsored">{copy("Network fee · Paid by Salapi")}</span> : null}
              {shownError ? <span className={parts.amountError} role="status" data-shortfall={shownReason}>{shownError === "insufficient"
                ? shownLine : copy("Enter $1 or more.")}</span> : null}
              {offerAddMoney ? <span style={{ display: "block", marginTop: 4 }}><button type="button" className={parts.link} onClick={addMoney}>{copy("Add money")}</button></span> : null}
              {offerEnableUsdc && shownError ? <span style={{ display: "block", marginTop: 4 }}><Link className={parts.link} href="/receive">{copy("Enable USDC")}</Link></span> : null}
            </span>
            <div className={parts.presets}>
              {PRESETS.map(value => <button key={value} type="button" aria-pressed={amount === value} disabled={pending || presetOff(value)}
                onClick={() => { setAmount(value); setErr(""); }}>${value}</button>)}
            </div>
          </section>}
          <div role="group" aria-label="Contribution destination" style={{ marginTop: 12 }}>
            <Rows>
              <ListRow large label={copy("From your balance")} value={balanceValue} />
              <ListRow label={copy("To")} value={copy("Disaster Vault")} />
            </Rows>
          </div>
          {pool && !pool.ok ? <p className={`${parts.notice} ${parts.noticeError}`} role="status">{copy("Contributions are unavailable until the v4 Testnet pool is verified.")}</p> : null}
          {!usdc && !short && quote.status === "unavailable" ? <p className={`${parts.notice} ${parts.noticeError}`} role="status">{copy("A current XLM/USD quote is unavailable. Try again shortly.")}</p> : null}
          {usdcBlocked && !shownError ? <p className={`${parts.notice} ${parts.noticeError}`} role="status" data-testid="vault-usdc-line">
            {usdcShortfallLine(locale, { reason: usdcLine?.trustline ? "unauthorized" : "no_trustline", availableUnits: "0", xlmAvailableStroops: "0", feeStroops: "0" })}
            {offerEnableUsdc ? <> <Link className={parts.link} href="/receive">{copy("Enable USDC")}</Link></> : null}</p> : null}
          {spending.status === "unavailable" ? <p className={`${parts.notice} ${parts.noticeError}`} role="status">{copy("Your balance could not be loaded.")} <button type="button" className={parts.link} onClick={spending.refresh}>{copy("Try again")}</button></p> : null}
          {spending.status === "guest" ? <p className={parts.notice}><Link className={parts.link} href={`/signin?next=${encodeURIComponent("/vault/contribute")}`}>{copy("Sign in to contribute")}</Link></p> : null}
          {err ? <FieldHint tone="error">{err}</FieldHint> : null}
          <ShortDoodle kind="vault" />
        </div>
        <PinnedBar>
          {isShort
            ? <button type="button" className={`${parts.button} ${parts.primary}`} onClick={addMoney}>{copy("Add money")}<RiArrowRightSLine size={18} aria-hidden="true" /></button>
            : <button type="button" className={`${parts.button} ${parts.primary}`} disabled={!canContribute} aria-busy={pending || undefined} onClick={contribute}>
              {pending ? copy("Contributing…") : copy("Contribute")}{pending && <RiLoader4Line size={18} className="sl-spin" aria-hidden="true" />}
            </button>}
        </PinnedBar>
      </div>
    );
  }

  const appendix = (
    <>
      {/* [C3] The XLM vault (CB76) stays reachable from the USDC one: its pool, proposals, partner payouts and history.
          Only where the USDC vault is the viewer's current vault: a guardian or partner who opened it by its key still
          has CB76 as their current vault, so it is not "earlier" for them. */}
      {vaultKey === "usdc-v4" && contributeOffered ? <section className={styles.payoutDisclosure} aria-labelledby="legacy-v4-title" style={{ padding: "14px 16px", marginTop: 8 }}>
        <h2 id="legacy-v4-title" style={{ fontSize: 14 }}>{copy("Earlier Disaster Vault · Testnet")}</h2>
        <p>{copy("Its pool, proposals, partner payouts and history stay on its earlier Testnet contract. Nothing moves to the USDC vault.")}</p>
        <Link className={styles.receiptLink} href="/vault/legacy-v4">
          <div><strong>{copy("Review the earlier vault, its proposals and guardian controls")}</strong><span>{copy("Separate pool · Testnet · archived")}</span></div>
          {Ico.link({ size: 17, c: "var(--sl-primary)" })}
        </Link>
      </section> : null}
      <section className={styles.payoutDisclosure} aria-labelledby="legacy-d3-title" style={{ padding: "14px 16px", marginTop: 8 }}>
        <h2 id="legacy-d3-title" style={{ fontSize: 14 }}>{copy("Original D3 pool")}</h2>
        <p>{copy("The original D3 balance, recent contribution history, and any unsettled proposals remain on their original contract. No funds or obligations move to v4.")}</p>
        <Link className={styles.receiptLink} href="/vault/legacy-d3">
          <div><strong>{copy("Review original D3 balance, history and guardian controls")}</strong><span>{copy("Separate pool · legacy proposals · recent activity")}</span></div>
          {Ico.link({ size: 17, c: "var(--sl-primary)" })}
        </Link>
      </section>
      <details className={styles.evidenceAppendix}>
        <summary>{copy("Historical deployment trail, before D3")}</summary>
        <section className={styles.detailCard}>
          <p>{copy("This trail belongs to the legacy single-admin deployment. Its funds and transactions are separate from the current v4 pool.")}</p>
          {TRAIL.map((tx) => (
            <a key={tx.hash} href={`${EXPLORER}/tx/${tx.hash}`} target="_blank" rel="noopener noreferrer" className={styles.eventLink}>
              <span>{viewerDollarsOnly && "plain" in tx ? tx.plain : tx.step}</span>
              {Ico.link({ size: 13, c: "var(--sl-primary)" })}
            </a>
          ))}
          <a className={styles.eventLink} href={`${EXPLORER}/contract/${LEGACY_DISASTER_CONTRACT}`} target="_blank" rel="noopener noreferrer">
            {copy("Historical Disaster contract")} ↗
          </a>
        </section>
      </details>
      <details className={styles.evidenceAppendix}>
        <summary>{copy("Other Salapi Testnet contracts")}</summary>
        <section className={styles.detailCard}>
          {CONTRACTS.map((contract) => (
            <a key={contract.id} className={styles.eventLink} href={`${EXPLORER}/contract/${contract.id}`} target="_blank" rel="noopener noreferrer">
              <span>{contract.name}</span>
              {Ico.link({ size: 13, c: "var(--sl-primary)" })}
            </a>
          ))}
          <Link className={styles.eventLink} href="/docs">{copy("Read the documentation")} ↗</Link>
        </section>
      </details>
      <DeferredDetails className={styles.evidenceAppendix} summary={copy("Cause escrow evidence · D4")}
        note={<p className={styles.amountNote}>{copy("Causes use their own escrow and proof approvals. They do not use the D3 pool rules for the 20-ledger wait or spending cap.")}</p>}>
        <CampaignEvidence />
      </DeferredDetails>
      <details className={styles.evidenceAppendix}>
        <summary>{copy("Recurring cause rules · D5")}</summary>
        <p className={styles.amountNote}>{copy(viewerDollarsOnly ? "Testnet contributions fill scheduled stage targets in order. Each fully funded stage can be released after its due date when public proof has two approvals from its three configured reviewer wallets. After final review, donors can reclaim allocations to stages that have not released; released stages stay paid. The creator share is fixed at creation and is not a platform fee. Testnet receipts do not prove real-world delivery." : "Testnet XLM contributions fill scheduled stage targets in order. Each fully funded stage can be released after its due date when public proof has two approvals from its three configured reviewer wallets. After final review, donors can reclaim allocations to stages that have not released; released stages stay paid. The creator share is fixed at creation and is not a platform fee. Testnet receipts do not prove real-world delivery.")}</p>
        <section className={styles.detailCard}>
          <a className={styles.eventLink} href={`${EXPLORER}/contract/CDI6V4XTDDDAVW5GLJE6JOZ4AZO3TWCUJ54ZWYOTQFUNX4HXIJVPKK24`} target="_blank" rel="noopener noreferrer">
            <span>{copy("Recurring-campaign v5 · Testnet contract")}</span>
            {Ico.link({ size: 13, c: "var(--sl-primary)" })}
          </a>
          <Link className={styles.eventLink} href="/campaigns?mode=recurring">{copy("Explore recurring causes")} {Ico.link({ size: 13, c: "var(--sl-primary)" })}</Link>
          <Link className={styles.eventLink} href="/docs">{copy("Read the documented D5 rules")} {Ico.link({ size: 13, c: "var(--sl-primary)" })}</Link>
        </section>
      </details>
    </>
  );
  // The XLM vault reads "≈ $" from the market quote with the XLM figure under it; the USDC vault is dollars, exactly:
  // one figure, no "≈", no quote (PR-10).
  const marketPool = pool?.ok && !usdc ? formatMarketValue(pool.status.balance, prices, currency) : null;
  const marketCap = pool?.ok && !usdc ? formatMarketValue(pool.status.cap, prices, currency) : null;
  const marketShare = equalShares && !usdc ? formatMarketValue(equalShares[0].toString(), prices, currency) : null;
  // `/vault/legacy-v4` is shown only to a viewer whose vault is the USDC one: owner decision (7 Dec 2026), no XLM amount
  // for that viewer, so its figures are the "≈ $" estimate, or "Value unavailable" without a quote. The guardian review
  // and partner payout controls below keep their exact XLM: guardians sign those amounts.
  const dollarsOnly = (archive || viewerDollarsOnly) && !usdc;
  const money = (units: string) => usdc ? formatUsdcList(units) : dollarsOnly ? marketOnly(formatMarketValue(units, prices, currency))
    : `${formatXlmDisplay(units)} XLM`;
  function marketOnly(value: string | null) { return value ? `≈ ${value}` : copy("Value unavailable"); }
  // Until the pool is read, each figure shimmers in its place (and says "Checking…"); a failed read says Unavailable.
  const unavailableValue = pool ? copy("Unavailable") : <span role="status" aria-busy="true" className={vault.valueLoading}><span className="sr-only">{copy("Checking…")}</span>
    <SkeletonLine width={96} height={16} /></span>;
  const causeHref = (disaster: FeaturedDisaster) => `/cause/${causeKey}-${disaster.id}`;
  const card = (disaster: FeaturedDisaster) => <DisasterCard key={disaster.id} disaster={disaster} href={causeHref(disaster)}
    raised={money(disaster.raised)} closes={closingDay(disaster, locale)} copy={copy} />;
  const tabLabels: Record<VaultTab, string> = { vault: copy("Vault"), disasters: copy("Disasters"), progress: copy("Progress"), activity: copy("Activity") };
  const onContribute = contributeOffered && !archive ? () => {
    setErr("");
    router.push("/vault/contribute");
  } : undefined;
  return (
    <div className={`${styles.screen} ${styles.disasterScreen} ${styles.prototypeVault}`}>
      <div className={styles.vaultPageHeader}>
        <button type="button" className={styles.backLink} aria-label={copy("Back")} onClick={goBack}>
          {Ico.back({ size: 18, c: "var(--sl-ink)" })}
        </button>
        {archive ? <h1>{copy("Earlier Disaster Vault")}</h1> : <h1>Disaster Vault</h1>}
        <span className={styles.headerSpacer} aria-hidden="true" />
      </div>
      {archive ? <p className={styles.amountNote} role="note" data-testid="vault-archive-note">{copy("This vault ran on an earlier Testnet contract. New contributions go to the current Disaster Vault; its guardians can still settle proposals and pay partners here.")}</p> : null}
      <div className={`${vault.segmented} ${vault.fourTabs}`} role="tablist" aria-label={copy("Disaster Vault sections")}>
        {VAULT_TABS.map(tab => (
          <button
            key={tab}
            id={`disaster-tab-${tab}`}
            type="button"
            role="tab"
            aria-selected={view === tab}
            aria-controls={`disaster-panel-${tab}`}
            onClick={() => selectVaultTab(tab)}
          >
            {tabLabels[tab]}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`disaster-panel-${view}`} aria-labelledby={`disaster-tab-${view}`}>
        {view === "vault" && <>
          <DisasterControls pool={pool} vaultKey={vaultKey} onRefresh={refresh} tab="balance" plainCauseLabel={plainCauseLabel} onContribute={onContribute} />
          {/* Source Vault44: a running disaster shows only while one runs; cause discovery lives on /causes. */}
          {featured ? <section className={vault.now} aria-labelledby="disaster-now-title">
            <h2 id="disaster-now-title"><span aria-hidden="true" />{copy("Happening now · {n}").replace("{n}", String(disasters.length))}</h2>
            {card(featured)}
          </section> : null}
        </>}

        {view === "disasters" && <section className={vault.now} aria-label={copy("Disasters")}>
          {!featuredResponse ? <SkeletonRows label={copy("Checking…")} rows={2} />
            : !featuredResponse.ok ? <p role="status" className={styles.amountNote}>{copy(featuredResponse.error)}</p>
              : disasters.length ? disasters.map(card)
                : <div className={`${parts.card} ${vault.noneCard}`}>
                  <p>{copy("No disaster is running right now.")}</p>
                  <Link className={`${parts.button} ${parts.primary}`} href="/create?category=Disaster%20relief">{copy("Create an urgent cause")}<RiArrowRightSLine size={18} aria-hidden="true" /></Link>
                </div>}
        </section>}

        {view === "progress" && <>
          <h2 className={vault.sectionTitle}>{copy("Money sent")}</h2>
          {/* Row H: one row per running disaster. Its vault share has not been sent (no aid group has been paid), so a
              row says where it will go and where the proof will show, with no amount and no date past the cause's own. */}
          {disasters.length ? <ul className={`${parts.card} ${vault.sentList}`}>
            {disasters.map(disaster => {
              const closes = closingDay(disaster, locale);
              return <li key={disaster.id}>
                <Link className={vault.sentRow} href={causeHref(disaster)}>
                  <MediaImg src={disaster.coverSrc} className={vault.sentThumb} alt="" sizes="40px" maxWidth={128} />
                  <span>
                    <span className={vault.sentHead}><strong>{disaster.title}</strong>{closes ? <small>{copy("Closes {date}").replace("{date}", closes)}</small> : null}</span>
                    <small>{copy("When the Salapi team pays out, its share of the vault goes to two aid groups. The transfer proof will show here.")}</small>
                  </span>
                </Link>
                <FeaturedPartnerStatus reference={disaster.id} vaultKey={vaultKey} />
              </li>;
            })}
          </ul> : null}
          <DisasterControls pool={pool} vaultKey={vaultKey} onRefresh={refresh} tab="progress" plainCauseLabel={plainCauseLabel} />
          <h2 className={vault.sectionTitle}>{copy("Updates from aid groups")}</h2>
          <p className={`${parts.card} ${vault.updatesEmpty}`}><RiCameraLine size={20} aria-hidden="true" />{copy("No updates yet. Aid groups invited by Salapi will post photos, videos and receipts here.")}</p>
          <section className={`${parts.card} ${vault.payCard}`} aria-labelledby="payout-info-title">
            <h2 id="payout-info-title">{copy("How the vault pays out")}</h2>
            <p>{copy("Cause donations add a 1% fee to this pool. When a disaster strikes, 20% of it goes to two partners working on that disaster.")}</p>
            <div className={vault.payRows}>
              <div><span>{copy("In the pool")}</span><strong>{pool?.ok ? <TwoLine main={marketPool ? `≈ ${marketPool}` : money(pool.status.balance)} sub={marketPool && !dollarsOnly ? `${formatXlmDisplay(pool.status.balance)} XLM` : undefined} /> : unavailableValue}</strong></div>
              <div><span>{copy("Goes to one disaster (20%)")}</span><strong>{pool?.ok ? <TwoLine main={marketCap ? `≈ ${marketCap}` : money(pool.status.cap)} sub={marketCap && !dollarsOnly ? `${formatXlmDisplay(pool.status.cap)} XLM` : undefined} /> : unavailableValue}</strong></div>
              {/* Source "Each of its two NGOs": one figure, or "a and b" when the halves read differently at two decimals.
                  The odd stroop to the second wallet stays in the guardian review, which is exact. */}
              <div><span>{copy("Each of its two partners")}</span><strong>{equalShares ? <TwoLine main={marketShare ? `≈ ${marketShare}` : dollarsOnly ? copy("Value unavailable") : vaultShareLabel(equalShares[0], equalShares[1], copy("and"), asset)}
                sub={marketShare && !dollarsOnly ? vaultShareLabel(equalShares[0], equalShares[1], copy("and")) : undefined} /> : unavailableValue}</strong></div>
            </div>
          </section>
          {pool && !pool.ok ? <p role="status" className={styles.amountNote}>{pool.error}</p> : null}
          <DisasterNgoDirectory />
          {pool?.ok && (guardian || partnerLink) ? <div className={vault.guardian}>
            <DisasterPartnersV4 pool={pool} vaultKey={vaultKey} onRefresh={refresh} guardian={guardian}
              initialReference={partnerLink ?? featured?.id ?? null} scrollToOnLoad={!!partnerLink} partnerPath={vaultPartnerPath(vaultKey, rollout)} />
          </div> : null}
          {guardian ? <details className={`${styles.controlsDisclosure} ${vault.guardian}`} onToggle={(event) => setControlsOpen(event.currentTarget.open)}>
            <summary>{copy("On-chain approvals and guardian controls")}</summary>
            {controlsOpen ? <DisasterControls pool={pool} vaultKey={vaultKey} onRefresh={refresh} publicProof={appendix} tab="vault"
              plainCauseLabel={plainCauseLabel} /> : null}
          </details> : null}
        </>}

        {view === "activity" && <DisasterControls pool={pool} vaultKey={vaultKey} onRefresh={refresh} publicProof={appendix} tab="activity"
          plainCauseLabel={plainCauseLabel} />}
      </div>
      <footer className={styles.footer}>
        <PoweredByStellar />
      </footer>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { RiArrowLeftSLine, RiArrowRightSLine, RiCameraLine, RiHandHeartLine, RiLoader4Line, RiMoneyDollarCircleLine, RiTimeLine, RiWallet3Line } from "@remixicon/react";
import { useGoBack } from "@/lib/ui/useGoBack";
import { useOnePageFit } from "@/lib/ui/useOnePageFit";
import { useExitFlow } from "@/lib/ui/useExitFlow";
import { amountInput } from "@/lib/ui/amount-input";
import { takeKept, useAddMoney } from "@/lib/ui/come-back";
import { useLocalAmount } from "@/lib/ui/useLocalAmount";
import TypeInRow from "@/components/wallet/TypeInRow";
import { FLOW_EXITS } from "@/lib/flow-exit";
import { VAULT_TABS, vaultTabFromParams, type VaultTab } from "@/lib/vault-flow";
import { disasterV4State, disasterV4Contribute, type disasterV4PartnerAssignment } from "@/app/disaster-v4-actions";
import { partnerWalletPath, VAULT_FACTS, VAULT_HIDDEN, vaultPartnerPath, type VaultKey } from "@/lib/vault-key";
import { deadlineDay, disasterStatus, lastFeaturedDisaster, takesDonations, readFeaturedDisaster, FEATURED_DISASTER_UNAVAILABLE, type FeaturedDisaster, type FeaturedDisasterResult } from "@/lib/featured-disaster";
import { useT } from "@/components/I18nProvider";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { disasterVaultCopy } from "@/lib/i18n/disaster-vault";
import { Ico, PoweredByStellar } from "@/components/ui/kit";
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { formatMarketValue, validateMarketPrices } from "@/lib/market-prices";
import { marketUsdToStroops } from "@/lib/money";
import { spendingUsdc, useSpendingBalance } from "@/lib/ui/useSpendingBalance";
import type { AvailableBalance } from "@/lib/available-balance";
import { isInsufficientBalance, NETWORK_FEE_ESTIMATE_STROOPS, spendLimit, spendShortfall } from "@/lib/spend-check";
import { balanceMessage } from "@/lib/i18n/insufficient-balance";
import { shortfallLine as lineForShortfall, usdcShortfallLine, type ShortfallFigures, type UsdcShortfallFigures } from "@/lib/ui/shortfall-line";
import { formatUsdcAvailable, formatUsdcExact, formatUsdcList, usdCentsToUsdcUnits, USDC_UNITS_PER_DOLLAR } from "@/lib/usdc-money";
import { isUsdcShortfall, usdcSpendCheck, type UsdcSpendingBalance } from "@/lib/usdc-spend-check";
import { VAULT_CHANGED } from "@/lib/vault-usdc";
import { rememberVaultContribution, VAULT_GIFT_EVENT } from "@/lib/vault-confirmed-contributions";
import DisasterControls from "@/components/DisasterControls";
import { useScrolled } from "./AccountKit";
import DisasterPartnersV4 from "@/components/DisasterPartnersV4";
import { FieldHint, ListRow, PinnedBar, Rows, ScreenHeaderBar, ShortDoodle, VaultContributionReceipt, vaultPartStyles as parts } from "@/components/VaultParts";
import MediaImg from "@/components/ui/MediaImg";
import { AidGroupsLine, DisasterPager, IllustrationChip, MediaCount, NewsLine, OpenDisasterCard, ShowcaseNewsCard, ShowcaseVideo } from "@/components/vault/DisasterShowcase";
import show from "@/components/vault/DisasterShowcase.module.css";
import { VaultNewsPending, vaultNewsSlots } from "@/components/vault/VaultPoolPending";
import { disasterShowcase, showcaseLocale, type DisasterShowcase } from "@/lib/disaster-showcase";
import { localizeSeedCause } from "@/lib/i18n/cause-seed-content";
import styles from "./VaultsRevamp.module.css";
import vault from "./VaultScreen.module.css";
import donate from "./PrototypeDonationScreen.module.css";
import { useUnresolvedSubmission } from "@/lib/ui/useUnresolvedSubmission";
import { findOwnVaultContribution } from "@/lib/ui/wallet-activity-read";
import { knownOwner, readCached, vaultPoolKey, writeCached } from "@/lib/ui/private-cache";
import { privateCacheOwner } from "@/lib/ui/private-read";
import SubmissionStatusPanel from "@/components/ui/SubmissionStatusPanel";
import AmountTapArea from "@/components/ui/AmountTapArea";
import { SkeletonRows } from "@/components/ui/LoadingSkeleton";
import { supabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { useXlmDollarsOnly } from "@/components/XlmDisplayProvider";
import { useWebView } from "@/components/WebView";
import WebVault from "@/components/web/WebVault";
import MoneyFlow, { MONEY_SLOT, MoneyLine } from "@/components/ui/MoneyFlow";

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
/** A computer, as the web version's CSS asks (app/globals.css). */
const COMPUTER = "(min-width:1024px) and (pointer:fine)";
function watchComputer(onChange: () => void) {
  const query = window.matchMedia(COMPUTER);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
type Pool = Awaited<ReturnType<typeof disasterV4State>>;
type FeaturedResponse = FeaturedDisasterResult;
/** `balance` is the pool read after the write: undefined while that read runs, null if it failed. */
type Done = { link: string; hash: string; amountStroops: string; amountUsd: string; asset?: "USDC"; balance?: string | null };
/** The server's answer for one amount (it adds the network fee and rereads the wallet); a new amount clears it. */
type ServerShortfall = ShortfallFigures & { amount: string };
/** The USDC vault's server answer for one amount: which line blocks it (USDC, its trustline, or the XLM fee). */
type ServerUsdcShortfall = UsdcShortfallFigures & { amount: string };

/** The amount's dollar text, as integer cents (no floating point). A local amount can make more than the six digits the
 *  field takes in dollars: read all the same, so it is answered by the balance and not by nothing. */
function centsOf(text: string): number | null {
  if (!/^\d{1,12}(?:\.\d{0,2})?$/.test(text)) return null;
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
  // The viewer's own reference, not this disaster's: it is the one that lets a partner in.
  const partnerLink = useSearchParams().get("partner");
  const [result, setResult] = useState<PartnerAssignmentResult | null>(null);
  useEffect(() => {
    // A GET, not the Server Action: Server Actions run one at a time, so this read waited for the pool's to finish.
    const request = new AbortController();
    void readPartnerAssignment(reference, vaultKey, request.signal).then(value => { if (!request.signal.aborted) setResult(value); });
    return () => request.abort();
  }, [reference, vaultKey]);

  const assignment = result?.ok ? result.assignment : null;
  // Board H3: the panel shows once the disaster has its partners; until then the Money sent row says what happens.
  if (!assignment && !(result?.ok && result.released)) return null;
  return <section className={vault.partners} aria-label="Assigned disaster response partners">
    <h3>{copy("Assigned partners")}</h3>
    {result?.ok && result.released ? <p role="status">{copy("The two-wallet payout for this response has already been released.")}</p>
      : !assignment ? null
            : <div className={vault.partnerCols}>
              {[assignment.first, assignment.second].map((wallet, index) => {
                const accepted = index === 0 ? assignment.first_accepted : assignment.second_accepted;
                return <Link key={wallet} className={vault.partnerCol} href={partnerWalletPath(wallet, partnerLink)}>
                  <span className={vault.partnerColTop}><span className={vault.partnerMark} aria-hidden="true">{index + 1}</span><RiArrowRightSLine size={18} aria-hidden="true" /></span>
                  <strong>{copy("Partner wallet {n}").replace("{n}", String(index + 1))}</strong>
                  <small>{wallet.slice(0, 7)}…{wallet.slice(-5)}</small>
                  <b data-accepted={accepted}>{accepted ? copy("Accepted") : copy("Pending")}</b>
                </Link>;
              })}
            </div>}
  </section>;
}

/** The reference guardians assign partners under: the bare cause number, as every v2 and v3 assignment on chain uses, and
 *  the full route id for a v4 cause, whose numbers start again at 1. */
function partnerReference(disaster: FeaturedDisaster) {
  return disaster.routeId.startsWith("v4-") ? disaster.routeId : disaster.id;
}

/** Where the vault's share is in its path; only the first step has happened for any disaster so far. */
function DisasterSteps({ copy }: { copy: (phrase: string) => string }) {
  return <ol className={vault.steps} aria-label={copy("Steps")}>
    <li aria-current="step"><span><RiHandHeartLine size={14} aria-hidden="true" /></span>{copy("Donations")}</li>
    <li><span><RiMoneyDollarCircleLine size={14} aria-hidden="true" /></span>{copy("Money sent")}</li>
    <li><span><RiCameraLine size={14} aria-hidden="true" /></span>{copy("Updates")}</li>
  </ol>;
}

/** Row H (owner, 12 Dec 2026; boards H1 and H2): one running disaster cause, opening its cause page. Its donations go
 *  to its own beneficiary by stage; the vault's share is separate and shows on Progress. No goal or progress bar. */
function DisasterCard({ disaster, href, raised, status, copy, showcase }: {
  disaster: FeaturedDisaster; href: string; raised: string; status: string | null; copy: (phrase: string) => string;
  /** Row I (boards I2, I3): an illustrated disaster's full card, its clip as the banner, its news and aid groups. */
  showcase: DisasterShowcase | null;
}) {
  // "$60.76 raised" in the reader's word order, the amount bold and the rest muted.
  const [beforeAmount, afterAmount = ""] = copy("{amount} raised").split("{amount}");
  const donors = disaster.donors === null ? null
    : disaster.donors === 1 ? copy("1 donor") : copy("{n} donors").replace("{n}", String(disaster.donors));
  const body = <div className={vault.dBody}>
      {disaster.organizer || status ? <div className={vault.dMeta}>
        {/* A live cause is made by a user, so its chip is the organizer's photo or initial, never the Salapi team's mark. */}
        {disaster.organizer ? <span className={vault.dBy}>{disaster.organizerPhoto
          // eslint-disable-next-line @next/next/no-img-element -- the organizer's 256 px public photo (lib/public-account-photo.ts)
          ? <img className={show.face} src={disaster.organizerPhoto} alt="" />
          : <i aria-hidden="true">{disaster.organizer[0].toUpperCase()}</i>}
          <span>{copy("By {name}").replace("{name}", `@${disaster.organizer}`)}</span></span> : <span />}
        {status ? <span className={vault.dCloses}><RiTimeLine size={14} aria-hidden="true" />{status}</span> : null}
      </div> : null}
      <div><h3 className="sl-cause-title">{disaster.title}</h3><p className={vault.place}>{disaster.location}</p></div>
      {showcase ? <NewsLine news={showcase.news[0]} /> : null}
      <DisasterSteps copy={copy} />
      {showcase ? <AidGroupsLine showcase={showcase} copy={copy} /> : null}
      <p className={vault.dRaised}><span>{beforeAmount}<strong>{raised}</strong>{afterAmount}</span>{donors ? <span>{donors}</span> : null}</p>
    </div>;
  if (!showcase) return <Link className={vault.dCard} href={href}>
    <MediaImg src={disaster.coverSrc} className={vault.dCover} alt="" sizes="(max-width: 639px) 92vw, (pointer: coarse) 92vw, 380px" minWidth={384} />
    {body}
  </Link>;
  // The sound switch is a button, so the card is an article under one stretched link, not a link holding a button.
  return <article className={`${vault.dCard} ${show.card}`}>
    <div className={show.banner}>
      <ShowcaseVideo showcase={showcase} copy={copy} />
      <IllustrationChip copy={copy} />
      <MediaCount showcase={showcase} copy={copy} />
    </div>
    {body}
    <Link className={show.stretch} href={href} aria-label={disaster.title} />
  </article>;
}

export default function TransparencyScreen({ vaultKey, initialPhase = "view", from, harnessBalance = null, harnessUsdc = null, archive = false,
  contribute: contributeOffered = true, rollout = false }: {
  /** The vault this screen reads and acts on, chosen by the server route [C3]; never a contract id. */
  vaultKey: VaultKey;
  initialPhase?: "view" | "amount"; from?: string;
  /** Dev/CI E2E harness only (the route passes null in production): a set spendable balance instead of the wallet read. */
  harnessBalance?: AvailableBalance | null;
  /** Dev/CI E2E harness only: a set USDC line (`salapi_e2e_usdc`) beside `harnessBalance`, the XLM fee balance. */
  harnessUsdc?: UsdcSpendingBalance | null;
  /** `/vault/legacy-v4`: the XLM vault once the viewer's current vault is the USDC one. It takes no contributions. */
  archive?: boolean;
  /** Whether this is the viewer's current vault, the only one Contribute goes to [C9]. */
  contribute?: boolean;
  /** Whether the USDC rollout is on for this request (`preview` or `default`). While it is off, CB76 reads exactly as
   *  before: "Cause v2 #N" fee rows and `/vault?partner=` acceptance links. */
  rollout?: boolean;
}) {
  const scrolled = useScrolled();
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
  // The web version (owner, 16 Dec 2026): the main vault also draws WebVault beside its phone screen, and CSS shows the
  // one that fits (app/globals.css). Once this browser is known to be a computer or not (null until then, the server
  // included), the other is dropped, so the pool and its feed are read once, not twice. The earlier vault keeps its phone screen.
  const webLayout = useWebView() && !archive;
  const computer = useSyncExternalStore(watchComputer, () => window.matchMedia(COMPUTER).matches, () => null);
  const goBack = useGoBack(initialPhase === "amount" ? (from ?? "/vault") : "/");
  const exitFlow = useExitFlow();
  const spending = useSpendingBalance(initialPhase === "amount" ? "/api/account/spending" : null, harnessBalance);
  const [pool, setPool] = useState<Pool | null>(() => keptPool(vaultKey));
  // The news this page last read is drawn at once and stays still; a first read comes into focus in place (.sl-arrive).
  const [featuredResponse, setFeaturedResponse] = useState<FeaturedResponse | null>(() => lastFeaturedDisaster(causeKey));
  const [newsArrive] = useState(() => lastFeaturedDisaster(causeKey) ? "" : " sl-arrive");
  // Owner decision (14 Dec 2026, mockup "usulan 2"), a deviation from source VaultContribute45: Contribute opens a Review
  // step copied from Review donation, and only its Confirm sends.
  const [phase, setPhase] = useState<"view" | "amount" | "review" | "done">(initialPhase);
  const [controlsOpen, setControlsOpen] = useState(false);
  // The amount starts empty; back from adding money it is what was left (src/lib/comeBack.ts useKept).
  // The USDC vault's is typed in the Currency setting (K10, lib/ui/useLocalAmount): `typed.text` is what the field holds,
  // and `amount` the exact dollars it makes, which is all this screen checks, shows and sends.
  const [left] = useState(() => initialPhase === "amount" ? takeKept("/vault/contribute") : null);
  const typed = useLocalAmount(usdc, left ?? undefined);
  const amount = typed.usd;
  const editAmount = (next: string) => {
    if (typed.accepts(next, text => /^\d{0,6}(?:\.\d{0,2})?$/.test(text))) { typed.edit(next); setErr(""); }
  };
  const figure = amountInput(typed.text, typed.local, editAmount);
  const [serverShortfall, setServerShortfall] = useState<ServerShortfall | null>(null);
  const [serverUsdcShortfall, setServerUsdcShortfall] = useState<ServerUsdcShortfall | null>(null);
  // Add money goes through the Top up mark (this path with its query), so Top up comes back by popping to it, and the
  // typed amount is handed back once.
  const addMoney = useAddMoney(() => typed.carried);
  const [done, setDone] = useState<Done | null>(null);
  const [err, setErr] = useState("");
  const [transitionPending, start] = useTransition();
  const pending = transitionPending || submission.locked;
  // A Contribute whose answer was lost (the page, the popup or the connection ended mid-send) is looked up in this
  // wallet's own Activity: a contribution to this vault since it started, which Testnet then confirms.
  const vaultContract = pool?.ok ? pool.contractId : null;
  const findContribution = vaultContract ? (record: { action: string; startedAt: number }) =>
    record.action === "contribute" ? findOwnVaultContribution(vaultContract, record.startedAt) : Promise.resolve(null) : undefined;
  // Vault, Disasters and Progress are one screen each (lib/ui/useOnePageFit.ts); Activity is a list and scrolls.
  const panelRef = useRef<HTMLDivElement>(null);
  const onePage = phase === "view" && view !== "activity";
  useOnePageFit(panelRef, onePage, view);
  // Row I: an illustrated disaster is known by its chain title (lib/disaster-showcase.ts); every card then reads the
  // illustration's title, place and photo, as the cause page does (lib/i18n/cause-seed-content.ts).
  const feed = featuredResponse?.ok ? featuredResponse.disasters : [];
  const showcases = new Map(feed.map(item => [item.routeId, disasterShowcase({ routeId: item.routeId }, item.title)]));
  const disasters = feed.map(item => localizeSeedCause({ routeId: item.routeId }, item, locale));
  const featured = disasters[0] ?? null;
  const guardian = isGuardian(pool);
  const partnerLink = searchParams.get("partner");
  // Every pool read is kept for the next visit, the one after this screen's own Contribute too (owner decision 7, 10 Dec
  // 2026): Done opens /vault on the balance read after the write. A read that started before a money write (any tab)
  // dropped the key is never kept (lib/ui/private-cache.ts), so a balance from before the write is never drawn.
  // Reads the pool and the running disaster; answers the pool balance it read (null when that read failed).
  const readVault = useCallback(async () => {
    // The pool (with the viewer's guardian role) is a Server Action; the running disaster is a public GET. Server
    // Actions run one at a time, so the feed is not one of them: each section fills as soon as its own read finishes.
    // [C19] The disasters from the causes whose fees fund this vault (Cause v2 for CB76, both USDC deployments for usdc-v4).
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
  // Owner (13 Dec 2026): the pool moves as soon as money comes in, as the landing's figures do. Every confirmed gift (a
  // vault contribution, or a cause donation with its 1% on the way) moves the landing's one-row snapshot
  // (lib/server/landingStats.ts); followed here over Supabase Realtime as Home does, it reads the pool again at once and
  // the balance rolls (MoneyFlow). `liveAt` has Activity read its list and month total again too.
  const [liveAt, setLiveAt] = useState("");
  useEffect(() => {
    if (!supabaseConfigured()) return;
    const supabase = createSupabaseBrowser();
    const channel = supabase.channel("vault-live-pool")
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "landing_stats_snapshot" }, payload => {
        const at = String((payload.new as { as_of?: unknown } | null)?.as_of ?? "");
        if (!at) return;
        setLiveAt(at);
        void refresh();
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [refresh]);
  // The same for a gift made in the web version's Contribute popup over this page, without waiting for Realtime.
  useEffect(() => {
    const gift = () => { setLiveAt(new Date().toISOString()); void refresh(); };
    window.addEventListener(VAULT_GIFT_EVENT, gift);
    return () => window.removeEventListener(VAULT_GIFT_EVENT, gift);
  }, [refresh]);

  // Amount step: USD typed by the person, its live XLM estimate, and their balance.
  const quote = validateMarketPrices(prices);
  const usdPerXlm = quote.status === "unavailable" ? null : quote.assets.xlm.prices.usd;
  const cents = centsOf(amount);
  const amountStroops = usdPerXlm && cents !== null && cents > 0 ? marketUsdToStroops(amount, usdPerXlm) : null;
  const oneDollarStroops = usdPerXlm ? marketUsdToStroops("1", usdPerXlm) : null;
  // Spendable is the native balance less Stellar's minimum reserve and liabilities (/api/account/spending).
  // While a money write is read again (`checking`, lib/ui/useOwnedAccountRead.ts) the figures show the balance from before
  // it, dimmed, so they stay and then roll; Review contribution and Contribute stay off until it is confirmed.
  const checking = spending.status === "loading" && !!spending.checking;
  const spendingShown = spending.status === "ready" ? spending.value : spending.checking;
  const spendable = spendingShown ? spendingShown.balance : null;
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
  const usdcLine = usdc && spendingShown ? harnessBalance ? harnessUsdc : spendingUsdc(spendingShown) : null;
  const usdcAvailable = usdcLine ? BigInt(usdcLine.availableUnits) : null;
  const amountUnits = usdc && cents !== null && cents > 0 ? usdCentsToUsdcUnits(BigInt(cents)) : null;
  // Salapi pays the network fee (FEE-SPONSORSHIP.md): the contributor's XLM is not checked for it, and the fee row says so.
  const feeSponsored = usdc && spendingShown?.networkFeeSponsored === true;
  const usdcFee = feeSponsored ? 0n : serverUsdcShortfall?.feeStroops ? BigInt(serverUsdcShortfall.feeStroops) : NETWORK_FEE_ESTIMATE_STROOPS;
  const usdcCheck = (() => {
    if (amountUnits === null || !usdcLine || !spendable) return null;
    // A figure the rule cannot read (past i64) is no answer here; the server checks again before anything is signed.
    try { return usdcSpendCheck({ amountUnits, usdc: usdcLine, xlm: spendable, feeStroops: usdcFee }); } catch { return null; }
  })();
  const usdcGap: UsdcShortfallFigures | null = !usdc || cents === null || cents < 100 ? null
    : (usdcCheck && !usdcCheck.ok ? usdcCheck : null) ?? (serverUsdcShortfall?.amount === typed.text ? serverUsdcShortfall : null);
  const usdcBlocked = !!usdcLine && (!usdcLine.trustline || !usdcLine.authorized);
  const usdcShort = !!usdcLine && !usdcBlocked && usdcAvailable !== null && usdcAvailable < USDC_UNITS_PER_DOLLAR;
  const usdcAmountError = amount === "" || cents === null ? null : cents < 100 ? "too-small" as const : usdcGap ? "insufficient" as const : null;
  const usdcLineText = usdcGap ? usdcShortfallLine(locale, usdcGap,
    { balanceLine: limit => copy("That is more than your Salapi balance of {amount}.").replace("{amount}", () => typed.limit(usdcGap.availableUnits, limit)) }) : null;
  // A quick amount above the USDC available is off; the XLM fee is its own line, so it never takes a preset away.
  const presetOff = (value: string) => usdc ? usdcAvailable !== null && BigInt(value) * USDC_UNITS_PER_DOLLAR > usdcAvailable : presetOffXlm(value);
  const canContribute = contributeOffered && !checking && (usdc
    ? !pending && pool?.ok === true && cents !== null && cents >= 100 && usdcAmountError === null && amountUnits !== null && !!usdcLine && !!spendable
    : canContributeXlm);

  // Review holds the exact dollars; back on the amount, a local one follows the rate again.
  function toAmount() { typed.release(); setPhase("amount"); }

  function contribute() {
    if (!canContribute) return;
    const amountUsd = amount.endsWith(".") ? amount.slice(0, -1) : amount;
    start(async () => {
      setErr("");
      try {
        const result = await submission.run(() => disasterV4Contribute({ amountUsd, vaultKey }), "contribute");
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
          setServerUsdcShortfall({ amount: typed.text, reason: result.reason, availableUnits: result.availableUnits,
            xlmAvailableStroops: result.xlmAvailableStroops, feeStroops: result.feeStroops });
          toAmount();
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
          setPhase("amount");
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
    // without one, a tab switch drops the partner link as before, unless the Vault is hidden: then it is all that opens
    // this page for the partner, on a reload too.
    if (!VAULT_HIDDEN && !params.has("vault")) params.delete("partner");
    params.set("tab", tab);
    const query = params.toString();
    // Owner (13 Dec 2026, "motion ... ga smooth"): a tab is a view this screen reads in the browser, so it switches at
    // once (Next keeps useSearchParams in step with replaceState) instead of waiting for the server to answer the query.
    window.history.replaceState(null, "", `${basePath}${query ? `?${query}` : ""}`);
  }
  const finish = () => {
    setDone(null);
    // Done pops back to the screen that opened Contribute (the vault, an NGO) instead of stacking it again, so
    // Back from there never reopens Contribute (prototype: the receipt replaced Contribute, Done went back).
    if (initialPhase === "amount") exitFlow(FLOW_EXITS.vault(from ?? "/vault?tab=activity"), { refresh: true });
    else setPhase("view");
  };

  if (phase === "done" && done) {
    // Board J1 (owner, 13 Dec 2026): once the read after the write has answered, the receipt follows the pool as the
    // Realtime reads above move it (a read that started before the write never takes it below that answer).
    const livePool = pool?.ok ? pool.status.balance : null;
    const receiptBalance = typeof done.balance === "string" && livePool !== null && BigInt(livePool) > BigInt(done.balance) ? livePool : done.balance;
    return (
      <div className={parts.flowHost} data-testid="vault-contribute-done">
        <SubmissionStatusPanel guard={submission} onRefresh={refresh} findTransaction={findContribution} />
        <VaultContributionReceipt hash={done.hash} link={done.link} amountStroops={done.amountStroops} amountUsd={done.amountUsd}
          vaultBalanceStroops={receiptBalance} onDone={finish} asset={done.asset} fresh />
      </div>
    );
  }
  if (phase === "review") {
    // The live Review donation (CauseV2DonationScreen) with the vault as the one destination: the vault takes the whole
    // amount, so there are no fee rows and no "Donate anonymously" box.
    const total = `$${((cents ?? 0) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const localTotal = amountUnits !== null ? typed.estimate(amountUnits) : null;
    const balanceText = usdc ? (usdcLine ? formatUsdcAvailable(usdcLine.availableUnits) : "")
      : balanceUsd ? `≈ ${balanceUsd}` : available !== null ? `${formatXlmDisplay(available.toString())} XLM` : "";
    const note = usdc ? amountUnits !== null ? copy(feeSponsored ? "You send {usdc} USDC on Stellar Testnet. Network fee · Paid by Salapi."
      : "You send {usdc} USDC on Stellar Testnet.").replace("{usdc}", formatUsdcExact(amountUnits).slice(1)) : null
      : amountStroops !== null ? `≈ ${formatXlmDisplay(amountStroops.toString(), 2)} XLM` : null;
    return (
      <div className={`${donate.screen} ${donate.review}`} data-one-page="" data-testid="vault-contribute-review">
        <SubmissionStatusPanel guard={submission} onRefresh={refresh} findTransaction={findContribution} />
        <header className={donate.header}>
          <button type="button" aria-label={copy("Back")} disabled={pending} onClick={() => { if (!pending) toAmount(); }}>
            <RiArrowLeftSLine size={20} aria-hidden="true" /></button>
          <div className={donate.headerText}><h1>{copy("Review contribution")}</h1><p>{copy("Disaster Vault")}</p></div>
        </header>
        <div className={donate.total}><strong>{total}</strong><span>{copy("You pay")}{localTotal ? ` · ${localTotal}` : null}</span></div>
        <h2 className={donate.groupLabel}>{copy("From")}</h2>
        <section className={donate.breakdown}><div className={donate.row}>
          <span className={donate.rowIcon} aria-hidden="true"><RiWallet3Line size={20} /></span>
          <span className={donate.rowMain}><strong>{copy("Salapi balance")}</strong>
            {balanceText ? <small><MoneyLine line={copy("{balance} available").replace("{balance}", MONEY_SLOT)} value={balanceText} checking={checking} /></small> : null}</span>
        </div></section>
        <h2 className={donate.groupLabel}>{copy("To")}</h2>
        <section className={`${donate.breakdown} ${donate.causeReceives}`}><div className={donate.row}>
          <span className={`${donate.rowIcon} ${donate.vaultIcon}`} aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element -- the vault's own drawing */}
            <img src="/prototype-ui/tile-vault.png" width={28} height={28} alt="" /></span>
          <span className={donate.rowMain}><strong>{copy("Vault receives")}</strong><small>{copy("Arrives instantly.")}</small></span>
          <strong className={donate.value}>{total}<small>100%</small></strong>
        </div></section>
        {note ? <p className={donate.escrowNote}>{note}</p> : null}
        {err ? <p className={donate.error} role="alert">{err}</p> : null}
        <PinnedBar>
          <button type="button" className={`${parts.button} ${parts.primary}`} data-testid="vault-contribute-confirm" disabled={!canContribute} aria-busy={pending || undefined} onClick={contribute}>
            {pending ? copy("Contributing…") : copy("Confirm contribution")}{pending && <RiLoader4Line size={18} className="sl-spin" aria-hidden="true" />}
          </button>
        </PinnedBar>
      </div>
    );
  }
  if (phase === "amount") {
    const balanceValue = spending.status === "loading" && !checking ? <span role="status">{copy("Checking…")}</span>
      : usdc ? (usdcLine ? <MoneyFlow value={formatUsdcAvailable(usdcLine.availableUnits)} checking={checking} /> : copy("Unavailable"))
        : balanceUsd ? <MoneyFlow value={`≈ ${balanceUsd}`} checking={checking} /> : available !== null ? <MoneyFlow value={`${formatXlmDisplay(available.toString())} XLM`} checking={checking} /> : copy("Unavailable");
    // One set of figures per vault: the USDC vault's line, or the XLM spendable rule as before.
    const isShort = usdc ? usdcShort : short;
    const empty = usdc ? usdcAvailable === 0n : available === 0n;
    const shownError = usdc ? usdcAmountError : amountError;
    const shownReason = usdc ? usdcGap?.reason : shortfall?.reason;
    const shownLine = usdc ? usdcLineText : shortfallLine;
    // Add money tops up what the amount draws on; a fee shortfall points to Salapi support, and a missing line needs Enable USDC.
    const offerAddMoney = shownError === "insufficient" && (!usdc || usdcGap?.reason === "balance");
    const localPresets = typed.presets(usdcAvailable);
    const offerEnableUsdc = usdc && (usdcGap?.reason === "no_trustline" || (!!usdcLine && !usdcLine.trustline));
    return (
      <div className={parts.flow} data-testid="vault-contribute-amount">
        <SubmissionStatusPanel guard={submission} onRefresh={refresh} findTransaction={findContribution} />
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
            <label htmlFor="disaster-contribution">{copy("Amount · USD").replace("USD", typed.code)}</label>
            <AmountTapArea className={parts.amountInput} {...figure.row}>
              <span aria-hidden="true">{typed.symbol}</span>
              <input id="disaster-contribution" inputMode="decimal" autoComplete="off" placeholder="0" disabled={pending} {...figure.field}
                style={{ width: `${figure.wide + 0.4}ch` }} />
            </AmountTapArea>
            <TypeInRow typed={typed} units={amountUnits} typing disabled={pending} onFlip={() => { typed.flip(); setErr(""); }} />
            <span className={parts.amountSub}>
              {!usdc && amountStroops !== null ? <>≈ {formatXlmDisplay(amountStroops.toString(), 2)} XLM</> : null}
              {/* A USDC contributor sees no XLM (owner decision, 7 Dec 2026); "Paid by Salapi" only while Salapi pays the fee. */}
              {feeSponsored && !shownError ? <span data-testid="vault-usdc-fee-sponsored">{copy("Network fee · Paid by Salapi")}</span>
                : usdc && !shownError ? <span aria-hidden="true">&nbsp;</span> : null}
              {shownError ? <span className={parts.amountError} role="status" data-shortfall={shownReason}>{shownError === "insufficient"
                ? shownLine : typed.minimum(copy("Enter $1 or more."))}</span> : null}
              {offerAddMoney ? <span style={{ display: "block", marginTop: 4 }}><button type="button" className={parts.link} onClick={addMoney}>{copy("Add money")}</button></span> : null}
              {offerEnableUsdc && shownError ? <span style={{ display: "block", marginTop: 4 }}><Link className={parts.link} href="/receive">{copy("Enable USDC")}</Link></span> : null}
            </span>
            <div className={parts.presets} data-local={localPresets ? "" : undefined}>
              {localPresets ? localPresets.map(({ label, text, off }) => <button key={text} type="button" aria-pressed={typed.text === text} disabled={pending || off}
                onClick={() => editAmount(text)}>{label}</button>)
                : PRESETS.map(value => <button key={value} type="button" aria-pressed={amount === value} disabled={pending || presetOff(value)}
                  onClick={() => editAmount(value)}>${value}</button>)}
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
            : <button type="button" className={`${parts.button} ${parts.primary}`} disabled={!canContribute} onClick={() => { setErr(""); if (typed.settle() === null) return; typed.hold(); setPhase("review"); }}>
              {copy("Review contribution")}<RiArrowRightSLine size={20} aria-hidden="true" />
            </button>}
        </PinnedBar>
      </div>
    );
  }

  const appendix = (
    <>
      {/* [C3] The XLM vault (CB76) stays reachable from the USDC one: its pool, proposals, partner payouts and history.
          Only where the USDC vault is the viewer's current vault: a guardian or partner who opened it by its key still
          has CB76 as their current vault, so it is not "earlier" for them. While the Vault is hidden nobody contributes, and
          the guardians who still open it need this way to CB76. */}
      {vaultKey === "usdc-v4" && (contributeOffered || VAULT_HIDDEN) ? <section className={styles.payoutDisclosure} aria-labelledby="legacy-v4-title" style={{ padding: "14px 16px", marginTop: 8 }}>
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
  // `/vault/legacy-v4` is shown only to a viewer whose vault is the USDC one: owner decision (7 Dec 2026), no XLM amount
  // for that viewer, so its figures are the "≈ $" estimate, or "Value unavailable" without a quote. The guardian review
  // and partner payout controls below keep their exact XLM: guardians sign those amounts.
  const dollarsOnly = (archive || viewerDollarsOnly) && !usdc;
  const money = (units: string) => usdc ? formatUsdcList(units) : dollarsOnly ? marketOnly(formatMarketValue(units, prices, currency))
    : `${formatXlmDisplay(units)} XLM`;
  function marketOnly(value: string | null) { return value ? `≈ ${value}` : copy("Value unavailable"); }
  const causeHref = (disaster: FeaturedDisaster) => `/cause/${disaster.routeId}`;
  const card = (disaster: FeaturedDisaster) => <DisasterCard key={disaster.routeId} disaster={disaster} href={causeHref(disaster)}
    raised={money(disaster.raised)} status={disasterStatus(disaster, locale, copy)} copy={copy} showcase={showcases.get(disaster.routeId) ?? null} />;
  const inTheNews = disasters.flatMap(disaster => {
    const showcase = showcases.get(disaster.routeId);
    return showcase ? [{ disaster, showcase }] : [];
  });
  const tabLabels: Record<VaultTab, string> = { vault: copy("Vault"), disasters: copy("Disasters"), progress: copy("Progress"), activity: copy("Activity") };
  const onContribute = contributeOffered && !archive ? () => {
    setErr("");
    router.push("/vault/contribute");
  } : undefined;
  // The live parts the phone tabs and the web layout share.
  const poolCard = <DisasterControls pool={pool} vaultKey={vaultKey} onRefresh={refresh} tab="balance" plainCauseLabel={plainCauseLabel} onContribute={onContribute} live={liveAt} />;
  const activityPanel = <DisasterControls pool={pool} vaultKey={vaultKey} onRefresh={refresh} publicProof={appendix} tab="activity"
    plainCauseLabel={plainCauseLabel} live={liveAt} />;
  const noDisaster = <div className={`${parts.card} ${vault.noneCard}`}>
    <p>{copy("No disaster is running right now.")}</p>
    <Link className={`${parts.button} ${parts.primary}`} href="/create?category=Disaster%20relief">{copy("Create an urgent cause")}<RiArrowRightSLine size={18} aria-hidden="true" /></Link>
  </div>;
  // A disaster people can give to now that has no illustration (one made with Create an urgent cause) leads the illustrated
  // ones, so a closed story never hides it. ponytail: a closed one without an illustration stays on the Disasters tab only.
  const openNow = inTheNews.length ? disasters.filter(disaster => takesDonations(disaster) && !showcases.get(disaster.routeId)) : [];
  const newsSection = inTheNews.length ? <>
    {openNow.length ? <section className={`${vault.now}${newsArrive}`} aria-labelledby="disaster-open-title">
      <h2 id="disaster-open-title"><span aria-hidden="true" />{copy("Happening now · {n}").replace("{n}", String(openNow.length))}</h2>
      {openNow.map(disaster => <OpenDisasterCard key={disaster.routeId} disaster={disaster} href={causeHref(disaster)}
        status={disasterStatus(disaster, locale, copy)} copy={copy} />)}
    </section> : null}
    <section className={`${vault.now}${newsArrive}`} aria-labelledby="disaster-now-title">
      <h2 id="disaster-now-title"><span aria-hidden="true" />{copy("In the news · {n}").replace("{n}", String(inTheNews.length))}
        <IllustrationChip copy={copy} className={show.headChip} /></h2>
      {inTheNews.map(({ disaster, showcase }) => <ShowcaseNewsCard key={disaster.routeId} showcase={showcase}
        href={causeHref(disaster)} open={takesDonations(disaster)} copy={copy} />)}
    </section>
  </> : null;
  const progressPanel = <>
    {/* Row H (board H3, owner 13 Dec 2026): Progress is one screen: Not sent yet, Money sent, then the aid groups'
        updates; guardians alone get more below. A running disaster's vault share has not been sent (no aid group
        has been paid), so its row sits under Not sent yet and says where it will go and where the proof will show,
        with no amount and no link (owner: "money sent tapi gaada, setelah di klik malah ke campaign nya"). */}
    <DisasterControls pool={pool} vaultKey={vaultKey} onRefresh={refresh} tab="progress" plainCauseLabel={plainCauseLabel}
      sentRows={disasters.length ? disasters.map(disaster => {
        const after = deadlineDay(disaster, locale);
        return <li key={disaster.routeId}>
          <div className={vault.sentRow}>
            <MediaImg src={disaster.coverSrc} className={vault.sentThumb} alt="" sizes="40px" maxWidth={128} />
            <span>
              <span className={vault.sentHead}><strong>{disaster.title}</strong>{after ? <small>{copy("After {date}").replace("{date}", after)}</small> : null}</span>
              <small>{copy("Two aid groups get 20% of the vault for this disaster. Its proof will show under Money sent.")}</small>
            </span>
          </div>
          <FeaturedPartnerStatus reference={partnerReference(disaster)} vaultKey={vaultKey} />
        </li>;
      }) : null} />
    <h2 className={vault.sectionTitle}>{copy("Updates from aid groups")}</h2>
    <p className={`${parts.card} ${vault.updatesEmpty}`}><RiCameraLine size={20} aria-hidden="true" />{copy("No updates yet. Aid groups invited by Salapi will post photos, videos and receipts here.")}</p>
    {pool && !pool.ok ? <p role="status" className={styles.amountNote}>{copy("The Vault could not be read right now. Try again in a moment.")}</p> : null}
    {pool?.ok && (guardian || partnerLink) ? <div className={vault.guardian}>
      <DisasterPartnersV4 pool={pool} vaultKey={vaultKey} onRefresh={refresh} guardian={guardian}
        initialReference={partnerLink ?? (featured ? partnerReference(featured) : null)} scrollToOnLoad={!!partnerLink} partnerPath={vaultPartnerPath(vaultKey, rollout)} />
    </div> : null}
    {guardian ? <details className={`${styles.controlsDisclosure} ${vault.guardian}`} onToggle={(event) => setControlsOpen(event.currentTarget.open)}>
      <summary>{copy("On-chain approvals and guardian controls")}</summary>
      {controlsOpen ? <DisasterControls pool={pool} vaultKey={vaultKey} onRefresh={refresh} publicProof={appendix} tab="vault"
        plainCauseLabel={plainCauseLabel} /> : null}
    </details> : null}
  </>;
  const screen = webLayout && computer ? null : (
    <div className={`${styles.screen} ${styles.disasterScreen} ${styles.prototypeVault}`}>
      <div className={styles.vaultPageHeader} data-top-bar="veil" data-scrolled={scrolled}>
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
      <div ref={panelRef} role="tabpanel" id={`disaster-panel-${view}`} aria-labelledby={`disaster-tab-${view}`}>
        {view === "vault" && <>
          {poolCard}
          {/* Board I1 (owner 13 Dec 2026): the illustrated disasters, each told by its news. Until it is read its place is
              held at its size (VaultNewsPending), then it comes into focus in place. A running disaster without one
              keeps the Disasters tab. ponytail: only illustrated ones here while any runs; list the rest here if both ever run. */}
          {!featuredResponse ? <VaultNewsPending slots={vaultNewsSlots(causeKey)} />
          : newsSection
          /* Source Vault44: a running disaster shows only while one runs; cause discovery lives on /causes. */
          ?? (featured ? <section className={`${vault.now}${newsArrive}`} aria-labelledby="disaster-now-title">
            <h2 id="disaster-now-title"><span aria-hidden="true" />{copy("Happening now · {n}").replace("{n}", String(disasters.length))}</h2>
            {card(featured)}
          </section> : null)}
        </>}

        {view === "disasters" && <section className={`${vault.now} ${vault.list}`} aria-label={copy("Disasters")}>
          {!featuredResponse ? <SkeletonRows label={copy("Checking…")} rows={2} />
            : !featuredResponse.ok ? <p role="status" className={styles.amountNote}>{copy(featuredResponse.error)}</p>
              : disasters.length > 1 && inTheNews.length
                ? <DisasterPager label={copy("Disasters")} labels={disasters.map(disaster => {
                  const showcase = showcases.get(disaster.routeId);
                  return showcase ? showcase.text[showcaseLocale(locale)].short : disaster.location;
                })}>{disasters.map(card)}</DisasterPager>
              : disasters.length ? disasters.map(card) : noDisaster}
        </section>}

        {view === "progress" && progressPanel}

        {view === "activity" && activityPanel}
      </div>
      {/* Vault, Disasters and Progress are one screen each (boards H1-H3, owner 13 Dec 2026): the credit shows only under
          Activity, the one list that scrolls. */}
      {view === "activity" ? <footer className={styles.footer}>
        <PoweredByStellar />
      </footer> : null}
    </div>
  );
  // Board C-Vault (owner, 16 Dec 2026): the illustrated disasters as the banner's story, the rest in the live cards. The
  // fragment keeps one shape in every case, so the phone screen keeps its place (and its state) when the web layout drops out.
  const stories = featuredResponse ? inTheNews.map(({ disaster, showcase }) => ({ disaster, showcase, href: causeHref(disaster),
    raised: money(disaster.raised), open: takesDonations(disaster), status: disasterStatus(disaster, locale, copy) })) : null;
  return <>
    {webLayout && computer !== false && <WebVault copy={copy} locale={locale} running={disasters.filter(takesDonations).length} stories={stories} steps={<DisasterSteps copy={copy} />}
      fallback={!featuredResponse?.ok ? <p role="status" className={styles.amountNote}>{copy(featuredResponse?.error ?? "")}</p>
        : disasters.length ? disasters.map(card) : noDisaster}
      pool={poolCard} activity={activityPanel} progress={progressPanel} news={newsSection}
      feed={view === "progress" ? "progress" : "activity"} onBack={goBack} />}
    {screen}
  </>;
}

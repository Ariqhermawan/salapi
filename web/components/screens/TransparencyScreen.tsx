"use client";

import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { RiArrowRightSLine } from "@remixicon/react";
import { useGoBack } from "@/lib/ui/useGoBack";
import { useExitFlow } from "@/lib/ui/useExitFlow";
import { takeKept, useAddMoney } from "@/lib/ui/come-back";
import { FLOW_EXITS } from "@/lib/flow-exit";
import { vaultTabFromParams } from "@/lib/vault-flow";
import { disasterV4State, disasterV4Contribute, disasterV4PartnerAssignment } from "@/app/disaster-v4-actions";
import type { VaultKey } from "@/lib/vault-key";
import { readFeaturedDisaster, FEATURED_DISASTER_UNAVAILABLE, type FeaturedDisasterResult } from "@/lib/featured-disaster";
import { useT } from "@/components/I18nProvider";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { disasterVaultCopy } from "@/lib/i18n/disaster-vault";
import { Ico, PoweredByStellar } from "@/components/ui/kit";
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { vaultShareLabel } from "@/lib/vault-activity-amounts";
import { formatMarketValue, validateMarketPrices } from "@/lib/market-prices";
import { marketUsdToStroops } from "@/lib/money";
import { causeProgressPercent } from "@/lib/cause-v2-disaster-feed";
import { splitStroopsEqually } from "@/lib/split-stroops";
import { useSpendingBalance } from "@/lib/ui/useSpendingBalance";
import type { AvailableBalance } from "@/lib/available-balance";
import { isInsufficientBalance, NETWORK_FEE_ESTIMATE_STROOPS, spendLimit, spendShortfall } from "@/lib/spend-check";
import { balanceMessage } from "@/lib/i18n/insufficient-balance";
import { shortfallLine as lineForShortfall, type ShortfallFigures } from "@/lib/ui/shortfall-line";
import DisasterControls from "@/components/DisasterControls";
import DisasterPartnersV4 from "@/components/DisasterPartnersV4";
import DisasterNgoDirectory from "@/components/screens/DisasterNgoDirectory";
import { FieldHint, ListRow, PinnedBar, Rows, ScreenHeaderBar, ShortDoodle, TwoLine, VaultContributionReceipt, vaultPartStyles as parts } from "@/components/VaultParts";
import styles from "./VaultsRevamp.module.css";
import vault from "./VaultScreen.module.css";
import { useUnresolvedSubmission } from "@/lib/ui/useUnresolvedSubmission";
import SubmissionStatusPanel from "@/components/ui/SubmissionStatusPanel";
import AmountTapArea from "@/components/ui/AmountTapArea";
import { SkeletonLine } from "@/components/ui/LoadingSkeleton";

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
  { step: "Contribute 5 XLM", hash: "618dedd72dd1ba49f7432dc33e237007da5280c857d00e4eff6164247ad0cd66" },
  { step: "set_disaster(true)", hash: "7ecdeaf152745257b1d0f619503f6f59971068ad1a3bf7dd8499a08295608d0a" },
  { step: "Disburse 2 XLM", hash: "1115f685287faf7b508e97d378df5f4ccb1ccc302d007b2190776ad0c986a837" },
];
/** Source presets: $2, $5, $10 and $20. The amount starts empty. */
const PRESETS = ["2", "5", "10", "20"];
type Pool = Awaited<ReturnType<typeof disasterV4State>>;
type FeaturedResponse = FeaturedDisasterResult;
type Done = { link: string; hash: string; amountStroops: string; amountUsd: string };
/** The server's answer for one amount (it adds the network fee and rereads the wallet); a new amount clears it. */
type ServerShortfall = ShortfallFigures & { amount: string };

/** Dollar text typed in the amount field, as integer cents (no floating point). */
function centsOf(text: string): number | null {
  if (!/^\d{1,6}(?:\.\d{0,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

export function isGuardian(pool: Pool | null) {
  return !!pool?.ok && typeof pool.viewer === "string" && pool.config.signers.includes(pool.viewer);
}

/** Source DisasterPartners for the running disaster: the two assigned partner wallets side by side. */
function FeaturedPartnerStatus({ reference, vaultKey }: { reference: string; vaultKey: VaultKey }) {
  const { locale } = useT();
  const copy = disasterVaultCopy(locale);
  const [result, setResult] = useState<Awaited<ReturnType<typeof disasterV4PartnerAssignment>> | null>(null);
  useEffect(() => {
    let current = true;
    void disasterV4PartnerAssignment(reference, vaultKey).then(value => { if (current) setResult(value); });
    return () => { current = false; };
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

export default function TransparencyScreen({ vaultKey, initialPhase = "view", from, harnessBalance = null }: {
  /** The vault this screen reads and acts on, chosen by the server route [C3]; never a contract id. */
  vaultKey: VaultKey;
  initialPhase?: "view" | "amount"; from?: string;
  /** Dev/CI E2E harness only (the route passes null in production): a set spendable balance instead of the wallet read. */
  harnessBalance?: AvailableBalance | null;
}) {
  const submission = useUnresolvedSubmission("disaster:v4");
  const { currency, locale } = useT();
  const copy = disasterVaultCopy(locale);
  const { prices } = useMarketPrices();
  const router = useRouter();
  const searchParams = useSearchParams();
  const activityView = vaultTabFromParams(searchParams) === "activity";
  const goBack = useGoBack(initialPhase === "amount" ? (from ?? "/vault") : "/");
  const exitFlow = useExitFlow();
  const spending = useSpendingBalance(initialPhase === "amount" ? "/api/account/spending" : null, harnessBalance);
  const [pool, setPool] = useState<Pool | null>(null);
  const [featuredResponse, setFeaturedResponse] = useState<FeaturedResponse | null>(null);
  const [photoIndex, setPhotoIndex] = useState<number | null>(null);
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [phase, setPhase] = useState<"view" | "amount" | "done">(initialPhase);
  const [controlsOpen, setControlsOpen] = useState(false);
  // The amount starts empty; back from adding money it is what was left (src/lib/comeBack.ts useKept).
  const [amount, setAmount] = useState(() => initialPhase === "amount" ? takeKept("/vault/contribute")?.amount ?? "" : "");
  const [serverShortfall, setServerShortfall] = useState<ServerShortfall | null>(null);
  // Add money goes through the Top up mark (this path with its query), so Top up comes back by popping to it, and the
  // typed amount is handed back once.
  const addMoney = useAddMoney(() => ({ amount }));
  const [done, setDone] = useState<Done | null>(null);
  const [err, setErr] = useState("");
  const photoTrack = useRef<HTMLDivElement>(null);
  const [transitionPending, start] = useTransition();
  const pending = transitionPending || submission.locked;
  const equalShares = pool?.ok ? splitStroopsEqually(pool.status.cap) : null;
  const featured = featuredResponse?.ok ? featuredResponse.featured : null;
  const guardian = isGuardian(pool);
  const partnerLink = searchParams.get("partner");
  const refresh = useCallback(async () => {
    // The pool (with the viewer's guardian role) is a Server Action; the running disaster is a public GET. Server
    // Actions run one at a time, so the feed is not one of them: each section fills as soon as its own read finishes.
    const feed = readFeaturedDisaster().then(setFeaturedResponse, () => setFeaturedResponse({ ok: false, error: FEATURED_DISASTER_UNAVAILABLE }));
    const state = disasterV4State(vaultKey).then(setPool, () => setPool({
      ok: false,
      error: "The pool couldn't be loaded. Please try again.",
    }));
    await Promise.allSettled([state, feed]);
  }, [vaultKey]);
  useEffect(() => {
    const initialLoad = setTimeout(() => void refresh(), 0);
    return () => clearTimeout(initialLoad);
  }, [refresh]);
  useEffect(() => {
    if (photoIndex === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPhotoIndex(null);
      if (event.key === "ArrowRight" && featured?.media.length) setPhotoIndex(index => index === null ? null : (index + 1) % featured.media.length);
      if (event.key === "ArrowLeft" && featured?.media.length) setPhotoIndex(index => index === null ? null : (index + featured.media.length - 1) % featured.media.length);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [photoIndex, featured?.media.length]);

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
  const presetOff = (value: string) => usableStroops !== null && !!usdPerXlm && (marketUsdToStroops(value, usdPerXlm) ?? 0n) > usableStroops;
  const canContribute = !pending && pool?.ok === true && cents !== null && cents >= 100 && amountError === null
    && amountStroops !== null && available !== null;

  function contribute() {
    if (!canContribute) return;
    const amountUsd = amount.endsWith(".") ? amount.slice(0, -1) : amount;
    start(async () => {
      setErr("");
      try {
        const result = await submission.run(() => disasterV4Contribute({ amountUsd, vaultKey }));
        if (!result) { await refresh(); return; }
        if (result.ok && /^[a-f0-9]{64}$/i.test(result.hash)
          && result.link === `https://stellar.expert/explorer/testnet/tx/${result.hash}`
          && /^[1-9]\d{0,18}$/.test(result.amountStroops)) {
          // Read the post-confirmation contract balance before showing the receipt.
          await refresh();
          setDone({ link: result.link, hash: result.hash, amountStroops: result.amountStroops, amountUsd: result.amountUsd });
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

  function selectVaultTab(tab: "vault" | "activity") {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("tab");
    params.delete("filter");
    params.delete("cat");
    params.delete("ngo");
    params.delete("partner");
    params.set("tab", tab);
    const query = params.toString();
    router.replace(`/vault${query ? `?${query}` : ""}`, { scroll: false });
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
          vaultBalanceStroops={pool?.ok ? pool.status.balance : null} onDone={finish} />
      </div>
    );
  if (phase === "amount") {
    const balanceValue = spending.status === "loading" ? <span role="status">{copy("Checking…")}</span>
      : balanceUsd ? `≈ ${balanceUsd}` : available !== null ? `${formatXlmDisplay(available.toString())} XLM` : copy("Unavailable");
    return (
      <div className={parts.flow}>
        <SubmissionStatusPanel guard={submission} onRefresh={refresh} />
        <ScreenHeaderBar title={copy("Contribute")} backLabel={copy("Back")} disabled={pending}
          onBack={() => { if (pending) return; if (initialPhase === "amount") goBack(); else setPhase("view"); }} />
        <div className={parts.shortBody}>
          {short ? <div className={`${parts.card} ${parts.cardPad}`}>
            <div className={parts.empty}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className={parts.emptyArt} src="/illustrations/empty-wallet.png" alt="" />
              <h2>{available === 0n ? copy("Your wallet is empty") : copy("Your balance is under $1")}</h2>
              <p>{available === 0n ? copy("Add money to contribute to the vault.") : copy("Contributions start at $1. Add money to give to the vault.")}</p>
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
              {amountStroops !== null ? <>≈ {formatXlmDisplay(amountStroops.toString(), 2)} XLM</> : null}
              {amountError ? <span className={parts.amountError} role="status" data-shortfall={shortfall?.reason}>{amountError === "insufficient"
                ? shortfallLine : copy("Enter $1 or more.")}</span> : null}
              {amountError === "insufficient" ? <span style={{ display: "block", marginTop: 4 }}><button type="button" className={parts.link} onClick={addMoney}>{copy("Add money")}</button></span> : null}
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
          {!short && quote.status === "unavailable" ? <p className={`${parts.notice} ${parts.noticeError}`} role="status">{copy("A current XLM/USD quote is unavailable. Try again shortly.")}</p> : null}
          {spending.status === "unavailable" ? <p className={`${parts.notice} ${parts.noticeError}`} role="status">{copy("Your balance could not be loaded.")} <button type="button" className={parts.link} onClick={spending.refresh}>{copy("Try again")}</button></p> : null}
          {spending.status === "guest" ? <p className={parts.notice}><Link className={parts.link} href={`/signin?next=${encodeURIComponent("/vault/contribute")}`}>{copy("Sign in to contribute")}</Link></p> : null}
          {err ? <FieldHint tone="error">{err}</FieldHint> : null}
          <ShortDoodle kind="vault" />
        </div>
        <PinnedBar>
          {short
            ? <button type="button" className={`${parts.button} ${parts.primary}`} onClick={addMoney}>{copy("Add money")}<RiArrowRightSLine size={18} aria-hidden="true" /></button>
            : <button type="button" className={`${parts.button} ${parts.primary}`} disabled={!canContribute} aria-busy={pending || undefined} onClick={contribute}>
              {pending ? copy("Contributing…") : copy("Contribute")}
            </button>}
        </PinnedBar>
      </div>
    );
  }

  const appendix = (
    <>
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
              <span>{tx.step}</span>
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
        <p className={styles.amountNote}>{copy("Testnet XLM contributions fill scheduled stage targets in order. Each fully funded stage can be released after its due date when public proof has two approvals from its three configured reviewer wallets. After final review, donors can reclaim allocations to stages that have not released; released stages stay paid. The creator share is fixed at creation and is not a platform fee. Testnet receipts do not prove real-world delivery.")}</p>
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
  const marketPool = pool?.ok ? formatMarketValue(pool.status.balance, prices, currency) : null;
  const marketCap = pool?.ok ? formatMarketValue(pool.status.cap, prices, currency) : null;
  const marketShare = equalShares ? formatMarketValue(equalShares[0].toString(), prices, currency) : null;
  // Until the pool is read, each figure shimmers in its place (and says "Checking…"); a failed read says Unavailable.
  const unavailableValue = pool ? copy("Unavailable") : <span role="status" aria-busy="true" className={vault.valueLoading}><span className="sr-only">{copy("Checking…")}</span>
    <SkeletonLine width={96} height={16} /></span>;
  return (
    <div className={`${styles.screen} ${styles.disasterScreen} ${styles.prototypeVault}`}>
      <div className={styles.vaultPageHeader}>
        <button type="button" className={styles.backLink} aria-label={copy("Back")} onClick={goBack}>
          {Ico.back({ size: 18, c: "var(--sl-ink)" })}
        </button>
        <h1>Disaster Vault</h1>
        <span className={styles.headerSpacer} aria-hidden="true" />
      </div>
      <div className={vault.segmented} role="tablist" aria-label={copy("Disaster Vault sections")}>
        {(["vault", "activity"] as const).map(tab => (
          <button
            key={tab}
            id={`disaster-tab-${tab}`}
            type="button"
            role="tab"
            aria-selected={activityView === (tab === "activity")}
            aria-controls={`disaster-panel-${tab}`}
            onClick={() => selectVaultTab(tab)}
          >
            {tab === "vault" ? copy("Vault") : copy("Activity")}
          </button>
        ))}
      </div>
      {!activityView ? (
        <div role="tabpanel" id="disaster-panel-vault" aria-labelledby="disaster-tab-vault">
          {/* Source Vault44: the disaster card appears only for a running disaster; with none, the tab
              opens on how the vault pays out. Cause discovery lives on /causes. */}
          {featured ? <section className={`${styles.featuredDisaster} ${vault.disasterCard}`} aria-labelledby="disaster-feature-title">
            <div className={styles.disasterPhotos} aria-label={`${featured.title} photos`}>
              <div ref={photoTrack} className={styles.disasterPhotoTrack} onScroll={event => {
                const track = event.currentTarget;
                const first = track.firstElementChild as HTMLElement | null;
                if (first) setGalleryIndex(Math.max(0, Math.min(featured.media.length - 1, Math.round(track.scrollLeft / (first.offsetWidth + 8)))));
              }}>
                {featured.media.map((item, index) => <button type="button" key={item.url} className={styles.disasterPhoto}
                  aria-label={`Open photo ${index + 1} of ${featured.media.length} for ${featured.title}`}
                  onClick={() => setPhotoIndex(index)}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={item.url} alt="" />
                  {featured.media.length > 1 && galleryIndex === index && <span>{index + 1} / {featured.media.length}</span>}
                </button>)}
              </div>
            </div>
            <div className={vault.disasterBody}>
              <p className={vault.live}><span aria-hidden="true" />{copy("Ongoing disaster")}</p>
              <h2 id="disaster-feature-title" className="sl-cause-title">{featured.title}</h2>
              <p className={vault.place}>{featured.location}</p>
              <div className={vault.progress} role="img" aria-label={`${causeProgressPercent(featured.raised, featured.goal)}% of the cause goal raised`}>
                <span style={{ width: `${causeProgressPercent(featured.raised, featured.goal)}%` }} />
              </div>
              <p className={vault.raised}>{copy("{raised} raised of {goal}").replace("{raised}", `${formatXlmDisplay(featured.raised)} XLM`).replace("{goal}", `${formatXlmDisplay(featured.goal)} XLM`)}
                {pool?.ok && pool.status.cap !== "0" ? ` · ${copy("{amount} of the vault goes to two partners working on it").replace("{amount}", `${formatXlmDisplay(pool.status.cap)} XLM`)}` : ""}</p>
              <FeaturedPartnerStatus reference={featured.id} vaultKey={vaultKey} />
              <Link className={`${parts.button} ${parts.secondary} ${vault.viewCause}`} href={`/cause/v2-${featured.id}`}>{copy("View cause")}</Link>
            </div>
          </section> : null}
          <section className={`${parts.card} ${vault.payCard}`} aria-labelledby="payout-info-title">
            <h2 id="payout-info-title">{copy("How the vault pays out")}</h2>
            <p>{copy("Cause donations add a 1% fee to this pool. When a disaster strikes, 20% of it goes to two partners working on that disaster.")}</p>
            <div className={vault.payRows}>
              <div><span>{copy("In the pool")}</span><strong>{pool?.ok ? <TwoLine main={marketPool ? `≈ ${marketPool}` : `${formatXlmDisplay(pool.status.balance)} XLM`} sub={marketPool ? `${formatXlmDisplay(pool.status.balance)} XLM` : undefined} /> : unavailableValue}</strong></div>
              <div><span>{copy("Goes to one disaster (20%)")}</span><strong>{pool?.ok ? <TwoLine main={marketCap ? `≈ ${marketCap}` : `${formatXlmDisplay(pool.status.cap)} XLM`} sub={marketCap ? `${formatXlmDisplay(pool.status.cap)} XLM` : undefined} /> : unavailableValue}</strong></div>
              {/* Source "Each of its two NGOs": one figure, or "a and b" when the halves read differently at two decimals.
                  The odd stroop to the second wallet stays in the guardian review, which is exact. */}
              <div><span>{copy("Each of its two partners")}</span><strong>{equalShares ? <TwoLine main={marketShare ? `≈ ${marketShare}` : vaultShareLabel(equalShares[0], equalShares[1], copy("and"))}
                sub={marketShare ? vaultShareLabel(equalShares[0], equalShares[1], copy("and")) : undefined} /> : unavailableValue}</strong></div>
            </div>
          </section>
          {pool && !pool.ok ? <p role="status" className={styles.amountNote}>{pool.error}</p> : null}
          <DisasterNgoDirectory />
          {pool?.ok && (guardian || partnerLink) ? <div className={vault.guardian}>
            <DisasterPartnersV4 pool={pool} vaultKey={vaultKey} onRefresh={refresh} guardian={guardian}
              initialReference={partnerLink ?? featured?.id ?? null} scrollToOnLoad={!!partnerLink} />
          </div> : null}
          {guardian ? <details className={`${styles.controlsDisclosure} ${vault.guardian}`} onToggle={(event) => setControlsOpen(event.currentTarget.open)}>
            <summary>{copy("On-chain approvals and guardian controls")}</summary>
            {controlsOpen ? <DisasterControls pool={pool} vaultKey={vaultKey} onRefresh={refresh} publicProof={appendix} hideTabs tab="vault" /> : null}
          </details> : null}
        </div>
      ) : (
        <DisasterControls
          pool={pool}
          vaultKey={vaultKey}
          onRefresh={refresh}
          publicProof={appendix}
          hideTabs
          tab="activity"
          onContribute={() => {
            setErr("");
            router.push("/vault/contribute");
          }}
        />
      )}
      {photoIndex !== null && featured?.media[photoIndex] && <div className={styles.disasterLightbox} role="dialog" aria-modal="true" aria-label={`${featured.title} photos`}
        onClick={event => { if (event.target === event.currentTarget) setPhotoIndex(null); }}>
        <button type="button" className={styles.disasterPhotoClose} aria-label="Close photos" onClick={() => setPhotoIndex(null)}>×</button>
        <button type="button" aria-label="Previous photo" onClick={() => setPhotoIndex((photoIndex + featured.media.length - 1) % featured.media.length)}>‹</button>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={featured.media[photoIndex].url} alt={`${featured.title}, photo ${photoIndex + 1}`} />
        <button type="button" aria-label="Next photo" onClick={() => setPhotoIndex((photoIndex + 1) % featured.media.length)}>›</button>
      </div>}
      <footer className={styles.footer}>
        <PoweredByStellar />
      </footer>
    </div>
  );
}

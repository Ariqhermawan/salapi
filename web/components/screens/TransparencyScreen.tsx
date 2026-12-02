"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useGoBack } from "@/lib/ui/useGoBack";
import { disasterV4State, disasterV4Contribute, disasterV4FeaturedResponse, disasterV4PartnerAssignment } from "@/app/disaster-v4-actions";
import { useT } from "@/components/I18nProvider";
import { disasterVaultCopy } from "@/lib/i18n/disaster-vault";
import { T, Ico, Btn, PoweredByStellar } from "@/components/ui/kit";
import { CURRENCY, formatLocalAmount } from "@/lib/ui/currency";
import { formatStroops } from "@/lib/format-stroops";
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { causeProgressPercent } from "@/lib/cause-v2-disaster-feed";
import { splitStroopsEqually } from "@/lib/disaster";
import { VaultGiftCard, VaultGiftShareSheet } from "@/components/ui/VaultGift";
import { activityStroopsToXlm } from "@/lib/wallet-activity";
import DisasterControls from "@/components/DisasterControls";
import DisasterPartnersV4 from "@/components/DisasterPartnersV4";
import DisasterNgoDirectory from "@/components/screens/DisasterNgoDirectory";
import { CampaignEvidence } from "@/components/screens/CampaignScreen";
import type { Locale } from "@/lib/i18n/config";
import styles from "./VaultsRevamp.module.css";
import { useUnresolvedSubmission } from "@/lib/ui/useUnresolvedSubmission";
import SubmissionStatusPanel from "@/components/ui/SubmissionStatusPanel";

const EXPLORER = "https://stellar.expert/explorer/testnet";
const LEGACY_DISASTER_CONTRACT =
  "CCKQ3UVBZ75KSZDO6IPA5U6PFARJG4PLRGN2SAIW5RAGQ6K4B7ZDWBUZ";
const CONTRACTS = [
  {
    name: "base-vault (fixed, Testnet smoke instance)",
    id: "CCHYLXQ7A6GC7M27GOKGTRKMOSGKCURCVGABXYDQMYJXGKHQ2UMGMJKT",
  },
  {
    name: "base-vault (historical, pre-fix)",
    id: "CBC6BTKW5VA6Y2XH6WP4IEPWDZ7TBPYSIIOZQMTEH62N62NFT4F4VYDD",
  },
  {
    name: "username-registry",
    id: "CDDINUQXTF6SHZN2ZJ36IT7P4YOJ3OZN3H6LTYHVCQ35YYO7YTAWM4G3",
  },
  { name: "Historical disaster (single admin)", id: LEGACY_DISASTER_CONTRACT },
  {
    name: "paluwagan",
    id: "CCXNSK6IGPSB4QGUSNB2EFZWYV53NKVX5AV3XSJANCDDD7TULGQSY37X",
  },
  {
    name: "smart-savings",
    id: "CBQBUAOP3T235Q2U63XNC2NQVNAOXQL2KHWALO6FTIOJS46NTKIZJ5WI",
  },
  {
    name: "donation-campaign (D4)",
    id: "CC6D7P35SVCNZLOKTHKDNH4S2ZELYHBP5UO3IWADFORKEF7BCSBY37FU",
  },
  {
    name: "recurring-campaign v5 (D5 default Testnet deployment)",
    id: "CDI6V4XTDDDAVW5GLJE6JOZ4AZO3TWCUJ54ZWYOTQFUNX4HXIJVPKK24",
  },
  {
    name: "arisan-rooms",
    id: "CDAUA3TN4PRJFVHWBITT2DZMCY24DEZRA4NQLZLEX5CKL6AOA6RLII4S",
  },
];
const TRAIL = [
  {
    step: "Deploy disaster vault",
    hash: "1bed6a16e6b6b2a8fddf3c8e247764f77f80bc18f58cd019bec225e60d891d12",
  },
  {
    step: "Register @juandelacruz",
    hash: "00d0861463b124d7ec83b1cb5ef65f4b13579167127b8acede5c01362f8bf913",
  },
  {
    step: "Initialize(admin, token)",
    hash: "f49b815b47b052ba12f288c64c1e11e336b9a6a1afaf5d359db08b928e20beb1",
  },
  {
    step: "Contribute 5 XLM",
    hash: "618dedd72dd1ba49f7432dc33e237007da5280c857d00e4eff6164247ad0cd66",
  },
  {
    step: "set_disaster(true)",
    hash: "7ecdeaf152745257b1d0f619503f6f59971068ad1a3bf7dd8499a08295608d0a",
  },
  {
    step: "Disburse 2 XLM",
    hash: "1115f685287faf7b508e97d378df5f4ccb1ccc302d007b2190776ad0c986a837",
  },
];
const QUICK: Record<Locale, string[]> = {
  en: ["1", "2", "5", "10", "20"],
  tl: ["50", "100", "200", "500", "1000"],
  id: ["10000", "20000", "50000", "100000", "200000"],
  vi: ["20000", "50000", "100000", "200000", "500000"],
};
type Pool = Awaited<ReturnType<typeof disasterV4State>>;
type FeaturedResponse = Awaited<ReturnType<typeof disasterV4FeaturedResponse>>;

function FeaturedPartnerStatus({ reference }: { reference: string }) {
  const [result, setResult] = useState<Awaited<ReturnType<typeof disasterV4PartnerAssignment>> | null>(null);
  useEffect(() => {
    let current = true;
    void disasterV4PartnerAssignment(reference).then(value => { if (current) setResult(value); });
    return () => { current = false; };
  }, [reference]);

  return <section className={styles.featuredPartners} aria-label="Assigned disaster response partners">
    <h3>Assigned partner wallets</h3>
    {!result ? <p>Checking the on-chain assignment…</p>
      : !result.ok ? <p role="status">{result.error}</p>
        : result.released ? <p role="status">The two-wallet payout for this response has already been released.</p>
          : !result.assignment ? <p>No partner wallets are assigned yet. A guardian can propose two wallets below; wallet ownership does not verify an organization.</p>
            : <div className={styles.featuredPartnerList}>
              {[result.assignment.first, result.assignment.second].map((wallet, index) => {
                const accepted = index === 0 ? result.assignment!.first_accepted : result.assignment!.second_accepted;
                return <a key={wallet} href={`${EXPLORER}/account/${wallet}`} target="_blank" rel="noopener noreferrer">
                  <span className={styles.featuredPartnerMark} aria-hidden="true">{index === 0 ? "1" : "2"}</span>
                  <span><strong>Partner wallet {index + 1}</strong><small>{wallet.slice(0, 7)}…{wallet.slice(-5)}</small></span>
                  <b data-accepted={accepted}>{accepted ? "Accepted" : "Pending"}</b>
                </a>;
              })}
            </div>}
    <p className={styles.featuredPartnerNote}>Two distinct wallets accept the assignment before guardians can propose the paired payout.</p>
  </section>;
}

export default function TransparencyScreen({ initialPhase = "view" }: { initialPhase?: "view" | "amount" }) {
  const submission = useUnresolvedSubmission("disaster:v4");
  const { currency, locale } = useT();
  const copy = disasterVaultCopy(locale);
  const router = useRouter();
  const searchParams = useSearchParams();
  const activityView = searchParams.get("tab") === "activity";
  const goBack = useGoBack(initialPhase === "amount" ? "/vault" : "/");
  const [pool, setPool] = useState<Pool | null>(null);
  const [featuredResponse, setFeaturedResponse] = useState<FeaturedResponse | null>(null);
  const [photoIndex, setPhotoIndex] = useState<number | null>(null);
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [phase, setPhase] = useState<"view" | "amount" | "processing" | "done">(initialPhase);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [done, setDone] = useState<{ link: string; hash: string; amount: string; amountLabel: string } | null>(null);
  const [giftShareOpen, setGiftShareOpen] = useState(false);
  const [err, setErr] = useState("");
  const photoTrack = useRef<HTMLDivElement>(null);
  const [transitionPending, start] = useTransition();
  const pending = transitionPending || submission.locked;
  const touched = useRef(false);
  const equalShares = pool?.ok ? splitStroopsEqually(pool.status.cap) : null;
  const featured = featuredResponse?.ok ? featuredResponse.featured : null;
  const refresh = useCallback(async () => {
    const [poolResult, responseResult] = await Promise.allSettled([disasterV4State(), disasterV4FeaturedResponse()]);
    setPool(poolResult.status === "fulfilled" ? poolResult.value : {
      ok: false,
      error: "The pool couldn't be loaded. Please try again.",
    });
    setFeaturedResponse(responseResult.status === "fulfilled" ? responseResult.value : {
      ok: false,
      error: "The verified disaster response feed is temporarily unavailable. Try again.",
    });
  }, []);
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
  useEffect(() => {
    const initialAmount = setTimeout(() => {
      if (!touched.current) setAmount(QUICK[currency][2]);
    }, 0);
    return () => clearTimeout(initialAmount);
  }, [currency]);
  const amt = Number(amount) || 0;
  const label = formatLocalAmount(amt, currency);
  function donate() {
    if (pending || !pool?.ok || amt <= 0) return;
    setPhase("processing");
    start(async () => {
      setErr("");
      try {
        const result = await submission.run(() => disasterV4Contribute({ amount, currency }));
        if (!result) { await refresh(); setPhase("amount"); return; }
        if (result.ok && /^[a-f0-9]{64}$/i.test(result.hash)
          && result.link === `https://stellar.expert/explorer/testnet/tx/${result.hash}`
          && /^[1-9]\d{0,18}$/.test(result.amountStroops)) {
          // Read the post-confirmation contract balance before showing the receipt.
          await refresh();
          setDone({ link: result.link, hash: result.hash, amount: `${activityStroopsToXlm(result.amountStroops)} XLM`, amountLabel: label });
          setPhase("done");
          return;
        } else {
          setErr(result.ok
            ? "The contribution response could not be verified. Refresh the pool and check activity before trying again."
            : result.error);
          setPhase("amount");
        }
      } catch {
        setErr(
          "The connection was interrupted. Check the public pool and your activity before retrying; the contribution may have been submitted.",
        );
        setPhase("amount");
      }
      await refresh();
    });
  }

  function selectVaultTab(tab: "vault" | "activity") {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("tab");
    params.delete("filter");
    params.delete("cat");
    if (tab === "activity") params.set("tab", "activity");
    const query = params.toString();
    router.replace(`/vault${query ? `?${query}` : ""}`, { scroll: false });
  }

  if (phase === "processing")
    return (
      <div className={`${styles.screen} ${styles.disasterScreen}`}>
        <SubmissionStatusPanel guard={submission} onRefresh={refresh} />
        <div className={styles.publicBack}>
          <span className={styles.publicBadge}>Stellar Testnet</span>
        </div>
        <section
          className={styles.detailCard}
          style={{ textAlign: "center", padding: "38px 20px" }}
        >
          <span
            className="sl-spin"
            aria-hidden="true"
            style={{
              width: 42,
              height: 42,
              border: "3px solid #d9e6ff",
              borderTopColor: T.action,
              borderRadius: "50%",
              display: "inline-block",
              marginBottom: 20,
            }}
          />
          <h2>Submitting your contribution</h2>
          <p role="status">
            Waiting for the Testnet transaction result. Keep this page open.
          </p>
          <p>{label} at an indicative Testnet conversion rate.</p>
        </section>
      </div>
    );
  if (phase === "done" && done)
    return (
      <div className={`${styles.screen} ${styles.disasterScreen}`}>
        <SubmissionStatusPanel guard={submission} onRefresh={refresh} />
        <div className={styles.publicBack}>
          <button
            className={styles.backLink}
            type="button"
            onClick={() => {
              setDone(null);
              if (initialPhase === "amount") router.push("/vault");
              else setPhase("view");
            }}
          >
            {Ico.back({ size: 14, c: T.action })} Back to the pool
          </button>
        </div>
        <section className={styles.rulesSection}>
          <span className={styles.eyebrow}>Transaction confirmed</span>
          <h1>Contribution received.</h1>
          <p>
            {done.amountLabel} at an indicative Testnet conversion rate. These are
            valueless Testnet tokens.
          </p>
        </section>
        <VaultGiftCard amount={done.amount} />
        <div className={styles.detailCard} style={{ marginTop: 17 }}>
          <h3>Public pool balance</h3>
          <p>
            {pool?.ok
              ? `${formatXlmDisplay(pool.status.balance)} Testnet XLM`
              : "Refresh to read the latest pool balance."}
          </p>
          {done.link && (
            <a
              className={styles.receiptLink}
              href={done.link}
              target="_blank"
              rel="noopener noreferrer"
            >
              <div>
                <strong>View your transaction receipt</strong>
                <span>Verify it on Stellar Expert</span>
                <code className={styles.receiptHash}>{done.hash}</code>
              </div>
              {Ico.link({ size: 17, c: T.action })}
            </a>
          )}
        </div>
        <div className={styles.actionPair}>
          <Btn kind="secondary" onClick={() => {
            setDone(null);
            if (initialPhase === "amount") router.replace("/vault?tab=activity");
            else setPhase("view");
          }}>Done</Btn>
          <Btn onClick={() => setGiftShareOpen(true)}>Share</Btn>
        </div>
        {giftShareOpen && <VaultGiftShareSheet amount={done.amount} url={done.link} onClose={() => setGiftShareOpen(false)} />}
        <footer className={styles.footer}>
          <PoweredByStellar />
        </footer>
      </div>
    );
  if (phase === "amount")
    return (
      <div className={`${styles.screen} ${styles.disasterScreen}`}>
        <SubmissionStatusPanel guard={submission} onRefresh={refresh} />
        <div className={styles.publicBack}>
          <button
            type="button"
            className={styles.backLink}
            onClick={() => { if (initialPhase === "amount") router.push("/vault"); else setPhase("view"); }}
          >
            {Ico.back({ size: 14, c: T.action })} Disaster Vault
          </button>
          <span className={styles.publicBadge}>Stellar Testnet</span>
        </div>
        <section className={styles.publicHeader}>
          <div>
            <span className={styles.eyebrow}>Disaster Vault</span>
            <h1>Contribute</h1>
            <p>
              Add to the shared relief pool using your Testnet wallet.
            </p>
          </div>
        </section>
        <div className={styles.detailCard}>
          <label className={styles.inputLabel} htmlFor="disaster-contribution">
            Amount · {CURRENCY[currency].code}
          </label>
          <input
            id="disaster-contribution"
            className={styles.input}
            value={amount}
            inputMode="decimal"
            autoComplete="off"
            onChange={(event) => {
              touched.current = true;
              setAmount(event.target.value.replace(/[^0-9.]/g, ""));
            }}
            style={{ fontSize: 30, fontWeight: 650, padding: "19px 14px" }}
          />
          <div className={styles.actionPair} style={{ flexWrap: "wrap" }}>
            {QUICK[currency].map((value) => (
              <button
                type="button"
                key={value}
                aria-pressed={amount === value}
                className={styles.softLabel}
                style={{
                  border: 0,
                  cursor: "pointer",
                  background: amount === value ? T.action : "white",
                  color: amount === value ? "white" : T.action,
                  padding: "10px 12px",
                }}
                onClick={() => {
                  touched.current = true;
                  setAmount(value);
                }}
              >
                {formatLocalAmount(Number(value), currency)}
              </button>
            ))}
          </div>
          <p className={styles.amountNote}>
            Display currencies use an indicative conversion. The transaction
            sends valueless Stellar Testnet XLM, not real money.
          </p>
          <div className={styles.contributionDestination} role="group" aria-label="Contribution destination">
            <span>To</span>
            <strong>Disaster Vault</strong>
          </div>
        </div>
        <div className={styles.readOnlyNotice} style={{ marginTop: 17 }} role={!pool?.ok ? "status" : undefined}>
          {pool?.ok
            ? "Contributions remain open even if payouts are paused. Two different configured guardian wallets approve a payout, followed by the 20-ledger wait and spending cap."
            : `Contributions are unavailable until the v4 Testnet pool is verified. ${pool?.error ?? "Reading the configured v4 Testnet pool…"}`}
        </div>
        {err && (
          <div
            role="alert"
            className={styles.errorText}
            style={{ marginTop: 15 }}
          >
            {err}
          </div>
        )}
        <div className={styles.actionPair}>
          <Btn
            disabled={pending || amt <= 0 || !pool?.ok}
            loading={pending}
            onClick={donate}
          >
            {`Confirm Testnet contribution · ${label}`}
          </Btn>
        </div>
      </div>
    );

  const appendix = (
    <>
      <details className={styles.evidenceAppendix}>
        <summary>Historical deployment trail, before D3</summary>
        <section className={styles.detailCard}>
          <p>
            This trail belongs to the legacy single-admin deployment. Its funds
            and transactions are separate from the current v4 pool.
          </p>
          {TRAIL.map((tx) => (
            <a
              key={tx.hash}
              href={`${EXPLORER}/tx/${tx.hash}`}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.eventLink}
            >
              <span>{tx.step}</span>
              {Ico.link({ size: 13, c: T.action })}
            </a>
          ))}
          <a
            className={styles.eventLink}
            href={`${EXPLORER}/contract/${LEGACY_DISASTER_CONTRACT}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Historical Disaster contract ↗
          </a>
        </section>
      </details>
      <details className={styles.evidenceAppendix}>
        <summary>Other Salapi Testnet contracts</summary>
        <section className={styles.detailCard}>
          {CONTRACTS.map((contract) => (
            <a
              key={contract.id}
              className={styles.eventLink}
              href={`${EXPLORER}/contract/${contract.id}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span>{contract.name}</span>
              {Ico.link({ size: 13, c: T.action })}
            </a>
          ))}
          <Link className={styles.eventLink} href="/docs">
            Read the documentation ↗
          </Link>
        </section>
      </details>
      <details className={styles.evidenceAppendix}>
        <summary>Cause escrow evidence · D4</summary>
        <p className={styles.amountNote}>
          Causes use their own escrow and proof approvals. They do not use
          the D3 pool rules for the 20-ledger wait or spending cap.
        </p>
        <CampaignEvidence />
      </details>
      <details className={styles.evidenceAppendix}>
        <summary>Recurring cause rules · D5</summary>
        <p className={styles.amountNote}>
          Testnet XLM contributions fill scheduled stage targets in order. Each
          fully funded stage can be released after its due date when public
          proof has two approvals from its three configured reviewer wallets.
          After final review, donors can reclaim allocations to stages that
          have not released; released stages stay paid. The creator share is
          fixed at creation and is not a platform fee. Testnet receipts do not
          prove real-world delivery.
        </p>
        <section className={styles.detailCard}>
          <a className={styles.eventLink}
            href={`${EXPLORER}/contract/CDI6V4XTDDDAVW5GLJE6JOZ4AZO3TWCUJ54ZWYOTQFUNX4HXIJVPKK24`}
            target="_blank" rel="noopener noreferrer">
            <span>Recurring-campaign v5 · Testnet contract</span>
            {Ico.link({ size: 13, c: T.action })}
          </a>
          <Link className={styles.eventLink} href="/campaigns?mode=recurring">
            Explore recurring causes {Ico.link({ size: 13, c: T.action })}
          </Link>
          <Link className={styles.eventLink} href="/docs">
            Read the documented D5 rules {Ico.link({ size: 13, c: T.action })}
          </Link>
        </section>
      </details>
    </>
  );
  return (
    <div className={`${styles.screen} ${styles.disasterScreen} ${styles.prototypeVault}`}>
      <div className={styles.vaultPageHeader}>
        <button type="button" className={styles.backLink} onClick={goBack}>
          {Ico.back({ size: 18, c: T.ink })}
        </button>
        <h1>Disaster Vault</h1>
        <span className={styles.headerSpacer} aria-hidden="true" />
      </div>
      <div className={styles.tabs} role="tablist" aria-label={copy("Disaster Vault sections")}>
        {(["vault", "activity"] as const).map(tab => (
          <button
            key={tab}
            id={`disaster-tab-${tab}`}
            type="button"
            role="tab"
            aria-selected={activityView === (tab === "activity")}
            aria-controls={`disaster-panel-${tab}`}
            className={styles.tab}
            onClick={() => selectVaultTab(tab)}
          >
            {tab === "vault" ? copy("Vault") : copy("Activity")}
          </button>
        ))}
      </div>
      {!activityView ? (
        <>
          {featured ? <section className={styles.featuredDisaster} aria-labelledby="disaster-feature-title">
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
                  {galleryIndex === index && <span>{index + 1} / {featured.media.length}</span>}
                </button>)}
              </div>
            </div>
            <div className={styles.disasterFeatureCopy}>
              <p className={styles.disasterStatus}><i aria-hidden="true" />Ongoing disaster</p>
              <h2 id="disaster-feature-title" className="sl-cause-title">{featured.title}</h2>
              <p className={styles.disasterLocation}>{featured.location}</p>
              <div className={styles.disasterProgress} role="img" aria-label={`${causeProgressPercent(featured.raised, featured.goal)}% of the cause goal raised`}>
                <span style={{ width: `${causeProgressPercent(featured.raised, featured.goal)}%` }} />
              </div>
              <p className={styles.disasterRaised}>{formatXlmDisplay(featured.raised)} XLM raised of {formatXlmDisplay(featured.goal)} XLM
                {pool?.ok ? ` · ${formatXlmDisplay(pool.status.cap)} XLM paired payout cap` : ""}</p>
              <FeaturedPartnerStatus reference={featured.id} />
              <Link className={styles.disasterCauseLink} href={`/cause/v2-${featured.id}`}>View cause</Link>
            </div>
          </section> : <section className={styles.disasterEmpty} aria-labelledby="disaster-empty-title">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/illustrations/disaster-vault-empty.webp" alt="" />
            <div>
              <span className={styles.eyebrow}>{copy("Disaster response")}</span>
              <h2 id="disaster-empty-title">{copy(!featuredResponse ? "Checking the disaster response feed"
                : featuredResponse.ok ? "No active verified disaster response yet" : "Disaster response feed unavailable")}</h2>
              <p>{featuredResponse?.ok ? copy("Published, active Disaster relief causes will appear here with their verified campaign details.")
                : copy(featuredResponse?.error ?? "Loading the verified disaster response feed…")}</p>
              {featuredResponse && !featuredResponse.ok && <button type="button" className={styles.disasterRetry} onClick={() => void refresh()}>{copy("Try again")}</button>}
              {featuredResponse?.ok && <Link className={styles.disasterCauseLink} href="/campaigns?mode=testnet">{copy("Explore disaster relief causes")} {Ico.chev({ size: 15, c: T.action })}</Link>}
            </div>
          </section>}
          {pool?.ok && <DisasterPartnersV4 pool={pool} onRefresh={refresh}
            initialReference={searchParams.get("partner") ?? featured?.id ?? null} scrollToOnLoad={!!searchParams.get("partner")} />}
          <section className={styles.payoutDisclosure} aria-labelledby="payout-info-title">
            <h2 id="payout-info-title">{copy("How the vault pays out")}</h2>
            <p>{copy("New Cause v2 donations include a 1% Vault fee in the amount entered. That fee stays refundable in Cause escrow until an approved stage is released, then transfers into this pool. Direct Vault contributions are separate Testnet transactions.")}</p>
            <p>{copy("Once two assigned partner wallets accept, a guardian can create a release proposal. The contract snapshots 20% of the current pool balance, splits it equally between those wallets, and locks the destinations and amounts into one proposal. Two of the three configured guardians approve; execution waits 20 Stellar ledgers.")}</p>
            {!pool?.ok && <p role="status">{pool ? pool.error : copy("Reading the configured v4 Testnet pool…")}</p>}
            <div className={styles.payoutStats}>
              <span><small>{copy("20% of current pool balance")}</small><strong>{pool?.ok ? `${formatXlmDisplay(pool.status.cap)} XLM` : copy("Unavailable")}</strong></span>
              {/* Exact on purpose: this row's own label is the odd-stroop rule, so rounding it would hide the only evidence of it. */}
              <span><small>{copy("Equal shares · odd stroop to second wallet")}</small><strong>{equalShares ? `${formatStroops(equalShares[0])} / ${formatStroops(equalShares[1])} XLM` : copy("Unavailable")}</strong></span>
              <span><small>{copy("Available under rolling 24-hour cap")}</small><strong>{pool?.ok ? `${formatXlmDisplay(pool.status.allowance)} XLM` : copy("Unavailable")}</strong></span>
            </div>
            <p>{copy("Contributions stay open while payouts are paused. The rolling cap is checked once against the pool balance before either transfer; both transfers execute in one contract transaction.")}</p>
          </section>
          <DisasterNgoDirectory />
          <section className={styles.payoutDisclosure} aria-labelledby="legacy-d3-title">
            <h2 id="legacy-d3-title">{copy("Original D3 pool")}</h2>
            <p>{copy("The original D3 balance, recent contribution history, and any unsettled proposals remain on their original contract. No funds or obligations move to v4.")}</p>
            <Link className={styles.receiptLink} href="/vault/legacy-d3">
              <div><strong>{copy("Review original D3 balance, history and guardian controls")}</strong><span>{copy("Separate pool · legacy proposals · recent activity")}</span></div>
              {Ico.link({ size: 17, c: T.action })}
            </Link>
          </section>
          <details className={styles.controlsDisclosure} onToggle={(event) => setControlsOpen(event.currentTarget.open)}>
            <summary>On-chain approvals and guardian controls</summary>
            {controlsOpen ? <DisasterControls pool={pool} onRefresh={refresh} publicProof={appendix} hideTabs /> : null}
          </details>
        </>
      ) : (
        <DisasterControls
          pool={pool}
          onRefresh={refresh}
          publicProof={appendix}
          hideTabs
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
      <details className={styles.evidenceAppendix}>
        <summary>Recurring cause rules · D5</summary>
        <p className={styles.amountNote}>
          This local preview does not query or update D5. On Testnet, XLM
          contributions fill scheduled stage targets in order. Each fully
          funded stage needs public proof and two approvals from three
          configured reviewer wallets before release. After final review,
          donors can reclaim only allocations to stages that have not released.
        </p>
        <a className={styles.eventLink}
          href={`${EXPLORER}/contract/CDI6V4XTDDDAVW5GLJE6JOZ4AZO3TWCUJ54ZWYOTQFUNX4HXIJVPKK24`}
          target="_blank" rel="noopener noreferrer">
          <span>Reference D5 Testnet contract</span>
          {Ico.link({ size: 13, c: T.action })}
        </a>
        <Link className={styles.eventLink} href="/campaigns?mode=recurring">
          Preview recurring cause flow {Ico.link({ size: 13, c: T.action })}
        </Link>
      </details>
      <footer className={styles.footer}>
        <PoweredByStellar />
        <span>{copy("Public proof on Stellar Testnet.")}</span>
      </footer>
    </div>
  );
}

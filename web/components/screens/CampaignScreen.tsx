"use client";
import SuccessMotion from "@/components/ui/SuccessMotion";
import D4CampaignGallery from "@/components/D4CampaignGallery";
import CampaignDonorActivity from "@/components/CampaignDonorActivity";
import CampaignUpdateSubscription from "@/components/CampaignUpdateSubscription";
import CampaignOrganizerUpdates from "@/components/CampaignOrganizerUpdates";
import CampaignReviews from "@/components/screens/CampaignReviews";
import CampaignReportSheet from "@/components/screens/CampaignReportSheet";
import OrganizerProfileLink from "@/components/OrganizerProfileLink";

import Link from "next/link";
import Image from "next/image";
import { BookmarkSimple, Heart, ShareNetwork, UserCircle } from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Btn, Card, Ico, PoweredByStellar, T } from "@/components/ui/kit";
import { campaignApprove, campaignCloseEmpty, campaignCreate, campaignDonate, campaignEvents, campaignRefund,
  campaignRelease, campaignState, campaignSubmitProof, prepareCampaignConfirmation, cancelCampaignConfirmation } from "@/app/campaign-actions";
import { campaignDonorRecord } from "@/app/campaign-donor-actions";
import { readAccountSavedCampaigns, setAccountSavedCampaign } from "@/app/campaign-saved-actions";
import { campaignAmount, campaignSplit, creatorCutBps } from "@/lib/campaign-money";
import { formatIllustrativeUsd } from "@/lib/money";
import { formatStroops } from "@/lib/format-stroops";
import { publicProofUrl, type Campaign } from "@/lib/campaign";
import { campaignEvidence } from "@/lib/campaign-evidence";
import { isLocalPreview, normalizePreviewCampaigns, previewEvidenceUrl, PREVIEW_CAMPAIGNS, PREVIEW_WALLET as PREVIEW_ACCOUNT } from "@/lib/local-preview";
import baseStyles from "./CampaignArisan.module.css";
import detailStyles from "./CampaignDetailRevamp.module.css";
import { useUnresolvedSubmission } from "@/lib/ui/useUnresolvedSubmission";
import SubmissionStatusPanel from "@/components/ui/SubmissionStatusPanel";
import { saveCampaignPreview } from "@/lib/campaign-preview-storage";
import { useT } from "@/components/I18nProvider";
import type { Locale } from "@/lib/i18n/config";
import { vaultCampaignMedia } from "@/lib/vault-campaign-media";
import { campaignDiscoveryCopy } from "@/lib/i18n/revamp-campaign-discovery";
import { CAUSES_CATALOG_PATH, d4CampaignStatusPresentation } from "@/lib/campaign-discovery";
import { legacyXlmClosedCopy } from "@/lib/i18n/legacy-xlm-donations";
import { accountCopy } from "@/lib/i18n/revamp-account";
import { useGoBack } from "@/lib/ui/useGoBack";
import { campaignDonorBadge } from "@/lib/ui/testnet-donor";
import { circlesCopy } from "@/lib/i18n/revamp-circles";
import { circleDisplayTitle } from "@/lib/i18n/circles-content";
import { SEED_CIRCLES } from "@/lib/circles/seed";
import AvailableWalletBalance from "@/components/AvailableWalletBalance";
import CampaignDonationBadge from "@/components/CampaignDonationBadge";
import { useCirclesSignupIdentity } from "@/lib/ui/useCirclesSignupIdentity";
import { useLegacyXlmDollars } from "@/lib/ui/useLegacyXlmDollars";
const styles = { ...baseStyles, ...detailStyles };
const PREVIEW_WALLET = PREVIEW_ACCOUNT.address;
const previewCopy: Record<Locale, { failed: string; unavailable: string; saved: string; title: string }> = {
  en: {
    failed: "Could not verify browser storage. This demo change was not confirmed. Your inputs are unchanged. No transaction was sent.",
    unavailable: "Browser storage is unavailable. This demo change was not confirmed. No transaction was sent.",
    saved: "Local cause preview saved for this browser session. Example data only, no transaction was sent.",
    title: "Local cause demo complete",
  },
  id: {
    failed: "Penyimpanan browser belum bisa dipastikan. Perubahan simulasi belum terkonfirmasi. Isianmu tetap aman. Tidak ada transaksi yang dikirim.",
    unavailable: "Penyimpanan browser tidak tersedia. Perubahan simulasi belum terkonfirmasi. Tidak ada transaksi yang dikirim.",
    saved: "Pratinjau galang dana lokal tersimpan untuk sesi browser ini. Cuma data contoh, tidak ada transaksi yang dikirim.",
    title: "Simulasi galang dana lokal selesai",
  },
  tl: {
    failed: "Hindi ma-verify ang browser storage. Hindi na-confirm ang pagbabago sa demo. Walang nabago sa inputs mo. Walang transaction na pinadala.",
    unavailable: "Hindi magamit ang browser storage. Hindi na-confirm ang pagbabago sa demo. Walang transaction na pinadala.",
    saved: "Na-save ang local fundraiser preview para sa browser session na ito. Sample lang ito, walang transaction na pinadala.",
    title: "Tapos na ang local fundraiser demo",
  },
  vi: {
    failed: "Chưa xác nhận được bộ nhớ trình duyệt. Thay đổi mô phỏng chưa được xác nhận. Dữ liệu bạn nhập vẫn giữ nguyên. Không có giao dịch nào được gửi.",
    unavailable: "Không dùng được bộ nhớ trình duyệt. Thay đổi mô phỏng chưa được xác nhận. Không có giao dịch nào được gửi.",
    saved: "Đã lưu bản xem trước mục đích gây quỹ cho phiên trình duyệt này. Chỉ là dữ liệu mẫu, không gửi giao dịch nào.",
    title: "Hoàn tất mô phỏng mục đích gây quỹ cục bộ",
  },
};

const field: CSSProperties = { width: "100%", border: `1px solid ${T.hairline}`, borderRadius: 10, padding: 10, fontSize: 14, background: "white", boxSizing: "border-box" };
const group: CSSProperties = { display: "grid", gap: 10 };
const wordBreak: CSSProperties = { overflowWrap: "anywhere", fontFamily: T.fontMono, fontSize: 11 };
const stamp = (seconds: string) => `${new Date(Number(seconds) * 1000).toLocaleString("en-GB", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" })} UTC`;
const safeProof = (url: string) => { const local = previewEvidenceUrl(url); if (local) return local; try { return publicProofUrl(url); } catch { return null; } };
function campaignDisplayTitle(campaign: Pick<Campaign, "title">, circleId: string | undefined, locale: Locale) {
  return circleId ? circleDisplayTitle(circleId, locale) ?? campaign.title : campaign.title;
}
type State = Awaited<ReturnType<typeof campaignState>>;
type Result = Awaited<ReturnType<typeof campaignCreate>>;
type CampaignConfirmationRequest =
  | { kind: "create"; input: unknown }
  | { kind: "donate"; campaignId: string; amountStroops: string }
  | { kind: "submit_proof"; campaignId: string; hash: string; url: string }
  | { kind: "approve" | "release" | "refund" | "close_empty"; campaignId: string };
type DonationSnapshot = {
  campaignId: string;
  title: string;
  amountStroops: string;
  creatorCutBps: number;
  beneficiaryWallet: string;
  ownerId: string | null;
  ownerRevision: number;
};
type CampaignConfirmation = { label: string; action: (intentId: string) => Promise<Result>;
  intentId: string | null; actionKind: string | null; request: CampaignConfirmationRequest;
  donation?: DonationSnapshot; feeStroops?: string; created?: boolean; preview?: () => boolean };
type DonationReceipt = DonationSnapshot & (
  { mode: "testnet"; link: string; hash: string; anonymous: boolean; publicProfileOk: boolean }
  | { mode: "local"; receiptId: string }
);
type Run = (label: string, request: CampaignConfirmationRequest, action: (intentId: string) => Promise<Result>, created?: boolean, preview?: () => boolean) => void;
type CauseDetailTab = "Story" | "Activity" | "Proof" | "Reviews";
const SAVED_CAMPAIGNS_KEY = "salapi.d4.saved-campaigns.v1";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className={styles.field}>{label}{children}</label>;
}
function AddressLink({ address }: { address: string }) {
  return <a style={wordBreak} href={`https://stellar.expert/explorer/testnet/account/${address}`} target="_blank" rel="noreferrer">{address}</a>;
}

function CreateCampaign({ run, busy, onPreviewCreate, initialCreate = false, standalone = false }: { run: Run; busy: boolean; onPreviewCreate?: (campaign: Campaign) => boolean; initialCreate?: boolean; standalone?: boolean }) {
  const { locale } = useT();
  const h = campaignDiscoveryCopy(locale);
  const [values, setValues] = useState({ title: "", beneficiary: "", creatorCut: "5", funding: "", review: "", a: "", b: "", c: "" });
  const [step, setStep] = useState(1);
  const [error, setError] = useState("");
  const input = (key: keyof typeof values, label: string, type = "text") => <Field label={label}><input className={styles.input} type={type} autoFocus={key === "title" && initialCreate}
    value={values[key]} onChange={e => { const value = e.target.value; setValues(previous => ({ ...previous, [key]: value })); setError(""); }} disabled={busy} step={type === "datetime-local" ? "60" : undefined} /></Field>;
  function validate(target: number) {
    try {
      setError("");
      if (target >= 1 && !values.title.trim()) throw new Error(h("Enter a cause name."));
      if (target >= 2) {
        try { creatorCutBps(values.creatorCut); }
        catch (e) {
          const message = e instanceof Error ? e.message : "Invalid cause";
          if (message === "Creator share must be 0–10%, with at most 2 decimal places" || message === "Creator share cannot exceed 10%") throw new Error(h(message));
          throw e;
        }
        if (!/^G[A-Z2-7]{55}$/.test(values.beneficiary.trim())) throw new Error("Enter complete Stellar public wallet addresses beginning with G.");
      }
      if (target >= 3) {
        const fundingDeadline = String(new Date(values.funding).getTime() / 1000);
        const reviewDeadline = String(new Date(values.review).getTime() / 1000);
        if (!/^\d+$/.test(fundingDeadline) || Number(fundingDeadline) <= Date.now() / 1000) throw new Error("Funding must end in the future. Review must end after funding.");
        if (!/^\d+$/.test(reviewDeadline) || Number(reviewDeadline) <= Number(fundingDeadline)) throw new Error("Funding must end in the future. Review must end after funding.");
      }
      if (target >= 4) {
        if (![values.a, values.b, values.c].every(value => /^G[A-Z2-7]{55}$/.test(value.trim()))) throw new Error("Enter complete Stellar public wallet addresses beginning with G.");
        if (new Set([values.a.trim(), values.b.trim(), values.c.trim()]).size !== 3) throw new Error("Choose three different approver wallets.");
      }
      return true;
    } catch (e) { setError(e instanceof Error ? e.message : "Invalid cause"); return false; }
  }
  function submit() {
    if (!validate(4)) return;
    try {
      const fundingDeadline = String(new Date(values.funding).getTime() / 1000);
      const reviewDeadline = String(new Date(values.review).getTime() / 1000);
      run(`Create “${values.title}” with a ${values.creatorCut}% creator share. Funding closes ${new Date(values.funding).toLocaleString()}; review closes ${new Date(values.review).toLocaleString()}. The three approvers, recipients, share and deadlines cannot be changed.`,
        { kind: "create", input: { title: values.title, beneficiary: values.beneficiary, creatorCut: values.creatorCut,
          fundingDeadline, reviewDeadline, approvers: [values.a, values.b, values.c] } },
        intentId => campaignCreate(intentId), true, () => {
            const saved = onPreviewCreate?.({ id: String(Date.now()), title: values.title, state: "Funding", config: { creator: PREVIEW_WALLET, beneficiary: values.beneficiary, creator_cut_bps: Number(creatorCutBps(values.creatorCut)), funding_deadline: fundingDeadline, review_deadline: reviewDeadline, approvers: [values.a, values.b, values.c], token: "Local preview Testnet XLM" }, total: "0", escrow: "0", proofHash: null, proofUrl: "", approvals: [], contribution: { amount: "0", refunded: false } });
            if (!saved) return false;
            setValues({ title: "", beneficiary: "", creatorCut: "5", funding: "", review: "", a: "", b: "", c: "" });
            return true;
          });
    } catch (e) { setError(e instanceof Error ? e.message : "Invalid cause"); }
  }
  const stepNames = ["Cause basics", "Beneficiary", "Funding dates", "Reviewers"] as const;
  const headings = ["Name your cause", "Set beneficiary and creator share", "Set funding and review dates", "Choose three distinct reviewers"] as const;
  function advance() { if (validate(step)) setStep(current => current + 1); }
  return <details className={`${styles.card} ${styles.creation}`} open={initialCreate || undefined}><summary className={styles.createSummary} hidden={standalone}><div><strong>{h("Start a cause")}</strong><span>{h("Bring your cause to the community.")}</span></div>{Ico.plus({ c: T.action, size: 20 })}</summary>
    <div className={styles.formSection}>
      <ol className={styles.createProgress} aria-label={h("Cause setup progress")}>
        {stepNames.map((name, index) => <li key={name} aria-current={step === index + 1 ? "step" : undefined}>{h(name)}</li>)}
      </ol>
      <section className={styles.createStep} aria-labelledby="campaign-create-step-title">
        <h2 id="campaign-create-step-title">{h(headings[step - 1])}</h2>
        <p className={styles.muted}>{h("These Testnet contract terms become fixed after creation.")}</p>
        {step === 1 ? input("title", h("1. Name your cause")) : null}
        {step === 2 ? <>
          {input("beneficiary", h("Beneficiary public wallet"))}
          {input("creatorCut", h("Creator share, 0 to 10%"))}
          <p className={styles.muted}>{h("The creator share is not a Salapi platform fee.")}</p>
        </> : null}
        {step === 3 ? <>
          {input("funding", h("3. Funding closes"), "datetime-local")}
          {input("review", h("Review closes"), "datetime-local")}
          <p className={styles.muted}>{h("Dates use your local timezone. Proof review starts after funding closes.")}</p>
        </> : null}
        {step === 4 ? <>
          {input("a", h("4. Approver 1 public wallet"))}
          {input("b", h("Approver 2 public wallet"))}
          {input("c", h("Approver 3 public wallet"))}
        </> : null}
        {error && <p className={styles.error} role="alert">{error}</p>}
        <div className={styles.createStepActions} data-first={step === 1 || undefined}>
          {step > 1 ? <Btn kind="secondary" disabled={busy} onClick={() => { setError(""); setStep(current => current - 1); }}>{h("Back")}</Btn> : null}
          <Btn disabled={busy} onClick={step < 4 ? advance : submit}>{step < 4 ? h("Continue") : h("Review cause terms")}</Btn>
        </div>
      </section>
      <p className={styles.muted}>{h("After creation, add a public gallery of organizer photos from the cause page. These photos are not delivery proof.")}</p>
    </div>
  </details>;
}

function CampaignCard({ c, circleId, viewer, now, run, busy, detail, onPreviewUpdate, onOpenDonation, saved, saveBusy, saveMessage, onSave, donationsClosed = false }: { c: Campaign; circleId?: string; viewer: string | null; now: bigint; run: Run; busy: boolean; detail: boolean; onPreviewUpdate: (campaign: Campaign) => boolean; onOpenDonation: (campaign: Campaign, amount: string) => void; saved: boolean; saveBusy: boolean; saveMessage: string; onSave: () => void; donationsClosed?: boolean }) {
  const { locale } = useT();
  const displayTitle = campaignDisplayTitle(c, circleId, locale);
  const donorCopy = circlesCopy(locale);
  const donorBadge = campaignDonorBadge(c, viewer, isLocalPreview);
  const photoCopy = campaignDiscoveryCopy(locale);
  const media = vaultCampaignMedia(c, isLocalPreview);
  const [amount, setAmount] = useState("");
  const [hash, setHash] = useState("");
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [detailTab, setDetailTab] = useState<CauseDetailTab>("Story");
  const [shareNotice, setShareNotice] = useState("");
  const detailTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const active = c.state === "Funding" || c.state === "PendingProof" || c.state === "Refundable";
  const fundingOpen = c.state === "Funding" && now < BigInt(c.config.funding_deadline);
  // [C17] Once USDC is the default this earlier XLM cause takes no new donation (the server refuses too): no Donate or
  // amount form, a closed state instead. Proof, approval, release, refund and history are unchanged.
  const donationOpen = fundingOpen && !donationsClosed;
  const closedCopy = fundingOpen && donationsClosed ? legacyXlmClosedCopy(locale) : null;
  // A viewer whose money is USDC (owner decision, 7 Dec 2026) sees this XLM cause's current figures as the "≈" market
  // estimate in their currency, or "Value unavailable": no XLM amount and no fixed illustrative rate. Off: unchanged.
  const xlm = useLegacyXlmDollars();
  const reviewOpen = now >= BigInt(c.config.funding_deadline) && now < BigInt(c.config.review_deadline);
  const quorum = c.approvals.length >= 2;
  const refundOpen = active && now >= BigInt(c.config.review_deadline) && !quorum;
  const split = campaignSplit(BigInt(c.total), BigInt(c.config.creator_cut_bps));
  let donationStroops: bigint | null = null;
  try { if (amount.trim()) donationStroops = campaignAmount({ amount, currency: "en" }); } catch { /* The review button reports invalid input. */ }
  const lifecycle = d4CampaignStatusPresentation(c, now, locale, { donationsClosed });
  // The Cause v1 legacy block: chip and sentence under the figures; on the detail, "Browse current Causes" is the primary
  // button of the action bar where Donate was, and a list card (no action bar) keeps it as a link.
  const closedNotice = closedCopy && <div className={styles.legacyClosed} role="status" data-testid="legacy-xlm-closed">
    <span>{closedCopy.chip}</span><p>{closedCopy.notice}</p>{!detail && <Link href={CAUSES_CATALOG_PATH}>{closedCopy.browse}</Link>}
  </div>;
  const terminal = c.state === "Released" || c.state === "Closed";
  const detailTabs: CauseDetailTab[] = terminal ? ["Story", "Activity", "Proof", "Reviews"] : ["Story", "Activity", "Proof"];
  const category = circleId ? SEED_CIRCLES.find(circle => circle.id === circleId)?.category : undefined;
  const currentStep = c.state === "Released" ? 3 : c.proofHash ? 2 : fundingOpen ? 0 : 1;
  const role = viewer === c.config.creator ? "Creator" : viewer && c.config.approvers.includes(viewer) ? "Approver" : "Supporter";
  function donate() {
    if (detail) { onOpenDonation(c, amount); return; }
    try {
      setError(""); const stroops = campaignAmount({ amount, currency: "en" });
      run(`Donate ${amount.trim()} USD (${formatStroops(stroops)} Testnet XLM) to cause #${c.id}. Funds remain escrowed pending proof review. USD is an illustrative display amount, not a fiat payment.`,
        { kind: "donate", campaignId: c.id, amountStroops: stroops.toString() }, intentId => campaignDonate(intentId), false,
        () => { const saved = onPreviewUpdate({ ...c, total: String(BigInt(c.total) + stroops), escrow: String(BigInt(c.escrow) + stroops), contribution: { amount: String(BigInt(c.contribution.amount) + stroops), refunded: false } }); if (saved) setAmount(""); return saved; });
    } catch (e) { setError(e instanceof Error ? e.message : "Invalid amount"); }
  }
  async function shareCause() {
    const url = typeof window === "undefined" ? "" : window.location.href;
    if (navigator.share) {
      try {
        await navigator.share({ title: displayTitle, text: `See the cause details for ${displayTitle} on Salapi.`, url });
        setShareNotice("Share sheet opened.");
        return;
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setShareNotice("Cause link copied.");
    } catch {
      setShareNotice("Could not share the cause link. Copy the page address to share it.");
    }
  }
  function handleTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    const target = event.key === "ArrowRight" ? (index + 1) % detailTabs.length
      : event.key === "ArrowLeft" ? (index - 1 + detailTabs.length) % detailTabs.length
        : event.key === "Home" ? 0 : event.key === "End" ? detailTabs.length - 1 : -1;
    if (target < 0) return;
    event.preventDefault();
    setDetailTab(detailTabs[target]);
    detailTabRefs.current[target]?.focus();
  }
  return <section className={`${styles.card} ${media ? styles.photoCard : ""} ${detail ? styles.detailCampaignCard : ""}`} aria-label={`Cause #${c.id}`}>
    {media && !detail ? <header className={styles.campaignPhoto}>
      <Image src={media.coverSrc} fill sizes="(max-width: 500px) 100vw, 460px" alt="" />
      <div><span>{photoCopy("Illustrative cause photo")}</span><Link href={`/campaigns?id=${c.id}`}><h2>{displayTitle}</h2></Link></div>
    </header> : null}
    {detail && <D4CampaignGallery key={c.id} campaignId={c.id} creatorWallet={c.config.creator} viewer={viewer}
      localPreview={isLocalPreview} examplePhotos={media?.gallery} hero />}
    <div className={`${styles.stack} ${detail ? styles.detailCampaignBody : media ? styles.photoCardBody : ""}`}>
    <CampaignDonationBadge support={viewer && !isLocalPreview && BigInt(c.contribution.amount) > 0n ? { amount: c.contribution.amount, status: c.contribution.refunded ? "refunded" : "donated" } : undefined} />
    {media && !detail ? <Link className={styles.organizerProfile} href={media.organizerHref} aria-label={`${photoCopy("View example organizer profile")}: ${media.organizerName}`}>
      <Image src={media.organizerPhotoSrc} width={44} height={44} alt={photoCopy("Illustrative profile photo, not a verified identity")} />
      <span><small>{photoCopy("Fictional organizer example")}</small><strong>{media.organizerName}</strong></span>{Ico.chev({size:16,c:T.action})}
    </Link> : null}
    <div className={detail ? styles.detailHeading : undefined}>
      {detail && category && <span className={styles.detailCategory}>{category[0].toUpperCase() + category.slice(1)}</span>}
      {detail ? <span className={styles.visuallyHidden}>Cause #{c.id.length > 8 ? "Local draft" : c.id}</span>
        : <div className={styles.row}><span className={styles.eyebrow}>Cause #{c.id.length > 8 ? "Local draft" : c.id}</span></div>}
      {(!media || detail) && (detail ? <h1>{displayTitle}</h1> : <Link href={`/campaigns?id=${c.id}`}><h2>{displayTitle}</h2></Link>)}
      {viewer && !detail && <p className={styles.muted}>{role}</p>}
    </div>
    {detail && !isLocalPreview ? <div className={styles.detailOrganizer}>
      <UserCircle size={38} weight="light" aria-hidden="true" />
      <span><small>Organizer</small><strong>Public wallet</strong><AddressLink address={c.config.creator} /><OrganizerProfileLink address={c.config.creator} /></span>
    </div> : null}
    {detail ? <div className={styles.detailFundingSummary} data-testid="campaign-detail-funding-summary" role="group" aria-label="Cause funding summary">
      <div className={styles.detailFundingAmounts}>
        <div><small>Total donated · USD estimate</small><strong>{xlm.dollarsOnly ? xlm.now(c.total) : <>≈ {formatIllustrativeUsd(c.total)} <span>{formatStroops(c.total)} Testnet XLM</span></>}</strong></div>
        <div><small>Funding goal</small><strong>Not recorded</strong></div>
      </div>
      <div className={styles.detailFundingStatus} data-tone={lifecycle.tone} data-testid="campaign-lifecycle-status" aria-label={lifecycle.accessibleLabel}>
        <strong>{lifecycle.label}</strong>
        {lifecycle.detail && <small>{lifecycle.detail}</small>}
      </div>
      <small className={styles.detailFundingNote}>{isLocalPreview ? "Example amounts only · no transaction was sent." : "Amounts come from the D4 Testnet contract; USD figures are estimates only."}</small>
      {closedNotice}
    </div> : <>
      <div className={styles.lifecycleStatus} data-tone={lifecycle.tone} data-testid="campaign-lifecycle-status" aria-label={lifecycle.accessibleLabel}>
        <strong>{lifecycle.label}</strong>
        {lifecycle.detail && <small>{lifecycle.detail}</small>}
      </div>
      <div className={styles.metrics}>
        <div><small>Total donated · USD estimate</small><strong>{xlm.dollarsOnly ? xlm.now(c.total) : <>≈ {formatIllustrativeUsd(c.total)} <span>{formatStroops(c.total)} Testnet XLM</span></>}</strong></div>
        <div><small>Remaining escrow · USD estimate</small><strong>{xlm.dollarsOnly ? xlm.now(c.escrow) : <>≈ {formatIllustrativeUsd(c.escrow)} <span>{formatStroops(c.escrow)} Testnet XLM</span></>}</strong></div>
      </div>
      {closedNotice}
    </>}
    {detail && <div className={styles.detailActions} data-closed={!donationOpen && !closedCopy ? true : undefined} role="group" aria-label="Cause actions">
      <button className={styles.detailSave} type="button" aria-label={saved ? "Remove from saved causes" : "Save this cause"} aria-pressed={saved} disabled={saveBusy} onClick={onSave}>
        <BookmarkSimple size={20} weight={saved ? "fill" : "regular"} aria-hidden="true" />
      </button>
      <button className={styles.detailShare} type="button" onClick={() => void shareCause()}><ShareNetwork size={17} aria-hidden="true" /><span>Share</span></button>
      {donationOpen && (!viewer
        ? <Link className={styles.detailDonate} href={`/signin?next=${encodeURIComponent(`/campaigns?id=${c.id}`)}`}><span>Sign in to donate</span>{Ico.chev({ size: 16 })}</Link>
        : <button id={`campaign-donate-${c.id}`} className={styles.detailDonate} type="button" disabled={busy} onClick={() => onOpenDonation(c, amount)}><span>Donate</span>{Ico.chev({ size: 16 })}</button>)}
      {closedCopy && <Link className={styles.detailDonate} href={CAUSES_CATALOG_PATH} data-testid="legacy-xlm-browse"><span>{closedCopy.browse}</span>{Ico.chev({ size: 16 })}</Link>}
    </div>}
    {detail && <>
      {(shareNotice || saveMessage) && <p className={styles.detailActionNotice} role="status">{shareNotice || saveMessage}</p>}
      <div className={styles.campaignTabs} role="tablist" aria-label="Cause details">
        {detailTabs.map((tab, index) => <button key={tab} ref={node => { detailTabRefs.current[index] = node; }} type="button" role="tab"
          id={`cause-${c.id}-tab-${tab.toLowerCase()}`} tabIndex={detailTab === tab ? 0 : -1} aria-selected={detailTab === tab}
          aria-controls={`cause-${c.id}-panel-${tab.toLowerCase()}`} onClick={() => setDetailTab(tab)} onKeyDown={event => handleTabKeyDown(event, index)}>{tab}</button>)}
      </div>
      <section className={styles.detailTabPanel} role="tabpanel" id={`cause-${c.id}-panel-story`} aria-labelledby={`cause-${c.id}-tab-story`} hidden={detailTab !== "Story"}>
        <article className={styles.storyCard}><h2>Cause story</h2><p>No story has been shared for this cause.</p>
          <small>The D4 contract records contributions, escrow, fixed terms and proof. It does not store a cause story.</small></article>
      </section>
    </>}
    {viewer && donationOpen && !detail && <div className={styles.donationForm} id={`campaign-donate-${c.id}`}>
      {detail && <AvailableWalletBalance />}
      <div className={styles.formGrid}><Field label="Donation amount (USD)"><input id={`campaign-donation-amount-${c.id}`} className={`${styles.input} ${styles.amountInput}`} placeholder="0.00" inputMode="decimal" maxLength={64} value={amount} onChange={e => setAmount(e.target.value)} disabled={busy} /></Field></div>
      <div className={styles.presets}>{["2", "5", "10", "20"].map(value => <button key={value} type="button" disabled={busy} aria-pressed={amount === value} onClick={() => setAmount(value)}>${value}</button>)}</div>
      {donationStroops !== null && <small>Token amount: {formatStroops(donationStroops)} Testnet XLM</small>}
      <small>USD uses the same fixed illustrative Testnet conversion as Send by @username. Only valueless XLM moves; no fiat payment or USDC transfer occurs.</small>
      <Btn disabled={busy || !amount.trim()} onClick={donate} leading={<Heart size={18} weight="fill" aria-hidden="true" />}>Donate · Review amount</Btn>
      {error && <p className={styles.error} role="alert">{error}</p>}
    </div>}
    {detail && <div className={styles.detailTabPanel} role="tabpanel" id={`cause-${c.id}-panel-activity`} aria-labelledby={`cause-${c.id}-tab-activity`} hidden={detailTab !== "Activity"}>
      {detailTab === "Activity" && <>
        <div id="campaign-activity" className={styles.campaignActivity}>
          {!isLocalPreview && c.title.startsWith("QA Circles: ") && <>
            <CampaignDonorActivity campaignId={c.id} refreshKey={`${c.total}:${c.escrow}`} />
            <CampaignUpdateSubscription campaignId={c.id} />
            <CampaignOrganizerUpdates campaignId={c.id} />
          </>}
          {!terminal && <CampaignReviews campaignId={c.id} title={displayTitle} />}
        </div>
        <nav className={styles.campaignFeedbackLinks} aria-label="Cause feedback">
          <Link href={`/cause/${c.id}/feedback`}>Send feedback</Link><Link href={`/cause/${c.id}/report`}>Report this cause</Link>
        </nav>
      </>}
    </div>}
    {detail && terminal && <div className={styles.detailTabPanel} role="tabpanel" id={`cause-${c.id}-panel-reviews`} aria-labelledby={`cause-${c.id}-tab-reviews`} hidden={detailTab !== "Reviews"}>
      {detailTab === "Reviews" && <CampaignReviews campaignId={c.id} title={displayTitle} />}
    </div>}
    <div className={detail ? styles.detailTabPanel : styles.stack} role={detail ? "tabpanel" : undefined}
      hidden={detail ? detailTab !== "Proof" : undefined}
      id={detail ? `cause-${c.id}-panel-proof` : undefined} aria-labelledby={detail ? `cause-${c.id}-tab-proof` : undefined}>
    {detail && <><h2 className={styles.proofHeading}>Public proof and fixed terms</h2>
      <p className={styles.proofIntro}>If two configured wallets do not approve the same proof before review closes, each donor may claim a refund under the contract rules.</p>
      <div className={styles.detailEscrow} data-testid="campaign-detail-escrow">
        <small>Remaining escrow · USD estimate</small>
        <strong>{xlm.dollarsOnly ? xlm.now(c.escrow) : <>≈ {formatIllustrativeUsd(c.escrow)} <span>{formatStroops(c.escrow)} Testnet XLM</span></>}</strong>
      </div>
    </>}
    <div className={styles.steps}>{["Fund", "Submit proof", "2 approvals", "Release"].map((label, i) => <div key={label} className={`${styles.step} ${i <= currentStep ? styles.stepCurrent : ""}`}>{i + 1}. {label}</div>)}</div>
    {!detail && <Link href={`/campaigns?id=${c.id}`} className={styles.textButton}>View cause and terms →</Link>}
    {xlm.dollarsOnly ? <p className={styles.muted}>On release: {xlm.now(split.beneficiary)} to beneficiary, {xlm.now(split.creator)} to creator ({c.config.creator_cut_bps / 100}%).</p>
      : <p className={styles.muted}>On release: ≈ {formatIllustrativeUsd(split.beneficiary)} to beneficiary ({formatStroops(split.beneficiary)} XLM), ≈ {formatIllustrativeUsd(split.creator)} to creator ({formatStroops(split.creator)} XLM, {c.config.creator_cut_bps / 100}%).</p>}
    <details className={styles.terms}><summary>Locked terms and recipients</summary><div style={{ ...group, marginTop: 8 }}>
      <div>Creator<br /><AddressLink address={c.config.creator} /></div>
      <div>Beneficiary<br /><AddressLink address={c.config.beneficiary} /></div>
      <div style={{ fontSize: 12 }}>Funding closes: {stamp(c.config.funding_deadline)}<br />Review closes: {stamp(c.config.review_deadline)}</div>
      <div style={wordBreak}>Token: {c.config.token}</div>
      {c.config.approvers.map((address, i) => <div key={address}>Approver {i + 1}: {c.approvals.includes(address) ? "Approved" : "Not approved"}<br /><AddressLink address={address} /></div>)}
    </div></details>
    <div><strong style={{ fontSize: 13 }}>{c.approvals.length}/3 wallet approvals</strong><p className={styles.muted}>Two configured wallets must approve the same proof before review closes. Approval does not prove real-world delivery.</p></div>
    {c.proofHash && <div><h3>{isLocalPreview ? "Example proof" : "Submitted proof"}</h3>{safeProof(c.proofUrl) && <a href={safeProof(c.proofUrl)!} target="_blank" rel="noreferrer">{isLocalPreview ? "Open example document" : "Open public proof document"}</a>}
      <p style={wordBreak}>SHA-256: {c.proofHash}</p><small>A hash identifies the document; it does not verify that its claims are true.</small></div>}
    {viewer && <div className={styles.donorRecord}>
      {donorBadge && <span className={donorBadge === "testnet" ? styles.testnetDonor : styles.exampleDonor} data-testid="campaign-donor-badge" data-evidence={donorBadge}>{donorCopy(donorBadge === "testnet" ? "Testnet donor" : "Example donor")}</span>}
      {xlm.dollarsOnly
        // Held in escrow it reads at today's estimate; once refunded it is a past movement with no price here, so the
        // record says Refunded alone.
        ? <p>{isLocalPreview ? donorCopy("Your example contribution") : donorCopy("Your wallet's recorded contribution")}: {c.contribution.refunded ? "Refunded" : xlm.now(c.contribution.amount)}</p>
        : <p>{isLocalPreview ? donorCopy("Your example contribution") : donorCopy("Your wallet's recorded contribution")}: ≈ {formatIllustrativeUsd(c.contribution.amount)} · {formatStroops(c.contribution.amount)} XLM{c.contribution.refunded ? " · Refunded" : ""}</p>}
      {donorBadge === "testnet" && <small>{donorCopy("Confirmed by this wallet's D4 contract record. Not a fiat donation, KYC check or proof of delivery.")}</small>}
      {donorBadge === "example" && <small>{donorCopy("Browser-only example. No confirmed Testnet donation or donor badge.")}</small>}
    </div>}
    {viewer === c.config.creator && c.state === "Funding" && reviewOpen && <div id="campaign-proof" style={group}>
      <h3>Submit proof once</h3>
      <Field label="Public proof URL"><input style={field} type="url" value={url} onChange={e => setUrl(e.target.value)} disabled={busy} /></Field>
      <Field label="Proof SHA-256"><input style={field} value={hash} onChange={e => setHash(e.target.value)} maxLength={64} disabled={busy} /></Field>
      <Field label="Calculate hash from proof file (optional)"><input type="file" disabled={busy} onChange={async e => {
        const file = e.target.files?.[0]; if (!file) return;
        if (file.size > 10 * 1024 * 1024) { setError("Proof file must be under 10 MB"); return; }
        const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
        setHash(Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join(""));
      }} /></Field>
      <small>The file stays on this device. Publish it separately and supply its public HTTPS link. Do not include private information.</small>
      <Btn disabled={busy} onClick={() => { if (!safeProof(url) || !/^[a-fA-F0-9]{64}$/.test(hash) || /^0+$/.test(hash)) { setError("Enter a public HTTPS proof link and a non-zero SHA-256 hash."); return; } run(`Submit proof ${hash} for cause #${c.id}. It cannot be replaced.`,
        { kind: "submit_proof", campaignId: c.id, hash, url }, intentId => campaignSubmitProof(intentId), false,
        () => onPreviewUpdate({ ...c, state: "PendingProof", proofHash: hash.toLowerCase(), proofUrl: url })); }}>Review proof submission</Btn>
    </div>}
    {viewer && c.config.approvers.includes(viewer) && c.state === "PendingProof" && reviewOpen && <Btn disabled={busy || c.approvals.includes(viewer)}
      onClick={() => run(`Approve the submitted proof ${c.proofHash} for cause #${c.id}. Confirm you have reviewed the document.`,
        { kind: "approve", campaignId: c.id }, intentId => campaignApprove(intentId), false,
        () => onPreviewUpdate({ ...c, approvals: [...c.approvals, viewer] }))}>Approve proof</Btn>}
    {viewer && c.state === "PendingProof" && quorum && <Btn disabled={busy} onClick={() => run(`Release cause #${c.id}: ≈ ${formatIllustrativeUsd(split.creator)} (${formatStroops(split.creator)} XLM) to creator and ≈ ${formatIllustrativeUsd(split.beneficiary)} (${formatStroops(split.beneficiary)} XLM) to beneficiary. This completes the cause.`,
      { kind: "release", campaignId: c.id }, intentId => campaignRelease(intentId), false,
      () => onPreviewUpdate({ ...c, state: "Released", escrow: "0" }))}>Release funds</Btn>}
    {viewer && refundOpen && BigInt(c.contribution.amount) > 0n && !c.contribution.refunded && <Btn disabled={busy} onClick={() => run(`Return your full ≈ ${formatIllustrativeUsd(c.contribution.amount)} (${formatStroops(c.contribution.amount)} XLM) donation from cause #${c.id} to your original wallet. The original XLM amount, not a fixed USD value, is refunded.`,
      { kind: "refund", campaignId: c.id }, intentId => campaignRefund(intentId), false,
      () => onPreviewUpdate({ ...c, escrow: String(BigInt(c.escrow) - BigInt(c.contribution.amount)), contribution: { ...c.contribution, refunded: true } }))}>Claim full refund</Btn>}
    {viewer && refundOpen && c.total === "0" && <Btn kind="secondary" disabled={busy} onClick={() => run(`Close empty cause #${c.id}.`,
      { kind: "close_empty", campaignId: c.id }, intentId => campaignCloseEmpty(intentId), false,
      () => onPreviewUpdate({ ...c, state: "Closed" }))}>Close empty cause</Btn>}
    {error && !(viewer && donationOpen) && <p className={styles.error} role="alert">{error}</p>}
    {detail && <nav className={styles.campaignFeedbackLinks} aria-label="Cause feedback">
      <Link href={`/cause/${c.id}/feedback`}>Send feedback</Link><Link href={`/cause/${c.id}/report`}>Report this cause</Link>
    </nav>}
    </div>
  </div></section>;
}

function CampaignDonationAmountStage({ campaign, circleId, displayTitle, amount, setAmount, busy, error, onBack, onContinue }: {
  campaign: Campaign; circleId?: string; displayTitle: string; amount: string; setAmount: (value: string) => void; busy: boolean; error: string;
  onBack: () => void; onContinue: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  let stroops: bigint | null = null;
  try { if (amount.trim()) stroops = campaignAmount({ amount, currency: "en" }); } catch { /* Continue reports invalid amounts. */ }
  // The cause's photo: the local example's, else the cover of its verified Circles mapping. Never a drawing in its
  // place: a cause with neither keeps a plain tile.
  const cover = vaultCampaignMedia(campaign, isLocalPreview)?.coverSrc
    ?? (circleId ? SEED_CIRCLES.find(circle => circle.id === circleId)?.coverImage : undefined);
  useEffect(() => {
    const main = document.getElementById("app-content");
    if (main) main.scrollTop = 0;
    inputRef.current?.focus({ preventScroll: true });
  }, []);
  return <section className={styles.donationStage} data-testid="d4-donation-amount" data-campaign-id={campaign.id}
    data-beneficiary-wallet={campaign.config.beneficiary} aria-label="Donation amount">
    <header className={styles.donationStageHeader}>
      <button type="button" aria-label="Back" onClick={onBack} disabled={busy}>{Ico.back({ size: 20 })}</button>
      <div><span>{isLocalPreview ? "Local preview" : "Stellar Testnet"}</span><h1>Test a donation</h1></div>
      <span className={styles.donationStep}>1 · Amount</span>
    </header>
    <p className={styles.donationBoundary}>{isLocalPreview
      ? "Local preview only. No wallet is called and no tokens move."
      : "Valueless Testnet XLM · USD is an estimate, not a fiat payment."}</p>
    <article className={`${styles.donationReviewCard} ${styles.donationCauseCard}`} data-testid="d4-donation-cause"
      data-campaign-id={campaign.id} data-beneficiary-wallet={campaign.config.beneficiary}>
      <div className={styles.donationCauseImage}>
        {cover ? <><Image src={cover} width={72} height={72} sizes="72px" alt="" /><span>Illustrative concept image</span></> : null}
      </div>
      <div className={styles.donationCauseIdentity}>
        <span className={styles.donationEyebrow}>Cause #{campaign.id}</span>
        <h2>{displayTitle}</h2>
        <div className={styles.donationRecipient}><span>Beneficiary on release</span><code>{campaign.config.beneficiary}</code></div>
      </div>
    </article>
    <article className={`${styles.donationReviewCard} ${styles.donationAmountCard}`}>
      <label className={styles.donationAmountLabel} htmlFor="campaign-donation-stage-amount">Amount · USD</label>
      <div className={styles.donationAmountInput}><span>$</span><input ref={inputRef} id="campaign-donation-stage-amount" inputMode="decimal" autoComplete="off" maxLength={64}
        placeholder="0" value={amount} onChange={event => setAmount(event.target.value)} disabled={busy} aria-describedby="campaign-donation-conversion" /></div>
      <p className={styles.donationSubTotal} id="campaign-donation-conversion">{stroops !== null ? `≈ ${formatStroops(stroops)} Testnet XLM to send` : "Only valueless Testnet XLM moves; no fiat payment or USDC transfer."}</p>
      <div className={styles.donationPresets}>{["2", "5", "10", "20"].map(value => <button key={value} type="button" disabled={busy} aria-pressed={amount === value} onClick={() => setAmount(value)}>${value}</button>)}</div>
    </article>
    <article className={`${styles.donationReviewCard} ${styles.donationPayFrom}`}>
      <div><h2>Pay from your Testnet wallet</h2><p className={styles.donationHint}>Test XLM only. Network fees are paid separately.</p></div>
      <AvailableWalletBalance amountStroops={stroops} />
    </article>
    <p className={styles.donationHint}>Your full Testnet XLM contribution enters D4 escrow. The release split and proof requirements appear on the next screen.</p>
    {error && <p className={styles.error} role="alert">{error}</p>}
    <div className={styles.donationReviewActions} data-testid="d4-donation-amount-actions">
      <Btn disabled={busy || !amount.trim()} loading={busy} onClick={onContinue}>Continue to review</Btn>
    </div>
  </section>;
}

export function CampaignEvidence() {
  const [events, setEvents] = useState<Awaited<ReturnType<typeof campaignEvents>> | null>(isLocalPreview ? { ok: true, events: [] } : null);
  useEffect(() => { if (isLocalPreview) return; void campaignEvents().then(setEvents).catch(() => setEvents({ ok: false, error: "Recent events unavailable" })); }, []);
  return <section aria-label="Cause donation transparency" style={{ padding: 16 }}><Card>
    <h2 style={{ fontWeight: 700 }}>Cause donation transactions</h2><Link href="/campaigns?mode=testnet">Open Testnet causes</Link>
    <p style={{ fontSize: 12 }}>Recent successful on-chain events (bounded live feed).</p>
    {!events && <p>Loading cause events…</p>}
    {events && !events.ok && <p>{events.error}</p>}
    {events?.ok && events.events.length === 0 && <p>No cause events in the recent window.</p>}
    {events?.ok && events.events.map(e => <div key={e.id} style={{ padding: "8px 0", borderBottom: `1px solid ${T.hairline}` }}>
      <a href={e.link} target="_blank" rel="noreferrer">Cause #{e.campaignId} · {e.action}</a><div style={wordBreak}>{e.hash}</div>
    </div>)}
    <h3 style={{ marginTop: 20 }}>Archived D4 acceptance</h3>
    <p style={{ fontSize: 12 }}>Real Testnet transactions submitted by the SDK acceptance runner. These are separate from the live feed and are not browser-test claims.</p>
    <p style={wordBreak}>Recorded contract: {campaignEvidence.contractId}</p>
    {campaignEvidence.transactions.map(e => <div key={e.hash} style={{ padding: "8px 0", borderBottom: `1px solid ${T.hairline}` }}>
      <a href={`https://stellar.expert/explorer/testnet/tx/${e.hash}`} target="_blank" rel="noreferrer">{e.label}</a><div style={wordBreak}>{e.hash}</div>
    </div>)}
    <h3 style={{ marginTop: 20 }}>Production browser acceptance</h3>
    <p style={{ fontSize: 12 }}>Cause #5 was created, funded, proof-submitted, approved by two different signed-in wallets, and released through salapi.app. Causes #3/#4 are archived refund tests.</p>
    {campaignEvidence.browserTransactions.map(e => <div key={e.hash} style={{ padding: "8px 0", borderBottom: `1px solid ${T.hairline}` }}>
      <a href={`https://stellar.expert/explorer/testnet/tx/${e.hash}`} target="_blank" rel="noreferrer">{e.label}</a><div style={wordBreak}>{e.hash}</div>
    </div>)}
    <p><a href={campaignEvidence.report} target="_blank" rel="noreferrer">Full report, raw RPC and transaction archive</a></p>
  </Card></section>;
}

/**
 * `donationsClosed` [C17]: the server page sets it once USDC is the default (lib/server/legacyXlmDonations.ts), so a D4
 * cause still in funding shows a closed state in place of Donate. False while the rollout is off or in preview.
 */
export default function CampaignScreen({ id, initialCreate = false, initialReport = false, standaloneCreate = false, donationsClosed = false }: { id: string; initialCreate?: boolean; initialReport?: boolean; standaloneCreate?: boolean; donationsClosed?: boolean }) {
  const goBack = useGoBack(standaloneCreate ? "/" : id || initialCreate ? "/campaigns?mode=testnet" : "/vaults");
  const { locale } = useT();
  const copy = previewCopy[locale] ?? previewCopy.en;
  const { dollarsOnly } = useLegacyXlmDollars();
  const submission = useUnresolvedSubmission("campaign:d4");
  const [loadedState, setState] = useState<State | null>(null);
  const [before, setBefore] = useState("0");
  const [submittingBusy, setBusy] = useState(false);
  const busy = submittingBusy || submission.locked;
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ link?: string; hash?: string; id?: string; donation?: DonationReceipt } | null>(null);
  const [donationShareNotice, setDonationShareNotice] = useState("");
  const [donationAmountCampaignId, setDonationAmountCampaignId] = useState<string | null>(null);
  const [donationAmount, setDonationAmount] = useState("");
  const [showDonorProfile, setShowDonorProfile] = useState(false);
  const [donorRecordStatus, setDonorRecordStatus] = useState<"idle" | "saving" | "saved" | "unavailable">("idle");
  const [donorRecordError, setDonorRecordError] = useState("");
  const [donorFeedRevision, setDonorFeedRevision] = useState(0);
  const [localDone, setLocalDone] = useState("");
  const [filter, setFilter] = useState("All");
  const [previewCampaigns, setPreviewCampaigns] = useState<Campaign[]>(PREVIEW_CAMPAIGNS);
  useEffect(() => {
    if (!isLocalPreview) return;
    const timer = setTimeout(() => {
      try {
        const saved = JSON.parse(sessionStorage.getItem("salapi.preview.campaigns") || "null");
        if (Array.isArray(saved) && saved.every(c => typeof c.id === "string" && typeof c.title === "string" && /^\d+$/.test(c.total) && /^\d+$/.test(c.escrow) && c.config && /^\d+$/.test(c.config.funding_deadline) && /^\d+$/.test(c.config.review_deadline) && Array.isArray(c.config.approvers) && Array.isArray(c.approvals) && c.contribution)) setPreviewCampaigns(normalizePreviewCampaigns(saved));
      } catch { /* Restore the original examples if a local preview draft is unreadable. */ }
    },0);
    return () => clearTimeout(timer);
  },[]);
  const [previewTime, setPreviewTime] = useState(() => Math.floor(Date.now() / 1000));
  const state: State | null = isLocalPreview ? { ok: true, contractId: "Local example, no deployed contract", viewer: PREVIEW_WALLET, now: String(previewTime), campaigns: id ? previewCampaigns.filter(c => c.id === id) : previewCampaigns } : loadedState;
  const [confirm, setConfirm] = useState<CampaignConfirmation | null>(null);
  const donationHeadingRef = useRef<HTMLHeadingElement>(null);
  const { identity, refresh: refreshIdentity, captureOwnerRevision, isCurrentOwner } = useCirclesSignupIdentity(() => {
    setConfirm(null); setDone(null); setShowDonorProfile(false); setDonorRecordStatus("idle"); setDonorRecordError("");
  });
  const [savedCampaignIds, setSavedCampaignIds] = useState<string[]>([]);
  const [savedReady, setSavedReady] = useState(false);
  const [savedMutation, setSavedMutation] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState("");
  useEffect(() => {
    let active = true;
    const current = identity;
    const key = current.status === "verified" ? `${SAVED_CAMPAIGNS_KEY}:${current.ownerId}` : SAVED_CAMPAIGNS_KEY;
    const readDevice = () => {
      const value: unknown = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(value) && value.every(item => typeof item === "string" && /^[1-9]\d{0,19}$/.test(item)) ? value as string[] : [];
    };
    queueMicrotask(() => { if (active) setSaveMessage(""); });
    if (current.status === "loading" || current.status === "unavailable") {
      queueMicrotask(() => { if (active) { setSavedCampaignIds([]); setSavedReady(false); } });
      return () => { active = false; };
    }
    if (current.status !== "verified") {
      let deviceCopy: string[] = [];
      try { deviceCopy = readDevice(); } catch { /* Empty device state remains usable. */ }
      queueMicrotask(() => { if (active) { setSavedCampaignIds(deviceCopy); setSavedReady(true); } });
      return () => { active = false; };
    }
    let deviceCopy: string[] = [];
    try { deviceCopy = readDevice(); } catch { /* Account storage remains authoritative. */ }
    queueMicrotask(() => { if (active) { setSavedCampaignIds(deviceCopy); setSavedReady(false); } });
    const ownerRevision = captureOwnerRevision();
    void readAccountSavedCampaigns(current.ownerId).then(result => {
      if (!active || !isCurrentOwner(ownerRevision)) return;
      if (!result.ok) { setSavedCampaignIds(deviceCopy); setSavedReady(true); return; }
      setSavedCampaignIds(result.campaignIds); setSavedReady(true);
      try { localStorage.setItem(key, JSON.stringify(result.campaignIds)); } catch { /* The account copy remains authoritative. */ }
    }).catch(() => {
      if (active && isCurrentOwner(ownerRevision)) { setSavedCampaignIds(deviceCopy); setSavedReady(true); }
    });
    return () => { active = false; };
  }, [identity, captureOwnerRevision, isCurrentOwner]);
  function toggleSavedCause(campaignId: string) {
    if (savedMutation) return;
    const current = identity;
    if (current.status !== "verified" && current.status !== "guest" && current.status !== "unverified") return;
    const next = savedCampaignIds.includes(campaignId)
      ? savedCampaignIds.filter(item => item !== campaignId) : [campaignId, ...savedCampaignIds];
    const shouldSave = next.includes(campaignId);
    const key = current.status === "verified" ? `${SAVED_CAMPAIGNS_KEY}:${current.ownerId}` : SAVED_CAMPAIGNS_KEY;
    if (current.status !== "verified") {
      try {
        localStorage.setItem(key, JSON.stringify(next));
        setSavedCampaignIds(next); setSavedReady(true); setSaveMessage(shouldSave ? "Cause saved on this device." : "Cause removed from saved.");
      } catch { setSaveMessage("Saved causes could not be updated in this browser."); }
      return;
    }
    setSavedMutation(campaignId); setSaveMessage("");
    const ownerRevision = captureOwnerRevision();
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* The account action remains authoritative. */ }
    void setAccountSavedCampaign(campaignId, shouldSave, current.ownerId).then(result => {
      if (!isCurrentOwner(ownerRevision)) return;
      if (!result.ok) { setSavedCampaignIds(next); setSavedReady(true); setSaveMessage("Could not confirm this saved cause. Try again."); return; }
      setSavedCampaignIds(next); setSavedReady(true);
      setSaveMessage(shouldSave ? "Cause saved to your account." : "Cause removed from saved.");
      try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* The account copy remains authoritative. */ }
    }).catch(() => {
      if (!isCurrentOwner(ownerRevision)) return;
      setSavedCampaignIds(next); setSavedReady(true); setSaveMessage("Could not confirm this saved cause. Try again.");
    }).finally(() => setSavedMutation(null));
  }
  const publicProfileOk = identity.status === "verified" && showDonorProfile;
  const dialogRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const donationReviewAmount = confirm?.request.kind === "donate" ? confirm.donation?.amountStroops : undefined;
  const donationReceiptHash = done?.donation?.mode === "testnet" ? done.donation.hash
    : done?.donation?.mode === "local" ? done.donation.receiptId : undefined;
  async function shareDonation(donation: DonationReceipt) {
    const url = new URL(`/campaigns?id=${encodeURIComponent(donation.campaignId)}`, window.location.origin).toString();
    const mode = donation.mode === "local" ? "Local preview" : "Stellar Testnet";
    const text = `${mode}: about $${formatIllustrativeUsd(BigInt(donation.amountStroops))} USD estimate for ${donation.title}. Disaster Vault contribution: $0; D3 is separate.`;
    if (navigator.share) {
      try { await navigator.share({ title: "Salapi cause donation", text, url }); setDonationShareNotice("Shared"); return; }
      catch (cause) { if (cause instanceof DOMException && cause.name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(url); setDonationShareNotice("Link copied"); }
    catch { setDonationShareNotice("Could not copy link"); }
  }
  const cancelConfirm = useCallback(() => {
    if (busy || !confirm) return;
    const current = confirm;
    setConfirm(null);
    setError("");
    if (current.intentId && current.actionKind) void cancelCampaignConfirmation(current.intentId, current.actionKind);
    const donationCampaignId = current.request.kind === "donate" ? current.request.campaignId : null;
    if (donationCampaignId) window.setTimeout(() => document.getElementById("campaign-donation-stage-amount")?.focus({ preventScroll: true }), 0);
  }, [busy, confirm]);
  useEffect(() => {
    if (!confirm) return;
    const previousFocus = openerRef.current;
    const dialog = dialogRef.current;
    dialog?.focus({ preventScroll: true });
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) { cancelConfirm(); return; }
      if (event.key !== "Tab" || !dialog) return;
      const buttons = Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), [tabindex="0"]'));
      const first = buttons[0]; const last = buttons.at(-1);
      if (!first) { event.preventDefault(); return; }
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialog)) { event.preventDefault(); first.focus(); }
    }
    document.addEventListener("keydown",handleKey);
    return () => { document.removeEventListener("keydown",handleKey); previousFocus?.focus({ preventScroll: true }); };
  },[confirm,busy,cancelConfirm]);
  useEffect(() => {
    if (donationReviewAmount !== undefined || donationReceiptHash) {
      const main = document.getElementById("app-content");
      if (main) main.scrollTop = 0;
      donationHeadingRef.current?.focus({ preventScroll: true });
    }
  }, [donationReviewAmount, donationReceiptHash]);
  const refresh = useCallback(async () => {
    if (isLocalPreview) { setPreviewTime(Math.floor(Date.now()/1000)); return; }
    try { setState(await campaignState(id, before)); }
    catch { setState({ ok: false, error: "Could not read cause state. Refresh to retry." }); }
  }, [id, before]);
  useEffect(() => { if (isLocalPreview) return; const initialLoad = setTimeout(() => void refresh(), 0); const interval = setInterval(() => { void refresh(); }, 15000); return () => { clearTimeout(initialLoad); clearInterval(interval); }; }, [refresh]);
  const run: Run = (label, request, action, created, preview) => {
    if (submission.locked || submittingBusy || confirm) return;
    const campaign = request.kind === "donate" && state?.ok
      ? state.campaigns.find(item => item.id === request.campaignId) : undefined;
    const linkedCircleId = campaign && state && "circleLinks" in state ? state.circleLinks?.[campaign.id] : undefined;
    const donation = request.kind === "donate" && campaign ? {
      campaignId: campaign.id, title: campaignDisplayTitle(campaign, linkedCircleId, locale),
      amountStroops: request.amountStroops,
      creatorCutBps: campaign.config.creator_cut_bps, beneficiaryWallet: campaign.config.beneficiary,
      ownerId: identity.status === "verified" ? identity.ownerId : null,
      ownerRevision: captureOwnerRevision(),
    } : undefined;
    // The modal commit disables its opener and can blur it before the effect.
    openerRef.current = typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDone(null); setLocalDone(""); setError("");
    setDonorRecordStatus("idle"); setDonorRecordError("");
    if (isLocalPreview) {
      setConfirm({ label, action, intentId: null, actionKind: null, request, donation, created, preview });
      return;
    }
    setBusy(true);
    void prepareCampaignConfirmation(request).then(result => {
      if (!result.ok) { setError(result.error); return; }
      setConfirm({ label: result.summary, action, intentId: result.intentId, actionKind: result.action, request, donation,
        feeStroops: result.feeStroops, created, preview });
    }).catch(() => setError("Cause confirmation could not be prepared. No transaction was submitted."))
      .finally(() => setBusy(false));
  };
  async function execute() {
    if (!confirm || busy || submission.locked) return;
    const donorDisplay = { anonymous: !publicProfileOk, publicProfileOk };
    if (isLocalPreview) {
      setError(""); setLocalDone("");
      try {
        if (!confirm.preview?.()) {
          setError(copy.failed);
          return;
        }
        if (confirm.request.kind === "donate" && confirm.donation) {
          const receiptId = `local-d4-${crypto.randomUUID()}`;
          setDone({ donation: { ...confirm.donation, mode: "local", receiptId } });
          setDonorRecordStatus("idle"); setDonorRecordError("");
        } else {
          setLocalDone(copy.saved);
        }
        setConfirm(null);
      } catch {
        setError(copy.unavailable);
      }
      return;
    }
    setBusy(true); setError("");
    try {
      if (!confirm.intentId) throw new Error("Review the cause action again before confirming.");
      const result = await submission.run(() => confirm.action(confirm.intentId!));
      if (!result) { setConfirm(null); return; }
      if (!result.ok) { setError(result.error); setConfirm(null); }
      else if (confirm.request.kind === "donate" && !/^[a-f0-9]{64}$/i.test(result.hash)) {
        setConfirm(null);
        setError("The donation response did not include a verifiable Stellar Testnet transaction hash. Check cause and wallet activity before retrying.");
        await refresh();
      }
      else {
        const donation = confirm.request.kind === "donate" && confirm.donation
          ? { ...confirm.donation, ...donorDisplay, mode: "testnet" as const, link: `https://stellar.expert/explorer/testnet/tx/${result.hash}`, hash: result.hash } : undefined;
        setDone({ link: donation?.link ?? result.link, hash: result.hash, id: confirm.created ? result.value : undefined, donation });
        setDonorRecordStatus(donation ? "saving" : "idle"); setDonorRecordError("");
        setConfirm(null); await refresh();
        if (donation) await saveDonorMetadata(donation);
      }
    } catch { setConfirm(null); setError("Confirmation interrupted. Refresh and check cause state before retrying."); }
    finally { setBusy(false); }
  }
  async function saveDonorMetadata(donation: Extract<DonationReceipt, { mode: "testnet" }>) {
    const ownerId = donation.ownerId ?? (identity.status === "verified" ? identity.ownerId : null);
    if (!ownerId || identity.status !== "verified" || identity.ownerId !== ownerId || !isCurrentOwner(donation.ownerRevision)) {
      setDonorRecordStatus("unavailable");
      setDonorRecordError("The Testnet donation is confirmed, but its donor activity record is not saved. Check your account, then retry the record only. No second donation will be sent.");
      return;
    }
    setDonorRecordStatus("saving"); setDonorRecordError("");
    try {
      const saved = await campaignDonorRecord(donation.campaignId, { hash: donation.hash, expectedOwnerId: ownerId,
        comment: "", anonymous: donation.anonymous, publicProfileOk: donation.publicProfileOk });
      if (!isCurrentOwner(donation.ownerRevision)) return;
      if (saved.ok && saved.campaignId === donation.campaignId && saved.hash === donation.hash && saved.ownerId === ownerId) {
        setDonorRecordStatus("saved"); setDonorFeedRevision(value => value + 1);
        setDone(current => current?.donation?.mode === "testnet" && current.donation.hash === donation.hash
          ? { ...current, donation: { ...current.donation!, ownerId } } : current);
      } else {
        setDonorRecordStatus("unavailable");
        setDonorRecordError("The Testnet donation is confirmed, but its donor activity record could not be verified. Retry the record only; no second donation will be sent.");
      }
    } catch {
      if (!isCurrentOwner(donation.ownerRevision)) return;
      setDonorRecordStatus("unavailable");
      setDonorRecordError("The Testnet donation is confirmed, but its donor activity record could not be saved. Retry the record only; no second donation will be sent.");
    }
  }
  async function retryDonorMetadata() {
    if (!done?.donation || done.donation.mode !== "testnet" || donorRecordStatus === "saving") return;
    if (identity.status !== "verified") { refreshIdentity(); return; }
    await saveDonorMetadata(done.donation);
  }
  const savePreview = (campaigns: Campaign[]) => {
    try { if (!saveCampaignPreview(sessionStorage, campaigns)) return false; }
    catch { return false; }
    setPreviewCampaigns(campaigns);
    return true;
  };
  const updatePreview = (campaign: Campaign) => savePreview(previewCampaigns.map(c => c.id === campaign.id ? campaign : c));
  const donationAmountCampaign = state?.ok && donationAmountCampaignId
    ? state.campaigns.find(campaign => campaign.id === donationAmountCampaignId) ?? null : null;
  const donationAmountCircleId = donationAmountCampaign && state?.ok && "circleLinks" in state
    ? state.circleLinks?.[donationAmountCampaign.id] : undefined;
  const donationAmountTitle = donationAmountCampaign
    ? campaignDisplayTitle(donationAmountCampaign, donationAmountCircleId, locale) : "";
  function continueDonationReview() {
    if (!donationAmountCampaign) return;
    try {
      const stroops = campaignAmount({ amount: donationAmount, currency: "en" });
      setError("");
      run(`Donate ${donationAmount.trim()} USD (${formatStroops(stroops)} Testnet XLM) to cause #${donationAmountCampaign.id}. Funds remain escrowed pending proof review. USD is an illustrative display amount, not a fiat payment.`,
        { kind: "donate", campaignId: donationAmountCampaign.id, amountStroops: stroops.toString() }, intentId => campaignDonate(intentId), false,
        () => {
          const saved = updatePreview({ ...donationAmountCampaign, total: String(BigInt(donationAmountCampaign.total) + stroops), escrow: String(BigInt(donationAmountCampaign.escrow) + stroops), contribution: { amount: String(BigInt(donationAmountCampaign.contribution.amount) + stroops), refunded: false } });
          if (saved) setDonationAmount("");
          return saved;
        });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Enter a valid donation amount"); }
  }
  const visibleCampaigns = state?.ok ? state.campaigns.filter(c => filter === "All" || filter === "My campaigns" && c.config.creator === state.viewer || filter === "Funding" && c.state === "Funding" && BigInt(state.now) < BigInt(c.config.funding_deadline) || filter === "In review" && (c.state === "PendingProof" || c.state === "Funding" && BigInt(state.now) >= BigInt(c.config.funding_deadline)) || filter === "Completed" && (c.state === "Released" || c.state === "Closed")) : [];
  const donationReview = confirm?.request.kind === "donate" ? confirm.donation ?? null : null;
  const donationReviewSplit = donationReview
    ? campaignSplit(BigInt(donationReview.amountStroops), BigInt(donationReview.creatorCutBps)) : null;
  const beneficiaryShareBps = donationReview ? 10_000 - donationReview.creatorCutBps : 0;
  const showDonationStage = (!!donationAmountCampaign && !donationReview && !done?.donation) || !!donationReview || !!done?.donation;
  // [C17] Once USDC is the default the earlier D4 create form makes no new cause (one could never receive a donation;
  // the server refuses too): the current Create flow is offered in its place, for a guest as for a signed-in wallet.
  const createClosedCopy = donationsClosed ? legacyXlmClosedCopy(locale) : null;
  const createClosedNotice = createClosedCopy && <section className={styles.card} aria-label={createClosedCopy.createChip}>
    <div className={styles.legacyClosed} role="status" data-testid="legacy-xlm-create-closed" data-standalone="">
      <span>{createClosedCopy.createChip}</span><p>{createClosedCopy.createNotice}</p><Link href="/create">{createClosedCopy.createLink}</Link>
    </div>
  </section>;
  return <div className={styles.screen} style={{ fontFamily: T.fontSans }}>
    <div className={showDonationStage ? styles.donationBackgroundHidden : undefined} aria-hidden={showDonationStage || undefined}>
    <SubmissionStatusPanel guard={submission} onRefresh={refresh} />
    <header className={`${styles.appBar} ${id ? styles.detailAppBar : ""}`}><button type="button" onClick={goBack} aria-label={accountCopy(locale).back}>{Ico.back({ size: 20 })}</button><strong>{standaloneCreate ? "Create cause" : id ? "Cause details" : "Causes"}</strong><span>{isLocalPreview ? "Local preview" : "Testnet"}</span></header>
    <div className={`${styles.body} ${id ? styles.detailPageBody : ""}`}>
      {!standaloneCreate && !id && <header className={styles.hero}><div><span className={styles.eyebrow}>Crowdfunding · Testnet</span><h1>Give with clarity.</h1><p>Choose a cause. See the terms before you give. Funds stay in escrow until proof receives two wallet approvals.</p></div><Image className={styles.doodle} width={112} height={112} src="/illustrations/giving.png" alt="Two people sharing a heart" /></header>}
      {id ? <p className={styles.detailDisclosure}>{isLocalPreview ? "Example data · Local preview · No real donations" : dollarsOnly ? "Stellar Testnet · no fiat payment" : "Stellar Testnet · valueless XLM, no fiat payment"}</p>
        : <p className={styles.previewNote}>{isLocalPreview ? "Example data · Local preview · No real donations" : dollarsOnly ? "Testnet · Managed Salapi wallets" : "Valueless Testnet XLM · Managed Salapi wallets"}</p>}
      {!standaloneCreate && !id && <div className={styles.toolbar}><Link href="/transparency">{Ico.link({ size: 15 })} Public proof</Link><button className={styles.textButton} onClick={() => void refresh()} disabled={busy}>{Ico.refresh({ size: 15 })} Refresh</button></div>}
      {!state && <div aria-label="Loading causes" className={styles.skeleton} />}
      {state && !state.ok && <div className={styles.error} role="alert"><strong>Causes could not load.</strong><p>{state.error}</p><button className={styles.textButton} onClick={() => void refresh()}>Try again</button></div>}
      {state?.ok && <>
        {createClosedNotice && (standaloneCreate || !id || initialCreate) ? createClosedNotice
          : standaloneCreate
          ? state.viewer
            ? <CreateCampaign run={run} busy={busy || !!confirm} initialCreate standalone onPreviewCreate={campaign => savePreview([campaign,...previewCampaigns])} />
            : <div className={styles.notice}><p>Sign in to create a cause with fixed Testnet terms and three independent reviewers.</p><Link className={styles.textButton} href={`/signin?next=${encodeURIComponent("/create")}`}>Sign in →</Link></div>
          : state.viewer ? (!id || initialCreate) && <CreateCampaign run={run} busy={busy || !!confirm} initialCreate={initialCreate} onPreviewCreate={campaign => savePreview([campaign,...previewCampaigns])} />
          : id ? null : <div className={styles.notice}><p>Explore cause terms and proof publicly. Sign in to donate or manage a cause.</p><Link className={styles.textButton} href={`/signin?next=${encodeURIComponent(initialCreate ? "/create" : "/campaigns?mode=testnet")}`}>Sign in →</Link></div>}
        {!standaloneCreate && !id && <nav aria-label="Filter causes" className={styles.filters}>{["All", "Funding", "In review", "My causes", "Completed"].map(label => <button key={label} aria-pressed={filter === label} className={`${styles.filter} ${filter === label ? styles.filterActive : ""}`} onClick={() => setFilter(label)}>{label}</button>)}</nav>}
        {!standaloneCreate && visibleCampaigns.length === 0 && <div className={styles.empty}><h2>{id ? "Cause not found" : "No causes in this view"}</h2><p className={styles.muted}>{id ? "Return to all causes to choose another cause." : "Choose another filter, or start a cause with clear terms."}</p></div>}
        {!standaloneCreate && visibleCampaigns.map(c => <CampaignCard key={c.id} c={c} circleId={"circleLinks" in state ? state.circleLinks?.[c.id] : undefined} now={BigInt(state.now)} viewer={state.viewer} busy={busy || !!confirm} run={run} detail={!!id} onPreviewUpdate={updatePreview} saved={savedCampaignIds.includes(c.id)} saveBusy={!savedReady || identity.status === "loading" || identity.status === "unavailable" || savedMutation === c.id} saveMessage={saveMessage} onSave={() => toggleSavedCause(c.id)} donationsClosed={donationsClosed} onOpenDonation={(campaign, initialAmount) => {
          if (donationsClosed) return;
          setDonationAmountCampaignId(campaign.id); setDonationAmount(initialAmount); setShowDonorProfile(false); setError("");
        }} />)}
        {!standaloneCreate && !id && <div style={{ display: "flex", gap: 12 }}>{before !== "0" && <button onClick={() => setBefore("0")}>Newest causes</button>}
          {state.campaigns.length === 10 && <button onClick={() => setBefore(state.campaigns.at(-1)!.id)}>Older causes</button>}</div>}
        {!isLocalPreview && <details className={styles.terms}><summary>View the D4 Testnet contract</summary><a className={styles.address} href={`https://stellar.expert/explorer/testnet/contract/${state.contractId}`} target="_blank" rel="noreferrer">{state.contractId}</a></details>}
      </>}
      {localDone && <SuccessMotion key={localDone} title={copy.title}>{localDone}</SuccessMotion>}
      {done && !done.donation && <SuccessMotion title="Testnet transaction confirmed"><a href={done.link} target="_blank" rel="noreferrer">View transaction</a>{done.id && <Link href={`/campaigns?id=${done.id}`}>Open created cause #{done.id}</Link>}</SuccessMotion>}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {!standaloneCreate && !id && <p className={styles.muted}>If timely approval is incomplete, each donor can claim their full recorded donation after review closes. These causes have their own rules, separate from Disaster Vault.</p>}
      <footer className={styles.footer}><PoweredByStellar /><small>Public proof on Stellar Testnet.</small></footer>
    </div>
    {initialReport && id ? <CampaignReportSheet campaignId={id} /> : null}
    {confirm && !donationReview && <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Confirm cause transaction" style={{ position: "fixed", inset: 0, zIndex: 100, background: "rgba(11,18,32,.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20, boxSizing: "border-box", overflowY: "auto" }}>
      <Card style={{ maxWidth: 420, width: "100%", minHeight: 0, maxHeight: "100%", boxSizing: "border-box", overflowY: "auto", overscrollBehavior: "contain" }}><div style={group}><span className={styles.eyebrow}>{isLocalPreview ? "Local preview" : "Testnet transaction"}</span><h2 style={{ fontSize: 24, fontWeight: 750, letterSpacing: "-.04em" }}>Review before confirming</h2><p className={styles.muted} style={{ overflowWrap: "anywhere" }}>{confirm.label}</p>
        {confirm.feeStroops && <p className={styles.muted}>Maximum network fee: {formatStroops(confirm.feeStroops)} Testnet XLM</p>}
        {!isLocalPreview && <p className={styles.muted}>This review expires in 2 minutes. Prepare it again if it expires.</p>}
        {error && <p role="alert">{error}</p>}<Btn disabled={busy} loading={busy} onClick={() => void execute()}>{busy ? "Confirming…" : isLocalPreview ? "Confirm local example" : "Confirm transaction"}</Btn>
        <Btn kind="secondary" disabled={busy} onClick={cancelConfirm}>Cancel</Btn>
      </div></Card>
    </div>}
    </div>
    {donationAmountCampaign && !donationReview && !done?.donation ? <CampaignDonationAmountStage campaign={donationAmountCampaign} circleId={donationAmountCircleId} displayTitle={donationAmountTitle} amount={donationAmount}
      setAmount={value => { setDonationAmount(value); setError(""); }} busy={busy || !!confirm} error={error}
      onBack={() => { setDonationAmountCampaignId(null); setError(""); window.setTimeout(() => document.getElementById(`campaign-donate-${donationAmountCampaign.id}`)?.focus({ preventScroll: true }), 0); }}
      onContinue={continueDonationReview} /> : null}
    {donationReview && donationReviewSplit && confirm ? <section className={`${styles.donationStage} ${styles.donationReviewStage}`} data-testid="d4-donation-review"
      data-campaign-id={donationReview.campaignId} data-beneficiary-wallet={donationReview.beneficiaryWallet} aria-label="Review Testnet donation">
      <header className={styles.donationReviewHeader}>
        <button type="button" onClick={cancelConfirm} disabled={busy}>Back</button>
        <span>{isLocalPreview ? "Local preview" : "Stellar Testnet"}</span>
      </header>
      <article className={`${styles.donationReviewCard} ${styles.donationReviewSummary}`} data-testid="d4-donation-review-card">
        <h1 ref={donationHeadingRef} tabIndex={-1}>Review before sending</h1>
        <span className={styles.donationEyebrow}>Cause #{donationReview.campaignId}</span>
        <p className={styles.donationReviewTitle}>{donationReview.title}</p>
        <div className={styles.donationRecipient}><span>To D4 escrow · beneficiary on release</span><code>{donationReview.beneficiaryWallet}</code></div>
        <div className={styles.donationReviewAmount}>
          <div>
            <strong className={styles.donationTotal}>≈ {formatIllustrativeUsd(BigInt(donationReview.amountStroops))}</strong>
            <p className={styles.donationSubTotal}>{formatStroops(donationReview.amountStroops)} Testnet XLM · USD estimate only</p>
          </div>
          <span>2 · Review</span>
        </div>
        <div>
          <h2 className={styles.donationReleaseLabel}>On release</h2>
          <div className={styles.donationShares}>
            <div><span>Beneficiary share</span><strong>≈ {formatIllustrativeUsd(donationReviewSplit.beneficiary)}</strong><small>{formatStroops(donationReviewSplit.beneficiary)} XLM · {beneficiaryShareBps / 100}%</small></div>
            <div><span>Creator share</span><strong>≈ {formatIllustrativeUsd(donationReviewSplit.creator)}</strong><small>{formatStroops(donationReviewSplit.creator)} XLM · {donationReview.creatorCutBps / 100}%</small></div>
          </div>
        </div>
        {!isLocalPreview && <p className={styles.donationFee}>
          Your wallet also pays a Stellar network fee in XLM. The linked Stellar receipt shows the actual fee.
          {confirm.feeStroops && <> Maximum network fee: {formatStroops(confirm.feeStroops)} Testnet XLM. This review expires in two minutes.</>}
        </p>}
        <AvailableWalletBalance amountStroops={BigInt(donationReview.amountStroops)} />
        <div className={styles.donationReviewPrivacy}>
          <div className={styles.donationReviewPrivacySummary}>
            <h2>Public donor display</h2>
            <strong>{publicProfileOk ? "Wallet, @username and permitted photo" : "Anonymous in Salapi"}</strong>
          </div>
          <label className={styles.donationConsent}>
            <input type="checkbox" checked={publicProfileOk} disabled={identity.status !== "verified" || busy}
              onChange={event => setShowDonorProfile(event.target.checked)} />
            <span>Show my available @username and profile photo in Salapi donor activity</span>
          </label>
          <p className={styles.donationHint}>{isLocalPreview
            ? "Donor activity is disabled in this local preview."
            : "Your wallet address and Testnet transaction stay public on Stellar either way. Anonymous is the default for Salapi donor activity."}</p>
          {!isLocalPreview && identity.status !== "verified" ? <p className={styles.donationHint}>Account verification is still loading or unavailable. The donor feed will use anonymous display unless you return after checking your account.</p> : null}
        </div>
        <p className={styles.donationReviewBoundary}>{isLocalPreview
          ? "Local preview only. No wallet is called and no tokens move."
          : "Valueless Testnet XLM only. No fiat payment or USDC transfer."}</p>
        <div>
          <h2>Separate from Disaster Vault</h2>
          <p className={styles.donationHint}>This D4 donation does not add funds to the Disaster Vault and has no Salapi platform fee. The vault is a separate D3 action. The creator share is part of the D4 terms and is paid only if the contract releases funds.</p>
          <p className={styles.donationHint}>Funds for cause #{donationReview.campaignId} stay in escrow until two of the three configured wallets approve the same proof. If the review closes without approval, the contract’s refund rules apply. Split amounts are exact in XLM. USD estimates are rounded independently.</p>
        </div>
      </article>

      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className={styles.donationReviewActions} data-testid="d4-donation-review-actions">
        <Btn size="md" style={{ minHeight: 52, paddingInline: 10, borderRadius: 15, background: "#4260de", boxShadow: "none" }}
          disabled={busy || submission.locked} loading={busy} onClick={() => void execute()}>{busy ? "Waiting for Testnet…" : isLocalPreview ? "Confirm local example" : "Confirm Testnet donation"}</Btn>
        <Btn kind="ghost" size="sm" style={{ minHeight: 44, paddingInline: 6, color: "#3155dc" }} disabled={busy} onClick={cancelConfirm}>Change amount</Btn>
      </div>
    </section> : null}
    {done?.donation ? <section className={styles.donationStage} data-testid="d4-donation-receipt" aria-label="Donation receipt">
      <header className={styles.donationStageHeader}>
        <button type="button" aria-label={done.donation.mode === "local" ? "Back to example cause" : "Back to cause"} onClick={goBack}>{Ico.back({ size: 20 })}</button>
        <div><span>{done.donation.mode === "local" ? "Local simulation" : "Stellar Testnet"}</span><h1 ref={donationHeadingRef} tabIndex={-1}>Test a donation</h1></div>
        <span className={styles.donationStep}>3 · Receipt</span>
      </header>
      <p className={styles.donationBoundary}>{done.donation.mode === "local"
        ? "Local simulation only. No wallet was called, no tokens moved, and no on-chain transaction exists."
        : "Valueless Testnet XLM · No fiat payment or USDC transfer."}</p>
      <SuccessMotion title={done.donation.mode === "local" ? "Local donation preview complete" : "Testnet donation confirmed"}>
        <p>{done.donation.mode === "local"
          ? "This is a browser-only simulation, not a confirmed donation or donor record."
          : "Confirmed Testnet donor. This is not a fiat donation or proof of real-world delivery."}</p>
      </SuccessMotion>
      <article className={styles.donationReviewCard}>
        <span className={styles.donationEyebrow}>Cause #{done.donation.campaignId}</span>
        <h2>{done.donation.title}</h2>
        <strong className={styles.donationTotal}>≈ {formatIllustrativeUsd(BigInt(done.donation.amountStroops))}</strong>
        <p className={styles.donationSubTotal}>{formatStroops(done.donation.amountStroops)} {done.donation.mode === "local" ? "illustrative XLM · not sent" : "Testnet XLM sent"}</p>
        <p className={styles.donationHint}>Disaster Vault contribution: $0 from this D4 donation. D3 funding is separate.</p>
      </article>
      {done.donation.mode === "local" ? <article className={styles.donationReviewCard}>
        <h2>Local preview receipt</h2>
        <p className={styles.donationHint}>This local ID identifies only this simulated browser flow. It is not a Stellar transaction hash.</p>
        <div className={styles.receiptHash}><span>Local receipt ID</span><code>{done.donation.receiptId}</code></div>
        <p className={styles.donationHint}>No donor record was written. Local preview activity is not published to the Testnet donor feed.</p>
      </article> : <article className={styles.donationReviewCard} data-testid="d4-testnet-receipt-details">
        <h2>Stellar Testnet receipt</h2>
        <a className={styles.donationReceiptLink} href={done.donation.link} target="_blank" rel="noopener noreferrer">View verified Stellar receipt ↗</a>
        <div className={styles.receiptHash}><span>Transaction hash</span><code>{done.donation.hash}</code></div>
      </article>}
      {done.donation.mode === "local" ? <article className={styles.donationReviewCard}>
        <h2>Donor activity</h2>
        <p className={styles.donationHint}>This local simulation did not create an on-chain transaction or public donor activity.</p>
      </article> : <article className={styles.donationReviewCard}>
        <h2>Donor activity record</h2>
        {donorRecordStatus === "saved" ? <p className={styles.donationSaved} role="status">✓ Donor record saved{done.donation.anonymous ? " · anonymous in Salapi activity" : " · profile display allowed"}</p>
          : donorRecordStatus === "saving" ? <p role="status">Verifying the receipt and saving the donor activity record…</p>
            : <><p className={styles.donationHint} role="status">{donorRecordError || "The on-chain donation is confirmed. The donor activity record has not been saved yet."}</p>
              <div className={styles.donationRecordActions}><button type="button" className={styles.secondary} onClick={refreshIdentity} disabled={busy}>Check account</button>
                <button type="button" className={styles.secondary} onClick={() => void retryDonorMetadata()} disabled={busy || identity.status !== "verified"}>Verify and retry donor record only</button></div></>}
      </article>}
      <div className={styles.donationReceiptActions} data-testid="d4-donation-receipt-actions">
        <button type="button" className={styles.secondary} onClick={() => void shareDonation(done.donation!)}>{donationShareNotice || "Share cause"}</button>
        <Link className={styles.primary} href={`/campaigns?id=${encodeURIComponent(done.donation.campaignId)}`}>Done</Link>
      </div>
      <details className={styles.donationDetails}>
        <summary>Cause details</summary>
        <dl><div><dt>Cause</dt><dd>#{done.donation.campaignId} · {done.donation.title}</dd></div>
          <div><dt>Beneficiary</dt><dd className={styles.address}>{done.donation.beneficiaryWallet}</dd></div>
          <div><dt>Creator share</dt><dd>{done.donation.creatorCutBps / 100}% · paid only on release</dd></div>
          <div><dt>Disaster Vault</dt><dd>Separate D3 action · not included</dd></div>
        </dl>
      </details>
      {done.donation.mode === "testnet" ? <CampaignDonorActivity campaignId={done.donation.campaignId} refreshKey={`${done.donation.hash}:${donorFeedRevision}`} /> : null}
    </section> : null}
  </div>;
}

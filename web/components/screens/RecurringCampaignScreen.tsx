"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Btn, Card, Ico, PoweredByStellar, T } from "@/components/ui/kit";
import SubmissionStatusPanel from "@/components/ui/SubmissionStatusPanel";
import { useT } from "@/components/I18nProvider";
import { useUnresolvedSubmission } from "@/lib/ui/useUnresolvedSubmission";
import { useGoBack } from "@/lib/ui/useGoBack";
import { isLocalPreview } from "@/lib/local-preview";
import { RECURRING_CAMPAIGN_TEXT } from "@/lib/i18n/recurring-campaign";
import { balanceMessage } from "@/lib/i18n/insufficient-balance";
import { legacyXlmClosedCopy } from "@/lib/i18n/legacy-xlm-donations";
import { CAUSES_CATALOG_PATH } from "@/lib/campaign-discovery";
import { RECURRING_CAMPAIGN_PREVIEW_NOW, recurringCampaignFixture, recurringCampaignFixtureName, type RecurringCampaignFixture } from "@/lib/recurring-campaign-preview";
import { formatStroops } from "@/lib/format-stroops";
import { useLegacyXlmDollars } from "@/lib/ui/useLegacyXlmDollars";
import { Guarded } from "@/components/PressGuard";
import { parseXlmStroops, recurringProofFileHash, recurringStageRefundable, type RecurringCampaign } from "@/lib/recurring-campaign";
import {
  cancelRecurringCampaignConfirmation, prepareRecurringCampaignConfirmation, recurringCampaignState,
  recurringCampaignCreate, recurringCampaignDonate, recurringCampaignSubmitProof, recurringCampaignApprove,
  recurringCampaignRelease, recurringCampaignRefund, recurringCampaignCloseEmpty,
} from "@/app/recurring-campaign-actions";

type Result = Awaited<ReturnType<typeof recurringCampaignCreate>>;
type Request =
  | { kind: "create"; input: unknown }
  | { kind: "donate"; campaignId: string; amountStroops: string }
  | { kind: "submit_proof"; campaignId: string; hash: string; url: string }
  | { kind: "approve" | "release" | "refund" | "close_empty"; campaignId: string };
type Action = (intentId: string) => Promise<Result>;
type ViewState = { ok: true; contractId: string; viewer: string | null; now: string; campaigns: RecurringCampaign[] }
  | { ok: false; error: string };
type StageInput = { amount: string; dueDate: string };

const WORDS = {
  en: { heading: "Recurring causes", create: "Create recurring cause", regular: "Create one-time cause", back: "Back", testnet: "Testnet", local: "Local fixture · no Testnet transaction", intro: "Contributions fill payout stages in order. Each payout requires public proof and approval from two of the three configured reviewer wallets.", stages: "Payout stages", stage: "Stage", target: "Target (Testnet XLM)", due: "Due date", fundingClose: "Funding closes", finalReview: "Final review deadline", title: "Cause title", beneficiary: "Beneficiary public wallet", creatorShare: "Creator share (0–10%)", reviewers: "Three distinct reviewer wallets", addStage: "Add payout stage", removeStage: "Remove stage", review: "Review recurring terms", amount: "Contribution (Testnet XLM)", contribute: "Review contribution", proofHash: "Proof SHA-256 hash", proofUrl: "Public HTTPS proof link", submitProof: "Review proof submission", approve: "Review approval", release: "Review stage payout", refund: "Review unspent-stage refund", close: "Close empty cause", noCampaigns: "No recurring causes yet.", guest: "Sign in with a Salapi account to create, contribute to, or manage a recurring Testnet cause.", state: "Current stage status", funded: "Funded", released: "Released", pending: "Awaiting proof review", future: "Not reached", remaining: "Unspent refundable allocation", reviewersList: "Configured reviewers", proof: "Submitted proof", approvals: "Approvals", confirm: "Review before confirming", confirmButton: "Confirm Testnet transaction", localConfirm: "Confirm local example", cancel: "Cancel", fee: "Maximum network fee", refreshed: "Refresh", funding: "Open for contributions", scheduled: "Waiting for stage due date", proofReview: "Proof review in progress", refundable: "Unspent stages refundable after final review", complete: "All stages released", closed: "Closed", balanceNote: "Only Testnet XLM moves. No fiat payment is involved.", dueRule: "Stage dates must be ordered, on or after funding close, and before final review.", proofRule: "Released stages cannot be refunded. Only allocations to stages that have not released can be returned after final review." },
  id: { heading: "Galang dana berulang", create: "Buat galang dana berulang", regular: "Buat galang dana satu kali", back: "Kembali", testnet: "Testnet", local: "Fixture lokal · tidak ada transaksi Testnet", intro: "Kontribusi mengisi target tahap secara berurutan. Setiap pencairan butuh bukti publik dan persetujuan dua dari tiga wallet reviewer yang ditetapkan.", stages: "Tahap pencairan", stage: "Tahap", target: "Target (XLM Testnet)", due: "Tanggal jatuh tempo", fundingClose: "Pendanaan ditutup", finalReview: "Batas review akhir", title: "Judul galang dana", beneficiary: "Wallet publik penerima", creatorShare: "Bagian kreator (0–10%)", reviewers: "Tiga wallet reviewer berbeda", addStage: "Tambah tahap pencairan", removeStage: "Hapus tahap", review: "Tinjau aturan berulang", amount: "Kontribusi (XLM Testnet)", contribute: "Tinjau kontribusi", proofHash: "Hash SHA-256 bukti", proofUrl: "Link HTTPS bukti publik", submitProof: "Tinjau pengiriman bukti", approve: "Tinjau persetujuan", release: "Tinjau pencairan tahap", refund: "Tinjau pengembalian tahap tersisa", close: "Tutup galang dana kosong", noCampaigns: "Belum ada galang dana berulang.", guest: "Masuk dengan akun Salapi untuk membuat, berdonasi, atau mengelola galang dana Testnet berulang.", state: "Status tahap saat ini", funded: "Terkumpul", released: "Dicairkan", pending: "Menunggu review bukti", future: "Belum dimulai", remaining: "Alokasi tahap yang bisa dikembalikan", reviewersList: "Reviewer yang ditetapkan", proof: "Bukti yang dikirim", approvals: "Persetujuan", confirm: "Tinjau sebelum konfirmasi", confirmButton: "Konfirmasi transaksi Testnet", localConfirm: "Konfirmasi contoh lokal", cancel: "Batal", fee: "Biaya jaringan maksimum", refreshed: "Muat ulang", funding: "Terbuka untuk kontribusi", scheduled: "Menunggu tanggal tahap", proofReview: "Review bukti berlangsung", refundable: "Tahap tersisa bisa dikembalikan setelah review akhir", complete: "Semua tahap sudah dicairkan", closed: "Ditutup", balanceNote: "Hanya XLM Testnet yang berpindah. Tidak ada pembayaran fiat.", dueRule: "Tanggal tahap harus berurutan, pada/setelah penutupan pendanaan, dan sebelum review akhir.", proofRule: "Tahap yang sudah cair tidak bisa dikembalikan. Hanya alokasi ke tahap yang belum cair yang bisa dikembalikan setelah review akhir." },
  tl: { heading: "Mga recurring fundraiser", create: "Gumawa ng recurring fundraiser", regular: "Gumawa ng one-time fundraiser", back: "Bumalik", testnet: "Testnet", local: "Local fixture · walang Testnet transaction", intro: "Sunod-sunod na pinupuno ng mga ambag ang target ng bawat payout stage. Bawat payout ay kailangan ng public proof at approval ng dalawa sa tatlong naka-assign na reviewer wallet.", stages: "Mga payout stage", stage: "Stage", target: "Target (Testnet XLM)", due: "Due date", fundingClose: "Pagsara ng funding", finalReview: "Deadline ng final review", title: "Title ng fundraiser", beneficiary: "Public wallet ng beneficiary", creatorShare: "Share ng creator (0–10%)", reviewers: "Tatlong magkaibang reviewer wallet", addStage: "Magdagdag ng payout stage", removeStage: "Alisin ang stage", review: "I-review ang recurring terms", amount: "Ambag (Testnet XLM)", contribute: "I-review ang ambag", proofHash: "SHA-256 hash ng proof", proofUrl: "Public HTTPS link ng proof", submitProof: "I-review ang pag-submit ng proof", approve: "I-review ang approval", release: "I-review ang stage payout", refund: "I-review ang refund ng hindi nagastos na stage", close: "Isara ang walang lamang fundraiser", noCampaigns: "Wala pang recurring fundraiser.", guest: "Mag-sign in sa Salapi para gumawa, mag-ambag, o mag-manage ng recurring Testnet fundraiser.", state: "Status ng kasalukuyang stage", funded: "Funded na", released: "Na-release", pending: "Hinihintay ang proof review", future: "Hindi pa naaabot", remaining: "Refundable na allocation ng mga stage na hindi pa na-release", reviewersList: "Mga naka-assign na reviewer", proof: "Na-submit na proof", approvals: "Mga approval", confirm: "I-review bago mag-confirm", confirmButton: "I-confirm ang Testnet transaction", localConfirm: "I-confirm ang local sample", cancel: "Cancel", fee: "Max na network fee", refreshed: "I-refresh", funding: "Bukas para sa ambag", scheduled: "Hinihintay ang due date ng stage", proofReview: "Nire-review ang proof", refundable: "Puwedeng i-refund ang natitirang stage pagkatapos ng final review", complete: "Na-release na ang lahat ng stage", closed: "Sarado", balanceNote: "Testnet XLM lang ang ililipat. Walang fiat payment.", dueRule: "Dapat sunod-sunod ang petsa ng mga stage, sa o pagkatapos ng pagsara ng funding, at bago ang final review.", proofRule: "Hindi na mare-refund ang na-release na stage. Pagkatapos ng final review, allocation lang ng mga stage na hindi pa na-release ang maibabalik." },
  vi: { heading: "Mục đích gây quỹ định kỳ", create: "Tạo mục đích gây quỹ định kỳ", regular: "Tạo mục đích gây quỹ một lần", back: "Quay lại", testnet: "Testnet", local: "Dữ liệu mẫu cục bộ · không có giao dịch Testnet", intro: "Đóng góp được phân bổ lần lượt vào các mục tiêu giải ngân. Mỗi lần giải ngân cần bằng chứng công khai và sự chấp thuận của hai trong ba ví đánh giá đã cấu hình.", stages: "Các giai đoạn giải ngân", stage: "Giai đoạn", target: "Mục tiêu (XLM Testnet)", due: "Ngày đến hạn", fundingClose: "Hạn nhận đóng góp", finalReview: "Hạn đánh giá cuối", title: "Tên mục đích", beneficiary: "Ví công khai của người thụ hưởng", creatorShare: "Phần của người tạo (0–10%)", reviewers: "Ba ví đánh giá riêng biệt", addStage: "Thêm giai đoạn giải ngân", removeStage: "Xóa giai đoạn", review: "Xem lại điều khoản định kỳ", amount: "Đóng góp (XLM Testnet)", contribute: "Xem lại khoản đóng góp", proofHash: "Mã băm SHA-256 của bằng chứng", proofUrl: "Liên kết HTTPS công khai đến bằng chứng", submitProof: "Xem lại việc gửi bằng chứng", approve: "Xem lại phê duyệt", release: "Xem lại giải ngân giai đoạn", refund: "Xem lại hoàn tiền giai đoạn chưa chi", close: "Đóng mục đích gây quỹ trống", noCampaigns: "Chưa có mục đích gây quỹ định kỳ.", guest: "Đăng nhập tài khoản Salapi để tạo, đóng góp hoặc quản lý mục đích gây quỹ Testnet định kỳ.", state: "Trạng thái giai đoạn hiện tại", funded: "Đã góp", released: "Đã giải ngân", pending: "Đang chờ xem xét bằng chứng", future: "Chưa đến", remaining: "Khoản phân bổ chưa chi có thể hoàn lại", reviewersList: "Người đánh giá đã cấu hình", proof: "Bằng chứng đã gửi", approvals: "Phê duyệt", confirm: "Xem lại trước khi xác nhận", confirmButton: "Xác nhận giao dịch Testnet", localConfirm: "Xác nhận ví dụ cục bộ", cancel: "Hủy", fee: "Phí mạng tối đa", refreshed: "Làm mới", funding: "Đang mở nhận đóng góp", scheduled: "Chờ đến ngày của giai đoạn", proofReview: "Đang xem xét bằng chứng", refundable: "Có thể hoàn các giai đoạn chưa chi sau lần đánh giá cuối", complete: "Đã giải ngân mọi giai đoạn", closed: "Đã đóng", balanceNote: "Chỉ chuyển XLM Testnet. Không có thanh toán bằng tiền pháp định.", dueRule: "Ngày giai đoạn phải theo thứ tự, từ lúc đóng góp trở đi và trước lần đánh giá cuối.", proofRule: "Giai đoạn đã giải ngân không thể hoàn lại. Sau lần đánh giá cuối, chỉ phân bổ cho giai đoạn chưa giải ngân mới được hoàn." },
} as const;

/** A viewer whose money is USDC (owner decision, 7 Dec 2026): the same lines with no XLM, figures as "≈" estimates. */
const DOLLARS_WORDS = {
  en: { balanceNote: "No fiat payment is involved.", footer: "Stellar Testnet", stageSummary: "{count} {stages} · {amount} contributed" },
  tl: { balanceNote: "Walang fiat payment dito.", footer: "Stellar Testnet", stageSummary: "{count} {stages} · {amount} ang naambag" },
  id: { balanceNote: "Tidak ada pembayaran fiat yang terlibat.", footer: "Stellar Testnet", stageSummary: "{count} {stages} · {amount} terkumpul" },
  vi: { balanceNote: "Không có thanh toán bằng tiền pháp định.", footer: "Stellar Testnet", stageSummary: "{count} {stages} · đã đóng góp {amount}" },
} as const;

const CONTRACT_LINK_LABEL = {
  en: "Verify D5 contract",
  tl: "I-verify ang D5 contract",
  id: "Verifikasi kontrak D5",
  vi: "Xác minh hợp đồng D5",
} as const;

const PROOF_COPY = {
  en: { file: "Local proof file (hash only)", hashing: "Calculating SHA-256 on this device…", ready: (name: string) => `Hash calculated for ${name}. The file was not uploaded. Upload this same file to a public HTTPS location, then paste its URL below.`, failed: "Could not calculate the hash. Choose a non-empty file no larger than 10 MB.", publicUrl: "This HTTPS link is public and recorded on the Testnet contract. Do not include private information." },
  tl: { file: "Local proof file (hash lang)", hashing: "Kinukuwenta ang SHA-256 sa device na ito…", ready: (name: string) => `Ready na ang hash para sa ${name}. Hindi in-upload ang file. I-upload ang mismong file sa public HTTPS location, saka ilagay dito ang URL.`, failed: "Hindi makuwenta ang hash. Pumili ng file na may laman at hindi lalampas sa 10 MB.", publicUrl: "Public ang HTTPS link na ito at ire-record sa Testnet contract. Huwag maglagay ng private na impormasyon." },
  id: { file: "File bukti lokal (hanya hitung hash)", hashing: "Menghitung SHA-256 di perangkat ini…", ready: (name: string) => `Hash untuk ${name} sudah dihitung. File tidak diunggah. Unggah file yang sama ke alamat HTTPS publik, lalu tempel URL-nya di bawah.`, failed: "Hash tidak bisa dihitung. Pilih file bukti yang tidak kosong dan maksimal 10 MB.", publicUrl: "Link HTTPS ini bersifat publik dan dicatat di kontrak Testnet. Jangan cantumkan informasi pribadi." },
  vi: { file: "Tệp bằng chứng cục bộ (chỉ tính mã băm)", hashing: "Đang tính SHA-256 trên thiết bị này…", ready: (name: string) => `Đã tính mã băm cho ${name}. Tệp chưa được tải lên. Hãy tải chính tệp này lên địa chỉ HTTPS công khai rồi dán URL bên dưới.`, failed: "Không thể tính mã băm. Hãy chọn tệp bằng chứng không rỗng và tối đa 10 MB.", publicUrl: "Liên kết HTTPS này là công khai và được ghi vào hợp đồng Testnet. Không đưa thông tin riêng tư vào đây." },
} as const;

const field: React.CSSProperties = { display: "grid", gap: 6, fontSize: 13, fontWeight: 650 };
const input: React.CSSProperties = { width: "100%", border: `1px solid ${T.hairline}`, borderRadius: 10, padding: 11, font: "inherit", boxSizing: "border-box", background: "var(--sl-surface)" };
const grid: React.CSSProperties = { display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))" };
const panel: React.CSSProperties = { border: `1px solid ${T.hairline}`, borderRadius: 14, padding: 16, display: "grid", gap: 12, background: "var(--sl-surface)" };
const small: React.CSSProperties = { color: T.ink60, fontSize: 13, lineHeight: 1.5 };

function previewState(id = "", fixture: RecurringCampaignFixture = "funding"): ViewState {
  const campaign = recurringCampaignFixture(fixture);
  return { ok: true, contractId: "Local fixture", viewer: campaign.config.creator,
    now: RECURRING_CAMPAIGN_PREVIEW_NOW.toString(), campaigns: id ? [campaign].filter(item => item.id === id.replace(/^r/, "")) : [campaign] };
}

function timestamp(value: string, locale: string) {
  return new Date(Number(value) * 1000).toLocaleString(locale, { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" }) + " UTC";
}

/**
 * `donationsClosed` [C17]: the server page sets it once USDC is the default (lib/server/legacyXlmDonations.ts), so a D5
 * cause still in funding shows a closed state in place of the contribution form. False while the rollout is off or in
 * preview.
 */
export default function RecurringCampaignScreen({ id = "", fixture, standaloneCreate = false, donationsClosed = false }: { id?: string; fixture?: string; standaloneCreate?: boolean; donationsClosed?: boolean }) {
  const { locale } = useT();
  const copy = WORDS[locale] ?? WORDS.en;
  const text = RECURRING_CAMPAIGN_TEXT[locale] ?? RECURRING_CAMPAIGN_TEXT.en;
  // A viewer whose money is USDC sees this XLM cause's current figures (stage targets and funding, totals, escrow, an
  // unspent refundable allocation) as the "≈" market estimate, or "Value unavailable"; no XLM amount, not even the network
  // fee. A viewer on XLM reads exactly as before.
  const xlm = useLegacyXlmDollars();
  const dollarWords = DOLLARS_WORDS[locale] ?? DOLLARS_WORDS.en;
  const previewFixture = recurringCampaignFixtureName(fixture);
  const goBack = useGoBack(id || standaloneCreate ? "/campaigns?mode=recurring" : "/create");
  const submission = useUnresolvedSubmission("campaign:recurring-v5");
  const [view, setView] = useState<ViewState | null>(isLocalPreview ? previewState(id, previewFixture) : null);
  const [busy, setBusy] = useState(false);
  const locked = busy || submission.locked;
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ link: string; value?: string } | null>(null);
  const [dialog, setDialog] = useState<{ label: string; action: Action; intentId: string; kind: string; fee: string } | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancel = useCallback(() => {
    if (locked || !dialog) return;
    void cancelRecurringCampaignConfirmation(dialog.intentId, dialog.kind);
    setDialog(null); setError("");
  }, [locked, dialog]);
  const [title, setTitle] = useState("");
  const [beneficiary, setBeneficiary] = useState("");
  const [creatorShare, setCreatorShare] = useState("0");
  const [fundingClose, setFundingClose] = useState("");
  const [finalReview, setFinalReview] = useState("");
  const [reviewers, setReviewers] = useState(["", "", ""]);
  const [stages, setStages] = useState<StageInput[]>([{ amount: "", dueDate: "" }, { amount: "", dueDate: "" }]);
  const [contribution, setContribution] = useState("");
  const [proof, setProof] = useState({ hash: "", url: "" });
  const [proofFile, setProofFile] = useState<{ name: string; status: "hashing" | "ready" | "failed" } | null>(null);
  const proofFileRevision = useRef(0);

  const refresh = useCallback(async () => {
    if (isLocalPreview) { setView(previewState(id, previewFixture)); return; }
    try { setView(await recurringCampaignState(id, "0")); }
    catch { setView({ ok: false, error: text.readFailed }); }
  }, [id, previewFixture, text]);
  useEffect(() => {
    if (isLocalPreview) return;
    const first = setTimeout(() => void refresh(), 0);
    const timer = setInterval(() => void refresh(), 15_000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [refresh]);
  useEffect(() => {
    if (!dialog) return;
    const root = dialogRef.current;
    root?.focus({ preventScroll: true });
    function trap(event: KeyboardEvent) {
      if (event.key === "Escape" && !locked) { cancel(); return; }
      if (event.key !== "Tab" || !root) return;
      const items = Array.from(root.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), [tabindex="0"]'));
      const first = items[0], last = items.at(-1);
      if (!first) { event.preventDefault(); return; }
      if (event.shiftKey && (document.activeElement === first || document.activeElement === root)) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || document.activeElement === root)) { event.preventDefault(); first.focus(); }
    }
    document.addEventListener("keydown", trap);
    return () => document.removeEventListener("keydown", trap);
  }, [dialog, locked, cancel]);

  async function prepare(request: Request, action: Action) {
    if (locked || dialog || isLocalPreview) return;
    setError(""); setDone(null); setBusy(true);
    try {
      const result = await prepareRecurringCampaignConfirmation(request);
      if (!result.ok) { setError(balanceMessage(locale, result.error)); return; }
      setDialog({ label: result.summary, action, intentId: result.intentId, kind: result.action, fee: result.feeStroops });
    } catch { setError(text.prepareFailed); }
    finally { setBusy(false); }
  }
  async function hashProofFile(file?: File) {
    const revision = ++proofFileRevision.current;
    if (!file) { setProofFile(null); return; }
    setProof(value => ({ ...value, hash: "" }));
    setProofFile({ name: file.name, status: "hashing" });
    try {
      const hash = await recurringProofFileHash(file);
      if (revision !== proofFileRevision.current) return;
      setProof(value => ({ ...value, hash }));
      setProofFile({ name: file.name, status: "ready" });
    } catch {
      if (revision !== proofFileRevision.current) return;
      setProofFile({ name: file.name, status: "failed" });
    }
  }
  async function confirm() {
    if (!dialog || locked) return;
    const current = dialog; setBusy(true); setError("");
    try {
      const result = await submission.run(() => current.action(current.intentId));
      if (!result) { setDialog(null); return; }
      if (!result.ok) {
        setError(result.error);
        setDialog(null);
        if (result.pending && result.link) setDone({ link: result.link });
      } else {
        setDone({ link: result.link, value: result.value }); setDialog(null);
        await refresh();
      }
    } catch { setDialog(null); setError(text.confirmInterrupted); }
    finally { setBusy(false); }
  }
  function create() {
    try {
      const epoch = (value: string) => {
        const time = new Date(value).getTime();
        if (!Number.isFinite(time)) throw new Error(text.invalidDate);
        return String(Math.floor(time / 1000));
      };
      const input = { title, beneficiary, creatorCut: creatorShare, fundingDeadline: epoch(fundingClose),
        reviewDeadline: epoch(finalReview), approvers: reviewers,
        stages: stages.map(stage => ({ amountStroops: parseXlmStroops(stage.amount).toString(), dueDate: epoch(stage.dueDate) })) };
      const action = recurringCampaignCreate;
      void prepare({ kind: "create", input }, action);
    } catch { setError(text.invalidTerms); }
  }

  const campaigns = view?.ok ? view.campaigns : [];
  const campaign = id ? campaigns[0] : null;
  const viewer = view?.ok ? view.viewer : null;
  const now = view?.ok ? BigInt(view.now) : RECURRING_CAMPAIGN_PREVIEW_NOW;
  const activeStage = campaign?.stages[campaign.current_stage];
  const refundable = campaign?.contribution ? recurringStageRefundable(campaign.contribution, campaign.current_stage) : 0n;
  const fundingOpen = !!campaign && campaign.state === "Funding" && now < BigInt(campaign.config.funding_deadline);
  // [C17] Once USDC is the default this earlier XLM cause takes no new contribution (the server refuses too): a closed
  // state replaces the form. Proof, approval, release, refund and close-empty are unchanged.
  const contributionOpen = fundingOpen && !donationsClosed;
  const closed = donationsClosed ? legacyXlmClosedCopy(locale) : null;
  const fundingLabel = closed ? closed.status : copy.funding;
  const creatorCanProve = !!campaign && viewer === campaign.config.creator && campaign.state === "Scheduled" && !!activeStage
    && now >= BigInt(activeStage.due_date) && BigInt(activeStage.funded) === BigInt(activeStage.amount) && !campaign.proofHash;
  const canApprove = !!campaign && !!viewer && campaign.config.approvers.includes(viewer) && campaign.state === "PendingProof"
    && !!campaign.proofHash && !campaign.approvals.includes(viewer) && now < BigInt(campaign.config.review_deadline);
  const canRelease = !!campaign && campaign.state === "PendingProof" && !!campaign.proofHash && campaign.approvals.length >= 2;
  const canRefund = !!campaign && campaign.state === "Refundable" && refundable > 0n && !campaign.contribution?.refunded;
  const canCloseEmpty = !!campaign && campaign.state === "Refundable" && campaign.total === "0";
  const stateLabel = campaign ? campaign.state === "Funding" ? fundingLabel : campaign.state === "Scheduled" ? copy.scheduled
    : campaign.state === "PendingProof" ? copy.proofReview : campaign.state === "Refundable" ? copy.refundable
      : campaign.state === "Released" ? copy.complete : copy.closed : "";

  return <main style={{ width: "min(100% - 28px, 720px)", margin: "0 auto", padding: "16px 0 40px", color: T.ink, fontFamily: T.fontSans }}>
    <SubmissionStatusPanel guard={submission} onRefresh={refresh} />
    <header style={{ display: "flex", alignItems: "center", gap: 12, borderBottom: `1px solid ${T.hairline}`, padding: "6px 0 14px" }}>
      <button type="button" onClick={goBack} aria-label={copy.back} style={{ border: 0, background: "transparent", padding: 4 }}>{Ico.back({ size: 20 })}</button>
      <strong style={{ flex: 1, fontSize: 16 }}>{copy.heading}</strong><span style={{ fontSize: 12, color: T.ink60 }}>{copy.testnet}</span>
    </header>
    <section style={{ display: "grid", gap: 10, padding: "22px 0" }}>
      <h1 style={{ margin: 0, fontSize: "clamp(26px, 6vw, 38px)", letterSpacing: "-.04em" }}>{standaloneCreate ? copy.create : copy.heading}</h1>
      <p style={{ ...small, margin: 0 }}>{copy.intro}</p>
      <p style={{ ...small, margin: 0 }}>{xlm.dollarsOnly ? dollarWords.balanceNote : copy.balanceNote}</p>
      {isLocalPreview && <p role="status" style={{ borderRadius: 10, padding: 12, background: "var(--sl-tint)", margin: 0 }}>{copy.local}</p>}
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
        <Link href="/campaigns?mode=recurring" style={{ color: T.action }}>{copy.heading}</Link>
        <Link href="/campaigns?mode=testnet" style={{ color: T.action }}>{copy.regular}</Link>
        {view?.ok && view.contractId !== "Local fixture" && <a href={`https://stellar.expert/explorer/testnet/contract/${view.contractId}`} target="_blank" rel="noreferrer" style={{ color: T.action }}>{CONTRACT_LINK_LABEL[locale]}</a>}
        <button type="button" onClick={() => void refresh()} disabled={locked} style={{ color: T.action, border: 0, background: "transparent" }}>{copy.refreshed}</button>
      </div>
    </section>

    {standaloneCreate && <Card style={panel}>
      <h2 style={{ margin: 0, fontSize: 20 }}>{copy.create}</h2>
      {!viewer && !isLocalPreview ? <><p style={small}>{copy.guest}</p><Link href={`/signin?next=${encodeURIComponent("/create")}`} style={{ color: T.action }}>{text.signIn}</Link></> : <>
        <label style={field}>{copy.title}<input style={input} maxLength={120} value={title} onChange={e => setTitle(e.target.value)} disabled={locked} /></label>
        <div style={grid}>
          <label style={field}>{copy.beneficiary}<input style={input} value={beneficiary} onChange={e => setBeneficiary(e.target.value)} disabled={locked} autoCapitalize="characters" /></label>
          <label style={field}>{copy.creatorShare}<input style={input} inputMode="decimal" value={creatorShare} onChange={e => setCreatorShare(e.target.value)} disabled={locked} /></label>
        </div>
        <p style={{ ...small, margin: 0 }}>{text.creatorShareNote}</p>
        <div style={grid}>
          <label style={field}>{copy.fundingClose}<input style={input} type="datetime-local" value={fundingClose} onChange={e => setFundingClose(e.target.value)} disabled={locked} /></label>
          <label style={field}>{copy.finalReview}<input style={input} type="datetime-local" value={finalReview} onChange={e => setFinalReview(e.target.value)} disabled={locked} /></label>
        </div>
        <fieldset style={{ ...panel, padding: 12 }}><legend style={{ padding: "0 6px", fontWeight: 700 }}>{copy.stages}</legend>
          <p style={{ ...small, margin: 0 }}>{copy.dueRule}</p>
          {stages.map((stage, index) => <div key={index} style={{ ...panel, padding: 12 }}>
            <strong>{copy.stage} {index + 1}</strong>
            <div style={grid}>
              <label style={field}>{copy.target}<input style={input} inputMode="decimal" placeholder="1.0000000" value={stage.amount} onChange={e => setStages(values => values.map((item, i) => i === index ? { ...item, amount: e.target.value } : item))} disabled={locked} /></label>
              <label style={field}>{copy.due}<input style={input} type="datetime-local" value={stage.dueDate} onChange={e => setStages(values => values.map((item, i) => i === index ? { ...item, dueDate: e.target.value } : item))} disabled={locked} /></label>
            </div>
            {stages.length > 2 && <button type="button" disabled={locked} onClick={() => setStages(values => values.filter((_, i) => i !== index))} style={{ justifySelf: "start", color: T.action, background: "transparent", border: 0 }}>{copy.removeStage}</button>}
          </div>)}
          {stages.length < 6 && <button type="button" disabled={locked} onClick={() => setStages(values => [...values, { amount: "", dueDate: "" }])} style={{ justifySelf: "start", color: T.action, background: "transparent", border: 0 }}>{copy.addStage}</button>}
        </fieldset>
        <fieldset style={{ ...panel, padding: 12 }}><legend style={{ padding: "0 6px", fontWeight: 700 }}>{copy.reviewers}</legend>
          <div style={grid}>{reviewers.map((address, index) => <label key={index} style={field}>{text.reviewerNumber.replace("{number}", String(index + 1))}<input style={input} value={address} onChange={e => setReviewers(values => values.map((item, i) => i === index ? e.target.value : item))} disabled={locked} autoCapitalize="characters" /></label>)}</div>
        </fieldset>
        {error && <p role="alert" style={{ color: "var(--sl-danger)", margin: 0 }}>{error}</p>}
        {isLocalPreview ? <p style={small}>{text.localSubmitNotice}</p>
          : <Btn disabled={locked} loading={busy} onClick={create}>{copy.review}</Btn>}
      </>}
    </Card>}

    {!standaloneCreate && view && !view.ok && <Card style={panel}><h2>{text.unavailable}</h2><p role="alert" style={small}>{view.error}</p></Card>}
    {!standaloneCreate && view?.ok && !id && campaigns.length === 0 && <Card style={panel}><p style={{ margin: 0 }}>{copy.noCampaigns}</p>{viewer ? <Link href="/create" style={{ color: T.action }}>{copy.regular}</Link>
      : !isLocalPreview && <Link href={`/signin?next=${encodeURIComponent("/create")}`} style={{ color: T.action }}>{text.signInToCreate}</Link>}</Card>}
    {!standaloneCreate && view?.ok && !id && campaigns.map(item => {
      const status = item.state === "Funding" ? fundingLabel : item.state === "Scheduled" ? copy.scheduled
        : item.state === "PendingProof" ? copy.proofReview : item.state === "Refundable" ? copy.refundable
          : item.state === "Released" ? copy.complete : copy.closed;
      return <Link key={item.id} href={`/campaigns?id=r${item.id}${isLocalPreview ? `&fixture=${previewFixture}` : ""}`} style={{ ...panel, marginTop: 12, color: T.ink, textDecoration: "none" }}>
        <span style={{ color: T.ink60, fontSize: 12 }}>{text.campaignNumber.replace("{id}", item.id)}</span><strong style={{ fontSize: 18 }}>{item.title}</strong>
        <span>{status} · {item.current_stage < item.stages.length ? text.stagePosition.replace("{stage}", copy.stage).replace("{current}", String(item.current_stage + 1)).replace("{total}", String(item.stages.length)) : copy.complete}</span>
        <span style={small}>{xlm.dollarsOnly ? dollarWords.stageSummary.replace("{count}", String(item.stages.length)).replace("{stages}", copy.stages.toLowerCase()).replace("{amount}", xlm.now(item.total))
          : text.stageSummary.replace("{count}", String(item.stages.length)).replace("{stages}", copy.stages.toLowerCase()).replace("{amount}", `${formatStroops(item.total)} Testnet XLM`)}</span>
      </Link>;
    })}
    {!standaloneCreate && view?.ok && id && !campaign && <Card style={panel}><p style={{ margin: 0 }}>{text.notFound}</p><Link href="/campaigns?mode=recurring" style={{ color: T.action }}>{copy.heading}</Link></Card>}
    {!standaloneCreate && campaign && <Card style={{ ...panel, marginTop: 12 }}>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "start", justifyContent: "space-between" }}>
        <div><span style={{ color: T.ink60, fontSize: 12 }}>{text.campaignNumber.replace("{id}", campaign.id)}</span><h2 style={{ margin: "4px 0 0", fontSize: 22 }}>{campaign.title}</h2></div>
        <strong aria-label={copy.state}>{stateLabel}</strong>
      </div>
      <p style={{ ...small, margin: 0 }}>{copy.fundingClose}: {timestamp(campaign.config.funding_deadline, locale)} · {copy.finalReview}: {timestamp(campaign.config.review_deadline, locale)}</p>
      <div style={{ ...panel, background: "var(--sl-surface-alt)" }}><strong>{copy.stages}</strong>
        {campaign.stages.map((stage, index) => {
          const isCurrent = index === campaign.current_stage;
          const stageStatus = stage.released ? copy.released : isCurrent && campaign.state === "PendingProof" ? copy.pending
            : isCurrent ? stateLabel : copy.future;
          const percent = Number(BigInt(stage.funded) * 100n / BigInt(stage.amount));
          return <div key={index} style={{ borderTop: `1px solid ${T.hairline}`, paddingTop: 10, display: "grid", gap: 6 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}><strong>{copy.stage} {index + 1} · {stageStatus}</strong><span>{copy.due}: {timestamp(stage.due_date, locale)}</span></div>
            {xlm.dollarsOnly ? <div>{copy.funded}: {xlm.now(stage.funded)} / {xlm.now(stage.amount)}</div>
              : <div>{copy.funded}: {formatStroops(stage.funded)} / {formatStroops(stage.amount)} Testnet XLM</div>}
            <div role="progressbar" aria-label={`${copy.stage} ${index + 1} funding`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} style={{ height: 8, borderRadius: 99, background: "var(--sl-fill)", overflow: "hidden" }}><span style={{ display: "block", width: `${percent}%`, height: "100%", background: T.action }} /></div>
          </div>;
        })}
      </div>
      {xlm.dollarsOnly ? <div style={grid}><div><strong>{text.totalContributed}</strong><p style={small}>{xlm.now(campaign.total)}</p></div><div><strong>{text.currentEscrow}</strong><p style={small}>{xlm.now(campaign.escrow)}</p></div></div>
        : <div style={grid}><div><strong>{text.totalContributed}</strong><p style={small}>{formatStroops(campaign.total)} Testnet XLM</p></div><div><strong>{text.currentEscrow}</strong><p style={small}>{formatStroops(campaign.escrow)} Testnet XLM</p></div></div>}
      <p style={{ ...small, margin: 0 }}>{copy.reviewersList}: {campaign.config.approvers.join(" · ")}</p>
      {campaign.proofHash && <div style={panel}><strong>{copy.proof} · {copy.stage} {campaign.current_stage + 1}</strong><code style={{ overflowWrap: "anywhere" }}>{campaign.proofHash}</code><a href={campaign.proofUrl} target="_blank" rel="noreferrer">{campaign.proofUrl}</a><p style={{ ...small, margin: 0 }}>{copy.approvals}: {campaign.approvals.length} / 2</p></div>}

      {fundingOpen && closed && <div role="status" data-testid="legacy-xlm-closed" style={{ ...panel, gap: 8, background: "var(--sl-surface-alt)" }}>
        <span style={{ justifySelf: "start", borderRadius: 999, padding: "2px 10px", background: "var(--sl-fill)", color: T.ink, fontSize: 12, fontWeight: 600 }}>{closed.chip}</span>
        <p style={{ ...small, margin: 0 }}>{closed.notice}</p>
        <Link href={CAUSES_CATALOG_PATH} style={{ display: "inline-flex", alignItems: "center", minHeight: 44, justifySelf: "start", color: T.action, fontWeight: 600 }}>{closed.browse}</Link>
      </div>}
      {viewer && <div style={{ display: "grid", gap: 12 }}>
        {contributionOpen && <div style={panel}><label style={field}>{copy.amount}<input style={input} inputMode="decimal" placeholder="1.0000000" value={contribution} onChange={e => setContribution(e.target.value)} disabled={locked} /></label>
          <p style={{ ...small, margin: 0 }}>{text.donationAllocation}</p>
          {isLocalPreview ? <p style={small}>{copy.local}</p> : <Btn disabled={locked || !contribution.trim()} onClick={() => {
            try { const amountStroops = parseXlmStroops(contribution).toString(); void prepare({ kind: "donate", campaignId: `r${campaign.id}`, amountStroops }, recurringCampaignDonate); }
            catch { setError(text.invalidContribution); }
          }}>{copy.contribute}</Btn>}
        </div>}
        {creatorCanProve && <div style={panel}><label style={field}>{PROOF_COPY[locale].file}<input style={input} type="file" accept="image/*,.pdf" onChange={event => void hashProofFile(event.currentTarget.files?.[0])} disabled={locked} /></label>
          {proofFile?.status === "hashing" && <p role="status" style={small}>{PROOF_COPY[locale].hashing}</p>}
          {proofFile?.status === "ready" && <p role="status" style={small}>{PROOF_COPY[locale].ready(proofFile.name)}</p>}
          {proofFile?.status === "failed" && <p role="alert" style={{ ...small, color: "var(--sl-danger)" }}>{PROOF_COPY[locale].failed}</p>}
          <label style={field}>{copy.proofHash}<input style={input} value={proof.hash} onChange={e => { proofFileRevision.current++; setProofFile(null); setProof(value => ({ ...value, hash: e.target.value })); }} disabled={locked} /></label>
          <label style={field}>{copy.proofUrl}<input style={input} type="url" value={proof.url} onChange={e => setProof(value => ({ ...value, url: e.target.value }))} disabled={locked} /></label>
          <p style={{ ...small, margin: 0 }}>{PROOF_COPY[locale].publicUrl}</p>
          {isLocalPreview ? <p style={small}>{copy.local}</p> : <Btn disabled={locked || proofFile?.status === "hashing"} onClick={() => void prepare({ kind: "submit_proof", campaignId: `r${campaign.id}`, ...proof }, recurringCampaignSubmitProof)}>{copy.submitProof}</Btn>}
        </div>}
        {canApprove && <Btn disabled={locked || isLocalPreview} onClick={() => void prepare({ kind: "approve", campaignId: `r${campaign.id}` }, recurringCampaignApprove)}>{copy.approve}</Btn>}
        {canRelease && <Btn disabled={locked || isLocalPreview} onClick={() => void prepare({ kind: "release", campaignId: `r${campaign.id}` }, recurringCampaignRelease)}>{copy.release}</Btn>}
        {canRefund && <div style={panel}><strong>{copy.remaining}: {xlm.dollarsOnly ? xlm.now(refundable) : <>{formatStroops(refundable)} Testnet XLM</>}</strong><p style={{ ...small, margin: 0 }}>{copy.proofRule}</p>
          {!isLocalPreview && <Btn disabled={locked} onClick={() => void prepare({ kind: "refund", campaignId: `r${campaign.id}` }, recurringCampaignRefund)}>{copy.refund}</Btn>}</div>}
        {canCloseEmpty && !isLocalPreview && <Btn kind="secondary" disabled={locked} onClick={() => void prepare({ kind: "close_empty", campaignId: `r${campaign.id}` }, recurringCampaignCloseEmpty)}>{copy.close}</Btn>}
      </div>}
      {!viewer && !isLocalPreview && <p style={small}>{closed ? closed.recurringGuest : copy.guest} <Link href={`/signin?next=${encodeURIComponent(`/campaigns?id=r${campaign.id}`)}`} style={{ color: T.action }}>{text.signIn}</Link></p>}
      {error && <p role="alert" style={{ color: "var(--sl-danger)", margin: 0 }}>{error}</p>}
    </Card>}

    {done && <Card style={{ ...panel, marginTop: 12 }}><strong>{text.transactionConfirmed}</strong><a href={done.link} target="_blank" rel="noreferrer">{text.viewTransaction}</a>
      {done.value && <Link href={`/campaigns?id=r${done.value}`} style={{ color: T.action }}>{text.openCampaign.replace("{id}", done.value)}</Link>}</Card>}
    <footer style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, paddingTop: 24, color: T.ink60 }}><PoweredByStellar /><small>{xlm.dollarsOnly ? dollarWords.footer : "Stellar Testnet XLM"}</small></footer>

    {dialog && <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={copy.confirm} style={{ position: "fixed", inset: 0, zIndex: 100, display: "grid", placeItems: "center", background: "rgba(11,18,32,.55)", padding: 20 }}>
      <Card style={{ ...panel, width: "min(100%, 430px)", maxHeight: "calc(100dvh - 40px)", overflow: "auto" }}><span style={{ color: T.ink60, fontSize: 12 }}>{copy.testnet}</span><h2 style={{ margin: 0 }}>{copy.confirm}</h2><p style={{ ...small, overflowWrap: "anywhere", margin: 0 }}>{dialog.label}</p>
        {xlm.dollarsOnly ? null : <p style={{ ...small, margin: 0 }}>{copy.fee}: {formatStroops(dialog.fee)} Testnet XLM</p>}<p style={{ ...small, margin: 0 }}>{text.reviewExpiry}</p>
        {error && <p role="alert" style={{ color: "var(--sl-danger)" }}>{error}</p>}
        <Guarded style={{ display: "grid", gap: 12 }}><Btn disabled={locked} loading={busy} onClick={() => void confirm()}>{copy.confirmButton}</Btn><Btn kind="secondary" disabled={locked} onClick={cancel}>{copy.cancel}</Btn></Guarded>
      </Card>
    </div>}
  </main>;
}

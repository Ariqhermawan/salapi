"use client";

// Send feedback, ported from the prototype's FeedbackSheet (src/components/FeedbackSheet.tsx): three
// kinds, then a short form with kind tabs, a rating with words, a 500-character note and the technical
// info that is sent along. It goes to the Salapi team through the existing feedback action. Photos
// need a storage bucket and are left out until one exists for app feedback.

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RiArrowLeftSLine, RiBugLine, RiLightbulbLine, RiStarFill, RiStarLine } from "@remixicon/react";
import SettingsScreen from "@/components/screens/SettingsScreen";
import { useWebLayoutShown } from "@/components/WebView";
import YouHeader from "@/components/YouHeader";
import { feedbackIdentity, submitFeedback } from "@/app/feedback-actions";
import { useT } from "@/components/I18nProvider";
import { LOCALE_META } from "@/lib/i18n/config";
import { showToast } from "@/lib/entry-toast";
import { useGoBack } from "@/lib/ui/useGoBack";
import { accountParityCopy } from "@/lib/i18n/account-parity";
import { APP_VERSION } from "@/lib/whats-new";
import { BottomSheet, NavRow, accountKitStyles as kit } from "./AccountKit";
import styles from "./YouFeedbackScreen.module.css";
const PREVIEW = process.env.NEXT_PUBLIC_LOCAL_PREVIEW === "1";

type Choice = "bug" | "idea" | "rate";
type Copy = {
  title: string; intro: string; bug: string; bugHint: string; idea: string; ideaHint: string;
  rate: string; rateHint: string; close: string; cancel: string; back: string; message: string; placeholder: string;
  send: string; sending: string; loading: string; guest: string; signIn: string; unavailable: string;
  saved: string; failed: string; previewUnavailable: string; rating: string; thanks: string;
};

const COPY: Record<string, Copy> = {
  en: { title: "Send feedback", intro: "Pick one, then tell us more. It goes straight to the Salapi team.", bug: "Report a bug", bugHint: "Something looks wrong or does not work", idea: "Suggest an idea", ideaHint: "What would make Salapi better for you?", rate: "Rate Salapi", rateHint: "Tell us how it has been so far", close: "Close feedback", cancel: "Cancel", back: "Back to feedback choices", message: "Tell us more", placeholder: "Write a few details…", send: "Send to the Salapi team", sending: "Sending…", loading: "Checking your account…", guest: "Sign in to send feedback to the Salapi team.", signIn: "Sign in", unavailable: "Feedback is unavailable right now. Nothing was saved.", saved: "Thanks. Your feedback was sent to the Salapi team.", failed: "Feedback could not be sent. Try again later.", previewUnavailable: "Local preview only. Feedback was not sent.", rating: "Your rating", thanks: "Thank you for the rating." },
  id: { title: "Kirim masukan", intro: "Pilih satu, lalu ceritakan lebih lanjut. Masukan langsung dikirim ke tim Salapi.", bug: "Laporkan bug", bugHint: "Ada yang terlihat salah atau tidak berfungsi", idea: "Usulkan ide", ideaHint: "Apa yang bisa membuat Salapi lebih baik untukmu?", rate: "Beri nilai Salapi", rateHint: "Ceritakan pengalamanmu sejauh ini", close: "Tutup masukan", cancel: "Batal", back: "Kembali ke pilihan masukan", message: "Ceritakan lebih lanjut", placeholder: "Tulis beberapa detail…", send: "Kirim ke tim Salapi", sending: "Mengirim…", loading: "Mengecek akun…", guest: "Masuk dulu untuk kirim masukan ke tim Salapi.", signIn: "Masuk", unavailable: "Masukan belum tersedia. Tidak ada yang disimpan.", saved: "Terima kasih. Masukanmu sudah dikirim ke tim Salapi.", failed: "Masukan belum bisa dikirim. Coba lagi nanti.", previewUnavailable: "Ini hanya pratinjau. Masukan tidak dikirim.", rating: "Nilai kamu", thanks: "Terima kasih atas nilainya." },
  tl: { title: "Magpadala ng feedback", intro: "Pumili muna, saka sabihin ang detalye. Diretso ito sa Salapi team.", bug: "Mag-report ng bug", bugHint: "May mukhang mali o hindi gumagana", idea: "Mag-suggest ng idea", ideaHint: "Ano pa ang puwedeng i-improve sa Salapi para sa iyo?", rate: "I-rate ang Salapi", rateHint: "Sabihin kung kumusta ang experience mo so far", close: "Isara ang feedback", cancel: "Cancel", back: "Bumalik sa options", message: "Kuwento pa", placeholder: "Magdagdag ng details…", send: "I-send sa Salapi team", sending: "Sine-send…", loading: "Chine-check ang account…", guest: "Mag-sign in para magpadala ng feedback sa Salapi team.", signIn: "Mag-sign in", unavailable: "Hindi available ang feedback ngayon. Walang na-save.", saved: "Salamat! Na-send na ang feedback sa Salapi team.", failed: "Hindi na-send ang feedback. Subukan ulit mamaya.", previewUnavailable: "Preview lang ito. Hindi na-send ang feedback.", rating: "Rating mo", thanks: "Salamat sa rating." },
  vi: { title: "Gửi phản hồi", intro: "Chọn một mục rồi chia sẻ thêm. Phản hồi sẽ gửi thẳng đến nhóm Salapi.", bug: "Báo lỗi", bugHint: "Có gì đó không ổn hoặc không hoạt động", idea: "Đề xuất ý tưởng", ideaHint: "Điều gì sẽ giúp Salapi tốt hơn cho bạn?", rate: "Đánh giá Salapi", rateHint: "Chia sẻ trải nghiệm của bạn đến lúc này", close: "Đóng phản hồi", cancel: "Hủy", back: "Quay lại lựa chọn", message: "Chia sẻ thêm", placeholder: "Viết thêm chi tiết…", send: "Gửi cho nhóm Salapi", sending: "Đang gửi…", loading: "Đang kiểm tra tài khoản…", guest: "Đăng nhập để gửi phản hồi cho nhóm Salapi.", signIn: "Đăng nhập", unavailable: "Hiện không thể gửi phản hồi. Chưa có nội dung nào được lưu.", saved: "Cảm ơn bạn. Phản hồi đã được gửi cho nhóm Salapi.", failed: "Chưa gửi được phản hồi. Bạn thử lại sau nhé.", previewUnavailable: "Đây chỉ là bản xem trước. Phản hồi chưa được gửi.", rating: "Đánh giá của bạn", thanks: "Cảm ơn bạn đã đánh giá." },
};

const ORDER: Choice[] = ["bug", "idea", "rate"];
const LIMIT = 500;
/** The feedback action keeps notes of at least 10 characters; a rating carries its own words. */
const MIN_WORDS = 10;

export default function YouFeedbackScreen({ commit, about }: {
  /** The deployed commit, sent with the note for the team and never drawn: people see the version. */
  commit?: string;
  /** Checked by the page: "ngo" or "ngo:<G address>" from a Vault NGO page's flag, or nothing. */
  about?: string } = {}) {
  const { locale } = useT();
  const copy = COPY[locale] ?? COPY.en;
  const p = accountParityCopy(locale);
  const router = useRouter();
  const web = useWebLayoutShown();
  // Back to the screen that opened it: Home or You (the settings panel), or a Vault NGO. You only for a direct link.
  const close = useGoBack("/you");
  const [choice, setChoice] = useState<Choice | null>(null);
  const [rating, setRating] = useState(0);
  const [message, setMessage] = useState("");
  const [display, setDisplay] = useState("");
  const [identity, setIdentity] = useState<{ ready: boolean; ownerId: string | null; failed: boolean }>({ ready: false, ownerId: null, failed: false });
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let active = true;
    if (PREVIEW) setIdentity({ ready: true, ownerId: "local-preview", failed: false });
    else void feedbackIdentity().then(result => {
      if (active) setIdentity({ ready: true, ownerId: result.ok ? result.ownerId ?? null : null, failed: !result.ok });
    }).catch(() => { if (active) setIdentity({ ready: true, ownerId: null, failed: true }); });
    setDisplay(`${window.innerWidth} × ${window.innerHeight}`);
    return () => { active = false; };
  }, []);

  const kinds: Record<Choice, { title: string; sub: string; ask: string; hint: string; thanks: string }> = {
    bug: { title: copy.bug, sub: copy.bugHint, ask: p.askBug, hint: p.hintBug, thanks: copy.saved },
    idea: { title: copy.idea, sub: copy.ideaHint, ask: p.askIdea, hint: p.hintIdea, thanks: copy.saved },
    rate: { title: copy.rate, sub: copy.rateHint, ask: p.askRate, hint: p.hintRate, thanks: copy.thanks },
  };
  const words = [p.rateFirst, p.ratePoor, p.rateNeedsWork, p.rateFine, p.rateGood, p.rateLove];
  // Source FeedbackSheet shows the path it opened over: the NGO page for its flag, this page otherwise.
  const ngo = about?.startsWith("ngo:") ? about.slice(4) : null;
  const technical: [string, string][] = [[p.techVersion, APP_VERSION], [p.techScreen, ngo ? `/ngo/${ngo}` : "/you/feedback"], [p.techLanguage, LOCALE_META[locale].english], [p.techDisplay, display]];
  // ponytail: sent along but not drawn, since the source sheet lists four facts and the Screen line already shows the address.
  const aboutLine = about?.startsWith("payment:") ? `About: payment ${about.slice(8)}` : about ? `About: NGO${ngo ? ` ${ngo}` : ""}` : null;
  const trimmed = message.trim();
  const ready = choice === "rate" ? rating > 0 : trimmed.length >= MIN_WORDS;

  function send() {
    if (!choice || !identity.ownerId || pending || !ready) return;
    const category = choice === "bug" ? "bug" : "suggestion";
    const note = choice === "rate" ? `Rating: ${rating}/5. ${trimmed}`.trim() : trimmed;
    // "Technical info is sent along": the same four facts the sheet shows travel with the note, then the commit and what it is about.
    const facts = technical.map(([label, value]) => `${label}: ${value}`);
    if (commit) facts.push(`Commit: ${commit}`);
    const finalMessage = `${note}\n\n${(aboutLine ? [...facts, aboutLine] : facts).join(" · ")}`;
    if (PREVIEW) { setNotice({ tone: "error", text: copy.previewUnavailable }); return; }
    const expectedOwnerId = identity.ownerId;
    start(async () => {
      setNotice(null);
      try {
        const result = await submitFeedback({ expectedOwnerId, kind: "app_feedback", category, message: finalMessage });
        if (!result.ok) { setNotice({ tone: "error", text: result.error }); return; }
        showToast(kinds[choice].thanks);
        close();
      } catch { setNotice({ tone: "error", text: copy.failed }); }
    });
  }

  const sheetTitle = choice ? kinds[choice].title : copy.title;
  return <div className={styles.page}>
    {/* On a computer the drawer opens it from the wide Profile, which stays drawn behind the sheet; a phone keeps its settings list. */}
    {web ? <SettingsScreen view="profile" header={<YouHeader />} /> : <SettingsScreen />}
    <BottomSheet open onClose={close} title={sheetTitle} closeLabel={copy.close}>
      {!choice ? <>
        <p className={styles.intro}>{copy.intro}</p>
        <section className={kit.rows}>
          <NavRow icon={<RiBugLine size={20} />} title={copy.bug} sub={copy.bugHint} onClick={() => { setChoice("bug"); setNotice(null); }} />
          <NavRow icon={<RiLightbulbLine size={20} />} title={copy.idea} sub={copy.ideaHint} onClick={() => { setChoice("idea"); setNotice(null); }} />
          <NavRow icon={<RiStarLine size={20} />} title={copy.rate} sub={copy.rateHint} onClick={() => { setChoice("rate"); setNotice(null); }} />
        </section>
        <div style={{ marginTop: 16 }}><button type="button" className={`${kit.btn} ${kit.btnSecondary} ${kit.btnFull}`} onClick={close}>{copy.cancel}</button></div>
      </> : <>
        <div className={styles.kinds} role="tablist" aria-label={p.feedbackKinds}>
          <button type="button" className={styles.kindBack} aria-label={copy.back} onClick={() => { setChoice(null); setNotice(null); }}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
          {ORDER.map(id => <button key={id} type="button" role="tab" aria-selected={choice === id} className={styles.kind} onClick={() => { setChoice(id); setNotice(null); }}>{kinds[id].title}</button>)}
        </div>
        {!identity.ready ? <p role="status" className={styles.status}>{copy.loading}</p>
          : identity.failed ? <p role="alert" className={styles.status}>{copy.unavailable}</p>
            : !identity.ownerId ? <div className={styles.guest}><p>{copy.guest}</p>
              <button type="button" className={`${kit.btn} ${kit.btnPrimary}`} onClick={() => router.push(`/signin?next=${encodeURIComponent(about ? `/you/feedback?${new URLSearchParams({ about })}` : "/you/feedback")}`)}>{copy.signIn}</button></div>
              : <>
                {choice === "rate" ? <>
                  <div className={styles.stars} role="radiogroup" aria-label={copy.rating}>
                    {[1, 2, 3, 4, 5].map(value => <button key={value} type="button" role="radio" aria-checked={rating === value} aria-label={`${value} / 5`} data-on={value <= rating} onClick={() => setRating(value)}>
                      <RiStarFill size={32} aria-hidden="true" />
                    </button>)}
                  </div>
                  <p className={styles.word} aria-live="polite">{words[rating]}</p>
                </> : null}
                <label htmlFor="feedback-text" className={styles.label}>{kinds[choice].ask}</label>
                <textarea id="feedback-text" className={`${styles.textarea} ${choice === "rate" ? styles.textareaShort : ""}`} placeholder={kinds[choice].hint} value={message} maxLength={LIMIT} disabled={pending}
                  onChange={event => { setMessage(event.target.value); setNotice(null); }} />
                <p className={styles.count} aria-hidden="true">{`${message.length} / ${LIMIT}`}</p>
                <details className={styles.tech}>
                  <summary>{p.techInfo}</summary>
                  <dl>{technical.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
                </details>
                {notice ? <p className={notice.tone === "success" ? styles.success : styles.error} role={notice.tone === "success" ? "status" : "alert"}>{notice.text}</p> : null}
                <div className={kit.sheetPair} style={{ marginTop: 16 }}>
                  <button type="button" className={`${kit.btn} ${kit.btnSecondary}`} onClick={close}>{copy.cancel}</button>
                  <button type="button" className={`${kit.btn} ${kit.btnPrimary}`} disabled={!ready || pending} aria-busy={pending || undefined} onClick={send}>{pending ? copy.sending : p.send}</button>
                </div>
              </>}
      </>}
    </BottomSheet>
  </div>;
}

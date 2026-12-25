"use client";

// Withdraw from a Cause v5 to the organizer's exchange, one sheet with steps: the address and memo (Q1, Q3, Q5, U6, U7),
// scan or photo (Q2, Q7, Q8), the amount (U5, U9) and the check before sending (Q6). Nothing leaves the cause before the
// last button. The address QR never fills in the memo: that one is typed, pasted or read from its own QR. With `held` the
// money already left the cause and waits in its wallet: only the address and the check, then all of it goes there at once.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { RiArrowRightSLine, RiCameraOffLine, RiCheckLine, RiErrorWarningLine, RiImageLine, RiInformationLine, RiQrCodeLine, RiQrScan2Line, RiShieldCheckLine } from "@remixicon/react";
import { useWebView } from "@/components/WebView";
import { ListRow, Rows, WalletButton, WalletSheet, walletStyles as kit } from "@/components/wallet/WalletKit";
import { addressProblem, amountPlan, arrivalLimits, earlierFirst, isMemoCode, isMuxedAddress, isStellarAddress, memoProblem, NOTE_MAX, memoFromQr, problemText, withAddress, withdrawalMark, type ScreenProblem } from "@/lib/cause-v5-form";
import { MIN_WITHDRAW, withdrawSplit } from "@/lib/cause-v5-money";
import type { CauseV5Exchange, CauseV5OrganizerActions, CauseV5OrganizerView, CauseV5Withdrawal, CauseV5WithdrawReview } from "@/lib/cause-v5-view";
import { exchangeName } from "@/lib/i18n/cause-v5";
import { addressFromQr, cameraNeedsReload, qrInPhoto, scanWithCamera, type CameraProblem } from "@/lib/qr-read";
import { formatUsdcAvailable, formatUsdcFees, formatUsdcList } from "@/lib/usdc-money";
import { amountChange, amountGo } from "@/lib/ui/amount-input";
import { cx, ends, ExchangeMark, lastFour, useCauseV5 } from "./parts";
import styles from "./CauseV5.module.css";

type Step = "address" | "memo-guide" | "exchange-info" | "camera" | "camera-off" | "no-qr" | "amount" | "review";
type Target = "address" | "memo";
type Draft = { exchange: CauseV5Exchange; address: string; memo: string; noMemo: boolean };
export type WithdrawStart = { fresh?: boolean; scan?: boolean; held?: CauseV5Withdrawal };

const draftKey = (routeId: string) => `salapi:v5-withdraw:${routeId}`;

/** What was typed before the page had to load again for the camera. Read once, then gone. */
function takeDraft(routeId: string): { draft: Draft; target: Target } | null {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(draftKey(routeId)) ?? "null");
    sessionStorage.removeItem(draftKey(routeId));
    if (!saved || typeof saved !== "object") return null;
    const { exchange, address, memo, noMemo, target } = saved as Partial<Draft & { target: Target }>;
    return { target: target === "memo" ? "memo" : "address",
      draft: { exchange: exchange === "other" ? "other" : "binance", address: String(address ?? "").slice(0, 200), memo: String(memo ?? "").slice(0, 100), noMemo: noMemo === true } };
  } catch { return null; }
}

function firstDraft(view: CauseV5OrganizerView, start: WithdrawStart): Draft {
  const blank = start.fresh || start.held, saved = blank ? null : view.destination;
  const practice = blank || view.network !== "testnet" ? null : view.practiceDestination;
  return { exchange: saved?.exchange ?? "binance", address: saved?.address ?? practice?.address ?? "", memo: saved?.memo ?? practice?.memo ?? "", noMemo: saved ? saved.memo === "" : false };
}

export default function WithdrawSheet({ open, ...props }: SheetProps & { open: boolean; startId: number }) {
  // Each opening starts over: `startId` changes with it, and the sheet keeps its last step while it slides away.
  return <Sheet key={props.startId} open={open} {...props} />;
}

type SheetProps = {
  view: CauseV5OrganizerView; actions: CauseV5OrganizerActions; start: WithdrawStart;
  onClose: () => void;
  /** The withdrawal was confirmed, or its outcome is being checked: the page shows it from here. `lostUntil` is set when
   *  the answer never came: until then the request may still arrive, so nothing else may be sent. */
  onSent: (view: CauseV5OrganizerView | null, lostUntil?: number) => void;
};

function Sheet({ view, actions, start, open, onClose, onSent }: SheetProps & { open: boolean }) {
  const { t } = useCauseV5();
  const web = useWebView();
  const ids = useId();
  const held = start.held;
  const verified = !!view.destination?.verified && view.rule.kind === "range" && !start.fresh && !held;
  const [draft, setDraft] = useState(() => firstDraft(view, start));
  const [step, setStep] = useState<Step>(start.scan ? "camera" : verified ? "amount" : "address");
  const [touched, setTouched] = useState(false);
  const [fromQr, setFromQr] = useState(false);
  /** Which field the camera or the photo fills in, and the memo its own QR gave. */
  const [target, setTarget] = useState<Target>("address");
  const [memoQr, setMemoQr] = useState("");
  const [photo, setPhoto] = useState<{ url: string; bottom: number } | null>(null);
  const [reading, setReading] = useState(false);
  const [camera, setCamera] = useState<CameraProblem>("blocked");
  const [pasteOff, setPasteOff] = useState(false);
  const [problem, setProblem] = useState<ScreenProblem | null>(null);
  const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [split, setSplit] = useState(false);
  const [review, setReview] = useState<Extract<CauseV5WithdrawReview, { ok: true }> & { address: string; memo: string } | null>(null);
  const [memoSettled, setMemoSettled] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const memoGroup = useRef<HTMLDivElement>(null);
  // What was typed before the page loaded again for the camera. The server cannot read it, so it comes after hydration.
  useEffect(() => {
    const kept = start.scan ? takeDraft(view.routeId) : null;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (kept) { setDraft(kept.draft); setTarget(kept.target); }
  }, [start.scan, view.routeId]);
  // The address came from a photo, or the memo's QR was read: what is left is in the memo group, so it comes into view.
  useEffect(() => { if (step === "address" && (photo || target === "memo")) memoGroup.current?.scrollIntoView({ block: "end" }); }, [photo, step, target]);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);

  const practice = view.network === "testnet";
  const ex = exchangeName(t, draft.exchange, practice);
  const address = draft.address.trim();
  const muxed = isMuxedAddress(address);
  // An M address carries its memo inside, and its memo field is not shown.
  const memo = muxed ? "" : draft.memo.trim();
  // Binance never takes USDC on Stellar without a memo. Another exchange may, but the organizer has to say so.
  // The practice exchange asks for its memo as a real one does; the organizer's own Testnet account may need none.
  const memoOptional = practice ? address !== view.practiceDestination?.address : draft.exchange === "other";
  const memoDone = muxed || memo !== "" || (memoOptional && draft.noMemo);
  const addressIssue = problem && !isMemoCode(problem) ? problem : addressProblem(address, touched);
  const memoIssue = problem && isMemoCode(problem) ? problem : memoProblem(memo, address);
  const sameAsSaved = verified && address === view.destination?.address && memo === view.destination.memo;
  const range = view.rule.kind === "range" ? view.rule : null;
  const plan = range ? amountPlan(amount, range, view.organizerFeeBps) : null;

  const edit = (change: Partial<Omit<Draft, "address">>) => { setProblem(null); setDraft(now => ({ ...now, ...change })); };
  const editAddress = (text: string) => { setProblem(null); setDraft(now => withAddress(now, text)); };
  const fill = (text: string, qr: boolean) => { editAddress(addressFromQr(text)); setTouched(true); setFromQr(qr); setStep("address"); };

  const fillMemo = (text: string) => {
    const read = memoFromQr(text, practice ? "other" : draft.exchange);
    const memo = "memo" in read ? read.memo : "";
    edit({ memo, noMemo: false }); setMemoQr(memo); setMemoSettled(memo !== ""); setStep("address");
    if ("problem" in read) setProblem(read.problem);
  };
  const scanned = (text: string) => target === "memo" ? fillMemo(text) : fill(text, true);

  async function paste(field: "address" | "memo") {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) return;
      setPasteOff(false);
      if (field === "address") fill(text, false); else edit({ memo: text.slice(0, 100), noMemo: false });
    } catch { setPasteOff(true); document.getElementById(`${ids}${field}`)?.focus(); }
  }

  async function choosePhoto(file: File | undefined) {
    if (!file) return;
    setReading(true);
    const hit = await qrInPhoto(file).catch((): "reader" => "reader");
    setReading(false);
    if (hit === "reader") { setCamera("reader"); setStep("camera-off"); return; }
    if (!hit) { setStep("no-qr"); return; }
    if (target === "memo") { fillMemo(hit.text); return; }
    setPhoto({ url: URL.createObjectURL(file), bottom: hit.bottom }); setMemoSettled(false);
    fill(hit.text, true);
  }

  const pickPhoto = (next: Target) => { setTarget(next); picker.current?.click(); };
  function openCamera(next: Target) {
    setTarget(next);
    if (cameraNeedsReload()) {
      // This page came by a link inside the app, so the browser still holds the camera rule of the page before it.
      // Loading the withdraw address itself opens the camera (proxy.ts). Once is enough: a second refusal is an answer.
      if (start.scan) { setCamera("blocked"); setStep("camera-off"); return; }
      try { sessionStorage.setItem(draftKey(view.routeId), JSON.stringify({ ...draft, target: next })); } catch { /* The fields start empty. */ }
      window.location.replace(`/manage/${view.routeId}/withdraw?scan=1`);
      return;
    }
    setStep("camera");
  }

  async function prepare(gross: string, noteText: string, back: Step) {
    const result = held ? await actions.prepareAddress({ withdrawalId: held.id, exchange: draft.exchange, address, memo })
      : await actions.prepareWithdraw({ routeId: view.routeId, exchange: draft.exchange, address, memo, grossUnits: gross, note: noteText });
    if (result.ok) { setReview({ ...result, address, memo }); setStep("review"); return; }
    setProblem(result.code);
    setStep(isMemoCode(result.code) || ["not_stellar", "no_account", "no_trustline", "unauthorized", "own_wallet"].includes(result.code) ? "address" : back);
  }

  async function run(work: () => Promise<void>) {
    setBusy(true); setProblem(null);
    try { await work(); } catch { setProblem("unavailable"); } finally { setBusy(false); }
  }

  const continueFromAddress = () => run(async () => {
    setTouched(true);
    if (held) { await prepare(held.grossUnits, held.note, "address"); return; }
    const checked = await actions.checkDestination({ routeId: view.routeId, exchange: draft.exchange, address, memo });
    if (!checked.ok) { setProblem(checked.code); return; }
    if (sameAsSaved) { setStep("amount"); return; }
    if (view.firstRule.kind !== "first") { setProblem("nothing_to_withdraw"); return; }
    await prepare(view.firstRule.grossUnits, "", "address");
  });

  const beforeReview: Step = held || review?.first ? "address" : "amount";
  const send = async () => {
    if (!review) return;
    setBusy(true); setProblem(null);
    try {
      const result = await (held ? actions.confirmAddress : actions.confirmWithdraw)(review.intentId);
      if (result.ok) { onSent(result.view); return; }
      // Something left the cause, or may have: the page says how it stands, and this button is gone.
      if (result.view && withdrawalMark(result.view) !== withdrawalMark(view)) { onSent(result.view); return; }
      if (result.code === "checking" || result.code === "not_sent") { onSent(result.view ?? null, review.expiresAt); return; }
      setProblem(result.code);
      if (result.code === "expired") setStep(beforeReview);
    } catch { onSent(null, review.expiresAt); } finally { setBusy(false); }
  };

  const shown = !open ? null : addressIssue || memoIssue;
  const titles: Record<Step, string> = {
    address: held ? t("Use a different address") : t("Withdraw to your exchange"), amount: t("Withdraw to your exchange"), review: t("Check before you send"),
    "memo-guide": t("Where do I find the memo?"), "exchange-info": t("Which exchange can I use?"),
    camera: target === "memo" ? t("Scan the memo QR from {ex}", { ex }) : t("Scan the QR from {ex}", { ex }), "camera-off": camera === "missing" ? t("No camera found") : camera === "reader" ? t("The QR reader didn't load") : t("The camera is off"), "no-qr": t("No QR in this photo"),
  };
  const photoButton = (label: string, kind: "primary" | "secondary" = "primary") => <WalletButton kind={kind} busy={reading} leading={<RiImageLine size={20} aria-hidden />} onClick={() => pickPhoto(target)}>{label}</WalletButton>;
  const byHand = (kind: "primary" | "secondary" = "secondary") => <WalletButton kind={kind} onClick={() => setStep("address")}>{target === "memo" ? t("Type the memo instead") : t("Paste the address instead")}</WalletButton>;
  const backToAddress = <WalletButton onClick={() => setStep("address")}>{t("Got it")}</WalletButton>;
  const earlier = earlierFirst(view, address);

  let body: ReactNode, foot: ReactNode;
  if (step === "address") {
    const good = isStellarAddress(address) && !addressIssue;
    // Kept beside the field while the memo is typed, and gone once it is there or the address turned out wrong.
    const reads = good && fromQr && photo && !memoSettled ? photo : null;
    body = <>
      <section className={styles.exchange}>
        <div className={styles.exchangeRow}>
          <ExchangeMark exchange={draft.exchange} practice={practice} />
          <span className={styles.text}><small>{t("Your exchange")}</small><b>{practice ? t("Practice exchange") : draft.exchange === "binance" ? "Binance" : t("Another exchange")}</b></span>
          {practice ? <span className={kit.chip} data-tone="faded">Testnet</span>
            : <button type="button" className={styles.quiet} disabled={busy} onClick={() => edit({ exchange: draft.exchange === "binance" ? "other" : "binance", noMemo: false })}>{draft.exchange === "binance" ? t("Other exchange") : t("Use Binance")}<RiArrowRightSLine size={16} aria-hidden /></button>}
          <button type="button" className={styles.round} aria-label={t("Which exchange can I use?")} onClick={() => setStep("exchange-info")}><RiInformationLine size={20} aria-hidden /></button>
        </div>
        {practice ? <p className={styles.small}>{t("Testnet USDC, no real value. It moves on Stellar as it will on Mainnet.")}</p> : null}
      </section>

      <div className={styles.group}>
        <div className={styles.labelRow}><label htmlFor={`${ids}address`}>{practice ? t("Address") : t("Address from {ex}", { ex })}</label>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <span className={styles.coin}><img src="/prototype-money/usdc.svg" alt="" width={18} height={18} />{t("USDC on Stellar")}</span></div>
        {practice ? <p className={styles.small}>{t("On Mainnet you paste your own address, for example from Binance.")}</p>
          : <p className={styles.small}>{t("In {ex}, choose the Stellar network first.", { ex })}</p>}
        <div className={styles.sources}>
          <button type="button" className={styles.source} disabled={reading || busy} onClick={() => openCamera("address")}><RiQrScan2Line size={20} aria-hidden /><span><b>{t("Scan QR")}</b><small>{t("It is on another screen")}</small></span></button>
          <button type="button" className={styles.source} disabled={reading || busy} aria-busy={(reading && target === "address") || undefined} onClick={() => pickPhoto("address")}>{reading && target === "address" ? <i className={kit.busy} aria-hidden /> : <RiImageLine size={20} aria-hidden />}<span><b>{t("Use a photo")}</b><small>{reading && target === "address" ? t("Reading the photo…") : t("A screenshot of the QR")}</small></span></button>
        </div>
        <div className={styles.field}>
          <input id={`${ids}address`} className={kit.input} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder={t("Or paste it, starts with G")}
            value={draft.address} disabled={busy} aria-invalid={!!addressIssue || undefined} aria-describedby={`${ids}address-note`}
            onChange={event => { editAddress(event.target.value.trim().slice(0, 200)); setTouched(false); setFromQr(false); }} onBlur={() => setTouched(true)} />
          <button type="button" className={styles.paste} aria-label={t("Paste the address")} disabled={busy} onClick={() => void paste("address")}>{t("Paste")}</button>
        </div>
        <div id={`${ids}address-note`}>
          {addressIssue ? <Problem tone={["not_stellar", "own_wallet"].includes(addressIssue) ? "danger" : "warning"}>{problemText(t, addressIssue, ex, address, practice)}</Problem>
            : good ? <p className={styles.good}><RiCheckLine size={16} aria-hidden />{fromQr ? t("Filled in from the QR. It ends in {end}.", { end: lastFour(address) }) : t("Stellar address, ends in {end}", { end: lastFour(address) })}</p>
              : pasteOff ? <p className={styles.small} role="status">{t("Your browser didn't allow pasting. Press and hold the field to paste.")}</p> : null}
        </div>
      </div>

      {muxed ? null : <div ref={memoGroup} className={styles.group}>
        <div className={styles.labelRow}><label htmlFor={`${ids}memo`}>{practice ? t("Memo") : draft.exchange === "binance" ? t("Memo from {ex} (a number)", { ex }) : t("Memo from {ex}", { ex })}</label>
          <button type="button" className={styles.link} onClick={() => setStep("memo-guide")}>{t("Where do I find it?")}</button></div>
        {good ? <>
          {draft.exchange === "binance" && !practice ? <p className={styles.small}>{t("In {ex}, tap the small QR icon beside Memo.", { ex })}</p> : null}
          <div className={styles.sources} data-slim="">
            <button type="button" className={styles.source} disabled={reading || busy} onClick={() => openCamera("memo")}><RiQrScan2Line size={20} aria-hidden /><b>{t("Scan memo QR")}</b></button>
            <button type="button" className={styles.source} disabled={reading || busy} aria-label={t("Use a photo of the memo QR")} aria-busy={(reading && target === "memo") || undefined} onClick={() => pickPhoto("memo")}>{reading && target === "memo" ? <i className={kit.busy} aria-hidden /> : <RiImageLine size={20} aria-hidden />}<b>{t("Use a photo")}</b></button>
          </div>
        </> : null}
        {reads ? <PhotoCrop photo={reads} label={t("Your photo. Type the memo you see in it.")} /> : null}
        <div className={styles.field} data-wait={(good && !memoDone) || undefined}>
          <input id={`${ids}memo`} className={kit.input} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode={draft.exchange === "binance" && !practice ? "numeric" : undefined} placeholder={t("e.g. 48217730")}
            value={draft.memo} disabled={busy || (memoOptional && draft.noMemo)} aria-invalid={!!memoIssue || undefined} aria-describedby={`${ids}memo-note`} onChange={event => edit({ memo: event.target.value.slice(0, 100) })} onBlur={() => setMemoSettled(memo !== "")} />
          <button type="button" className={styles.paste} aria-label={t("Paste the memo")} disabled={busy || (memoOptional && draft.noMemo)} onClick={() => void paste("memo")}>{t("Paste")}</button>
        </div>
        <div id={`${ids}memo-note`}>
          {memoIssue ? <Problem tone="warning">{problemText(t, memoIssue, ex, address)}</Problem>
            : memo && memo === memoQr ? <p className={styles.good}><RiCheckLine size={16} aria-hidden />{t("Filled in from the memo QR. Check that {ex} shows the same.", { ex })}</p>
            : fromQr && good && !memoDone ? <Problem tone="warning" quiet>{t("The address QR has no memo in it. Scan the memo's own QR or type it, so {ex} knows the money is yours.", { ex })}</Problem>
              : <p className={styles.small}>{t("It tells {ex} the money is yours.", { ex })} <b>{t("Not a note about what you'll buy.")}</b></p>}
        </div>
        {reads ? <p className={styles.small}>{t("The photo stays on your phone. Salapi doesn't save it.")}</p> : null}
        {memoOptional && !memo ? <label className={styles.check}><input type="checkbox" checked={draft.noMemo} onChange={event => edit({ noMemo: event.target.checked })} />{t("My exchange gave me no memo")}</label> : null}
      </div>}
      {muxed && memoIssue ? <Problem tone="warning">{problemText(t, memoIssue, ex, address)}</Problem> : null}
    </>;
    foot = <>
      <WalletButton busy={busy} disabled={!good || !memoDone || !!shown || reading} onClick={() => void continueFromAddress()}>
        {!address ? t("Add the address to continue") : good && !memoDone ? t("Add the memo to continue") : t("Continue")}</WalletButton>
      <p className={styles.footNote}>{t("Nothing is sent yet. You check everything next.")}</p>
    </>;
  } else if (step === "exchange-info") {
    body = <div className={styles.stack}><p className={kit.paraSm}>{t("An exchange works if its USDC deposit page lets you choose the Stellar network.")}</p>
      <p className={cx(kit.paraSm, kit.sub)}>{t("You use your own account there. Salapi is not a partner of Binance or any other exchange.")}</p></div>;
    foot = backToAddress;
  } else if (step === "memo-guide") {
    const given = practice ? view.practiceDestination : null;
    body = given ? <div className={styles.stack}><MemoPicture address={given.address} memo={given.memo} /><p className={kit.paraSm}>{t("The practice exchange gave you this address and memo, as a real exchange does.")}</p></div>
      : <div className={styles.stack}><MemoPicture /><p className={kit.paraSm}>{t("In {ex}: Deposit, then USDC, then the Stellar network. The memo is the number right under the address.", { ex })}</p>
      {practice ? null : <p className={styles.small}>{t("If a reminder covers it, slide to confirm first. The small QR icon beside the memo opens a QR you can scan here.")}</p>}</div>;
    foot = given ? <><WalletButton onClick={() => { setProblem(null); setDraft(now => ({ ...now, ...given, noMemo: false })); setFromQr(false); setStep("address"); }}>{t("Use this address and memo")}</WalletButton>
      <WalletButton kind="secondary" onClick={() => setStep("address")}>{t("Got it")}</WalletButton></> : backToAddress;
  } else if (step === "camera") {
    body = <Camera steps={target === "memo" ? t("In {ex}, tap the small QR icon beside Memo.", { ex }) : t("In {ex}: Deposit, then USDC, then the Stellar network.", { ex })} waiting={t("Starting the camera…")} onText={scanned}
      onProblem={found => { setCamera(found); setStep("camera-off"); }}>
      <p className={kit.paraSm}><b className={styles.strong}>{t("Is {ex} on this phone?", { ex })}</b> {t("Take a screenshot of the QR and use that.")}</p>
      <p className={styles.safe}><RiShieldCheckLine size={16} aria-hidden />{t("Salapi doesn't record or save the camera.")}</p>
    </Camera>;
    foot = photoButton(t("Use a photo"), "secondary");
  } else if (step === "camera-off") {
    body = <div className={styles.stack}><span className={styles.cameraOff} aria-hidden><RiCameraOffLine size={28} /></span><p className={kit.paraSm}>{camera === "missing" ? t("Salapi can't find a camera on this device. Use a photo of the QR, or fill it in yourself.")
      : camera === "reader" ? t("Check your connection and try again, or fill it in yourself.")
      : web ? t("Allow the camera for Salapi in your browser's settings, or use a photo of the QR. A photo needs no camera.")
        : t("Allow the camera for Salapi in your phone settings, or use a photo of the QR. A photo needs no camera.")}</p></div>;
    foot = camera === "reader" ? byHand("primary") : <>{photoButton(t("Use a photo"))}
      {camera === "missing" ? byHand()
        : <WalletButton kind="secondary" onClick={() => openCamera(target)}>{t("Try the camera again")}</WalletButton>}</>;
  } else if (step === "no-qr") {
    body = <div className={styles.stack}><p className={styles.small}>{t("We couldn't read a QR from it, so nothing was filled in.")}</p>
      <NumberedList items={target === "memo" ? [[t("Tap the QR icon beside Memo in {ex}", { ex }), t("It opens the memo's own QR.")], [t("Take a screenshot"), t("Keep the whole QR in the picture.")], [t("Choose that screenshot here"), t("We fill in the memo. You check it.")]]
        : [[t("Open the deposit page in {ex}", { ex }), t("Deposit, then USDC, then the Stellar network.")], [t("Take a screenshot"), t("Keep the whole QR and the memo in the picture.")], [t("Choose that screenshot here"), t("We fill in the address. You type the memo.")]]} /></div>;
    foot = <>{photoButton(t("Choose another photo"))}{byHand()}</>;
  } else if (step === "amount" && range && plan) {
    const limits = arrivalLimits(range, view.organizerFeeBps);
    const min = formatUsdcAvailable(MIN_WITHDRAW);
    const sent = view.withdrawals.find(row => row.first && row.state === "arrived" && row.address === address);
    const parts = plan.gross === null ? null : withdrawSplit(plan.gross, view.organizerFeeBps);
    // Salapi's 2% is the contract's two parts of 1%, added before a cent is made of them.
    const [salapi, fee] = parts ? formatUsdcFees(parts.toCause, [parts.vault + parts.salapi, parts.organizer]) : [];
    const percent = view.organizerFeeBps / 100;
    const ready = plan.gross !== null && note.trim() !== "";
    const toReview = () => void run(() => prepare(String(plan.gross), note.trim(), "amount"));
    body = <>
      <section className={styles.exchange} aria-label={t("Send to")}>
        <div className={styles.exchangeRow}>
          <ExchangeMark exchange={draft.exchange} practice={practice} />
          <span className={styles.text}><b>{practice ? t("Practice exchange") : draft.exchange === "binance" ? "Binance" : t("Another exchange")}</b>
            <small>{ends(address)} · {memo ? t("memo {memo}", { memo }) : t("no memo")}</small></span>
          <button type="button" className={styles.link} disabled={busy} onClick={() => { setDraft({ exchange: draft.exchange, address: "", memo: "", noMemo: false }); setTouched(false); setFromQr(false); setProblem(null); setStep("address"); }}>{t("Change")}</button>
        </div>
        {sent ? <p className={styles.good}><RiCheckLine size={16} aria-hidden />{t("First {amount} arrived", { amount: formatUsdcList(sent.arriveUnits) })}</p> : null}
      </section>
      <div className={styles.group}>
        <label className={kit.fieldLabel} style={{ margin: 0 }} htmlFor={limits.onlyAll ? undefined : `${ids}amount`}>{t("How much do you need now?")}</label>
        {limits.onlyAll ? <>
          <p className={styles.bigAmount}>{t("{amount} left", { amount: formatUsdcAvailable(limits.max) })}</p>
          <p className={styles.small}>{t("Less than {min} left, so you can withdraw all of it.", { min })}{practice ? "" : ` ${t("It joins your balance there, and you can sell it P2P with other money.")}`}</p>
        </> : <>
          <div className={styles.amount} data-invalid={plan.problem === "too_much" || plan.problem === "too_small" || undefined}><span aria-hidden>$</span>
            <input id={`${ids}amount`} inputMode="decimal" autoComplete="off" placeholder="0.00" value={amount} aria-describedby={`${ids}amount-note`} disabled={busy}
              onChange={amountChange(amount, text => { if (/^\d{0,9}(?:\.\d{0,2})?$/.test(text)) { setAmount(text); setProblem(null); } })}
              {...amountGo(ready && !busy ? toReview : null)} /></div>
          <div className={styles.presets}>
            {limits.half !== null ? <button type="button" className={kit.preset} aria-pressed={plan.gross !== null && amount === plain(limits.half)} disabled={busy} onClick={() => setAmount(plain(limits.half!))}>{t("Half · {amount}", { amount: formatUsdcAvailable(limits.half) })}</button> : null}
            <button type="button" className={kit.preset} aria-pressed={plan.gross === BigInt(range.maxUnits)} disabled={busy} onClick={() => setAmount(plain(limits.maxCents))}>{t("All · {amount}", { amount: formatUsdcAvailable(limits.maxCents) })}</button>
          </div>
          <div id={`${ids}amount-note`} aria-live="polite">{plan.problem === "too_much" ? <Problem tone="warning">{t("You can withdraw up to {max}.", { max: formatUsdcAvailable(limits.maxCents) })}</Problem>
            : <p className={cx(styles.small, plan.problem === "too_small" && styles.warn)}>{practice ? t("Withdraw at least {min} each time.", { min }) : t("Withdraw at least {min} so you can sell it P2P.", { min })}</p>}</div>
        </>}
      </div>
      <div className={styles.group}>
        <div className={styles.labelRow}><label htmlFor={`${ids}note`}>{t("What will you buy?")}</label><span className={styles.small}>{t("Donors see this")}</span></div>
        <input id={`${ids}note`} className={kit.input} maxLength={NOTE_MAX} placeholder={t("e.g. 20 lamp heads, first batch")} value={note} disabled={busy} onChange={event => { setNote(event.target.value); setProblem(null); }} />
        <span className={styles.count} aria-hidden>{note.length}/{NOTE_MAX}</span>
      </div>
      {parts && plan.gross !== null ? <div className={styles.breakdown}>
        <button type="button" aria-expanded={split} onClick={() => setSplit(!split)}><span>{t("{ex} receives", { ex })} <b>{formatUsdcList(plan.arrive)}</b></span><span className={styles.linkText}>{split ? t("Hide breakdown") : t("See breakdown")}</span></button>
        {split ? <dl>
          <div><dt>{t("Taken from donations")}</dt><dd>{formatUsdcList(plan.gross)}</dd></div>
          <div><dt>{t("Salapi (2%)")}</dt><dd>{salapi}</dd></div>
          {percent > 0 ? <div><dt>{t("Your {percent}% fee, held until you add photos", { percent })}</dt><dd>{fee}</dd></div> : null}
        </dl> : null}
      </div> : null}
      {problem ? <Problem tone="warning">{problemText(t, problem, ex, address)}</Problem> : null}
    </>;
    foot = <WalletButton busy={busy} disabled={!ready} onClick={toReview}>
      {plan.gross === null ? plan.problem === "empty" ? t("Enter an amount to continue") : t("Continue") : !note.trim() ? t("Say what you will buy to continue") : t("Continue")}</WalletButton>;
  } else if (step === "review" && review) {
    // What was prepared, never what the fields hold now.
    const { address, memo } = review;
    const arrive = formatUsdcList(review.arriveUnits);
    const [salapi, fee] = formatUsdcFees(review.arriveUnits, [BigInt(review.vaultUnits) + BigInt(review.salapiUnits), review.organizerUnits]);
    const detail = (label: string, hint: string) => <span className={styles.rowLabel}>{label}<small>{hint}</small></span>;
    body = <>
      {held ? <section className={styles.notice} data-tone="warning"><RiErrorWarningLine size={20} aria-hidden /><div>
        <b>{t("All {amount} goes to this address at once", { amount: arrive })}</b>
        <p>{t("There is no small first payment this time. If the address or memo is wrong, Salapi can't bring the money back.")}</p>
        {practice ? <p>{t("Testnet USDC, no real value. It moves on Stellar as it will on Mainnet.")}</p> : null}
      </div></section> : review.first ? <section className={styles.notice}><RiInformationLine size={20} aria-hidden /><div>
        <b>{t("First, a small {amount} withdrawal", { amount: arrive })}</b>
        <p>{practice ? `${t("Testnet USDC, no real value. It moves on Stellar as it will on Mainnet.")} ${t("Once it arrives, you can withdraw the rest.")}`
          : t("This is real money from this cause's donations, not test money. It goes to {ex}. Once you see it there, you can withdraw the rest.", { ex })}</p>
        {earlier ? <p>{t("The first {amount} already went to {address} and Salapi can't bring it back. A new address starts with another {next} from this cause.", { amount: formatUsdcList(earlier.arriveUnits), address: ends(earlier.address), next: arrive })}</p> : null}
      </div></section> : null}
      <Rows label={t("Check before you send")}>
        <ListRow label={t("To")} value={<span className={styles.toRow}><ExchangeMark exchange={draft.exchange} practice={practice} size={24} />{practice ? t("Practice exchange") : draft.exchange === "binance" ? "Binance" : t("Another exchange")}</span>} />
        <div className={kit.row}>{detail(t("Address"), t("Check the first and last 4"))}<b className={styles.code}><span className="sr-only">{address}</span><span aria-hidden>{ends(address)}</span></b></div>
        <div className={kit.row}>{detail(t("Memo"), t("Must match {ex}", { ex }))}<b className={cx(styles.code, memo.length < 13 && styles.memo)}>{memo || t("No memo")}</b></div>
        {held || review.first ? null : <ListRow label={t("You will buy")} value={review.note} />}
        <div className={kit.row}><span className={cx(styles.rowLabel, styles.total)}>{t("{ex} receives", { ex })}</span><b className={cx(styles.code, styles.total)}>{arrive}</b></div>
        {held ? null : <div className={kit.row}>{detail(t("Taken from donations"), BigInt(review.organizerUnits) > 0n ? t("Salapi (2%) {salapi}, your fee {fee} (held)", { salapi, fee }) : t("Salapi (2%) {salapi}", { salapi }))}<b className={styles.code}>{formatUsdcList(review.grossUnits)}</b></div>}
      </Rows>
      <p className={styles.small}>{t("A withdrawal can't be reversed. Compare the address and memo with {ex}.", { ex })} {t("The address and memo are visible on Stellar.")}</p>
      {problem ? <Problem tone="warning">{problemText(t, problem, ex, address)}</Problem> : null}
    </>;
    foot = <>
      <WalletButton busy={busy} onClick={() => void send()}>{busy ? t("Sending…") : review.first && !held ? t("Send {amount} to {ex} first", { amount: arrive, ex }) : t("Send {amount} to {ex}", { amount: arrive, ex })}</WalletButton>
      <WalletButton kind="secondary" disabled={busy} onClick={() => { setProblem(null); setStep(beforeReview); }}>{beforeReview === "address" ? t("Change address or memo") : t("Change the amount")}</WalletButton>
    </>;
  } else {
    // The rule changed under an open sheet (the last withdrawal emptied the cause): say so instead of an empty sheet.
    body = <p className={kit.paraSm}>{t("There is nothing to withdraw right now.")}</p>;
    foot = <WalletButton onClick={onClose}>{t("Got it")}</WalletButton>;
  }

  return <WalletSheet open={open} title={titles[step]} labelledBy={`${ids}title`} step={step} closeLabel={t("Close")} closeDisabled={busy} onClose={onClose} footer={foot}>
    <div className={styles.sheet} data-step={step} data-web={web || undefined}>{body}
      <input ref={picker} type="file" accept="image/*" hidden onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; void choosePhoto(file); }} />
    </div>
  </WalletSheet>;
}

/** "48.3" typed for a preset: the exact cents, without the sign. */
const plain = (value: bigint) => formatUsdcAvailable(value).replace(/[$,]/g, "");

function Problem({ children, tone, quiet }: { children: ReactNode; tone: "warning" | "danger"; quiet?: boolean }) {
  return <p className={styles.problem} data-tone={tone} role={quiet ? undefined : "alert"}><RiErrorWarningLine size={16} aria-hidden /><span>{children}</span></p>;
}

function NumberedList({ items }: { items: [string, string][] }) {
  return <ol className={styles.numbered}>{items.map(([title, line]) => <li key={title}><div><b>{title}</b><small>{line}</small></div></li>)}</ol>;
}

/** The part of the chosen photo right under its QR, where exchanges print the memo. It scrolls, in case it is elsewhere. */
function PhotoCrop({ photo, label }: { photo: { url: string; bottom: number }; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  return <figure className={styles.crop}>
    <figcaption>{label}</figcaption>
    <div ref={box} tabIndex={0} role="group" aria-label={label}>
      {/* A photo on this device (blob:), never a remote file. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={photo.url} alt="" onLoad={event => { if (box.current) box.current.scrollTop = event.currentTarget.offsetHeight * photo.bottom; }} />
    </div>
  </figure>;
}

function Camera({ steps, waiting, onText, onProblem, children }: { steps: string; waiting: string; onText: (text: string) => void; onProblem: (problem: CameraProblem) => void; children: ReactNode }) {
  const video = useRef<HTMLVideoElement>(null);
  const [on, setOn] = useState(false);
  const handlers = useRef({ onText, onProblem });
  useEffect(() => { handlers.current = { onText, onProblem }; });
  useEffect(() => {
    const stop = new AbortController();
    const node = video.current;
    if (node) void scanWithCamera(node, text => handlers.current.onText(text), stop.signal).then(problem => {
      if (stop.signal.aborted) return;
      if (problem) handlers.current.onProblem(problem); else setOn(true);
    });
    return () => stop.abort();
  }, []);
  return <div className={styles.stack}>
    <p className={kit.paraSm}>{steps}</p>
    <div className={styles.camera}><video ref={video} muted playsInline aria-hidden /><i aria-hidden />{on ? null : <p role="status">{waiting}</p>}</div>
    {children}
  </div>;
}

/** The deposit page of an exchange app, drawn: where the memo sits, with an example number (U2). */
function MemoPicture({ address = "GD7Q…K4ZP", memo = "48217730" }: { address?: string; memo?: string }) {
  const { t } = useCauseV5();
  return <div className={styles.phone} aria-hidden>
    <div><span>{t("Your exchange app")}</span><b>{t("Deposit")} USDC</b></div>
    <div><span>{t("Network")}</span><b className={styles.pick}>Stellar</b></div>
    <div data-qr><RiQrCodeLine size={44} /></div>
    <div><span>{t("Deposit address")}</span><b>{ends(address)}</b></div>
    <div data-hit><span>{t("Memo")}</span><b>{memo}<RiQrCodeLine size={20} /></b></div>
    <p>{t("Tap this QR icon, or copy the number")}</p>
  </div>;
}

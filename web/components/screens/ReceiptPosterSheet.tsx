"use client";

// The prototype's PosterSheet (src/components/PosterSheet.tsx) for a receipt's poster: a gift's thank-you or a
// transfer. The picture first, then Download and Share, and the link to copy under them.

import { RiDownloadLine, RiFileCopyLine, RiShareLine } from "@remixicon/react";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/components/I18nProvider";
import { receiptCopy } from "@/lib/i18n/activity-receipts";
import { BottomSheet, accountKitStyles as kit } from "./AccountKit";
import styles from "./TransferActivityDetail.module.css";

/** An app opened from the home screen. There a download link can open the picture with no way back, so the
 *  picture goes to the phone's own sheet instead, where "Save Image" keeps it in Photos. */
function homeScreenApp() {
  return (typeof matchMedia === "function" && matchMedia("(display-mode: standalone)").matches)
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export default function ReceiptPosterSheet({ open, onClose, poster, fileName, link, message, onToast }: {
  open: boolean; onClose: () => void; poster: () => Promise<Blob | null>; fileName: string;
  /** What Copy link copies and Share sends. Null while it is still being found: Share and Copy link wait for it. */
  link: string | null;
  /** Words that go with the picture ("You sent $10.00 to @imam on Salapi"). With them, a browser that cannot
   *  share a file still shares the words and the link; without them it saves the picture, as before. */
  message?: string;
  onToast: (message: string) => void;
}) {
  const { locale } = useT();
  const t = receiptCopy(locale);
  const blob = useRef<Blob | null>(null);
  const [image, setImage] = useState<{ url: string; failed: boolean } | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    let made: string | null = null;
    void poster().then(result => {
      if (!live) return;
      if (!result) { setImage({ url: "", failed: true }); return; }
      blob.current = result;
      made = URL.createObjectURL(result);
      setImage({ url: made, failed: false });
    }).catch(() => { if (live) setImage({ url: "", failed: true }); });
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
      setImage(null);
    };
    // The poster is drawn once per opening; its words do not change while the sheet is up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function save(note = t("posterSaved")) {
    if (!blob.current) return;
    const url = URL.createObjectURL(blob.current);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onToast(note);
  }
  function file() {
    return blob.current ? new File([blob.current], fileName, { type: "image/png" }) : null;
  }
  async function download() {
    const picture = file();
    if (!picture) return;
    if (homeScreenApp() && typeof navigator.share === "function" && navigator.canShare?.({ files: [picture] })) {
      try { await navigator.share({ files: [picture] }); return; }
      catch (error) { if (error instanceof DOMException && error.name === "AbortError") return; }
    }
    save();
  }
  async function share() {
    const picture = file();
    if (!picture || link === null) return;
    const words = message ? `${message}\n${link}` : link;
    if (typeof navigator.share === "function" && navigator.canShare?.({ files: [picture] })) {
      try { await navigator.share({ files: [picture], text: words }); return; }
      catch (error) { if (error instanceof DOMException && error.name === "AbortError") return; }
    }
    if (!message) {
      // No file sharing in this browser: the picture is saved instead, and the toast says so.
      save(t("posterSavedShare"));
      return;
    }
    // No file sharing: the words and the link go on their own, by the share sheet or else the clipboard.
    if (typeof navigator.share === "function") {
      try { await navigator.share({ text: message, url: link }); return; }
      catch (error) { if (error instanceof DOMException && error.name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(words); onToast(t("messageCopied")); }
    catch { onToast(t("shareFailed")); }
  }
  async function copy() {
    if (link === null) return;
    try { await navigator.clipboard.writeText(link); onToast(t("copied")); }
    catch { onToast(t("copyFailed")); }
  }

  const ready = Boolean(image && !image.failed);
  return <BottomSheet open={open} onClose={onClose} title={t("share")} closeLabel={t("close")}>
    <div className={styles.posterFrame}>
      {/* A canvas blob URL drawn in this browser; next/image cannot optimise it. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {ready ? <img src={image!.url} alt={t("posterAlt")} /> : <span role="status">{image?.failed ? t("posterUnavailable") : t("makingPoster")}</span>}
    </div>
    <div className={kit.sheetPair} style={{ marginTop: 12 }}>
      <button type="button" className={`${kit.btn} ${kit.btnSecondary}`} disabled={!ready} onClick={() => void download()}><RiDownloadLine size={18} aria-hidden="true" />{t("download")}</button>
      <button type="button" className={`${kit.btn} ${kit.btnPrimary}`} disabled={!ready || link === null} onClick={() => void share()}><RiShareLine size={18} aria-hidden="true" />{t("share")}</button>
    </div>
    <div style={{ marginTop: 8 }}>
      <button type="button" className={`${kit.btn} ${kit.btnSecondary} ${kit.btnFull}`} disabled={link === null} onClick={() => void copy()}><RiFileCopyLine size={18} aria-hidden="true" />{t("copyLink")}</button>
    </div>
  </BottomSheet>;
}

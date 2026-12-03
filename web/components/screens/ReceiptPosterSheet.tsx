"use client";

// The prototype's PosterSheet (src/components/PosterSheet.tsx) for a gift's thank-you poster:
// the picture first, then Download and Share, and the link to copy under them.

import { RiDownloadLine, RiFileCopyLine, RiShareLine } from "@remixicon/react";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/components/I18nProvider";
import { receiptCopy } from "@/lib/i18n/activity-receipts";
import { BottomSheet, accountKitStyles as kit } from "./AccountKit";
import styles from "./TransferActivityDetail.module.css";

export default function ReceiptPosterSheet({ open, onClose, poster, fileName, link, onToast }: {
  open: boolean; onClose: () => void; poster: () => Promise<Blob | null>; fileName: string; link: string; onToast: (message: string) => void;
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

  function download(message = t("posterSaved")) {
    if (!blob.current) return;
    const url = URL.createObjectURL(blob.current);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onToast(message);
  }
  async function share() {
    if (!blob.current) return;
    const file = new File([blob.current], fileName, { type: "image/png" });
    if (typeof navigator.share === "function" && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], text: link }); return; }
      catch (error) { if (error instanceof DOMException && error.name === "AbortError") return; }
    }
    // No file sharing in this browser: the picture is saved instead, and the toast says so.
    download(t("posterSavedShare"));
  }
  async function copy() {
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
      <button type="button" className={`${kit.btn} ${kit.btnSecondary}`} disabled={!ready} onClick={() => download()}><RiDownloadLine size={18} aria-hidden="true" />{t("download")}</button>
      <button type="button" className={`${kit.btn} ${kit.btnPrimary}`} disabled={!ready} onClick={() => void share()}><RiShareLine size={18} aria-hidden="true" />{t("share")}</button>
    </div>
    <div style={{ marginTop: 8 }}>
      <button type="button" className={`${kit.btn} ${kit.btnSecondary} ${kit.btnFull}`} onClick={() => void copy()}><RiFileCopyLine size={18} aria-hidden="true" />{t("copyLink")}</button>
    </div>
  </BottomSheet>;
}

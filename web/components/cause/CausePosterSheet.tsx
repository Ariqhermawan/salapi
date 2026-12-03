"use client";

import { RiDownloadLine, RiFileCopyLine, RiShareLine } from "@remixicon/react";
import { useEffect, useRef, useState } from "react";
import { downloadCausePoster, shareCausePoster } from "@/lib/cause-poster";
import { CauseSheet } from "./CauseParts";
import { useCauseCopy } from "./useCauseCopy";
import styles from "./CauseSource.module.css";

/**
 * The share sheet of a cause or a finished donation (prototype `PosterSheet`): the poster to look at first, then
 * Download and Share, and the link to copy under them. `draw` makes the picture once per opening.
 */
export default function CausePosterSheet({ open, onClose, draw, fileName, text, onToast }: {
  open: boolean; onClose: () => void; draw: () => Promise<Blob | null>; fileName: string; text: string;
  onToast: (message: string) => void;
}) {
  const t = useCauseCopy();
  const blob = useRef<Blob | null>(null);
  const [poster, setPoster] = useState<{ url: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const drawRef = useRef(draw);
  useEffect(() => { drawRef.current = draw; }, [draw]);
  useEffect(() => {
    if (!open) return;
    let live = true;
    let made: string | null = null;
    void drawRef.current().then(result => {
      if (!live) return;
      if (!result) { setFailed(true); return; }
      blob.current = result;
      made = URL.createObjectURL(result);
      setPoster({ url: made });
    }).catch(() => { if (live) setFailed(true); });
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
      blob.current = null;
      setPoster(null);
      setFailed(false);
    };
  }, [open]);

  const download = () => {
    if (!blob.current) return;
    downloadCausePoster(blob.current, fileName);
    onToast(t("Poster saved"));
  };
  const share = async () => {
    if (!blob.current) return;
    if (await shareCausePoster(blob.current, fileName, text)) return;
    downloadCausePoster(blob.current, fileName);
    onToast(t("Poster saved. Share it from your photos."));
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); onToast(t("Copied")); }
    catch { onToast(t("Couldn't copy")); }
  };

  return <CauseSheet open={open} onClose={onClose} title={t("Share")} closeLabel={t("Close")}>
    <div className={styles.posterFrame}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a blob URL drawn in this browser */}
      {poster ? <img src={poster.url} alt={t("The poster to share")} />
        : <span className={`${styles.paraSm} ${styles.sub}`}>{failed ? t("The poster could not be made. Copy the link instead.") : t("Making the poster…")}</span>}
    </div>
    <div className={styles.posterActions}>
      <button type="button" className={`${styles.btn} ${styles.btnSecondary}`} disabled={!poster} onClick={download}>
        <RiDownloadLine size={18} aria-hidden="true" /> {t("Download")}</button>
      <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} disabled={!poster} onClick={() => void share()}>
        <RiShareLine size={18} aria-hidden="true" /> {t("Share")}</button>
    </div>
    <div className={styles.posterCopy}>
      <button type="button" className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFull}`} onClick={() => void copy()}>
        <RiFileCopyLine size={18} aria-hidden="true" /> {t("Copy link")}</button>
    </div>
  </CauseSheet>;
}

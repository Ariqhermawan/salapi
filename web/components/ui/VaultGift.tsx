"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "@phosphor-icons/react";
import { Btn } from "@/components/ui/kit";
import { useT } from "@/components/I18nProvider";
import { disasterVaultCopy } from "@/lib/i18n/disaster-vault";
import { drawVaultGiftPoster, VAULT_POSTER_HEADING, VAULT_POSTER_POINTS } from "@/lib/vault-gift-poster";
import styles from "./VaultGift.module.css";

const filename = "salapi-disaster-vault.png";

function useVaultImage(amount: string, layout: "compact" | "story", preview: boolean) {
  const [image, setImage] = useState<{ blob: Blob; url: string } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let objectUrl: string | undefined;
    void drawVaultGiftPoster(amount, layout, preview).then(blob => {
      if (!active) return;
      if (!blob) { setFailed(true); return; }
      objectUrl = URL.createObjectURL(blob);
      setImage({ blob, url: objectUrl });
    }).catch(() => { if (active) setFailed(true); });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [amount, layout, preview]);
  return { image, failed };
}

export function VaultGiftCard({ amount, preview = false }: { amount: string; preview?: boolean }) {
  const { image } = useVaultImage(amount, "compact", preview);
  const copy = disasterVaultCopy(useT().locale);
  const text = `${copy("I gave {amount} to the Disaster Vault.").replace("{amount}", amount)} ${copy("Community disaster relief.")} ${preview ? copy("Example contribution.") : "Stellar Testnet."}`;
  return <div className={styles.card}>
    {image ? (
      // An in-browser canvas object URL cannot be optimized by Next.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={image.url} alt={text} />
    ) : <p>{text}</p>}
  </div>;
}

export function VaultGiftShareSheet({ amount, url, preview = false, onClose }: {
  amount: string; url: string; preview?: boolean; onClose: () => void;
}) {
  const id = useId();
  const copy = disasterVaultCopy(useT().locale);
  const dialog = useRef<HTMLDialogElement>(null);
  const { image, failed } = useVaultImage(amount, "story", preview);
  const [status, setStatus] = useState("");
  const host = typeof document === "undefined" ? null : document.getElementById("phone-layer");

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    const opener = document.activeElement;
    const frame = node.closest(".sl-app-frame");
    const align = () => {
      const bounds = frame?.getBoundingClientRect();
      if (!bounds) return;
      node.style.setProperty("--gift-center", `${bounds.left + bounds.width / 2}px`);
      node.style.setProperty("--gift-width", `${bounds.width}px`);
      node.style.setProperty("--gift-bottom", `${Math.max(0, window.innerHeight - bounds.bottom)}px`);
      node.style.setProperty("--gift-frame-height", `${bounds.height}px`);
    };
    align();
    window.addEventListener("resize", align);
    node.showModal();
    return () => {
      window.removeEventListener("resize", align);
      node.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  function download() {
    if (!image) return;
    const link = document.createElement("a");
    link.href = image.url;
    link.download = filename;
    link.click();
    setStatus(copy("Image downloaded"));
  }

  async function share() {
    if (!image) return;
    const file = new File([image.blob], filename, { type: "image/png" });
    if (navigator.share && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: "Disaster Vault contribution", url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    download();
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setStatus(copy("Link copied"));
    } catch { setStatus(copy("Could not copy the link")); }
  }

  const sheet = <dialog ref={dialog} className={styles.dialog} aria-labelledby={id}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className={styles.sheet}>
      <header><h2 id={id}>{copy("Share your contribution")}</h2>
        <button type="button" autoFocus aria-label={copy("Close")} onClick={onClose}><X size={20} aria-hidden="true" /></button>
      </header>
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className={styles.poster} src={image.url} alt={[copy("I gave {amount} to the Disaster Vault.").replace("{amount}", amount),
          `${copy(VAULT_POSTER_HEADING)}:`, ...VAULT_POSTER_POINTS.map(([, text]) => copy(text))].join(" ")} />
      ) : <p className={styles.generating} role="status">{failed ? copy("The image is unavailable.") : copy("Making your image…")}</p>}
      <div className={styles.actions}>
        <Btn kind="secondary" disabled={!image} onClick={download}>{copy("Download")}</Btn>
        <Btn disabled={!image} onClick={() => void share()}>{copy("Share")}</Btn>
      </div>
      <button type="button" className={styles.copy} onClick={() => void copyLink()}>{copy("Copy link")}</button>
      {status && <p className={styles.status} role="status">{status}</p>}
    </section>
  </dialog>;
  return host ? createPortal(sheet, host) : sheet;
}

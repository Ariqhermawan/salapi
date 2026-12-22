"use client";

// Step 2 of a Cause v5: photos of what the money bought, and on Mainnet the P2P receipt. Photos are made smaller on the
// device and lose their location (shrinkPhoto) before they leave it.
import { useEffect, useRef, useState } from "react";
import { RiAddLine, RiCloseLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import { WalletButton, WalletSheet, walletStyles as kit } from "@/components/wallet/WalletKit";
import { CAMPAIGN_MEDIA_MAX_DIMENSION, CAMPAIGN_MEDIA_MAX_FILE_BYTES } from "@/lib/campaign-media";
import { problemText, readBack, type ScreenProblem } from "@/lib/cause-v5-form";
import type { CauseV5OrganizerActions, CauseV5OrganizerView } from "@/lib/cause-v5-view";
import { causeOrganizerText } from "@/lib/i18n/cause-organizer";
import { exchangeName } from "@/lib/i18n/cause-v5";
import { photoProblemText, shrinkPhoto } from "@/lib/ui/campaign-photo-preparation";
import { cx, useCauseV5 } from "./parts";
import styles from "./CauseV5.module.css";

const MAX_PHOTOS = 5;
/** Five photos and the receipt travel in one Server Action, which takes 1 MB: at most 150 KB each, 900 KB together. */
const PROOF_PHOTO = { maxEdge: CAMPAIGN_MEDIA_MAX_DIMENSION, maxBytes: CAMPAIGN_MEDIA_MAX_FILE_BYTES };
type Picked = { id: number; file: File; url: string };

export default function ProofSheet({ open, view, actions, onClose, onDone }: {
  open: boolean; view: CauseV5OrganizerView; actions: CauseV5OrganizerActions; onClose: () => void; onDone: (view: CauseV5OrganizerView) => void;
}) {
  const { t } = useCauseV5();
  const { locale } = useT();
  const practice = view.network === "testnet";
  const [photos, setPhotos] = useState<Picked[]>([]);
  const [receipt, setReceipt] = useState<Picked | null>(null);
  const [busy, setBusy] = useState<"photos" | "receipt" | "send" | null>(null);
  const [photoProblem, setPhotoProblem] = useState<string | null>(null);
  const [problem, setProblem] = useState<ScreenProblem | null>(null);
  const next = useRef(0), urls = useRef(new Set<string>());
  useEffect(() => { const made = urls.current; return () => made.forEach(url => URL.revokeObjectURL(url)); }, []);

  async function pick(kind: "photos" | "receipt", files: File[]) {
    if (!files.length) return;
    setBusy(kind); setPhotoProblem(null); setProblem(null);
    try {
      for (const file of kind === "receipt" ? files.slice(0, 1) : files.slice(0, MAX_PHOTOS - photos.length)) {
        const small = await shrinkPhoto(file, PROOF_PHOTO);
        const url = URL.createObjectURL(small);
        urls.current.add(url);
        const item = { id: ++next.current, file: small, url };
        if (kind === "receipt") setReceipt(item); else setPhotos(now => [...now, item]);
      }
    } catch (failure) { setPhotoProblem(causeOrganizerText(locale, photoProblemText(failure))); } finally { setBusy(null); }
  }

  async function send() {
    setBusy("send"); setProblem(null);
    try {
      const form = new FormData();
      form.set("routeId", view.routeId);
      if (receipt) form.set("receipt", receipt.file);
      for (const photo of photos) form.append("photos", photo.file);
      const prepared = await actions.prepareProof(form);
      const result = !prepared.ok ? prepared
        : await actions.confirmProof(prepared.intentId).catch(() => readBack(actions, view.routeId, now => now.proofCount > view.proofCount));
      // An answer that is still "checking" may come with a page that already has the proof: then it is saved.
      const saved = result.ok || (result.view?.proofCount ?? 0) > view.proofCount ? result.view : undefined;
      if (saved) { setPhotos([]); setReceipt(null); onDone(saved); } else if (!result.ok) setProblem(result.code === "checking" ? "unknown" : result.code);
    } catch { setProblem("unavailable"); } finally { setBusy(null); }
  }

  const ready = photos.length > 0 && (practice || !!receipt);
  const tile = (item: Picked, label: string, remove: () => void) => <li key={item.id} className={styles.photo}>
    {/* A picture on this device (blob:), never a remote file. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={item.url} alt="" />
    <button type="button" aria-label={label} disabled={busy !== null} onClick={remove}><RiCloseLine size={16} aria-hidden /></button>
  </li>;
  const add = (kind: "photos" | "receipt") => <li><label className={styles.addPhoto} data-busy={busy === kind || undefined}>
    {busy === kind ? <i className={kit.busy} aria-hidden /> : <RiAddLine size={24} aria-hidden />}<span>{t("Add a photo")}</span>
    <input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" multiple={kind === "photos"} disabled={busy !== null}
      onChange={event => { const files = [...(event.target.files ?? [])]; event.target.value = ""; void pick(kind, files); }} />
  </label></li>;

  return <WalletSheet open={open} title={practice ? t("Add photos of what you bought") : t("Add your P2P receipt and photos of what you bought")} labelledBy="v5-proof" closeLabel={t("Close")} closeDisabled={busy === "send"} onClose={onClose}
    footer={<WalletButton busy={busy === "send"} disabled={!ready || busy !== null} onClick={() => void send()}>{!practice && !receipt ? t("Add the P2P receipt to continue") : !photos.length ? t("Add a photo to continue") : t("Show donors")}</WalletButton>}>
    <div className={styles.sheet}>
      {practice ? null : <div className={styles.group}><b className={styles.groupTitle}>{t("P2P receipt")}</b>
        <p className={styles.small}>{t("Cover your bank number and the other person's name before you add it.")}</p>
        <ul className={styles.photos}>{receipt ? tile(receipt, t("Remove photo {number}", { number: 1 }), () => setReceipt(null)) : add("receipt")}</ul></div>}
      <div className={styles.group}>{practice ? null : <b className={styles.groupTitle}>{t("Photos of what you bought")}</b>}
        <p className={styles.small}>{t("1 to 5 photos, for example the shop receipt and the goods.")}</p>
        <ul className={styles.photos}>{photos.map((photo, index) => tile(photo, t("Remove photo {number}", { number: index + 1 }), () => setPhotos(now => now.filter(item => item.id !== photo.id))))}{photos.length < MAX_PHOTOS ? add("photos") : null}</ul></div>
      {photoProblem ? <p className={cx(styles.small, styles.warn)} role="alert">{photoProblem}</p> : null}
      {problem ? <p className={cx(styles.small, styles.warn)} role="alert">{problemText(t, problem, exchangeName(t, view.destination?.exchange ?? "binance", practice))}</p> : null}
      <p className={styles.small}>{t("Donors see these photos on your cause page. You can't change them later.")}</p>
    </div>
  </WalletSheet>;
}

"use client";

// The web version's Send (owner, 16 Dec 2026; design board C, round 5): beside the form, the share card the transfer
// will have, drawn from the same words and date as the transfer poster (lib/transfer-share.ts) and updated as the
// person types; once sent, the card of the confirmed transfer. Over the form, its three steps. Shown only on a computer
// with the web version (data-web-only); a phone never mounts it.
import { useSyncExternalStore } from "react";
import { useT } from "@/components/I18nProvider";
import AccountAvatar from "@/components/AccountAvatar";
import { webCopy, type WebPhrase } from "@/lib/i18n/web-version";
import { TRANSFER_POSTER_NETWORK, transferPosterDate, transferShareWords } from "@/lib/transfer-share";
import styles from "./WebSendPreview.module.css";

// Today, as the browser reads it (stable through the day); the server draws no date, so a computer in another time zone
// than the server never gets a mismatched day.
const noChange = () => () => {};
const browserDay = () => new Date().toDateString();
const serverDay = () => null;

const USD = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** "10" -> "$10.00"; anything that is not an amount yet reads $0.00. */
export function previewAmount(text: string): string {
  const value = Number(text);
  return USD.format(Number.isFinite(value) && value > 0 ? value : 0);
}

export default function WebSendPreview({ amount, name, photoUrl = null, done = false, sending = false, at }: {
  /** The amount as the card shows it ("$10.00"). */
  amount: string;
  /** The recipient's @username, or anything else, which the card then leaves out. */
  name: string | null;
  photoUrl?: string | null;
  /** The confirmed transfer's card, no longer the one that follows the form. */
  done?: boolean;
  /** The transfer is on its way (K9, 20 Dec 2026): the card waits for it, "ready when it arrives". */
  sending?: boolean;
  /** When the transfer was confirmed; the form's card shows today. */
  at?: number;
}) {
  const { locale } = useT();
  const today = useSyncExternalStore(noChange, browserDay, serverDay);
  const day = at ?? today;
  const words = transferShareWords(locale, { direction: "sent", amount, name });
  const eyebrow = done ? "Your share card" : sending ? "Your share card · ready when it arrives" : "Your share card · updates as you type";
  return <aside className={styles.panel} data-web-only="" aria-label={webCopy(locale, "Your share card")}>
    <div className={styles.stage}>
      <p className={styles.eyebrow}>{webCopy(locale, eyebrow)}</p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className={styles.brand} src="/salapi-mark-prototype.svg" alt="Salapi" width={28} height={28} />
      <article className={styles.card} data-theme="light">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className={styles.doodle} src="/prototype-ui/doodle-coins.png" alt="" width={180} height={180} />
        {words.name ? photoUrl ? <AccountAvatar name={words.name} photoUrl={photoUrl} size={56} alt="" />
          : <span className={styles.initials} aria-hidden>{words.initials}</span> : null}
        <h2 className={styles.headline}>{words.headline}</h2>
        {day !== null ? <p className={styles.date}>{transferPosterDate(day, locale)}</p> : null}
        <span className={styles.network}>{TRANSFER_POSTER_NETWORK}</span>
      </article>
    </div>
  </aside>;
}

/** The three steps over the web Send form: the one on screen is marked. While the transfer is on its way the third
 *  step reads Sending, then Done. `names`: the steps of another money screen. */
export function WebSendSteps({ step, sending = false, names }: { step: 1 | 2 | 3; sending?: boolean; names?: readonly WebPhrase[] }) {
  const { locale } = useT();
  const labels = names?.map(name => webCopy(locale, name)) ?? [webCopy(locale, "Details"), webCopy(locale, "Review"), webCopy(locale, sending ? "Sending" : "Done")];
  return <ol className={styles.steps} data-web-only="" aria-label={webCopy(locale, "Steps")}>
    {labels.map((label, index) => <li key={label} aria-current={index + 1 === step ? "step" : undefined}><span aria-hidden>{index + 1}</span>{label}</li>)}
  </ol>;
}

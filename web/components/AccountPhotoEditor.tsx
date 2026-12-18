"use client";

import { useRef } from "react";
import { useT } from "@/components/I18nProvider";
import { accountPhotoCopy } from "@/lib/i18n/account-photo";
import type { useAccountPhoto } from "./useAccountPhoto";
import AccountAvatar from "./AccountAvatar";
import styles from "./AccountPhotoEditor.module.css";

/** The profile photo controls, opened from the avatar on You's account card: choose a photo (the upload rules of
 *  lib/server/accountPhoto.ts), then undo a chosen photo: "Use Google photo" when the account has one, otherwise
 *  "Remove photo" (initials, as there is no other photo). A photo is always shown: nothing here hides a Google photo. */
export default function AccountPhotoEditor({ photo, name, disabled = false }: {
  photo: ReturnType<typeof useAccountPhoto>; name?: string; disabled?: boolean;
}) {
  const { locale } = useT();
  const c = accountPhotoCopy(locale);
  const input = useRef<HTMLInputElement>(null);
  if (!photo.profile) {
    return photo.status === "error" ? <div className={styles.error} role="alert">{c.unavailable}<button type="button" onClick={() => void photo.reload()}>{c.retry}</button></div> : null;
  }
  const busy = disabled || photo.pending;
  const message = photo.message ?? photo.code;
  const done = message === "saved" || message === "restored" || message === "removed";
  return <section className={styles.editor} aria-label={c.title} aria-busy={photo.pending}>
    <div className={styles.heading}>
      <AccountAvatar name={name || photo.profile.email || "?"} photoUrl={photo.profile.photoUrl} size={56} alt={c.alt} />
      <p>{c.description}</p>
    </div>
    <input ref={input} className={styles.file} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" aria-label={c.upload}
      disabled={busy} onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) void photo.upload(file);
      }} />
    <div className={styles.actions}>
      <button type="button" disabled={busy} onClick={() => input.current?.click()}>{photo.pending ? c.saving : c.upload}</button>
      {photo.profile.source === "custom" ? photo.profile.googlePhotoUrl
        ? <button type="button" disabled={busy} onClick={() => void photo.restore()}>{c.restore}</button>
        : <button type="button" className={styles.remove} disabled={busy} onClick={() => void photo.remove()}>{c.remove}</button> : null}
    </div>
    <p className={styles.hint}>{c.hint}</p>
    {message ? <p className={done ? styles.success : styles.error} role={done ? "status" : "alert"}>{c[message]}</p> : null}
  </section>;
}

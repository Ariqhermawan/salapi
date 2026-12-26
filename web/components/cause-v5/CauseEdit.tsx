"use client";

// Edit cause of one Cause v5, inside its settings sheet: title, target, story and cover, as on the older causes' Edit
// (CauseV2EditScreen), in the same words. What a row shows is always what the server read.
import { useRef, useState } from "react";
import { RiArrowRightSLine } from "@remixicon/react";
import look from "@/components/screens/CauseV2ManageScreen.module.css";
import { CAUSE_V2_STORY_MAX, CAUSE_V2_STORY_MIN, CAUSE_V2_TITLE_MAX } from "@/lib/cause-v2-edit";
import type { CauseV5EditInput, CauseV5OrganizerView } from "@/lib/cause-v5-view";
import type { CauseOrganizerCopy } from "@/lib/i18n/cause-organizer";
import type { causeV5SettingsCopy } from "@/lib/i18n/cause-v5-settings";
import { textBytes } from "@/lib/text-bytes";
import { amountChange } from "@/lib/ui/amount-input";
import { formatUsdcList, usdCentsToText, usdTextToUsdcUnits, usdcUnitsToCents, usdcUnitsToCentsExact } from "@/lib/usdc-money";

export type EditField = "title" | "goal" | "story";
/** One edit to send: what was typed, what to say once donors read it, and whether a page already shows it. */
export type TypedEdit = { input: CauseV5EditInput; done: string; holds: (view: CauseV5OrganizerView) => boolean };

const LONG = "This is a little too long. Shorten it by a few words. Letters with accents and emoji take more space.";
const isAmountDraft = (text: string) => /^\d{0,9}(?:\.\d{0,2})?$/.test(text);

function EditRow({ label, shown, disabled, onOpen }: { label: string; shown: string | null; disabled: boolean; onOpen: () => void }) {
  return <button type="button" className={look.editRow} disabled={disabled} onClick={onOpen}>
    <span>{label}</span>
    <span className={look.editValue}><strong>{shown}</strong><RiArrowRightSLine size={20} aria-hidden /></span>
  </button>;
}

/** The four rows. `off`: a change is on its way. */
export function EditRows({ view, c, off, onField, onCover }: {
  view: CauseV5OrganizerView; c: CauseOrganizerCopy; off: boolean; onField: (field: EditField) => void; onCover: (photo: File) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const { story, photoCount } = view.settings.edit;
  // Without the published text there is nothing to change it in, so only the goal, which is Stellar's alone, can still change.
  const unread = off || story === null;
  return <div>
    <EditRow label={c("Title")} shown={view.title} disabled={unread} onOpen={() => onField("title")} />
    <EditRow label={c("Target")} shown={formatUsdcList(view.goalUnits)} disabled={off} onOpen={() => onField("goal")} />
    <EditRow label={c("Story")} shown={story ?? "-"} disabled={unread} onOpen={() => onField("story")} />
    <EditRow label={c("Cover")} shown={c(photoCount === 1 ? "{count} photo" : "{count} photos", { count: photoCount })} disabled={unread} onOpen={() => file.current?.click()} />
    <input ref={file} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" aria-label={c("Cover")} hidden onChange={event => {
      const picked = event.target.files?.[0];
      event.target.value = "";
      if (picked) onCover(picked);
    }} />
  </div>;
}

/** One field, with what is wrong with it said under it before anything is sent. */
export function EditForm({ field, view, c, t, busy, off, error, onSave, onCancel }: {
  field: EditField; view: CauseV5OrganizerView; c: CauseOrganizerCopy; t: ReturnType<typeof causeV5SettingsCopy>;
  busy: boolean; off: boolean; error: string | null; onSave: (edit: TypedEdit) => void; onCancel: () => void;
}) {
  const saved = field === "title" ? view.title : field === "story" ? view.settings.edit.story ?? "" : usdCentsToText(usdcUnitsToCents(view.goalUnits, "floor"));
  const [text, setText] = useState(saved);
  const value = text.trim();

  let problem: string | null = null, hint: string, edit: TypedEdit | null = null;
  if (field === "goal") {
    // The smallest whole-cent goal that is not under what donors gave; the server checks the exact units again.
    const given = usdcUnitsToCents(view.donatedUnits, "floor") + (usdcUnitsToCentsExact(view.donatedUnits) === null ? 1n : 0n);
    const units = usdTextToUsdcUnits(value.replace(/\.$/, "")), cents = units === null ? null : usdcUnitsToCents(units, "floor");
    hint = t("Donors see the new goal right away.");
    if (value && (cents === null || cents < 100n)) problem = c("Enter a goal of at least $1.");
    else if (cents !== null && cents < given) problem = c("Donors already gave {amount}. Set the goal at or above that.", { amount: `$${usdCentsToText(given)}` });
    if (cents !== null && units !== null && units.toString() !== view.goalUnits) edit = { input: { goalUsd: usdCentsToText(cents) },
      done: c("Goal is now {goal}", { goal: formatUsdcList(units) }), holds: now => now.goalUnits === units.toString() };
  } else {
    const max = field === "title" ? CAUSE_V2_TITLE_MAX : CAUSE_V2_STORY_MAX;
    hint = c("{count} / {max} characters", { count: value.length, max: max.toLocaleString("en-US") });
    if (field === "title") problem = !value ? c("Add a title.") : value.length < 3 ? c("Use at least 3 characters.") : null;
    else if (value.length < CAUSE_V2_STORY_MIN) problem = c("Write at least {min} characters.", { min: CAUSE_V2_STORY_MIN });
    if (textBytes(value) > max) problem = c(LONG);
    if (value !== saved) edit = field === "title" ? { input: { title: value }, done: c("Title updated"), holds: now => now.title === value }
      : { input: { story: value }, done: c("Story updated"), holds: now => now.settings.edit.story === value };
  }

  const shared = { value: text, disabled: busy, "aria-invalid": problem ? true : undefined, "aria-describedby": "v5-edit-hint" } as const;
  return <div>
    {field === "story" ? <textarea {...shared} className={look.textarea} aria-label={c("Story")} maxLength={CAUSE_V2_STORY_MAX} onChange={event => setText(event.target.value)} />
      : field === "title" ? <input {...shared} className={look.input} aria-label={c("Title")} maxLength={CAUSE_V2_TITLE_MAX} onChange={event => setText(event.target.value)} />
        : <input {...shared} className={look.input} aria-label={c("Goal amount · USD")} inputMode="decimal" autoComplete="off"
          onChange={amountChange(text, next => { if (isAmountDraft(next)) setText(next); })} />}
    <p id="v5-edit-hint" className={look.fieldHint} data-tone={problem ? "error" : undefined}>{problem ?? hint}</p>
    {error ? <p className={look.error} role="alert">{error}</p> : null}
    <div className={look.sheetGrid}>
      <button type="button" className={look.secondaryButton} disabled={busy} onClick={onCancel}>{c("Cancel")}</button>
      <button type="button" className={look.primaryButton} disabled={off || !!problem || !edit} onClick={() => { if (edit) onSave(edit); }}>{busy ? c("Saving…") : c("Save")}</button>
    </div>
  </div>;
}

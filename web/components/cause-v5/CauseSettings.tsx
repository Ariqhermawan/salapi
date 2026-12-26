"use client";

// The settings of one Cause v5, behind the gear beside its title: accept donations, appear in search, edit what donors read,
// end the cause. They look and read as the older causes' (CauseV2ManageScreen). What a switch shows is always the contract's answer.
import { useEffect, useState } from "react";
import { RiArrowRightSLine, RiSettings3Line } from "@remixicon/react";
import look from "@/components/screens/CauseV2ManageScreen.module.css";
import { Chip, WalletSheet, walletStyles as kit } from "@/components/wallet/WalletKit";
import { readPastWarmCopies } from "@/lib/catalog-fresh";
import { problemText, type ScreenProblem } from "@/lib/cause-v5-form";
import { settingHolds, type CauseV5SettingChange } from "@/lib/cause-v5-settings";
import type { CauseV5OrganizerActions, CauseV5OrganizerView } from "@/lib/cause-v5-view";
import { causeOrganizerCopy, causeOrganizerText } from "@/lib/i18n/cause-organizer";
import { causeV5SettingsCopy } from "@/lib/i18n/cause-v5-settings";
import { photoProblemText, shrinkPhoto } from "@/lib/ui/campaign-photo-preparation";
import { causeEditStatus, useCauseEditLeft } from "@/lib/ui/useCauseEditLeft";
import { EditForm, EditRows, type EditField } from "./CauseEdit";
import { cx, useCauseV5 } from "./parts";
import styles from "./CauseV5.module.css";

/** How often a change the cause does not show yet is looked up, and for how long it could still land: a review lives 2
 *  minutes, and the clocks may differ a little. */
const CHECK_MS = 5_000;
const CHANGE_LIFE_MS = 150_000;
const EDIT_TITLE = { title: "Edit title", goal: "Edit goal", story: "Edit story" } as const satisfies Record<EditField, string>;
/** One change to send: what to say once it is there, and whether a page already shows it (null: that page could not be read,
 *  so it says nothing about the change). */
type Change = { key: CauseV5SettingChange | "edit"; done: string | null; holds: (view: CauseV5OrganizerView) => boolean | null;
  prepare: () => ReturnType<CauseV5OrganizerActions["prepareSetting"]> };

export default function CauseSettings({ view, actions, onView }: {
  view: CauseV5OrganizerView; actions: CauseV5OrganizerActions; onView: (view: CauseV5OrganizerView) => void;
}) {
  const { t: c, locale, day } = useCauseV5();
  const t = causeV5SettingsCopy(locale), o = causeOrganizerCopy(locale);
  const [open, setOpen] = useState(false);
  // Which page of the sheet: the settings themselves, ending the cause, the list of what can be edited, or one field of it.
  const [step, setStep] = useState<"end" | "edit" | EditField | null>(null);
  const [busy, setBusy] = useState<Change["key"] | null>(null);
  const [told, setTold] = useState<{ done: string | null } | { problem: ScreenProblem | "undone" } | { photo: string } | null>(null);
  // A change the cause does not show yet. Until `until` a read without it is not an answer, and no other change may start.
  const [lost, setLost] = useState<Pick<Change, "done" | "holds"> & { until: number } | null>(null);
  const { donations, listing, unlisted, edit } = view.settings;
  const { left, known } = useCauseEditLeft(open && edit.can.allowed ? edit.closesAt : null);

  async function run({ key, done, holds, prepare }: Change) {
    setBusy(key); setTold(null);
    // A field stays open with what was typed when nothing was sent, also when an earlier change is still open.
    const leave = () => setStep(key === "edit" ? "edit" : null);
    const lookUp = () => { setLost({ done, holds, until: Date.now() + CHANGE_LIFE_MS }); leave(); };
    let reviewed = false;
    try {
      const review = await prepare();
      reviewed = review.ok;
      const answer = review.ok ? await actions.confirmSetting(review.intentId) : review;
      if (answer.view) onView(answer.view);
      // This tab's own lists then show the change at once, as after a gift.
      if (answer.ok) readPastWarmCopies();
      // Confirmed, and read from a node a few seconds behind: it shows on the next look.
      if (answer.ok ? !holds(answer.view) : reviewed && answer.code === "checking") lookUp();
      else {
        setTold(answer.ok ? { done } : { problem: answer.code });
        if (answer.ok || key !== "edit") leave();
      }
    } catch {
      // Without an answer to Confirm it may still land. Without one to the review nothing was sent.
      if (reviewed) lookUp(); else { setTold({ problem: "unavailable" }); if (key !== "edit") leave(); }
    } finally { setBusy(null); }
  }

  const change = (to: CauseV5SettingChange) => run({ key: to, done: saved[to], prepare: () => actions.prepareSetting(view.routeId, to),
    holds: ({ state, settings }) => settingHolds({ state, unlisted: settings.unlisted }, to) });

  async function cover(photo: File) {
    setBusy("edit"); setTold(null);
    const form = new FormData(), before = view.photoUrl;
    form.set("routeId", view.routeId);
    try { form.set("photo", await shrinkPhoto(photo)); } catch (failure) {
      setBusy(null); setTold({ photo: causeOrganizerText(locale, photoProblemText(failure)) });
      return;
    }
    await run({ key: "edit", done: o("Cover photo updated"), prepare: () => actions.prepareCover(form), holds: now => now.photoUrl === null ? null : now.photoUrl !== before });
  }

  // A story nobody could read may be an edit that is on Stellar with its text not saved yet: looking saves it.
  const unread = edit.story === null;
  useEffect(() => {
    if (!unread) return;
    let active = true;
    void actions.checkSetting(view.routeId).then(result => { if (active && result.ok) onView(result.view); }).catch(() => { /* The page says it is unread. */ });
    return () => { active = false; };
  }, [unread, actions, onView, view.routeId]);

  useEffect(() => {
    if (!lost) return;
    let active = true;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      const asked = Date.now();
      void actions.checkSetting(view.routeId).then(result => {
        if (!active || !result.ok) return;
        const landed = lost.holds(result.view);
        // A page nobody could read is no answer, however late: the next look asks again.
        if (landed === null || !landed && asked <= lost.until) return;
        if (landed) readPastWarmCopies();
        onView(result.view); setLost(null); setTold(landed ? { done: lost.done } : { problem: "undone" });
      }).catch(() => { /* Read again on the next turn. */ });
    }, CHECK_MS);
    return () => { active = false; window.clearInterval(timer); };
  }, [lost, actions, onView, view.routeId]);

  const waiting = busy !== null || lost !== null, ending = step === "end", field = step === "end" || step === "edit" ? null : step;
  const editable = edit.can.allowed && left > 0, timed = edit.can.allowed || edit.can.reason === "edit_closed";
  const closed = known && timed && !editable ? o("Closed 15 minutes after launch") : null;
  const untilLine = view.state === "Ended" && view.poolUnits !== "0"
    ? t("You can withdraw until {date}. After that, donors can take back what is left.", { date: day(view.withdrawClosesAt) }) : null;
  const saved = { pause: t("Donations are off"), resume: t("Donations are on"), hide: t("Hidden from search"), show: t("Showing in search"), end: null };
  const problem = (code: ScreenProblem | "undone") => code === "undone" ? t("That change didn't go through, so nothing changed. You can try again.")
    : code === "checking" ? t("An earlier change is still being checked, so this one wasn't sent. Try again in a few minutes.")
    : code === "expired" ? t("Your cause changed in the meantime, so nothing was sent. Check the settings and try again.") : code === "edit_closed" ? o("Closed 15 minutes after launch") : problemText(c, code, "");
  const wrong = waiting || !told ? null : "problem" in told ? problem(told.problem) : "photo" in told ? told.photo : null;
  const standing = step === "edit" ? unread ? t("The story can't be read right now, so only the goal can be changed. Open this page again in a moment.") : null
    : !listing.allowed ? problem(listing.reason) : donations.allowed ? null : [t("This cause has ended."), untilLine].filter(Boolean).join(" ");
  // One line, always in its place, for whatever there is to say about what was changed.
  const line = lost ? t("Still checking with Stellar. This can take up to 3 minutes. You don't need to do it again.")
    : busy ? t("Saving. This takes a few seconds.") : wrong ?? (told && "done" in told ? told.done : null) ?? standing;
  const status = (warn: boolean) => <p className={cx(styles.small, styles.settingLine, warn && styles.warn)} role="status">{line}</p>;
  const clock = known && timed ? <p className={cx(styles.small, styles.clock)} role="timer">{causeEditStatus(left, o)}</p> : null;
  const go = (to: typeof step) => { setTold(null); setStep(to); };
  const title = ending ? t("End this cause?") : step === "edit" ? o("Edit cause") : field ? o(EDIT_TITLE[field]) : t("Settings");

  const row = (title: string, sub: string, on: boolean, off: boolean, to: CauseV5SettingChange) => <div className={look.switchRow}>
    <span><strong>{title}</strong><small>{sub}</small></span>
    <button type="button" className={look.switch} role="switch" aria-checked={on} aria-label={title} disabled={off || waiting} onClick={() => void change(to)} />
  </div>;
  // The public lists leave a stopped cause out by themselves (lib/server/causeV5Lists.ts).
  const accepting = view.state === "Open", listed = !unlisted && view.state !== "Frozen";

  return <>
    <button type="button" className={kit.iconBtn} aria-label={t("Settings")} onClick={() => setOpen(true)}><RiSettings3Line size={20} aria-hidden /></button>
    {view.state === "Paused" || view.state === "Ended" || unlisted ? <div className={styles.status}>
      {view.state === "Paused" ? <Chip>{t("Paused")}</Chip> : view.state === "Ended" ? <Chip>{t("Ended")}</Chip> : null}
      {unlisted ? <Chip>{t("Hidden from search")}</Chip> : null}
      {untilLine ? <p className={styles.small}>{untilLine}</p> : null}
    </div> : null}
    <WalletSheet open={open} title={title} step={step ?? "settings"} labelledBy="v5-settings" closeLabel={c("Close")} closeDisabled={busy !== null}
      onClose={() => { setOpen(false); go(null); }} footer={ending ? <div className={styles.stackTight}>
        <button type="button" className={look.dangerButton} disabled={waiting} onClick={() => void change("end")}>{busy === "end" ? t("Ending…") : t("End cause")}</button>
        <button type="button" autoFocus className={look.secondaryButton} disabled={waiting} onClick={() => setStep(null)}>{t("Keep it live")}</button>
      </div> : step === "edit" ? <button type="button" className={look.secondaryButton} disabled={busy !== null} onClick={() => go(null)}>{c("Back")}</button> : undefined}>
      {ending ? <div className={styles.stackTight}>
        <p className={cx(kit.paraSm, kit.sub)}>{t("Donors can no longer give, and the cause can't be reopened. The page and its receipts stay public.")}</p>
        <p className={cx(kit.paraSm, kit.sub)}>{t("Refunds start 60 days from now. You can still withdraw until then. After that, donors can take back what is left.")}</p>
      </div> : field ? <>
        {editable ? clock : null}
        <EditForm key={field} field={field} view={view} c={o} t={t} busy={busy !== null} off={waiting || !editable} error={waiting ? null : closed ?? wrong} onCancel={() => go("edit")}
          onSave={({ input, ...rest }) => void run({ ...rest, key: "edit", prepare: () => actions.prepareEdit(view.routeId, input) })} />
      </>
      : step === "edit" ? <>
        {clock}
        <EditRows view={view} c={o} open={editable} off={waiting} onField={go} onCover={photo => void cover(photo)} />
        {status(!!wrong || unread)}
      </> : <>
        {row(t("Accept donations"), t("Donors can give to this cause."), accepting, !donations.allowed, accepting ? "pause" : "resume")}
        {row(t("Appear in search"), t("The cause appears in lists and search."), listed, !listing.allowed, unlisted ? "show" : "hide")}
        {timed ? <button type="button" className={cx(look.switchRow, styles.rowButton)} disabled={!editable || waiting} onClick={() => go("edit")}>
          <span><strong>{o("Edit cause")}</strong><small>{known ? causeEditStatus(left, o) : null}</small></span>
          {editable ? <RiArrowRightSLine size={20} aria-hidden /> : null}
        </button> : null}
        {status(!!wrong || !listing.allowed)}
        {donations.allowed ? <section className={cx(styles.stackTight, styles.ending)}>
          <h3 className={kit.labelMd}>{t("End this cause")}</h3>
          <p className={cx(kit.paraSm, kit.sub)}>{t("Ending stops all donations for good. To pause, turn off Accept donations.")}</p>
          <button type="button" className={look.dangerButton} disabled={waiting} onClick={() => go("end")}>{t("End this cause")}</button>
        </section> : null}
      </>}
    </WalletSheet>
  </>;
}

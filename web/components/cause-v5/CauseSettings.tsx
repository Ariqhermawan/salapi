"use client";

// The settings of one Cause v5, behind the gear beside its title: accept donations, appear in search, end the cause. They
// look and read as the older causes' (CauseV2ManageScreen). What a switch shows is always the contract's answer.
import { useEffect, useState } from "react";
import { RiSettings3Line } from "@remixicon/react";
import look from "@/components/screens/CauseV2ManageScreen.module.css";
import { Chip, WalletSheet, walletStyles as kit } from "@/components/wallet/WalletKit";
import { readPastWarmCopies } from "@/lib/catalog-fresh";
import { problemText, type ScreenProblem } from "@/lib/cause-v5-form";
import { settingHolds, type CauseV5SettingChange } from "@/lib/cause-v5-settings";
import type { CauseV5OrganizerActions, CauseV5OrganizerView } from "@/lib/cause-v5-view";
import { causeV5SettingsCopy } from "@/lib/i18n/cause-v5-settings";
import { cx, useCauseV5 } from "./parts";
import styles from "./CauseV5.module.css";

/** How often a change the cause does not show yet is looked up, and for how long it could still land: a review lives 2
 *  minutes, and the clocks may differ a little. */
const CHECK_MS = 5_000;
const CHANGE_LIFE_MS = 150_000;
const holds = ({ state, settings }: CauseV5OrganizerView, change: CauseV5SettingChange) => settingHolds({ state, unlisted: settings.unlisted }, change);

export default function CauseSettings({ view, actions, onView }: {
  view: CauseV5OrganizerView; actions: CauseV5OrganizerActions; onView: (view: CauseV5OrganizerView) => void;
}) {
  const { t: c, locale, day } = useCauseV5();
  const t = causeV5SettingsCopy(locale);
  const [open, setOpen] = useState(false);
  const [ending, setEnding] = useState(false);
  const [busy, setBusy] = useState<CauseV5SettingChange | null>(null);
  const [told, setTold] = useState<{ done: CauseV5SettingChange } | { problem: ScreenProblem | "undone" } | null>(null);
  // A change the cause does not show yet. Until `until` a read without it is not an answer, and no other change may start.
  const [lost, setLost] = useState<{ change: CauseV5SettingChange; until: number } | null>(null);
  const { donations, listing, unlisted } = view.settings;

  async function change(to: CauseV5SettingChange) {
    setBusy(to); setTold(null);
    const lookUp = () => setLost({ change: to, until: Date.now() + CHANGE_LIFE_MS });
    let reviewed = false;
    try {
      const review = await actions.prepareSetting(view.routeId, to);
      reviewed = review.ok;
      const answer = review.ok ? await actions.confirmSetting(review.intentId) : review;
      if (answer.view) onView(answer.view);
      // This tab's own lists then show the change at once, as after a gift.
      if (answer.ok) readPastWarmCopies();
      // Confirmed, and read from a node a few seconds behind: it shows on the next look.
      if (answer.ok ? !holds(answer.view, to) : answer.code === "checking") lookUp();
      else setTold(answer.ok ? { done: to } : { problem: answer.code });
    } catch {
      // Without an answer to Confirm it may still land. Without one to the review nothing was sent.
      if (reviewed) lookUp(); else setTold({ problem: "unavailable" });
    } finally { setBusy(null); setEnding(false); }
  }

  useEffect(() => {
    if (!lost) return;
    let active = true;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      const asked = Date.now();
      void actions.checkSetting(view.routeId).then(result => {
        if (!active || !result.ok) return;
        const landed = holds(result.view, lost.change);
        if (!landed && asked <= lost.until) return;
        if (landed) readPastWarmCopies();
        onView(result.view); setLost(null); setTold(landed ? { done: lost.change } : { problem: "undone" });
      }).catch(() => { /* Read again on the next turn. */ });
    }, CHECK_MS);
    return () => { active = false; window.clearInterval(timer); };
  }, [lost, actions, onView, view.routeId]);

  const waiting = busy !== null || lost !== null;
  const untilLine = view.state === "Ended" && view.poolUnits !== "0"
    ? t("You can withdraw until {date}. After that, donors can take back what is left.", { date: day(view.withdrawClosesAt) }) : null;
  const saved = { pause: t("Donations are off"), resume: t("Donations are on"), hide: t("Hidden from search"), show: t("Showing in search"), end: null };
  const problem = (code: ScreenProblem | "undone") => code === "undone" ? t("That change didn't go through, so nothing changed. You can try again.")
    : code === "expired" ? t("Your cause changed in the meantime, so nothing was sent. Check the settings and try again.") : problemText(c, code, "");
  const wrong = waiting || !told ? null : "problem" in told ? told.problem : null;
  // One line, always in its place, for whatever there is to say about the switches.
  const line = lost ? t("Still checking with Stellar. This can take up to 3 minutes. You don't need to do it again.")
    : busy ? t("Saving. This takes a few seconds.") : wrong ? problem(wrong) : told && "done" in told && saved[told.done]
      || (!listing.allowed ? problem(listing.reason) : donations.allowed ? null : [t("This cause has ended."), untilLine].filter(Boolean).join(" "));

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
    <WalletSheet open={open} title={ending ? t("End this cause?") : t("Settings")} labelledBy="v5-settings" closeLabel={c("Close")} closeDisabled={busy !== null}
      onClose={() => { setOpen(false); setEnding(false); setTold(null); }} footer={ending ? <div className={styles.stackTight}>
        <button type="button" className={look.dangerButton} disabled={waiting} onClick={() => void change("end")}>{busy === "end" ? t("Ending…") : t("End cause")}</button>
        <button type="button" autoFocus className={look.secondaryButton} disabled={waiting} onClick={() => setEnding(false)}>{t("Keep it live")}</button>
      </div> : undefined}>
      {ending ? <div className={styles.stackTight}>
        <p className={cx(kit.paraSm, kit.sub)}>{t("Donors can no longer give, and the cause can't be reopened. The page and its receipts stay public.")}</p>
        <p className={cx(kit.paraSm, kit.sub)}>{t("Refunds start 60 days from now. You can still withdraw until then. After that, donors can take back what is left.")}</p>
      </div> : <>
        {row(t("Accept donations"), t("Donors can give to this cause."), accepting, !donations.allowed, accepting ? "pause" : "resume")}
        {row(t("Appear in search"), t("The cause appears in lists and search."), listed, !listing.allowed, unlisted ? "show" : "hide")}
        <p className={cx(styles.small, styles.settingLine, (wrong || !listing.allowed) && styles.warn)} role="status">{line}</p>
        {donations.allowed ? <section className={cx(styles.stackTight, styles.ending)}>
          <h3 className={kit.labelMd}>{t("End this cause")}</h3>
          <p className={cx(kit.paraSm, kit.sub)}>{t("Ending stops all donations for good. To pause, turn off Accept donations.")}</p>
          <button type="button" className={look.dangerButton} disabled={waiting} onClick={() => { setTold(null); setEnding(true); }}>{t("End this cause")}</button>
        </section> : null}
      </>}
    </WalletSheet>
  </>;
}

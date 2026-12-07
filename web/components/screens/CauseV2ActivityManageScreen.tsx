"use client";

// v4.2 source Manage32 Updates32e, PostUpdate32f and Donations32g for a Cause v2 campaign. Updates are written to
// cause_v2_updates after the server checks the signed-in wallet is the cause's on-chain creator; the donor list is
// the confirmed Salapi donations, each "Anonymous" unless that donor opted in on Review (owner decision, 2 Dec 2026).

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { RiAddLine, RiArrowLeftDownLine, RiDeleteBinLine, RiEdit2Line, RiMoreFill } from "@remixicon/react";
import { causeStorageId, causeV2LinkId, causeV2RouteId } from "@/lib/cause-deployment";
import type { CauseV2Campaign } from "@/lib/cause-campaign-v2";
import type { CauseV2ActivityDonation, CauseV2ActivityUpdate } from "@/lib/cause-v2-activity";
import { CAUSE_V2_UPDATE_BODY_MAX, CAUSE_V2_UPDATE_TITLE_MAX } from "@/lib/cause-v2-updates";
import { causeV2RemoveUpdate, causeV2SaveUpdate } from "@/app/cause-v2-updates-actions";
import { useT } from "@/components/I18nProvider";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { PoweredByStellar } from "@/components/ui/kit";
import { estimateUsdc } from "@/lib/market-prices";
import { formatStroops } from "@/lib/format-stroops";
import { formatUsdCents } from "@/lib/ui/cause-amounts";
import { formatUsdcList } from "@/lib/usdc-money";
import { useXlmDollarsOnly } from "@/components/XlmDisplayProvider";
import { useXlmValuesAtTime } from "@/lib/ui/useXlmValuesAtTime";
import { VALUE_UNAVAILABLE, dollarsOrUnavailable } from "@/lib/xlm-dollars";
import { shareCauseText } from "@/lib/cause-poster";
import { useGoBack } from "@/lib/ui/useGoBack";
import { useExitFlow } from "@/lib/ui/useExitFlow";
import { FLOW_EXITS } from "@/lib/flow-exit";
import { causeOrganizerCopy, causeOrganizerText } from "@/lib/i18n/cause-organizer";
import { CauseScreenHeader, CauseSheet, causeDateTag, causeDay, useCauseToast } from "./CauseOrganizerParts";
import styles from "./CauseV2ManageScreen.module.css";

export type ActivitySection = "updates" | "update-form" | "donations";
const flashKey = (id: string) => `salapi:cause-v2-updates-flash:${id}`;

/** A confirmed donation's USD figure ("5" or "5.50") as whole cents, read from the text, never through a float. */
function usdTextCents(text: string) {
  const [whole, fraction = ""] = text.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0").slice(0, 2));
}

function useClientReady() {
  const [ready, setReady] = useState(false);
  useEffect(() => { const frame = window.requestAnimationFrame(() => setReady(true)); return () => window.cancelAnimationFrame(frame); }, []);
  return ready;
}

export default function CauseV2ActivityManageScreen({ routeId: routeIdProp, campaign, section, owner, updates, updatesAvailable, editing,
  donations, donationsAvailable }: {
  /** The cause in full (`v2-5`, `v3-5`) for every update, link and flash note [C2]. */
  routeId: string;
  campaign: CauseV2Campaign; section: ActivitySection; owner: boolean;
  updates: CauseV2ActivityUpdate[]; updatesAvailable: boolean; editing: CauseV2ActivityUpdate | null;
  donations: CauseV2ActivityDonation[]; donationsAvailable: boolean;
}) {
  const router = useRouter();
  const { locale } = useT();
  const c = useMemo(() => causeOrganizerCopy(locale), [locale]);
  const known = (text: string) => causeOrganizerText(locale, text);
  const tag = causeDateTag(locale);
  const ready = useClientReady();
  const { prices } = useMarketPrices();
  const routeId = causeV2LinkId(routeIdProp);
  const usdcCause = causeV2RouteId(routeId)?.key === "v3";
  // An XLM cause for a viewer whose money is USDC (owner decision, 7 Dec 2026): a gift reads its receipt dollars, else
  // its dollars at its own time ([C16]), else "Value unavailable"; never its XLM. A viewer on XLM reads as before.
  const dollarsOnly = useXlmDollarsOnly() && !usdcCause;
  const atTime = useXlmValuesAtTime(dollarsOnly ? donations.filter(row => !row.amountUsd)
    .map(row => ({ key: row.id, stroops: row.grossStroops, at: row.confirmedAt })) : [], dollarsOnly);
  const storageId = causeStorageId(routeId);
  const hubPath = `/manage/${routeId}`;
  const listPath = `${hubPath}/updates`;
  const back = useGoBack(section === "update-form" ? listPath : hubPath);
  // A saved or deleted update goes back to the list it was opened from (source PostUpdate32f `back()`), so the
  // form never stays behind the list in history; the list re-reads its updates.
  const exitFlow = useExitFlow();
  const saved = () => exitFlow(FLOW_EXITS.step(listPath, window.location.pathname), { refresh: true });
  const [toastNode, toast] = useCauseToast();
  const [title, setTitle] = useState(editing?.title ?? "");
  const [body, setBody] = useState(editing?.body ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [menu, setMenu] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [frame, setFrame] = useState<HTMLElement | null>(null);

  useEffect(() => { setFrame(document.querySelector<HTMLElement>(".sl-app-frame")); }, []);
  useEffect(() => {
    try {
      const flash = sessionStorage.getItem(flashKey(storageId));
      sessionStorage.removeItem(flashKey(storageId));
      if (flash) toast(flash);
    } catch { /* optional */ }
  }, [storageId, toast]);

  const amount = (stroops: string) => {
    // A USDC cause (v3) is dollars exactly, never an XLM estimate.
    if (usdcCause) return { primary: formatUsdcList(stroops), secondary: null };
    const usd = estimateUsdc(stroops, prices);
    // An XLM cause for a viewer whose money is USDC (owner decision, 7 Dec 2026): the "≈" estimate or "Value unavailable".
    if (dollarsOnly) return { primary: usd === null ? VALUE_UNAVAILABLE[locale] : `≈ ${formatUsdCents(Math.round(usd * 100))}`, secondary: null };
    const exact = `${formatStroops(stroops)} XLM`;
    return usd === null ? { primary: exact, secondary: null } : { primary: `≈ ${formatUsdCents(Math.round(usd * 100))}`, secondary: exact };
  };
  const day = (iso: string) => {
    const date = new Date(iso);
    const today = new Date();
    const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    if (date.toDateString() === today.toDateString()) return c("Today");
    if (date.toDateString() === yesterday.toDateString()) return c("Yesterday");
    return causeDay(date, tag);
  };
  const time = (iso: string) => new Date(iso).toLocaleTimeString(tag, { hour: "2-digit", minute: "2-digit" });

  function flash(text: string) { try { sessionStorage.setItem(flashKey(storageId), text); } catch { /* optional */ } }

  async function save() {
    if (busy || !owner) return;
    setBusy(true); setError("");
    try {
      const result = await causeV2SaveUpdate(routeId, title, body, editing?.id);
      if (!result.ok) { setError(known(result.error)); return; }
      flash(result.edited ? c("Update saved") : c("Update posted"));
      saved();
    } catch { setError(c("The update could not be posted. Try again.")); }
    finally { setBusy(false); }
  }

  async function remove(updateId: string, after: () => void) {
    if (busy || !owner) return;
    setBusy(true); setError("");
    try {
      const result = await causeV2RemoveUpdate(routeId, updateId);
      if (!result.ok) { setError(known(result.error)); return; }
      after();
    } catch { setError(c("The update could not be deleted. Try again.")); }
    finally { setBusy(false); }
  }

  async function share() {
    const result = await shareCauseText(`${campaign.title} · ${window.location.origin}/cause/${routeId}`);
    if (result === "copied") toast(c("Link copied"));
    else if (result === "failed") toast(c("Couldn't copy the link"));
  }

  const picked = updates.find(update => update.id === menu) ?? null;
  const closeMenu = () => { setMenu(null); setRemoving(false); };
  const empty = (art: "updates" | "donations", heading: string, line: string, action?: { label: string; primary?: boolean; run: () => void }) =>
    <section className={styles.emptyBlock}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <span className={styles.emptyArt} aria-hidden="true"><img src={`/illustrations/empty-${art}.png`} alt="" /></span>
      <h2>{heading}</h2><p>{line}</p>
      {action && <button type="button" className={action.primary ? styles.emptyPrimary : styles.emptySecondary} onClick={action.run}>{action.label}</button>}
    </section>;

  if (section === "update-form") {
    const titleLeft = CAUSE_V2_UPDATE_TITLE_MAX - [...title].length;
    const valid = title.trim().length > 0 && body.trim().length > 0 && titleLeft >= 0 && [...body].length <= CAUSE_V2_UPDATE_BODY_MAX;
    const unchanged = !!editing && title.trim() === editing.title && body.trim() === editing.body;
    return <>
      <main className={styles.screen}>
        <CauseScreenHeader title={editing ? c("Edit update") : c("Post an update")} onBack={back} backLabel={c("Back")} />
        <section className={styles.card}>
          <label className={styles.fieldLabel} htmlFor="update-title">{c("Title")}</label>
          <input id="update-title" className={styles.input} maxLength={CAUSE_V2_UPDATE_TITLE_MAX} value={title} disabled={!owner}
            onChange={event => setTitle(event.target.value)} />
          <label className={styles.fieldLabel} htmlFor="update-body">{c("Your update")}</label>
          <textarea id="update-body" className={styles.textarea} maxLength={CAUSE_V2_UPDATE_BODY_MAX} value={body} disabled={!owner}
            onChange={event => setBody(event.target.value)} />
          <p className={styles.fieldHint}>{c("{count} / {max} characters", { count: [...body].length, max: CAUSE_V2_UPDATE_BODY_MAX })}</p>
          <p className={styles.fieldHint}>{editing ? c("Donors see the edited update on your cause page.") : c("Donors see it in the Activity tab of your cause page.")}</p>
          {!owner && <p className={styles.reason} role="status">{c("Only this cause's organizer can post updates.")}</p>}
          {error && <p className={styles.error} role="alert">{error}</p>}
        </section>
        {editing && owner && <button type="button" className={styles.dangerButton} disabled={busy} onClick={() => setRemoving(true)}>{c("Delete update")}</button>}
      </main>
      {frame && createPortal(<div className={styles.cta}>
        <button type="button" className={styles.primaryButton} disabled={!owner || !valid || unchanged || busy} onClick={() => void save()}>
          {busy ? c("Saving…") : editing ? c("Save update") : c("Post update")}</button>
      </div>, frame)}
      <CauseSheet open={removing} onClose={() => { if (!busy) setRemoving(false); }} title={c("Delete this update?")} closeLabel={c("Close")}>
        <p className={styles.sheetLine}>{c("It leaves your cause page.")}</p>
        <div className={styles.sheetStack}>
          <button type="button" className={styles.dangerButton} disabled={busy} onClick={() => editing && void remove(editing.id, () => {
            flash(c("Update deleted")); saved();
          })}>{busy ? c("Saving…") : c("Delete update")}</button>
          <button type="button" className={styles.secondaryButton} disabled={busy} onClick={() => setRemoving(false)}>{c("Keep it")}</button>
        </div>
      </CauseSheet>
      {toastNode}
    </>;
  }

  if (section === "updates") return <>
    <main className={styles.screen}>
      <CauseScreenHeader title={c("Updates")} onBack={back} backLabel={c("Back")} />
      <p className={styles.sectionLine}>{c("Updates show on your cause page, in its Activity tab.")}</p>
      {owner && <button type="button" className={styles.primaryButton} onClick={() => router.push(`${listPath}/new`)}>
        <RiAddLine size={20} aria-hidden="true" />{c("New update")}</button>}
      {!owner && <p className={styles.reason} role="status">{c("Only this cause's organizer can post updates.")}</p>}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {updates.length === 0 && (updatesAvailable
        ? empty("updates", c("No updates yet"), c("Donors like to hear how it's going."))
        : empty("updates", c("Updates couldn't be loaded right now."), c("Check your connection and try again."), { label: c("Try again"), run: () => router.refresh() }))}
      {updates.length > 0 && <div className={styles.updateList}>
        {updates.map(update => <article key={update.id} className={styles.card}>
          <div className={styles.updateHead}>
            <div><h2 className={styles.updateTitle}>{update.title}</h2><p className={styles.updateWhen}>{ready ? causeDay(new Date(update.createdAt), tag) : ""}</p></div>
            {owner && <button type="button" className={styles.iconButton} aria-label={c("Options for {title}", { title: update.title })} aria-haspopup="dialog"
              onClick={() => setMenu(update.id)}><RiMoreFill size={20} aria-hidden="true" /></button>}
          </div>
          <p className={styles.updateBody}>{update.body}</p>
        </article>)}
      </div>}
      <div className={styles.powered}><PoweredByStellar /></div>
    </main>
    <CauseSheet open={!!picked} onClose={() => { if (!busy) closeMenu(); }} title={removing ? c("Delete this update?") : picked?.title ?? c("Updates")} closeLabel={c("Close")}>
      {removing ? <>
        <p className={styles.sheetLine}>{c("It leaves your cause page.")}</p>
        {error && <p className={styles.error} role="alert">{error}</p>}
        <div className={styles.sheetStack}>
          <button type="button" className={styles.dangerButton} disabled={busy} onClick={() => picked && void remove(picked.id, () => {
            closeMenu(); toast(c("Update deleted")); router.refresh();
          })}>{busy ? c("Saving…") : c("Delete update")}</button>
          <button type="button" className={styles.secondaryButton} disabled={busy} onClick={closeMenu}>{c("Keep it")}</button>
        </div>
      </> : <section className={styles.navRows}>
        <button type="button" className={styles.navRow} onClick={() => picked && router.push(`${listPath}/${picked.id}`)}>
          <span className={styles.methodBadge} aria-hidden="true"><RiEdit2Line size={20} /></span><span className={styles.navCopy}><strong>{c("Edit update")}</strong></span>
        </button>
        <button type="button" className={styles.navRow} onClick={() => setRemoving(true)}>
          <span className={styles.methodBadge} aria-hidden="true"><RiDeleteBinLine size={20} /></span><span className={styles.navCopy}><strong>{c("Delete update")}</strong></span>
        </button>
      </section>}
    </CauseSheet>
    {toastNode}
  </>;

  // Donations (source Donations32g): Raised and In escrow, then the confirmed donations grouped by day.
  const raised = amount(campaign.netTotal);
  const escrow = amount(campaign.escrow);
  const ended = campaign.state !== "Funding" || campaign.fundingClosedAt !== null;
  const days: Array<{ day: string; rows: CauseV2ActivityDonation[] }> = [];
  if (ready) for (const row of donations) {
    const label = day(row.confirmedAt);
    const last = days[days.length - 1];
    if (last?.day === label) last.rows.push(row); else days.push({ day: label, rows: [row] });
  }
  return <>
    <main className={styles.screen}>
      <CauseScreenHeader title={c("Donations")} onBack={back} backLabel={c("Back")} />
      <div className={styles.stats}>
        <div className={styles.stat}><p>{c("Raised")}</p><strong>{raised.primary}{raised.secondary && <small className={styles.exact}>{raised.secondary}</small>}</strong></div>
        <div className={styles.stat}><p>{c("In escrow")}</p><strong>{escrow.primary}{escrow.secondary && <small className={styles.exact}>{escrow.secondary}</small>}</strong></div>
      </div>
      {donations.length === 0 && (!donationsAvailable
        ? empty("donations", c("Donations couldn't be loaded right now."), c("Check your connection and try again."), { label: c("Try again"), run: () => router.refresh() })
        : campaign.donorCount > 0
          ? empty("donations", c("No donations listed yet"), c(campaign.donorCount === 1 ? "1 donor gave, confirmed on Stellar." : "{n} donors gave, confirmed on Stellar.", { n: campaign.donorCount }))
          : ended ? empty("donations", c("No donations"), c("This cause ended before anyone gave."))
            : campaign.paused ? empty("donations", c("No donations yet"), c("Donations are off. Turn them on to take the first one."),
              owner ? { label: c("Open settings"), run: () => router.push(`${hubPath}/settings`) } : undefined)
              : empty("donations", c("No donations yet"), c("Share your cause to get the first one."), { label: c("Share cause"), primary: true, run: () => void share() }))}
      {days.map(group => <section key={group.day} className={styles.feedDay} aria-label={group.day}>
        <h2>{group.day}</h2>
        <div className={styles.rows}>
          {group.rows.map(row => <div key={row.id} className={styles.feedRow}>
            <span className={styles.feedIcon} aria-hidden="true"><RiArrowLeftDownLine size={20} /></span>
            <span className={styles.feedCopy}><strong>{row.donor ?? c("Anonymous")}</strong><small>{time(row.confirmedAt)}</small></span>
            {usdcCause ? <span className={styles.feedAmount}>{`+${formatUsdcList(row.grossStroops)}`}</span>
              : dollarsOnly ? <span className={styles.feedAmount}>{row.amountUsd ? `+${formatUsdCents(usdTextCents(row.amountUsd))}` : dollarsOrUnavailable(atTime.figure(row.id), locale)}</span>
              : <span className={styles.feedAmount}>{row.amountUsd ? `+${formatUsdCents(usdTextCents(row.amountUsd))}` : `+${formatStroops(row.grossStroops)} XLM`}
              {row.amountUsd && <small>{formatStroops(row.grossStroops)} XLM</small>}</span>}
          </div>)}
        </div>
      </section>)}
      {donations.length > 0 && <p className={styles.footnote}>{c("Confirmed Salapi donations on Stellar Testnet. A donor shows as Anonymous unless they chose to show their @username.")}</p>}
      <div className={styles.powered}><PoweredByStellar /></div>
    </main>
    {toastNode}
  </>;
}

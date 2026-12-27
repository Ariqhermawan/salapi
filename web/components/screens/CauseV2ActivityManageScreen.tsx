"use client";

// v4.2 source Manage32 Updates32e, PostUpdate32f and Donations32g for a Cause v2 campaign. Updates are written to
// cause_v2_updates after the server checks the signed-in wallet is the cause's on-chain creator; the donor list is
// the confirmed Salapi donations, each "Anonymous" unless that donor opted in on Review (owner decision, 2 Dec 2026).

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { RiAddLine, RiArrowLeftDownLine, RiDeleteBinLine, RiEdit2Line, RiMoreFill } from "@remixicon/react";
import { causeRaisedUnits, causeStorageId, causeV2LinkId, causeV2RouteId, isUsdcCauseRouteKey } from "@/lib/cause-deployment";
import type { CauseV2Campaign } from "@/lib/cause-campaign-v2";
import type { CauseV2ActivityDonation, CauseV2ActivityUpdate } from "@/lib/cause-v2-activity";
import { CAUSE_V2_UPDATE_BODY_MAX, CAUSE_V2_UPDATE_PHOTOS_MAX, CAUSE_V2_UPDATE_TITLE_MAX, causeV2UpdatePhotoPathOf,
  causeV2UpdatePhotoSha } from "@/lib/cause-v2-updates";
import { CAMPAIGN_MEDIA_BUCKET } from "@/lib/campaign-media";
import { campaignPhotoSha256, photoProblemText, prepareCampaignPhotos } from "@/lib/ui/campaign-photo-preparation";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import MediaImg from "@/components/ui/MediaImg";
import PersonLink from "@/components/ui/PersonLink";
import { causeV2DiscardUpdatePhotos, causeV2PrepareUpdatePhotos, causeV2RemoveUpdate, causeV2SaveUpdate } from "@/app/cause-v2-updates-actions";
import { useT } from "@/components/I18nProvider";
import { useWebView } from "@/components/WebView";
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
import { takeTypedBefore } from "@/lib/ui/typed-before";
import { FLOW_EXITS } from "@/lib/flow-exit";
import { causeOrganizerCopy, causeOrganizerText } from "@/lib/i18n/cause-organizer";
import { CauseScreenHeader, CauseSheet, causeDateTag, causeDay, useCauseToast } from "./CauseOrganizerParts";
import styles from "./CauseV2ManageScreen.module.css";

export type ActivitySection = "updates" | "update-form" | "donations";
const flashKey = (id: string) => `salapi:cause-v2-updates-flash:${id}`;

/** A photo on the update form: a kept one carries its storage path, a new one its prepared JPEG (owner, 14 Dec 2026). */
type UpdatePhoto = { url: string; path: string | null; file: File | null; sha256: string };
function keptPhotos(update: CauseV2ActivityUpdate | null): UpdatePhoto[] {
  return (update?.media ?? []).flatMap(item => {
    const path = item.type === "image" ? causeV2UpdatePhotoPathOf(item.url) : null;
    return path ? [{ url: item.url, path, file: null, sha256: causeV2UpdatePhotoSha(path) }] : [];
  });
}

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
  const usdcCause = isUsdcCauseRouteKey(causeV2RouteId(routeId)?.key);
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
  const web = useWebView() ? { "data-web-wide": "", "data-web-manage": "" } : {};
  const [photos, setPhotos] = useState<UpdatePhoto[]>(() => keptPhotos(editing));
  const [preparing, setPreparing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const blobUrls = useRef(new Set<string>());

  useEffect(() => { setFrame(document.querySelector<HTMLElement>(".sl-app-frame")); }, []);
  useEffect(() => {
    const urls = blobUrls.current;
    return () => urls.forEach(url => URL.revokeObjectURL(url));
  }, []);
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


  /** Shrinks the picked photos to JPEGs of at most 150 KB on this device; nothing is uploaded until the update is saved. */
  async function addPhotos(list: FileList | null) {
    const picked = [...(list ?? [])];
    const room = CAUSE_V2_UPDATE_PHOTOS_MAX - photos.length;
    if (!picked.length || room <= 0 || preparing || busy) return;
    setPreparing(true); setError("");
    try {
      const prepared = await prepareCampaignPhotos(picked.slice(0, room), undefined, { min: 1, max: CAUSE_V2_UPDATE_PHOTOS_MAX });
      const added: UpdatePhoto[] = [];
      let repeated = false;
      for (const file of prepared) {
        const sha256 = await campaignPhotoSha256(new Uint8Array(await file.arrayBuffer()));
        if ([...photos, ...added].some(photo => photo.sha256 === sha256)) { repeated = true; continue; }
        const url = URL.createObjectURL(file);
        blobUrls.current.add(url);
        added.push({ url, path: null, file, sha256 });
      }
      setPhotos(current => [...current, ...added]);
      if (picked.length > room) setError(c("You can add up to {max} photos.", { max: CAUSE_V2_UPDATE_PHOTOS_MAX }));
      else if (repeated) setError(c("This photo is already added."));
    } catch (failure) { setError(c(photoProblemText(failure))); }
    finally { setPreparing(false); }
  }

  function removePhoto(index: number) {
    const photo = photos[index];
    if (photo?.file) { URL.revokeObjectURL(photo.url); blobUrls.current.delete(photo.url); }
    setPhotos(current => current.filter((_, at) => at !== index));
    setError("");
  }

  /** New photos are uploaded first; the update is written only after every upload went through. */
  async function save() {
    if (busy || preparing || !owner) return;
    setBusy(true); setError("");
    let orphans: string[] = [];
    let stage: "photos" | "save" = "photos";
    try {
      const fresh = photos.filter(photo => photo.file);
      let tickets: Array<{ path: string; token: string }> = [];
      if (fresh.length) {
        setUploading(true);
        const prepared = await causeV2PrepareUpdatePhotos(routeId, fresh.map(photo => ({ size: photo.file?.size, sha256: photo.sha256 })));
        if (!prepared.ok) { setError(known(prepared.error)); return; }
        tickets = prepared.tickets;
        orphans = tickets.map(ticket => ticket.path);
        const storage = createSupabaseBrowser().storage.from(CAMPAIGN_MEDIA_BUCKET);
        for (const [index, ticket] of tickets.entries()) {
          const sent = await storage.uploadToSignedUrl(ticket.path, ticket.token, fresh[index].file as File, { contentType: "image/jpeg", upsert: false });
          if (sent.error) { setError(c("The photos could not be uploaded. Nothing was posted. Try again.")); return; }
        }
        setUploading(false);
      }
      let next = 0;
      const paths = photos.map(photo => photo.path ?? tickets[next++].path);
      // A save that never answers may still have posted, so its photos stay; a refused save takes them back out.
      const uploaded = orphans;
      orphans = []; stage = "save";
      const result = await causeV2SaveUpdate(routeId, title, body, editing?.id, paths);
      if (!result.ok) { orphans = uploaded; setError(known(result.error)); return; }
      flash(result.edited ? c("Update saved") : c("Update posted"));
      saved();
    } catch {
      setError(stage === "photos" ? c("The photos could not be uploaded. Nothing was posted. Try again.") : c("The update could not be posted. Try again."));
    } finally {
      if (orphans.length) void causeV2DiscardUpdatePhotos(routeId, orphans).catch(() => undefined);
      setUploading(false); setBusy(false);
    }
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
    const photosChanged = photos.some(photo => photo.file) || photos.length !== keptPhotos(editing).length;
    const unchanged = !!editing && title.trim() === editing.title && body.trim() === editing.body && !photosChanged;
    return <>
      <main className={styles.screen} {...web}>
        <CauseScreenHeader title={editing ? c("Edit update") : c("Post an update")} onBack={back} backLabel={c("Back")} />
        <section ref={takeTypedBefore} className={styles.card}>
          <label className={styles.fieldLabel} htmlFor="update-title">{c("Title")}</label>
          <input id="update-title" className={styles.input} maxLength={CAUSE_V2_UPDATE_TITLE_MAX} value={title} disabled={!owner}
            onChange={event => setTitle(event.target.value)} />
          <label className={styles.fieldLabel} htmlFor="update-body">{c("Your update")}</label>
          <textarea id="update-body" className={styles.textarea} maxLength={CAUSE_V2_UPDATE_BODY_MAX} value={body} disabled={!owner}
            onChange={event => setBody(event.target.value)} />
          <p className={styles.fieldHint}>{c("{count} / {max} characters", { count: [...body].length, max: CAUSE_V2_UPDATE_BODY_MAX })}</p>
          {/* One fixed row of four square tiles, so adding or removing a photo never moves the form. */}
          <p className={styles.fieldLabel} id="update-photos">{c("Photos · {count} of {max}", { count: photos.length, max: CAUSE_V2_UPDATE_PHOTOS_MAX })}</p>
          <div className={styles.photoGrid} role="group" aria-labelledby="update-photos" aria-busy={preparing || uploading || undefined}>
            {photos.map((photo, index) => <div className={styles.photo} key={photo.url}>
              <MediaImg src={photo.url} alt="" sizes="80px" maxWidth={256} />
              {owner && <button type="button" className={styles.removePhoto} disabled={busy} aria-label={c("Remove photo {n}", { n: index + 1 })}
                onClick={() => removePhoto(index)}>×</button>}
            </div>)}
            {owner && photos.length < CAUSE_V2_UPDATE_PHOTOS_MAX && <button type="button" className={styles.photoAdd} disabled={busy || preparing}
              onClick={() => photoInput.current?.click()}><RiAddLine size={20} aria-hidden="true" /><small>{preparing ? c("Adding…") : c("Add photos")}</small></button>}
          </div>
          <input ref={photoInput} className={styles.hiddenInput} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" multiple tabIndex={-1} aria-hidden="true"
            onChange={event => { void addPhotos(event.target.files); event.currentTarget.value = ""; }} />
          <p className={styles.fieldHint}>{editing ? c("Donors see the edited update on your cause page.") : c("Donors see it in the Proof tab of your cause page.")}</p>
          {!owner && <p className={styles.reason} role="status">{c("Only this cause's organizer can post updates.")}</p>}
          {error && <p className={styles.error} role="alert">{error}</p>}
        </section>
        {editing && owner && <button type="button" className={styles.dangerButton} disabled={busy} onClick={() => setRemoving(true)}>{c("Delete update")}</button>}
      </main>
      {frame && createPortal(<div className={styles.cta}>
        <button type="button" className={styles.primaryButton} disabled={!owner || !valid || unchanged || busy || preparing} onClick={() => void save()}>
          {uploading ? c("Uploading photos…") : busy ? c("Saving…") : editing ? c("Save update") : c("Post update")}</button>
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
    <main className={styles.screen} {...web}>
      <CauseScreenHeader title={c("Updates")} onBack={back} backLabel={c("Back")} />
      <p className={styles.sectionLine}>{c("Updates show on your cause page, in its Proof tab.")}</p>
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
  const raised = amount(causeRaisedUnits(campaign));
  const escrow = amount(campaign.escrow);
  const ended = campaign.state !== "Funding" || campaign.fundingClosedAt !== null;
  const days: Array<{ day: string; rows: CauseV2ActivityDonation[] }> = [];
  if (ready) for (const row of donations) {
    const label = day(row.confirmedAt);
    const last = days[days.length - 1];
    if (last?.day === label) last.rows.push(row); else days.push({ day: label, rows: [row] });
  }
  return <>
    <main className={styles.screen} {...web}>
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
            <PersonLink handle={row.donor} photo={52} />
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

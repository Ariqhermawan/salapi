"use client";

// v4.2 source `Create25` (screens/Create25.tsx): The cause → The beneficiary → The photos → Goal & payout →
// Review → launched. Production renders this with `live` on Cause v2; the adapter swaps the source's
// store for the owner-bound draft, upload, KYC route and the Prepare → Confirm → Reconcile publish.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import * as Popover from "@radix-ui/react-popover";
import {
  RiAddLine, RiArrowDownSLine, RiCheckLine, RiBearSmileLine, RiBrushLine, RiCheckboxCircleFill, RiCloseCircleFill, RiDropLine, RiFloodLine,
  RiGraduationCapLine, RiGroupLine, RiHandHeartLine, RiHeartPulseLine, RiHome4Line, RiInformationFill, RiLeafLine,
  RiParentLine, RiRestaurantLine, RiSearchLine,
} from "@remixicon/react";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { causeCreateOpen, type CauseCreateUnfinished } from "@/app/cause-create-open-actions";
import { causeV1DetailPath, causeV1DraftPath } from "@/lib/cause-v1-route";
import { OWN_KEY_ONLY } from "@/lib/passkey-wallet";
import { causeV1CancelPublish, causeV1ConfirmPublish, causeV1CreateUploadTickets, causeV1FinalizeMedia,
  causeV1PreparePublish, causeV1ReconcilePublish, causeV1SaveDraft,
  causeV2CancelPublish, causeV2ConfirmPublish, causeV2CreateUploadTickets, causeV2FinalizeMedia,
  causeV2PreparePublish, causeV2ReadDraft, causeV2ReconcilePublish, causeV2SaveDraft, causeV2UploadPartnerLogo } from "@/app/cause-v1-actions";
import type { causeV1ReadDraft } from "@/app/cause-v1-actions";
import { causeV5CancelCreate, causeV5ConfirmCreate, causeV5PrepareCreate, causeV5ReconcileCreate } from "@/app/cause-v5-create-actions";
import { CalendarBlank } from "@phosphor-icons/react/dist/csr/CalendarBlank";
import { CaretLeft } from "@phosphor-icons/react/dist/csr/CaretLeft";
import { CaretRight } from "@phosphor-icons/react/dist/csr/CaretRight";
import { Clock } from "@phosphor-icons/react/dist/csr/Clock";
import { Btn, Ico, IconButton, PoweredByStellar } from "@/components/ui/kit";
import { useT } from "@/components/I18nProvider";
import { causeCategoryLabel, causeOrganizerCopy, causeOrganizerText, type CauseOrganizerCopy } from "@/lib/i18n/cause-organizer";
import { CAUSE_BUDGET_ITEM_MAX, CAUSE_BUDGET_LINES_MAX, CAUSE_BUDGET_QTY_MAX, causeBudgetTotal, parseCauseBudget, type CauseBudgetLine } from "@/lib/cause-budget";
import { causeUsdcLineText } from "@/lib/cause-usdc-lines";
import { CAUSE_KYC_ACTION, CAUSE_KYC_LABEL, CAUSE_KYC_NOTE, CAUSE_KYC_SOON_NOTE, CAUSE_KYC_TONE, causeKycSoon, readCauseKyc,
  type CauseKycView } from "@/lib/cause-v2-manage";
import { PROTOTYPE_CATEGORY_ASSETS } from "@/lib/prototype-causes";
import { saveLocalPreviewCause } from "@/lib/local-preview";
import { RECURRING_CAMPAIGN_FEE_PREVIEW_NOTICE, RECURRING_CAMPAIGN_PREVIEW_NOTICE, recurringCampaignPreviewSetup } from "@/lib/prototype-recurring-preview";
import { useGoBack } from "@/lib/ui/useGoBack";
import { amountChange } from "@/lib/ui/amount-input";
import { useGrowingPoll } from "@/lib/ui/useGrowingPoll";
import { applyOncePerMount, type OncePerMount } from "@/lib/ui/once-per-mount";
import { photoProblemText, shrinkPhoto } from "@/lib/ui/campaign-photo-preparation";
import { CAUSE_PARTNER_LINE_MAX, CAUSE_PARTNER_NAME_MAX, CAUSE_PARTNER_WEBSITE_MAX, parseCausePartner, type CausePartner } from "@/lib/cause-partner";
import { trackOnce } from "@/lib/analytics";
import { textBytes } from "@/lib/text-bytes";
import PrototypeFeeStory, { organizerFeeStory, organizerStoryStart, useOrganizerArt } from "./PrototypeFeeStory";
import CauseCreateLiveScreen from "./CauseCreateLiveScreen";
import { useScrolled } from "./AccountKit";
import { CauseChip, CauseStageList, CauseStageRow, causeDateTag, causeDay } from "./CauseOrganizerParts";
import MediaImg from "@/components/ui/MediaImg";
import { useWebLayoutShown, useWebView, WebColumn } from "@/components/WebView";
import { YOUR_CAUSES_PATH } from "@/lib/ui/app-tabs";
import { useBackCloses } from "@/lib/ui/useBackCloses";
import { takeTypedBefore } from "@/lib/ui/typed-before";
import { failureSentence } from "@/lib/spend-check";
import styles from "./PrototypeCreateCauseScreen.module.css";
import { Guarded } from "@/components/PressGuard";

/** The web version's preview beside the form (components/web/WebCreatePreview): loaded only for the web version, and
 *  drawn by the server with the form, so a hard load does not grow the preview in once the JS comes (17 Dec 2026). */
const WebCreatePreview = dynamic(() => import("@/components/web/WebCreatePreview"));

const CATEGORIES = ["Community", "Medical", "Disaster relief", "Education", "Family", "Care & meals", "Animal care", "Volunteer action", "Creator support", "Housing", "Environment", "Clean water"];
/** Source CategoryIcon: the drawn art where a category has it, the Remix line icon otherwise. */
const CATEGORY_ICONS = {
  Community: RiGroupLine, Medical: RiHeartPulseLine, "Disaster relief": RiFloodLine, Education: RiGraduationCapLine,
  Family: RiParentLine, "Care & meals": RiRestaurantLine, "Animal care": RiBearSmileLine, "Volunteer action": RiHandHeartLine,
  "Creator support": RiBrushLine, Housing: RiHome4Line, Environment: RiLeafLine, "Clean water": RiDropLine,
} as const;
const TITLE_LIMIT = 90;
const STORY_LIMIT = 1500;
const STORY_MIN = 40;
const STAGES_MIN = 2;
const STAGES_MAX = 6;
const STAGE_TITLE_MAX = 40;
const MEDIA_MIN = 3;
const MEDIA_MAX = 7;
const SALAPI_BPS = 200;
const ORGANIZER_FEE_MAX_BPS = 500;
/** Who the cause is for: one of three, saved in English and shown in the reader's language (owner decision 9 Dec 2026:
 *  a picker in place of source's free text). Each sets the Name field's hint (source `NAME_HINT`). */
const BENEFICIARY_KINDS = [
  { value: "Person", hint: "Their full name" },
  { value: "Organization", hint: "The name of the organization" },
  { value: "Community", hint: "The name of the place or group" },
] as const;
type BeneficiaryKind = (typeof BENEFICIARY_KINDS)[number]["value"];
/** A draft saved before the picker holds free text: its person / organization / community word, in any app language,
 *  becomes that choice. Anything else is left unpicked, so the organizer picks again. */
const LEGACY_KIND: Record<string, BeneficiaryKind> = {
  person: "Person", tao: "Person", orang: "Person", perorangan: "Person", "người": "Person", "cá nhân": "Person",
  organization: "Organization", organisasyon: "Organization", organisasi: "Organization", "tổ chức": "Organization",
  community: "Community", komunidad: "Community", komunitas: "Community", "cộng đồng": "Community",
};
const beneficiaryKindOf = (text: string): BeneficiaryKind | "" => {
  const key = text.trim().toLocaleLowerCase();
  return Object.hasOwn(LEGACY_KIND, key) ? LEGACY_KIND[key] : "";
};
// Step 5 is the preview of the cause as donors will see it, counted as a step (owner decision 9 Dec 2026).
const STEP_NAMES = ["The cause", "The beneficiary", "The photos", "Goal & payout", "Preview"] as const;
const STEP_COUNT = STEP_NAMES.length;

const money = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** Source `isAmountDraft`: what may be typed into a USD field on its way to a valid amount. */
const isAmountDraft = (text: string) => /^\d{0,9}(?:\.\d{0,2})?$/.test(text);
/** Source `parseAmount`: whole cents from the typed text, never through a float. */
function parseCents(text: string): number | null {
  if (!/^\d{1,9}(?:\.\d{0,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}
/** Source `splitDonation` (store.ts): each fee rounded to the nearest cent, the cause gets the rest. Salapi's fee is one of 2%,
 *  rounded once, on every kind of cause (Ariq, 24 and 25 Dec 2026). */
function splitDonation(cents: number, organizerFeeBps: number) {
  const share = (bps: number) => Math.round(cents * bps / 10_000);
  const salapi = share(SALAPI_BPS);
  const organizerFee = share(Math.min(Math.max(organizerFeeBps, 0), ORGANIZER_FEE_MAX_BPS));
  return { donation: cents, salapi, organizerFee, campaignReceives: cents - salapi - organizerFee };
}
/** Cause v2 goals are net: funding closes once what the cause keeps reaches the goal. So "if the goal is
 *  reached" starts from the smallest donated total whose split leaves the goal, in whole cents. */
function splitForNetGoal(goalCents: number, organizerFeeBps: number) {
  const keepBps = 10_000 - SALAPI_BPS - Math.min(Math.max(organizerFeeBps, 0), ORGANIZER_FEE_MAX_BPS);
  let gross = Math.ceil(goalCents * 10_000 / keepBps);
  while (splitDonation(gross, organizerFeeBps).campaignReceives < goalCents) gross += 1;
  while (gross > goalCents && splitDonation(gross - 1, organizerFeeBps).campaignReceives >= goalCents) gross -= 1;
  return splitDonation(gross, organizerFeeBps);
}
const dateInDays = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const httpsLink = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !!url.hostname;
  } catch { return false; }
};
function initials(name: string) {
  const words = name.replace(/^@/, "").split(/[\s_.]+/).filter(Boolean);
  return (words.length > 1 ? words.map(word => word[0]).join("") : words[0] ?? "").slice(0, 2).toUpperCase();
}

type Photo = { name: string; url: string; kind: "image" | "video"; file?: File };
// Photos are re-encoded on this device (lib/ui/campaign-photo-preparation.ts), so HEIC counts, and so does a file with
// no type at all, which some phone pickers send. The explicit list (not image/*) makes iOS hand over a JPEG copy.
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
const isPhotoFile = (file: File) => file.type === "" || PHOTO_TYPES.includes(file.type);
const MEDIA_ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif,video/mp4,video/webm,video/quicktime";
const PROOF_VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime"];
const VIDEO_MAX_BYTES = 50 * 1024 * 1024;
type StageDraft = { title: string; amountCents: number | null; amountText?: string; dueDate: string };
const blankStages = (): StageDraft[] => Array.from({ length: STAGES_MIN }, () => ({ title: "", amountCents: null, dueDate: "" }));
const NO_PARTNER: CausePartner = { name: "", line: "", website: "", logo: "" };
/** K13: a budget row as typed, quantity and unit price kept as text like the goal. */
type BudgetDraft = { item: string; qty: string; unit: string };
/** Whole pieces: the field keeps a typed decimal mark, so the digits after it never join the count ("1,5" is 1, not 15). */
const budgetQty = (text: string) => /^\d{1,5}\.?$/.test(text) ? parseInt(text, 10) : 0;
/** A row's finished line, "blank" when nothing is typed (it is left out), or null while it is half filled. */
function budgetLineOf(row: BudgetDraft): CauseBudgetLine | "blank" | null {
  const item = row.item.trim();
  if (!item && !row.qty && !row.unit) return "blank";
  const qty = budgetQty(row.qty);
  const unitCents = parseCents(row.unit) ?? 0;
  return item && qty >= 1 && qty <= CAUSE_BUDGET_QTY_MAX && unitCents >= 1 ? { item, qty, unitCents } : null;
}
type SavedDraft = Extract<Awaited<ReturnType<typeof causeV1ReadDraft>>, { ok: true }>;
const instant = (value: unknown) => {
  const date = typeof value === "string" && value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date : null;
};
const timeOfDay = (date: Date) => `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
const withDueDates = (stages: StageDraft[], dues: Array<Date | null>) =>
  stages.map((stage, index) => { const due = dues[index]; return due && !stage.dueDate ? { ...stage, dueDate: isoDay(due) } : stage; });

/** A saved draft as the form shows it: the page's server read draws it on the first paint, the open action fills it in
 *  otherwise. Its end and stage dates stay instants, turned into the phone's own day only once the page is in the
 *  browser (server UTC and phone can sit on different days, React #418). */
function savedDraftForm(saved: SavedDraft) {
  const form = saved.formData && typeof saved.formData === "object" ? saved.formData as Record<string, unknown> : {};
  const text = (key: string) => typeof form[key] === "string" ? form[key] as string : undefined;
  const photos = Array.isArray(saved.publicMedia) ? saved.publicMedia.flatMap((value, index) => {
    const file = value && typeof value === "object" ? value as Record<string, unknown> : {};
    if (typeof file.url !== "string" || (file.type !== "image" && file.type !== "video")) return [];
    return [{ name: `${file.type === "image" ? "Cause photo" : "Cause video"} ${index + 1}`, url: file.url, kind: file.type, file: undefined } as Photo];
  }) : [];
  const cover = (Array.isArray(saved.publicMedia) ? saved.publicMedia : [])
    .find(value => value && typeof value === "object" && (value as Record<string, unknown>).cover === true) as Record<string, unknown> | undefined;
  const savedStages = Array.isArray(form.stages)
    ? form.stages.map(value => value && typeof value === "object" ? value as Record<string, unknown> : {}) : undefined;
  const stages = savedStages?.map((stage, index): StageDraft => {
    const amountCents = typeof stage.amountCents === "number" && stage.amountCents > 0 ? stage.amountCents : null;
    return { title: typeof stage.title === "string" ? stage.title : `Stage ${index + 1}`, amountCents,
      amountText: amountCents === null ? "" : (amountCents / 100).toFixed(2), dueDate: "" };
  });
  const beneficiaryKind = text("beneficiaryKind");
  const savedKey: unknown = "routeKey" in saved ? saved.routeKey : undefined;
  const routeKey: CreateRouteKey | undefined = savedKey === "v2" || savedKey === "v3" || savedKey === "v4" ? savedKey : undefined;
  return {
    routeKey,
    title: text("title"), story: text("story"), category: text("category") || undefined,
    beneficiaryKind: beneficiaryKind === undefined ? undefined : beneficiaryKindOf(beneficiaryKind),
    beneficiaryName: text("beneficiaryName"), location: text("location"), about: text("about"), links: text("links"),
    goal: typeof form.goalCents === "number" && form.goalCents > 0 ? (form.goalCents / 100).toFixed(2) : undefined,
    deadline: instant(form.fundingDeadline),
    fee: typeof form.organizerFeeBps === "number" ? form.organizerFeeBps / 100 : undefined,
    recurring: typeof form.recurring === "boolean" ? form.recurring : undefined,
    stages, stageDues: savedStages?.map(stage => instant(stage.dueAt)) ?? [],
    budget: (parseCauseBudget(form.budget) ?? []).map((line): BudgetDraft => ({ item: line.item, qty: String(line.qty),
      unit: `${Math.floor(line.unitCents / 100)}.${String(line.unitCents % 100).padStart(2, "0")}` })),
    partner: parseCausePartner(form.partner) ?? NO_PARTNER,
    photos, mainPhotoUrl: typeof cover?.url === "string" ? cover.url : photos.find(photo => photo.kind === "image")?.url ?? null,
    proofFiles: Array.isArray(saved.beneficiaryProofs) ? saved.beneficiaryProofs.flatMap((value, index) => {
      const file = value && typeof value === "object" ? value as Record<string, unknown> : {};
      return typeof file.url === "string" ? [{ name: `Beneficiary proof ${index + 1}`, url: file.url,
        kind: typeof file.mimeType === "string" && file.mimeType.startsWith("video/") ? "video" as const : "image" as const }] : [];
    }) : [],
    mediaReady: typeof saved.status === "string" && ["media_uploaded", "prepared", "submitted", "failed", "published"].includes(saved.status),
    pending: saved.status === "submitted",
    transactionLink: typeof saved.transactionHash === "string" ? `https://stellar.expert/explorer/testnet/tx/${saved.transactionHash}` : "",
  };
}

function CategoryArt({ name, size = 20 }: { name: string; size?: number }) {
  const art = Object.hasOwn(PROTOTYPE_CATEGORY_ASSETS, name) ? PROTOTYPE_CATEGORY_ASSETS[name] : undefined;
  // eslint-disable-next-line @next/next/no-img-element
  if (art) return <img className={styles.categoryArt} src={art} alt="" width={size} height={size} style={{ width: size, height: size }} />;
  const Icon = CATEGORY_ICONS[name as keyof typeof CATEGORY_ICONS];
  return Icon ? <Icon size={Math.min(size, 24)} aria-hidden="true" /> : null;
}

/** Where the dropdown goes: the screen's width less 16 px a side (source `menuPlace`). */
function menuPlace(trigger: HTMLElement | null): { width: number; offset: number } | undefined {
  const frame = trigger?.closest<HTMLElement>(".sl-app-frame");
  const main = trigger?.closest<HTMLElement>("#app-content");
  if (!trigger || !frame || !main || !frame.offsetWidth) return undefined;
  const scale = frame.getBoundingClientRect().width / frame.offsetWidth;
  const screen = main.getBoundingClientRect();
  return { width: screen.width / scale - 32, offset: -((trigger.getBoundingClientRect().left - screen.left) / scale - 16) };
}

/** Source CategoryButton, `look="field"`: the form's Category field opening search over the categories in a
 *  three-column grid, each its drawing over its name. A tap picks one and closes it. */
function CategoryPicker({ id, value, onChange, label, c }: { id: string; value: string; onChange: (name: string) => void; label: (name: string) => string; c: CauseOrganizerCopy }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  // Set by a tap in the grid, so the new choice blurs in then; a draft read in changes it in place.
  const [picked, setPicked] = useState(false);
  const [trigger, mount] = useState<HTMLButtonElement | null>(null);
  const toggle = (next: boolean) => { setOpen(next); if (!next) setQuery(""); };
  useBackCloses(open, () => toggle(false));
  const place = open ? menuPlace(trigger) : undefined;
  const match = query.trim().toLocaleLowerCase();
  const shown = CATEGORIES.filter(name => !match || [name, label(name)].some(text => text.toLocaleLowerCase().includes(match)));
  return <Popover.Root open={open} onOpenChange={toggle}>
    <Popover.Trigger ref={mount} id={id} className={styles.categoryTrigger} aria-label={c("Category: {category}. Change", { category: label(value) })}>
      <span key={value} className={styles.categoryValue} data-picked={picked || undefined}><CategoryArt name={value} />{label(value)}</span>
      <RiArrowDownSLine size={20} aria-hidden="true" className={styles.categoryChevron} />
    </Popover.Trigger>
    <Popover.Portal container={trigger?.closest<HTMLElement>(".sl-app-frame") ?? undefined}>
      <Popover.Content aria-label={c("Cause categories")} className={styles.categoryMenu} align="start" sideOffset={8} alignOffset={place?.offset}
        collisionPadding={{ top: 16, bottom: 16, left: 0, right: 0 }} collisionBoundary={trigger?.closest<HTMLElement>("#app-content") ?? undefined}
        style={{ width: place?.width }}>
        <label className={styles.categorySearch}>
          <RiSearchLine size={18} aria-hidden="true" />
          <input type="search" placeholder={c("Search categories")} aria-label={c("Search categories")} autoComplete="off"
            value={query} onChange={event => setQuery(event.target.value)} />
          {query !== "" && <button type="button" aria-label={c("Clear search")} onClick={() => setQuery("")}><RiCloseCircleFill size={18} aria-hidden="true" /></button>}
        </label>
        {shown.length > 0 ? <div className={styles.categoryGrid} role="radiogroup" aria-label={c("Cause categories")}>
          {shown.map(name => <button key={name} type="button" role="radio" aria-checked={value === name} className={styles.categoryCell}
            onClick={() => { setPicked(true); onChange(name); toggle(false); }}>
            <span className={styles.categoryCellArt} aria-hidden="true"><CategoryArt name={name} size={32} /></span>
            <span className={styles.categoryCellName}>{label(name)}</span>
          </button>)}
        </div> : <p className={styles.categoryNoMatch} role="status">{c("No category matches “{search}”.", { search: query.trim() })}</p>}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}

/** `id`: the field names this line as its description, so it is read out with the field and not again on every keystroke. */
function FieldHint({ children, tone, id }: { children: ReactNode; tone?: "error" | "ok"; id?: string }) {
  return <p id={id} className={styles.fieldHint} data-tone={tone} role={tone === "error" && !id ? "alert" : undefined}>
    <RiInformationFill size={16} aria-hidden="true" /><span>{children}</span>
  </p>;
}

/** A hint and the error that takes its place. Both keep their room, so nothing below moves when they swap, whatever the
 *  language or the width; only the one shown is read out. */
function HintOrError({ wrong, hint, error }: { wrong: boolean; hint: string; error: string }) {
  return <span className={styles.either}><span data-off={wrong || undefined}>{hint}</span><span data-off={!wrong || undefined}>{error}</span></span>;
}

function isoDay(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function DatePicker({ id, value, min, max, onChange, c, tag, describedBy }: { id: string; describedBy?: string; value: string; min: string; max: string; onChange: (value: string) => void; c: CauseOrganizerCopy; tag: string }) {
  const selected = value ? new Date(`${value}T12:00:00`) : undefined;
  const [open, setOpen] = useState(false);
  useBackCloses(open, () => { setOpen(false); document.getElementById(id)?.focus({ preventScroll: true }); });
  const [month, setMonth] = useState(() => { const initial = selected ?? new Date(`${min}T12:00:00`); return new Date(initial.getFullYear(), initial.getMonth(), 1); });
  const root = useRef<HTMLDivElement>(null);
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cellCount = first.getDay() + days > 35 ? 42 : 35;
  const minDate = new Date(`${min}T12:00:00`);
  const maxDate = new Date(`${max}T12:00:00`);
  const previousMonth = new Date(month.getFullYear(), month.getMonth() - 1, 1);
  const nextMonth = new Date(month.getFullYear(), month.getMonth() + 1, 1);
  const atMinMonth = previousMonth < new Date(minDate.getFullYear(), minDate.getMonth(), 1);
  const atMaxMonth = nextMonth > new Date(maxDate.getFullYear(), maxDate.getMonth(), 1);
  const pickerTag = tag === "en-GB" ? "en-US" : tag;
  const weekdays = useMemo(() => Array.from({ length: 7 }, (_, day) => new Date(2026, 10, 1 + day).toLocaleDateString(pickerTag, { weekday: "short" }).slice(0, 2)), [pickerTag]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);

  const monthTitle = month.toLocaleDateString(pickerTag, { month: "long", year: "numeric" });
  return <div className={styles.picker} ref={root}>
    <button id={id} type="button" className={styles.pickerTrigger} aria-haspopup="dialog" aria-expanded={open} aria-describedby={describedBy} onClick={() => { const initial = selected ?? minDate; setMonth(new Date(initial.getFullYear(), initial.getMonth(), 1)); setOpen(value => !value); }}>
      <span>{selected?.toLocaleDateString(tag, { day: "numeric", month: "short", year: "numeric" }) ?? c("Select date")}</span><CalendarBlank size={18} aria-hidden="true" />
    </button>
    {open && <div className={styles.calendarPopover} role="dialog" aria-label={c("Choose a date")}>
      <div className={styles.calendarHeader}>
        <strong>{monthTitle}</strong>
        <button type="button" aria-label={c("Previous month")} disabled={atMinMonth} onClick={() => setMonth(previousMonth)}><CaretLeft size={17} /></button>
        <button type="button" aria-label={c("Next month")} disabled={atMaxMonth} onClick={() => setMonth(nextMonth)}><CaretRight size={17} /></button>
      </div>
      <div className={styles.calendarGrid} role="grid" aria-label={monthTitle}>
        {weekdays.map((day, index) => <span key={`${day}-${index}`} className={styles.weekday} role="columnheader">{day}</span>)}
        {Array.from({ length: cellCount }, (_, index) => {
          const day = index - first.getDay() + 1;
          if (day < 1 || day > days) return <span key={index} className={styles.emptyDay} aria-hidden="true" />;
          const date = new Date(month.getFullYear(), month.getMonth(), day, 12);
          const iso = isoDay(date);
          const disabled = iso < min || iso > max;
          const isSelected = !!selected && iso === value;
          return <button key={iso} type="button" role="gridcell" aria-label={date.toLocaleDateString(pickerTag, { dateStyle: "full" })} aria-selected={isSelected} disabled={disabled} data-selected={isSelected || undefined} onClick={() => { onChange(iso); setOpen(false); }}>{day}</button>;
        })}
      </div>
    </div>}
  </div>;
}

function TimePicker({ id, value, onChange, c }: { id: string; value: string; onChange: (value: string) => void; c: CauseOrganizerCopy }) {
  const [open, setOpen] = useState(false);
  useBackCloses(open, () => { setOpen(false); document.getElementById(id)?.focus({ preventScroll: true }); });
  const [time, setTime] = useState(value.split(":"));
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);
  const openPicker = () => { setTime(value.split(":")); setOpen(current => !current); };
  return <div className={`${styles.picker} ${styles.timePicker}`} ref={root}>
    <button id={id} type="button" className={styles.pickerTrigger} aria-haspopup="dialog" aria-expanded={open} onClick={openPicker}><span>{value}</span><Clock size={18} aria-hidden="true" /></button>
    {open && <div className={styles.timePopover} role="dialog" aria-label={c("Choose funding end time")}>
      <div className={styles.timeColumns}>
        {(["Hour", "Minute"] as const).map((label, column) => <div key={label}>
          <p>{c(label)}</p>
          <div className={styles.timeOptions} role="group" aria-label={c(label)}>
            {Array.from({ length: column === 0 ? 24 : 60 }, (_, index) => String(index).padStart(2, "0")).map(item => <button key={item} type="button" aria-pressed={time[column] === item} onClick={() => setTime(current => column === 0 ? [item, current[1]] : [current[0], item])}>{item}</button>)}
          </div>
        </div>)}
      </div>
      <button className={styles.timeDone} type="button" onClick={() => { onChange(time.join(":")); setOpen(false); }}>{c("Done")}</button>
    </div>}
  </div>;
}

/** Source `kyc-row`: the identity check, its note, and Verify / View / Try again, or a check once approved. */
function KycRow({ kyc, c, busy, onAction, gate, tone }: { kyc: CauseKycView; c: CauseOrganizerCopy; busy: boolean; onAction: () => void; tone?: "error";
  /** `required`: Continue waits for an approved check. `soon`: Didit is not connected yet, so no check can start. */
  gate?: "required" | "soon" }) {
  const soon = !!gate && causeKycSoon(kyc, gate === "required");
  const note = soon ? CAUSE_KYC_SOON_NOTE : gate === "required" ? { ...CAUSE_KYC_NOTE, ...KYC_REQUIRED_NOTE }[kyc] : CAUSE_KYC_NOTE[kyc];
  return <div className={styles.kyc} data-kyc={kyc} data-done={kyc === "approved" || undefined}>
    <span><strong>{c("Identity check (KYC)")}</strong><small id="beneficiary-kyc-hint" data-tone={tone}>{c(note)}</small></span>
    {kyc === "approved" ? <RiCheckboxCircleFill size={24} className={styles.kycDone} aria-label={c(CAUSE_KYC_LABEL.approved)} />
      : <button id="beneficiary-kyc" type="button" aria-describedby="beneficiary-kyc-hint" disabled={busy || kyc === "loading" || soon} onClick={onAction}>{busy ? c("Saving…") : c(CAUSE_KYC_ACTION[kyc])}</button>}
  </div>;
}

async function previewCoverDataUrl(file: File) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 720 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) { bitmap.close(); throw new Error("Could not resize cover image."); }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error("Could not save cover image.")), "image/jpeg", 0.7));
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Could not save cover image."));
    reader.onerror = () => reject(new Error("Could not save cover image."));
    reader.readAsDataURL(blob);
  });
}

/** The launched screen, the source's `/create/live/:id`, under the deployment the cause launched on (`v2-N`, `v3-N`). */
/** The deployment a cause is created on: Cause v2's v2 (XLM), v3 (USDC) or v4 (USDC, K14 split claims), or Cause v5
 *  (USDC, withdrawn by the organizer: no stages, no rating, no escrow release). */
type CreateRouteKey = "v2" | "v3" | "v4" | "v5";
const causeV2LivePath = (id: string, key: CreateRouteKey = "v2") => `/create/live/${key}-${encodeURIComponent(id)}`;
/** useSyncExternalStore for a DOM node that is there for the page's life: nothing to subscribe to. */
const noStore = () => () => {};
/** Btn's own transition plus opacity: the action eases to full strength as the step becomes ready, not in one jump. */
const CTA_MOTION = { transition: "scale 150ms ease-out, background .18s, box-shadow .18s, opacity 200ms ease-out" };
const GUEST_SESSION_ERROR = "Sign in to start a cause.";
/** Step 2's KYC notes for the owner's 13 Dec 2026 rule (mockup C2) once Didit is connected and locks Continue; before,
 *  CAUSE_KYC_SOON_NOTE. Each says what happens next here: CAUSE_KYC_NOTE speaks of payouts, which is Manage's side. */
const KYC_REQUIRED_NOTE = {
  none: "Required to start a cause. Continue opens once it is approved. It takes a few minutes.",
  pending: "Under review. Your draft is saved, and Continue opens once it is approved.",
  approved: "Identity check passed. You can continue.",
  retry: "One more try is needed. Continue opens once it is approved.",
  rejected: "Not approved, so this account can't start a cause for now. Tap View to see what you can do.",
} as const satisfies Partial<Record<CauseKycView, string>>;
const NO_WALLET_ERROR = "Your personal Testnet wallet is not ready. Set it up before confirming a transaction.";

export default function PrototypeCreateCauseScreen({ live = false, initialRecurring = false, contractId = null, version = 1, initialCategory = null,
  deploymentKey = "v2", initialDraft = null, initialKyc = null, kycRequired = false }: { live?: boolean; initialRecurring?: boolean; contractId?: string | null; version?: 1 | 2; initialCategory?: string | null;
  /** Where this account creates (the page's currentCauseDeployment): `v2` (XLM), `v3`, `v4` (USDC; v4 = K14 split claims) or `v5`
   *  (SALAPI_CAUSE_V5 names the account). Every action names its contract. */
  deploymentKey?: CreateRouteKey;
  /** The started draft the link names and the identity check, as the page read them on the server, so a draft opened on
   *  a later step is drawn whole on the first paint and nothing moves when the session answers. */
  initialDraft?: SavedDraft | null; initialKyc?: CauseKycView | null;
  /** Didit is connected (the page's kycReady()): step 2 then needs an approved check before Continue (owner, 13 Dec 2026). */
  kycRequired?: boolean } = {}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { locale } = useT();
  const c = useMemo(() => causeOrganizerCopy(locale), [locale]);
  const scrolled = useScrolled();
  // The web version on a computer (owner, 16 Dec 2026): the form and Back / Continue in one card on the left, the cause's
  // Galeri card as it is typed on the right (PrototypeCreateCauseScreen.module.css [data-web-create]). Same steps, checks,
  // draft and words as the phone, which keeps its pinned bar.
  const web = useWebView();
  const actionsInCard = useWebLayoutShown();
  const tag = causeDateTag(locale);
  const categoryLabel = (name: string) => causeCategoryLabel(locale, name);
  // Cause v2-WASM actions name the deployment the page resolved (`contractId`); confirm and reconcile find theirs on the
  // saved review and draft row [C1], so they take no contract.
  const v2Contract = contractId ?? undefined;
  const [restored] = useState(() => initialDraft ? savedDraftForm(initialDraft) : null);
  // A resumed launch still confirming on another deployment (a draft submitted before the switch, [C23]) keeps that one's
  // actions and words until it settles.
  const [launchedKey, setLaunchedKey] = useState<CreateRouteKey>(restored?.routeKey ?? deploymentKey);
  // Cause v5 shares the wizard, the draft and the uploads; its launch has its own actions, and its words its own terms:
  // one time only, nothing held for a rating, the fee counted when the organizer withdraws.
  const v5 = launchedKey === "v5";
  const createActions = useMemo(() => ({
    saveDraft: version === 2 ? (ownerId: unknown, draftId: unknown, form: unknown) => causeV2SaveDraft(ownerId, draftId, form, v2Contract)
      : (ownerId: unknown, draftId: unknown, form: unknown) => causeV1SaveDraft(ownerId, draftId, form, contractId),
    createUploadTickets: version === 2 ? (ownerId: unknown, draftId: unknown, publicFiles: unknown, proofFiles: unknown, acknowledged: unknown) =>
      causeV2CreateUploadTickets(ownerId, draftId, publicFiles, proofFiles, acknowledged, v2Contract) : (ownerId: unknown, draftId: unknown,
      publicFiles: unknown, proofFiles: unknown, acknowledged: unknown) => causeV1CreateUploadTickets(ownerId, draftId, publicFiles, proofFiles, acknowledged, contractId),
    finalizeMedia: version === 2 ? (ownerId: unknown, draftId: unknown, coverIndex: unknown) => causeV2FinalizeMedia(ownerId, draftId, coverIndex, v2Contract)
      : (ownerId: unknown, draftId: unknown, coverIndex: unknown) => causeV1FinalizeMedia(ownerId, draftId, coverIndex, contractId),
    preparePublish: version === 2 ? (ownerId: unknown, draftId: unknown) => causeV2PreparePublish(ownerId, draftId, v2Contract)
      : (ownerId: unknown, draftId: unknown) => causeV1PreparePublish(ownerId, draftId, contractId),
    confirmPublish: version === 2 ? causeV2ConfirmPublish : (intentId: string) => causeV1ConfirmPublish(intentId, contractId),
    reconcilePublish: version === 2 ? causeV2ReconcilePublish : (ownerId: unknown, draftId: unknown) => causeV1ReconcilePublish(ownerId, draftId, contractId),
    cancelPublish: version === 2 ? causeV2CancelPublish : (intentId: string) => causeV1CancelPublish(intentId, contractId),
    ...(v5 ? { preparePublish: causeV5PrepareCreate, confirmPublish: causeV5ConfirmCreate, reconcilePublish: causeV5ReconcileCreate, cancelPublish: causeV5CancelCreate } : {}),
  }), [contractId, v2Contract, version, v5]);
  const previewQuery = live ? "" : searchParams.toString();
  const [recurringSetup] = useState(() => recurringCampaignPreviewSetup(previewQuery));
  const requestedDraftId = searchParams.get("draft") ?? searchParams.get("draftId") ?? "";
  const back = useGoBack("/");
  const drawnDraftId = initialDraft?.draftId ?? null;
  const [step, setStep] = useState(() => {
    if (restored?.pending) return 5;
    const requestedStep = Number(searchParams.get("step"));
    return Number.isInteger(requestedStep) && requestedStep >= 1 && requestedStep <= 5
      ? requestedStep : recurringSetup?.step ?? 1;
  });
  const [enter, setEnter] = useState<"forward" | "back" | undefined>(undefined);
  // The fields that may show an error: left with something in them, or still needed when Continue was pressed. Nothing is
  // an error before that.
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const checkFields = (ids: string[]) => setChecked(current => ids.every(id => current.has(id)) ? current : new Set([...current, ...ids]));
  // "Edit" on the review opens one step; that step then saves straight back to the review (source `fromReview`).
  const [fromReview, setFromReview] = useState(false);
  const [title, setTitle] = useState(restored?.title ?? (live ? "" : "A library for our barangay"));
  const [story, setStory] = useState(restored?.story ?? (live ? "" : "Our barangay kids need a quiet place to read after school. Funds buy shelves, books and lights."));
  const startCategory = () => {
    const requested = initialCategory ?? searchParams.get("category");
    return CATEGORIES.includes(requested ?? "") ? requested! : "Community";
  };
  const [category, setCategory] = useState(() => restored?.category ?? startCategory());
  const [beneficiaryKind, setBeneficiaryKind] = useState<BeneficiaryKind | "">(restored?.beneficiaryKind ?? "");
  // Create opens empty; the account's newest started draft is offered on it as "Continue" (owner decision 9 Dec 2026).
  const [unfinished, setUnfinished] = useState<CauseCreateUnfinished | null>(null);
  // Set by the first keystroke in the title or story: the draft on offer is read out once, not again each time the
  // fields are emptied and the offer comes back.
  const [typed, setTyped] = useState(false);
  const [beneficiaryName, setBeneficiaryName] = useState(restored?.beneficiaryName ?? (live ? "" : "Barangay San Roque reading room"));
  const [location, setLocation] = useState(restored?.location ?? (live ? "" : "Quezon City, PH"));
  const [about, setAbout] = useState(restored?.about ?? (live ? "" : "Forty children use the hall after school. I volunteer there on weekends."));
  const [links, setLinks] = useState(restored?.links ?? "");
  const [payout, setPayout] = useState(live ? "" : "meis_family");
  const [wallet, setWallet] = useState<string | null>(null);
  const [proofFiles, setProofFiles] = useState<Photo[]>(restored?.proofFiles ?? []);
  const [photos, setPhotos] = useState<Photo[]>(restored?.photos ?? []);
  const [goal, setGoal] = useState(restored?.goal ?? (live ? "" : recurringSetup?.goal ?? "862.07"));
  // The default end date is the phone's own date + 30 days. Server (UTC) and phone can sit on different days, so it
  // is set once the page is in the browser, never during render (React #418 otherwise).
  // A draft drawn from the server read gets its own end and stage days here too.
  const [endDate, setEndDate] = useState("");
  const [endTime, setEndTime] = useState("18:00");
  const [recurringPicked, setRecurring] = useState(restored?.recurring ?? (recurringSetup !== null || initialRecurring));
  const recurring = recurringPicked && !v5;
  const [stages, setStages] = useState<StageDraft[]>(restored?.stages ?? recurringSetup?.stages ?? (initialRecurring ? blankStages() : []));
  const [budget, setBudget] = useState<BudgetDraft[]>(restored?.budget ?? []);
  const [partner, setPartner] = useState<CausePartner>(restored?.partner ?? NO_PARTNER);
  // The logo as picked, shown in a preview (no account) where nothing is uploaded; live, partner.logo is the stored copy.
  const [previewLogo, setPreviewLogo] = useState("");
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoError, setLogoError] = useState("");
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const deadline = restored?.deadline;
      setEndDate(current => current || (deadline ? isoDay(deadline) : dateInDays(30)));
      if (deadline) setEndTime(timeOfDay(deadline));
      if (restored?.stageDues.some(Boolean)) setStages(current => withDueDates(current, restored.stageDues));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [restored]);
  const [fee, setFee] = useState(restored?.fee ?? 5);
  const [photoIssue, setPhotoIssue] = useState("");
  const [proofIssue, setProofIssue] = useState("");
  const [mainPhotoUrl, setMainPhotoUrl] = useState<string | null>(restored?.mainPhotoUrl ?? null);
  const [done, setDone] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  // The fee header's i and each fee row's i (owner, 13 Dec 2026: as on Donate's review): the organizer story at that row's slide.
  const [feeStory, setFeeStory] = useState<keyof typeof organizerStoryStart | null>(null);
  const feeRowInfo = (key: "organizer" | "platform" | "cause", label: string) => <button className={styles.feeInfo} type="button"
    aria-label={label} aria-haspopup="dialog" onClick={() => setFeeStory(key)}><RiInformationFill size={16} aria-hidden="true" /></button>;
  const [persistError, setPersistError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [ownerId, setOwnerId] = useState<string | null>(null);
  const [draftId, setDraftId] = useState<string | null>(initialDraft?.draftId ?? null);
  const [intentId, setIntentId] = useState<string | null>(null);
  const [launchSummary, setLaunchSummary] = useState("");
  // A USDC launch's own note (DESIGN [C26]): the payout wallet can't receive USDC yet, or is not on Stellar yet. Not a block.
  const [launchNote, setLaunchNote] = useState("");
  const [liveError, setLiveError] = useState("");
  const [pendingPublish, setPendingPublish] = useState(restored?.pending ?? false);
  const [transactionLink, setTransactionLink] = useState(restored?.pending ? restored.transactionLink : "");
  const [mediaReady, setMediaReady] = useState(restored?.mediaReady ?? false);
  const [sessionReady, setSessionReady] = useState(!live);
  const [kyc, setKyc] = useState<CauseKycView>(initialKyc ?? (live ? "loading" : "none"));
  // The phone frame (the Continue bar's home) and the sheets' layer, read as the screen renders in the browser (none on
  // the server). Set from a mount effect they waited, on a direct load, behind the session action Create starts as it
  // mounts, so Continue and its "Connecting…" were missing until the wallet was ready.
  const frame = useSyncExternalStore(noStore, () => document.querySelector<HTMLElement>(".sl-app-frame"), () => null);
  const portalHost = useSyncExternalStore(noStore, () => document.getElementById("phone-layer") ?? document.body, () => null);
  const objectUrls = useRef(new Set<string>());
  // Create's opening read: one Server Action per mount, applied by the effect run still mounted (lib/ui/once-per-mount).
  const opening = useRef<OncePerMount<Awaited<ReturnType<typeof causeCreateOpen>> | null> | null>(null);
  const draftPath = (id: string, draftStep: number) => {
    const path = causeV1DraftPath(id, draftStep);
    return version === 1 ? `${path}&version=v1` : path;
  };

  useEffect(() => {
    const urls = objectUrls.current;
    return () => { for (const url of urls) URL.revokeObjectURL(url); };
  }, []);

  useEffect(() => {
    if (!live) return;
    // One Server Action for the session, the draft and a first empty draft: three calls ran one after another.
    return applyOncePerMount(opening, async () => contractId
      ? await causeCreateOpen(version, contractId, requestedDraftId, initialRecurring)
      : null, opened => {
      if (!opened) {
        setLiveError(`Cause v${version} is not configured on this server.`);
        setSessionReady(true);
        return;
      }
      const session = opened.session;
      if (!session.ok) {
        setLiveError(session.error);
        setSessionReady(true);
        return;
      }
      setOwnerId(session.ownerId);
      setPayout(session.username ?? "");
      setWallet(session.walletAddress);
      let savedDraft: Extract<Awaited<ReturnType<typeof causeV1ReadDraft>>, { ok: true }> | null = null;
      if ("requested" in opened) {
        const saved = opened.requested;
        if (!saved.ok) {
          setLiveError(saved.error);
          setSessionReady(true);
          return;
        }
        savedDraft = saved;
      } else if ("latest" in opened) {
        const latest = opened.latest;
        if (!latest.ok) {
          setLiveError(latest.error);
          setSessionReady(true);
          return;
        }
        savedDraft = latest.draft;
      }
      // A draft the page already drew from its server read keeps what is on screen (and anything typed since).
      if (savedDraft && savedDraft.draftId !== drawnDraftId) {
        const saved = savedDraft;
        const restoredForm = savedDraftForm(saved);
        const savedKey = restoredForm.routeKey ?? deploymentKey;
        setLaunchedKey(savedKey);
        if (saved.status === "published" && typeof saved.campaignId === "string" && version === 2) {
          router.replace(causeV2LivePath(saved.campaignId, savedKey));
          return;
        }
        setDraftId(saved.draftId);
        if (restoredForm.title !== undefined) setTitle(restoredForm.title);
        if (restoredForm.story !== undefined) setStory(restoredForm.story);
        if (restoredForm.category !== undefined) setCategory(restoredForm.category);
        if (restoredForm.beneficiaryKind !== undefined) setBeneficiaryKind(restoredForm.beneficiaryKind);
        if (restoredForm.beneficiaryName !== undefined) setBeneficiaryName(restoredForm.beneficiaryName);
        if (restoredForm.location !== undefined) setLocation(restoredForm.location);
        if (restoredForm.about !== undefined) setAbout(restoredForm.about);
        if (restoredForm.links !== undefined) setLinks(restoredForm.links);
        if (restoredForm.goal !== undefined) setGoal(restoredForm.goal);
        if (restoredForm.deadline) {
          setEndDate(isoDay(restoredForm.deadline));
          setEndTime(timeOfDay(restoredForm.deadline));
        }
        if (restoredForm.fee !== undefined) setFee(restoredForm.fee);
        if (restoredForm.recurring !== undefined) setRecurring(restoredForm.recurring);
        if (restoredForm.stages) setStages(withDueDates(restoredForm.stages, restoredForm.stageDues));
        setBudget(restoredForm.budget);
        setPartner(restoredForm.partner);
        setPhotos(restoredForm.photos);
        setMainPhotoUrl(restoredForm.mainPhotoUrl);
        setProofFiles(restoredForm.proofFiles);
        setMediaReady(restoredForm.mediaReady);
        if (saved.status === "published" && typeof saved.campaignId === "string") {
          setCreatedId(saved.campaignId);
          setDone(true);
        } else if (restoredForm.pending) {
          setPendingPublish(true);
          setStep(5);
          if (restoredForm.transactionLink) setTransactionLink(restoredForm.transactionLink);
        }
      } else if ("created" in opened && opened.created) {
        // Create opened on an empty form, saved into an unstarted draft or a new one; a started draft is only offered.
        const created = opened.created;
        if (!created.ok) setLiveError(created.error);
        else setDraftId(created.draftId);
        setUnfinished(opened.unfinished ?? null);
      }
      setSessionReady(true);
    });
  }, [live, requestedDraftId, initialRecurring, contractId, version, createActions, router, deploymentKey, drawnDraftId]);

  // A guest whose session ended after the page was served goes to sign in, and comes back here.
  useEffect(() => {
    if (!live || !sessionReady || ownerId || liveError !== GUEST_SESSION_ERROR) return;
    const next = searchParams.toString() ? `/create?${searchParams.toString()}` : "/create";
    router.replace(`/signin?${new URLSearchParams({ next })}`);
  }, [live, sessionReady, ownerId, liveError, router, searchParams]);

  // The identity check is read from the server-verified Didit status route, never from client state. What Salapi already
  // knows (`saved`) shows first: a state the page read on the server (a draft opened on step 2) is drawn as it is, else
  // the read starts as the page opens, beside the session read, and is shown once that session names the account. Then
  // Didit itself is asked, unless the check has passed; while it is being decided, step 2 asks again by itself.
  const kycFromServer = !!initialKyc && initialKyc !== "unavailable";
  const kycRead = useRef<ReturnType<typeof readCauseKyc> | null>(null);
  const showKyc = useCallback((result: Awaited<ReturnType<typeof readCauseKyc>>) =>
    // A state already on the screen stays when a later read fails.
    setKyc(shown => result !== "guest" && result !== "unavailable" ? result : shown === "loading" ? "unavailable" : shown), []);
  useEffect(() => {
    if (live && !kycFromServer && !kycRead.current) kycRead.current = readCauseKyc(fetch, undefined, true);
  }, [live, kycFromServer]);
  useEffect(() => {
    if (!live || !ownerId || initialKyc === "approved") return;
    let active = true;
    void (async () => {
      if (!kycFromServer) {
        const saved = await (kycRead.current ?? readCauseKyc(fetch, undefined, true));
        kycRead.current = null;
        if (!active) return;
        if (saved !== "unavailable") showKyc(saved);
        if (saved === "approved" || saved === "guest") return;
      }
      const result = await readCauseKyc(fetch);
      if (active) showKyc(result);
    })();
    return () => { active = false; };
  }, [live, ownerId, initialKyc, kycFromServer, showKyc]);
  useGrowingPoll(() => readCauseKyc(fetch).then(showKyc), live && !!ownerId && step === 2 && kyc === "pending");

  useEffect(() => {
    if (!live || !sessionReady || !draftId) return;
    // Compared with the address bar itself: useSearchParams can lag a replaceState, and a stale "step=1" there matched
    // the step Back returned to, so the address stayed at step 2 and a reload opened step 2 (17 Dec 2026 check).
    const current = window.location.search.slice(1);
    const params = new URLSearchParams(current);
    params.delete("draftId");
    params.set("draft", draftId);
    params.set("step", String(step));
    const next = params.toString();
    // The address only records the draft and step for a reload or a return link; the page's server part reads neither,
    // so the browser history is updated in place (Next keeps useSearchParams in step) without a server round trip.
    if (next !== current) window.history.replaceState(window.history.state, "", `/create?${next}`);
  }, [live, sessionReady, draftId, step, router, searchParams]);

  useEffect(() => {
    document.getElementById("app-content")?.scrollTo({ top: 0 });
  }, [step]);

  useBackCloses(reviewOpen && !pendingPublish, () => { if (!saving) void closeLaunchReview(); });
  useBackCloses(feeStory !== null, () => setFeeStory(null));
  useEffect(() => {
    if (!feeStory) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setFeeStory(null); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [feeStory]);

  const validTitle = title.trim().length >= 3;
  // The limits are bytes on Stellar (lib/text-bytes.ts), so a title inside the character count can still be too long.
  const titleTooLong = textBytes(title.trim()) > TITLE_LIMIT;
  const validStory = story.trim().length >= STORY_MIN;
  const targetCents = parseCents(goal) ?? 0;
  const validGoal = targetCents >= 100;
  const daysUntilEnd = endDate ? Math.max(1, Math.ceil((new Date(`${endDate}T00:00:00`).getTime() - new Date(`${dateInDays(0)}T00:00:00`).getTime()) / 86_400_000)) : null;
  const photoCount = photos.filter(photo => photo.kind === "image").length;
  const mainPhotoIndex = mainPhotoUrl ? photos.findIndex(photo => photo.url === mainPhotoUrl && photo.kind === "image") : -1;
  const effectiveMainPhotoIndex = mainPhotoIndex >= 0 ? mainPhotoIndex : photos.findIndex(photo => photo.kind === "image");
  const stagesTotal = stages.reduce((sum, stage) => sum + (stage.amountCents ?? 0), 0);
  /** What a stage still needs, field by field. `typed`: that field holds something, so its line shows while it is typed. */
  const stageNeeds = (stage: StageDraft, index: number) => {
    const title = stage.title.trim(), tooLong = textBytes(title) > STAGE_TITLE_MAX;
    const needed: Array<{ id: string; typed: boolean; text: string }> = [];
    if (title.length < 2 || tooLong) needed.push({ id: `stage-title-${index}`, typed: tooLong, text: tooLong
      ? c("This is a little too long. Shorten it by a few words. Letters with accents and emoji take more space.") : c("Use at least 2 characters.") });
    if ((stage.amountCents ?? 0) < 100) needed.push({ id: `stage-amount-${index}`, typed: stage.amountCents !== null, text: c("Enter $1 or more.") });
    if (!stage.dueDate || stage.dueDate <= dateInDays(0)) needed.push({ id: `stage-due-${index}`, typed: !!stage.dueDate, text: c("Pick a day after today.") });
    else if (index > 0 && stage.dueDate < stages[index - 1].dueDate) needed.push({ id: `stage-due-${index}`, typed: true,
      text: c("Stage {n} is due before stage {previous}. Pick a later day.", { n: index + 1, previous: index }) });
    return needed;
  };
  const stagesNeeds = recurring ? stages.map(stageNeeds) : [];
  const stageFieldsFilled = stages.length >= STAGES_MIN && !stagesNeeds.flat().length;
  const stagesTyped = stages.some(stage => stage.amountCents !== null);
  const stagesAllAmounts = stages.every(stage => stage.amountCents !== null);
  const stageSum: { text: string; tone?: "ok" | "error" } = !validGoal ? { text: c("Enter a goal first. The stages add up to it.") }
    : stagesTotal === targetCents ? { text: c("The stages add up to the goal, {goal}.", { goal: money(targetCents) }), tone: "ok" }
      : stagesTotal > targetCents ? { text: c("The stages add up to {total}, {over} over the goal.", { total: money(stagesTotal), over: money(stagesTotal - targetCents) }), tone: "error" }
        : { text: stagesTyped ? c("{total} of {goal} in stages. {left} left.", { total: money(stagesTotal), goal: money(targetCents), left: money(targetCents - stagesTotal) })
          : c("The stages must add up to the goal, {goal}.", { goal: money(targetCents) }), tone: stagesAllAmounts ? "error" : undefined };
  const updateStage = (index: number, patch: Partial<StageDraft>) => setStages(current => current.map((stage, at) => at === index ? { ...stage, ...patch } : stage));
  const budgetRows = budget.map(budgetLineOf);
  const budgetLines = budgetRows.filter((row): row is CauseBudgetLine => row !== null && row !== "blank");
  const budgetTotal = causeBudgetTotal(budgetLines);
  const budgetHalf = budgetRows.includes(null);
  // K13 (Ariq, 20 Dec 2026): optional, but once a line is filled the lines add up exactly to the goal before Continue.
  const validBudget = !budgetHalf && (!budgetLines.length || budgetTotal === targetCents);
  // Whole lines that miss the goal: the last one's price is where the total is put right, so that field is the one marked.
  const budgetOffLine = validGoal && !budgetHalf && !validBudget ? budgetRows.map(row => row !== "blank").lastIndexOf(true) : -1;
  const updateBudget = (index: number, patch: Partial<BudgetDraft>) => setBudget(current => current.map((row, at) => at === index ? { ...row, ...patch } : row));
  const validKind = beneficiaryKind !== "";
  const validName = beneficiaryName.trim().length >= 2;
  const validPlace = location.trim().length >= 2;
  const validLink = !links.trim() || httpsLink(links.trim());
  // K7 (Ariq, 20 Dec 2026): optional; a partner needs a name, and its website, when given, a full https:// link.
  const partnerValue = parseCausePartner(partner);
  const partnerTyped = !!(partner.name.trim() || partner.line.trim() || partner.website.trim() || partner.logo || previewLogo);
  const partnerNameMissing = partnerTyped && partner.name.trim().length < 2;
  const partnerLinkBad = !!partner.website.trim() && !httpsLink(partner.website.trim());
  const validPartner = partnerValue !== undefined && !partnerNameMissing;
  /** What steps 1 to 4 still need, by the id of each field, first to last. Continue, Save and Launch wait for these and
   *  nothing else, so none of them can stop without a field to name. A launch asks for the identity check on the server. */
  const needs = [
    [(!validTitle || titleTooLong) && "create-title", !validStory && "create-story", !category && "create-category"],
    [!validKind && "beneficiary-kinds", live && !payout && "beneficiary-account", step === 2 && kycRequired && kyc !== "approved" && "beneficiary-kyc",
      !validName && "beneficiary-name", !validPlace && "beneficiary-location", !validLink && "beneficiary-links",
      !validPartner && (partnerNameMissing || !partnerLinkBad) && "partner-name", partnerLinkBad && "partner-website"],
    [photoCount < MEDIA_MIN && "cause-photo-add"],
    [!validGoal && "cause-goal", !validBudget && "cause-budget-lines", ...stagesNeeds.flat().map(need => need.id),
      recurring && stages.length < STAGES_MIN && "stage-add", recurring && stagesTotal !== targetCents && `stage-amount-${stages.length - 1}`],
  ].map(fields => fields.filter((id): id is string => typeof id === "string"));
  const wrong = (id: string) => checked.has(id) && needs.some(fields => fields.includes(id));
  const hintTone = (id: string) => wrong(id) ? "error" as const : undefined;

  function go(target: number) {
    setEnter(target > step ? "forward" : "back");
    setStep(target);
  }

  /** Continue on a step that still needs something: every such field says what, and the first one is opened. */
  function showNeeds(at: number) {
    const ids = needs[at - 1];
    flushSync(() => { checkFields(ids); if (at !== step) editStep(at); });
    const first = document.getElementById(ids[0]);
    const field = first?.matches("input,textarea,button") ? first
      : first?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? first?.querySelector<HTMLElement>("input,button");
    // In the middle of the form's own scroller (its card on a computer, the page on a phone), clear of the bars over its top
    // and bottom. scrollIntoView also moved the web layout's clipped window, which has no scrollbar to bring it back.
    const scroller = actionsInCard ? field?.closest(`.${styles.stepBody}`) : document.getElementById("app-content");
    if (field && scroller) {
      const box = field.getBoundingClientRect(), view = scroller.getBoundingClientRect();
      scroller.scrollTop += box.top + box.height / 2 - view.top - view.height / 2;
    }
    field?.focus({ preventScroll: true });
  }

  function formForSave() {
    const goalCents = parseCents(goal) ?? 0;
    const localDeadline = new Date(`${endDate}T${endTime}:00`);
    return { title, story, category, beneficiaryKind, beneficiaryName, location, about, links, payout,
      goalCents, fundingDeadline: Number.isFinite(localDeadline.getTime()) ? localDeadline.toISOString() : "",
      organizerFeeBps: Math.round(fee * 100), recurring, budget: budgetLines, partner: partnerValue ?? null,
      stages: recurring ? stages.map(stage => ({ title: stage.title, amountCents: stage.amountCents ?? 0,
        dueAt: stage.dueDate ? new Date(`${stage.dueDate}T12:00:00`).toISOString() : "" }))
        : [{ title: "One-time payout", amountCents: goalCents, dueAt: "" }] };
  }

  async function saveProgress() {
    if (!live) return true;
    if (!ownerId) { setLiveError(c("Sign in with your Salapi account to save this cause.")); return false; }
    // Signed in, but no draft could be opened: why is already on the screen, so it stays there.
    if (!draftId) return false;
    const saved = await createActions.saveDraft(ownerId, draftId, formForSave());
    if (!saved.ok) { setLiveError(saved.error); return false; }
    setDraftId(saved.draftId);
    setLiveError("");
    return true;
  }

  async function verifyIdentity() {
    if (!live) { router.push("/you/verify"); return; }
    if (saving) return;
    setSaving(true);
    const saved = await saveProgress();
    setSaving(false);
    if (!saved || !draftId) return;
    const returnTo = draftPath(draftId, step);
    router.push(`/you/kyc-tier?returnTo=${encodeURIComponent(returnTo)}`);
  }

  /** K7: the partner's logo, shrunk here (shrinkPhoto) and stored for this draft at once (public, as Create says). */
  async function pickPartnerLogo(file: File | undefined) {
    if (!file || logoBusy) return;
    setLogoError("");
    let logo: File;
    try { logo = await shrinkPhoto(file, { maxEdge: 512, maxBytes: 256 * 1024 }); }
    catch (failure) { setLogoError(c(photoProblemText(failure))); return; }
    if (!live) { setPreviewLogo(URL.createObjectURL(logo)); return; }
    if (!ownerId || !draftId) { setLogoError(c("Sign in before uploading cause photos.")); return; }
    setLogoBusy(true);
    const data = new FormData(); data.set("logo", logo);
    const result = await causeV2UploadPartnerLogo(ownerId, draftId, data, v2Contract)
      .catch(() => ({ ok: false as const, error: "The logo could not be uploaded. Try again." }));
    setLogoBusy(false);
    if (!result.ok) { setLogoError(causeOrganizerText(locale, result.error)); return; }
    setPartner(current => ({ ...current, logo: result.logo }));
  }
  const removePartnerLogo = () => { setPartner(current => ({ ...current, logo: "" })); setPreviewLogo(""); setLogoError(""); };
  const partnerLogoShown = partner.logo || previewLogo;

  async function uploadCauseMedia() {
    if (!live || mediaReady) return true;
    if (!ownerId || !draftId) { setLiveError(c("Sign in before uploading cause photos.")); return false; }
    if ([...photos, ...proofFiles].some(file => !file.file)) {
      setLiveError(c("This saved cause already has photos. Add three new photos and upload them together to replace its gallery."));
      return false;
    }
    // Photos of any size are shrunk here, one at a time, before they are sent; videos go as they are. A file with no
    // type (some phone pickers send none) is read as a photo, so it is never uploaded unshrunk with its metadata.
    const shrink = async (files: File[]) => {
      const out: File[] = [];
      for (const file of files) out.push(file.type.startsWith("video/") ? file : await shrinkPhoto(file));
      return out;
    };
    let publicFiles: File[], proofUploads: File[];
    try {
      publicFiles = await shrink(photos.map(photo => photo.file).filter((file): file is File => !!file));
      proofUploads = await shrink(proofFiles.map(photo => photo.file).filter((file): file is File => !!file));
    } catch (failure) { setLiveError(c(photoProblemText(failure))); return false; }
    const tickets = await createActions.createUploadTickets(ownerId, draftId,
      publicFiles.map(file => ({ type: file.type, size: file.size })),
      proofUploads.map(file => ({ type: file.type, size: file.size })), true);
    if (!tickets.ok) { setLiveError(tickets.error); return false; }
    const supabase = createSupabaseBrowser();
    const uploadGroup = async (bucket: string, files: File[], signed: typeof tickets.publicTickets) => {
      if (files.length !== signed.length) throw new Error(c("The cause upload details changed. Select the files again."));
      await Promise.all(files.map(async (file, index) => {
        const ticket = signed[index];
        const result = await supabase.storage.from(bucket).uploadToSignedUrl(ticket.path, ticket.token, file,
          { contentType: file.type, upsert: false });
        if (result.error) throw new Error(c("A cause file could not be uploaded. Try again."));
      }));
    };
    try {
      await uploadGroup("cause-campaign-v1-media", publicFiles, tickets.publicTickets);
      await uploadGroup("cause-campaign-v1-beneficiary-proof", proofUploads, tickets.proofTickets);
    } catch (error) {
      setLiveError(failureSentence(error, c("Cause files could not be uploaded.")));
      return false;
    }
    const coverIndex = photos.filter(photo => photo.kind === "image").findIndex(photo => photo.url === photos[effectiveMainPhotoIndex]?.url);
    const finalized = await createActions.finalizeMedia(ownerId, draftId, Math.max(0, coverIndex));
    if (!finalized.ok) { setLiveError(finalized.error); return false; }
    setMediaReady(true);
    setLiveError("");
    return true;
  }

  /** Continue, or Save back to the review: the step is saved first, and the photos step uploads its files. */
  async function saveStep(target: number) {
    if (needs[step - 1].length) { showNeeds(step); return; }
    if (!live) { setFromReview(false); go(target); return; }
    if (saving) return;
    setSaving(true);
    const saved = await saveProgress();
    const mediaSaved = saved && step === 3 ? await uploadCauseMedia() : saved;
    if (saved && mediaSaved) { setFromReview(false); go(target); }
    setSaving(false);
  }
  const continueStep = () => saveStep(Math.min(5, step + 1));
  const toReview = () => saveStep(5);
  const previous = () => {
    if (fromReview) { setFromReview(false); go(5); void saveProgress(); return; }
    if (step > 1) go(step - 1); else back();
  };
  const editStep = (at: number) => { setFromReview(true); go(at); };

  async function prepareLaunch() {
    // A draft opened on the preview with something missing or too long goes to the step that says so, not to a refused launch.
    const unfinishedStep = needs.findIndex(fields => fields.length) + 1;
    if (unfinishedStep) { showNeeds(unfinishedStep); return; }
    if (!live) { setReviewOpen(true); return; }
    if (saving || !ownerId || !draftId) return;
    setSaving(true);
    setLiveError("");
    const saved = await saveProgress();
    const mediaSaved = saved ? await uploadCauseMedia() : false;
    if (!saved || !mediaSaved) { setSaving(false); return; }
    const prepared = await createActions.preparePublish(ownerId, draftId);
    if (!prepared.ok) { setLiveError(prepared.error); setSaving(false); return; }
    setIntentId(prepared.intentId);
    if ("launch" in prepared && prepared.launch?.asset === "USDC") {
      // A USDC launch is exact: its goal is the typed USD, in USDC, with no quote. Worded in the reader's language, with
      // no XLM network fee (owner decision, 7 Dec 2026: a USDC organizer sees no XLM).
      const { launch } = prepared;
      setLaunchSummary(c(v5 ? "Launch “{title}” for @{payout}. Goal: {goal} in USDC. Organizer fee: {fee}."
        : "Launch “{title}” for @{payout}. Goal: {goal} net to the cause, in USDC. Organizer fee: {fee}.", {
        title: launch.title, payout: launch.payout, goal: money(launch.goalCents), fee: `${launch.organizerFeeBps / 100}%` }));
      setLaunchNote(launch.payoutNote ? causeUsdcLineText(locale, launch.payoutNote) : "");
    } else {
      setLaunchSummary(prepared.summary);
      setLaunchNote("");
    }
    setReviewOpen(true);
    setSaving(false);
  }

  function launched(campaignId: string, link: string, routeId?: string) {
    // Published on Stellar (confirm or reconcile answered ok). Counted once per cause in this tab (lib/analytics).
    trackOnce(`${routeId ?? ""}:${campaignId}`, "create_cause");
    if (version === 2) { router.replace(routeId ? `/create/live/${encodeURIComponent(routeId)}` : causeV2LivePath(campaignId, launchedKey)); return; }
    setCreatedId(campaignId);
    setTransactionLink(link);
    setPendingPublish(false);
    setReviewOpen(false);
    setDone(true);
  }

  async function confirmLaunch() {
    if (!live || !intentId || saving) return;
    setSaving(true);
    setLiveError("");
    const result = await createActions.confirmPublish(intentId);
    // A launched cause keeps "Confirming…" until its own page is there: the button never asks for the same launch again.
    if (!result.ok || version !== 2) setSaving(false);
    setIntentId(null);
    if (result.ok) launched(result.campaignId, result.link, result.routeId);
    else if ("pending" in result && result.pending) {
      setPendingPublish(true);
      setTransactionLink(result.link);
      setLiveError(result.error);
    } else {
      setLiveError(result.error);
      setReviewOpen(false);
    }
  }

  async function reconcileLaunch() {
    if (!live || !ownerId || !draftId || saving) return;
    setSaving(true);
    const result = await createActions.reconcilePublish(ownerId, draftId);
    if (result.ok) launched(result.campaignId, result.link, result.routeId);
    else {
      setLiveError(result.error);
      if ("pending" in result && result.pending) setTransactionLink(result.link);
      else {
        // It failed on a deployment that takes no new causes: the draft goes on as its copy on this one. Without that copy
        // (the check itself went wrong, or the launch is live after all) the screen stays with the launch that was sent.
        const elsewhere = launchedKey !== deploymentKey;
        const moved = elsewhere ? await causeV2ReadDraft(ownerId, draftId, v2Contract) : null;
        const form = moved?.ok && moved.status !== "published" ? savedDraftForm(moved) : null;
        if (moved?.ok && form && !form.routeKey) {
          setDraftId(moved.draftId);
          setLaunchedKey(deploymentKey);
          setPhotos(form.photos);
          setMainPhotoUrl(form.mainPhotoUrl);
          setProofFiles(form.proofFiles);
          setMediaReady(form.mediaReady);
          setPendingPublish(false);
        } else if (!elsewhere) setPendingPublish(false);
      }
    }
    setSaving(false);
  }

  async function closeLaunchReview() {
    if (intentId) await createActions.cancelPublish(intentId);
    setIntentId(null);
    if (!pendingPublish) setReviewOpen(false);
  }

  function addProofFiles(files: FileList | null) {
    if (!files?.length) return;
    const remaining = Math.max(0, 5 - proofFiles.length);
    const selected = Array.from(files);
    // Photos, plus one video at most (owner decision 9 Dec 2026), the same types and 50 MB limit as the cause's video.
    const usableVideos = selected.filter(file => PROOF_VIDEO_TYPES.includes(file.type) && file.size <= VIDEO_MAX_BYTES);
    const videos = usableVideos.slice(0, proofFiles.some(file => file.kind === "video") ? 0 : 1);
    const accepted = selected.filter(file => isPhotoFile(file) || videos.includes(file));
    setProofIssue(selected.some(file => PROOF_VIDEO_TYPES.includes(file.type) && file.size > VIDEO_MAX_BYTES) ? c("A video can be 50 MB at most.")
      : usableVideos.length > videos.length ? c("Add at most one proof video.")
        : accepted.length < selected.length ? c("Use JPEG, PNG, WebP or HEIC photos and MP4, WebM or QuickTime videos.") : "");
    const picked = accepted.slice(0, remaining).map(file => {
      const url = URL.createObjectURL(file);
      objectUrls.current.add(url);
      return { name: file.name, url, kind: file.type.startsWith("video/") ? "video" as const : "image" as const, file };
    });
    setProofFiles(current => [...current, ...picked].slice(0, 5));
    if (live) setMediaReady(false);
  }

  function removeProofFile(index: number) {
    const removed = proofFiles[index];
    if (removed) { URL.revokeObjectURL(removed.url); objectUrls.current.delete(removed.url); }
    setProofFiles(current => current.filter((_, at) => at !== index));
    if (live) setMediaReady(false);
  }

  function addCauseFiles(files: FileList | null) {
    if (!files?.length) return;
    const remaining = Math.max(0, MEDIA_MAX - photos.length);
    const selected = Array.from(files);
    const picked = selected.slice(0, remaining);
    const accepted = picked.filter(file => {
      if (isPhotoFile(file)) return true;
      if (file.type.startsWith("video/") && !["video/mp4", "video/webm", "video/quicktime"].includes(file.type)) return false;
      if (file.type.startsWith("video/") && file.size > 50 * 1024 * 1024) return false;
      return file.type.startsWith("video/");
    });
    const tooLarge = picked.some(file => file.type.startsWith("video/") && file.size > 50 * 1024 * 1024);
    const unsupported = accepted.length !== picked.length;
    setPhotoIssue(tooLarge ? c("A video can be 50 MB at most.") : unsupported ? c("Use JPEG, PNG, WebP or HEIC photos and MP4, WebM or QuickTime videos.") : selected.length > remaining ? c("You can add 7 files at most.") : "");
    const created = accepted.map(file => {
      const url = URL.createObjectURL(file);
      objectUrls.current.add(url);
      return { name: file.name, url, kind: file.type.startsWith("video/") ? "video" as const : "image" as const, file };
    });
    const next = [...photos, ...created].slice(0, MEDIA_MAX);
    setPhotos(next);
    if (live && created.length) setMediaReady(false);
    if (!mainPhotoUrl) setMainPhotoUrl(next.find(photo => photo.kind === "image")?.url ?? null);
  }

  const removePhoto = (index: number) => {
    const removed = photos[index];
    if (removed) { URL.revokeObjectURL(removed.url); objectUrls.current.delete(removed.url); }
    const next = photos.filter((_, at) => at !== index);
    setPhotos(next);
    if (live) setMediaReady(false);
    if (removed?.url === mainPhotoUrl) setMainPhotoUrl(next.find(photo => photo.kind === "image")?.url ?? null);
  };

  const feeBps = Math.round(fee * 100);
  const projection = validGoal ? live && version === 2 && !v5 ? splitForNetGoal(targetCents, feeBps) : splitDonation(targetCents, feeBps) : null;
  useOrganizerArt(!!projection);
  const feeLabel = `${fee.toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
  const finishLocalPreview = async () => {
    if (saving) return;
    setSaving(true);
    const id = `local-${Date.now().toString(36)}`;
    try {
      const coverFile = effectiveMainPhotoIndex >= 0 ? photos[effectiveMainPhotoIndex].file : undefined;
      const coverDataUrl = coverFile ? await previewCoverDataUrl(coverFile) : undefined;
      const saved = saveLocalPreviewCause({ id, title: title.trim(), category, story: story.trim(), beneficiaryName: beneficiaryName.trim(), location: location.trim(), targetCents, organizerFeePercent: fee, endDate, recurring, ...(recurring ? { stages: stages.map(stage => ({ title: stage.title.trim(), amountCents: stage.amountCents ?? 0, dueDate: stage.dueDate })) } : {}), coverDataUrl, photoNames: photos.map(photo => photo.name), createdAt: Date.now() });
      if (!saved) { setPersistError(true); setSaving(false); return; }
    } catch { setPersistError(true); setSaving(false); return; }
    setPersistError(false);
    setCreatedId(id);
    setReviewOpen(false);
    setSaving(false);
    setDone(true);
  };

  const kycChip = <CauseChip tone={CAUSE_KYC_TONE[kyc]}>{c(CAUSE_KYC_LABEL[kyc])}</CauseChip>;
  const nameHint = BENEFICIARY_KINDS.find(kind => kind.value === beneficiaryKind)?.hint ?? "Beneficiary name";
  const endsLabel = endDate ? `${new Date(`${endDate}T12:00:00`).toLocaleDateString(tag, { day: "numeric", month: "short", year: "numeric" })}, ${endTime}` : c("Not set");
  const reviewRows: Array<[string, string, number]> = [
    [c("Title"), title.trim(), 1],
    [c("Beneficiary"), beneficiaryName.trim() || c("Not set"), 2],
    [c("Location"), location.trim() || c("Not set"), 2],
    [c("Receives"), payout ? `@${payout}` : c("Not set"), 2],
    [c("Photos"), c(photos.length === 1 ? "{count} file" : "{count} files", { count: photos.length }), 3],
    [c("Target"), validGoal ? money(targetCents) : c("Not set"), 4],
    ...(v5 ? [] : [[c("Cause type"), recurring ? c("Recurring · {count} stages", { count: stages.length }) : c("One time"), 4] as [string, string, number]]),
    [c("Ends"), endsLabel, 4],
    [c("Organizer fee"), feeLabel, 4],
  ];

  if (done) {
    const causeHref = createdId ? live ? causeV1DetailPath(createdId) : `/cause/${createdId}` : YOUR_CAUSES_PATH;
    const coverSrc = effectiveMainPhotoIndex >= 0 ? photos[effectiveMainPhotoIndex].url : null;
    const deadline = new Date(`${endDate}T${endTime}:00`);
    return <CauseCreateLiveScreen causeHref={causeHref}
      link={typeof window === "undefined" ? causeHref : `${window.location.origin}${causeHref}`}
      title={title.trim()} category={category} coverSrc={coverSrc} summary={story.trim().slice(0, 160)}
      organizer={payout ? `@${payout}` : null} goalCents={validGoal ? targetCents : null}
      endsAt={Number.isFinite(deadline.getTime()) ? deadline.toISOString() : null}
      preview={!live} onEdit={!live ? () => { setDone(false); go(1); } : undefined} />;
  }

  const signInRequired = live && sessionReady && !ownerId;
  const stepName = c(v5 && step === 4 ? "Goal & fee" : STEP_NAMES[step - 1]);
  // While the session is read, the (disabled) action says so in its own fixed-height bar.
  const connectingLabel = live && !sessionReady ? c("Connecting your Salapi wallet…") : null;
  // The account's started draft is offered while the new form is still empty, so nothing typed here is left behind.
  const offerShown = !!unfinished && step === 1 && !title.trim() && !story.trim();
  /** A field's label row when the field may stay empty, as Budget and Partner NGO say it. */
  const optional = (label: ReactNode) => <div className={styles.budgetHead}>{label}<span>{c("Optional")}</span></div>;
  // The step's one action: in the phone's pinned bar, or in the web version's form card beside Back.
  const backInCard = actionsInCard && (step > 1 || fromReview);
  // It stays open while the step needs something: pressing it is how the organizer hears what (showNeeds).
  const waiting = live && (!sessionReady || saving || !ownerId);
  const action = step < 5 ? fromReview
    ? <Btn style={CTA_MOTION} disabled={waiting} onClick={() => void toReview()}>{saving ? c("Saving…") : connectingLabel ?? c("Save")}</Btn>
    : <Btn style={CTA_MOTION} trailing={connectingLabel ? undefined : Ico.chev({ c: "#fff" })} disabled={waiting} onClick={() => void continueStep()}>{saving ? c("Saving…") : connectingLabel ?? c("Continue")}</Btn>
    : pendingPublish ? <Btn style={CTA_MOTION} disabled={saving} onClick={() => void reconcileLaunch()}>{saving ? c("Checking…") : c("Check launch status")}</Btn>
      : <Btn style={CTA_MOTION} disabled={waiting} onClick={() => void prepareLaunch()}>{saving ? c("Preparing…") : connectingLabel ?? c("Launch cause")}</Btn>;
  // The photos beside the web form: the main banner first, then the other photos (a video is not in the card's story).
  const mainPhoto = photos[effectiveMainPhotoIndex];
  const previewPhotos = !actionsInCard ? [] : [mainPhoto, ...photos.filter(photo => photo !== mainPhoto)]
    .filter(photo => photo?.kind === "image").map(photo => photo.url);

  // The local-preview room filler sees this marker and leaves Create's intentional footer space empty.
  // Step 1 is one page (owner decision 8, 10 Dec 2026; data-one-page, app/globals.css); steps 2 to 5 scroll.
  return <div className={`${styles.screen} roomDoodleParityGuard sl-stagger`} data-one-page={step === 1 ? "" : undefined}
    data-web-wide={web ? "" : undefined} data-web-create={web ? "" : undefined}>
    {/* The title bar and the step bar float together over the page, with the app's blur behind them once it has
        scrolled (owner decision 9 Dec 2026: the source floats the title bar only, so the step bar scrolled away). */}
    <div className={styles.top} data-top-bar="" data-scrolled={scrolled}>
      <header className={styles.header}>
        {/* One Back at a time (owner, 17 Dec 2026: "Jadikan satu tombol back saja di Create cause"): on a computer, once the
            card has its Back (step 2 on, or back from the review), the title bar keeps only the button's room, so the
            title does not move between steps. The phone keeps this button on every step. */}
        {backInCard ? <span className={styles.backSlot} aria-hidden="true" /> : <IconButton ariaLabel={c("Back")} onClick={previous}>{Ico.back({})}</IconButton>}
        <h1>{c("Create cause")}</h1>
        {/* The account's started draft, offered in the title bar's own row so the form never moves or scrolls when it
            arrives (owner decision 8, 10 Dec 2026). A full load: Create reads its draft once, when it opens. Shown only
            while the new form is still empty, so nothing typed here is left behind. */}
        {offerShown && <button type="button" className={styles.draftButton}
          aria-label={unfinished.title ? `${c("Continue draft")}: ${unfinished.title}` : c("Continue draft")}
          title={unfinished.title ? c("You have an unfinished cause, “{title}”.", { title: unfinished.title }) : c("You have an unfinished cause.")}
          onClick={() => window.location.assign(draftPath(unfinished.draftId, 1))}>{c("Continue draft")}</button>}
      </header>
      <div className={styles.stepHeader} role="group" aria-label={`${c("Step {step} / {count}", { step, count: STEP_COUNT })}: ${stepName}`}>
        <div key={step} className={styles.stepCopy} data-enter={enter}>
          <span>{c("Step {step} / {count}", { step, count: STEP_COUNT })}</span>
          <strong>{stepName}</strong>
        </div>
        <div className={styles.progress} aria-hidden="true">
          {STEP_NAMES.map((name, index) => <span key={name} data-active={step > index || undefined} />)}
        </div>
      </div>
    </div>
    {signInRequired && liveError !== GUEST_SESSION_ERROR && <section className={styles.sessionNotice} role="alert">
      <p>{liveError ? causeOrganizerText(locale, liveError) : c("Create cause is unavailable")}</p>
      <button type="button" onClick={() => liveError === NO_WALLET_ERROR
        ? router.push(`/wallet/setup?${new URLSearchParams({ next: "/create" })}`)
        : liveError === OWN_KEY_ONLY ? router.push("/causes") : window.location.reload()}>
        {liveError === NO_WALLET_ERROR ? c("Set up your wallet") : liveError === OWN_KEY_ONLY ? c("Browse causes") : c("Try again")}
      </button>
    </section>}
    <>
      {live && liveError && !signInRequired && <p className={styles.error} role="alert">{causeOrganizerText(locale, liveError)}</p>}
      {/* Read out here; shown on the Continue button, so the form does not move up when the wallet is ready (owner's
          recording, 10 Dec 2026: the card jumped by this line's height). */}
      {/* One polite status line, there from the first paint so a change in it is read out: the connecting wallet, then
          the started draft on offer, once, until something is typed (the old card was a status; the header button alone
          said nothing). The button keeps the offer in its own name after that. */}
      <p className={styles.srOnly} role="status">{connectingLabel ?? (offerShown && !typed && unfinished ? unfinished.title
        ? c("You have an unfinished cause, “{title}”.", { title: unfinished.title }) : c("You have an unfinished cause.") : "")}</p>

      <WebColumn className={styles.webCard}>
      <div key={step} ref={takeTypedBefore} className={styles.stepBody} data-enter={enter}
        onBlur={event => { const { id, value } = event.target as Partial<HTMLInputElement>; if (id && value) checkFields([id]); }}>
      {step === 1 && <section className={styles.card} data-step="1">
        <h1>{c("Tell us what matters.")}</h1>
        <label htmlFor="create-title">{c("Cause title")}</label>
        <input id="create-title" aria-invalid={wrong("create-title") || undefined} aria-describedby="create-title-hint" maxLength={TITLE_LIMIT} value={title} placeholder={c("Name your cause")} onChange={event => { setTitle(event.target.value); setTyped(true); }} />
        <FieldHint id="create-title-hint" tone={hintTone("create-title")}>{titleTooLong ? c("This is a little too long. Shorten it by a few words. Letters with accents and emoji take more space.")
          : wrong("create-title") ? c("Use at least 3 characters.") : c("{count} / {max} characters", { count: title.length, max: TITLE_LIMIT })}</FieldHint>
        <label htmlFor="create-story">{c("The story")}</label>
        <textarea className={styles.story} id="create-story" aria-invalid={wrong("create-story") || undefined} aria-describedby="create-story-hint" maxLength={STORY_LIMIT} value={story} placeholder={c("What is it for, and who does it help?")} onChange={event => { setStory(event.target.value); setTyped(true); }} />
        <FieldHint id="create-story-hint" tone={hintTone("create-story")}>{c("{count} / {max} characters. Use at least {min}.", { count: story.length, max: STORY_LIMIT.toLocaleString("en-US"), min: STORY_MIN })}</FieldHint>
        <label htmlFor="create-category">{c("Category")}</label>
        <CategoryPicker id="create-category" value={category} onChange={setCategory} label={categoryLabel} c={c} />
      </section>}

      {step === 2 && <section className={styles.card} data-step="2">
        <h1 id="beneficiary-kind">{c("Who is it for?")}</h1>
        <p className={styles.sub} id="beneficiary-kinds-hint" data-tone={hintTone("beneficiary-kinds")}><HintOrError wrong={wrong("beneficiary-kinds")}
          hint={c("The one the help goes to. It can be a person, an organization or a community.")} error={c("Pick who the help goes to: a person, an organization or a community.")} /></p>
        <div id="beneficiary-kinds" className={`${styles.causeTypes} ${styles.beneficiaryKind}`} role="radiogroup" aria-labelledby="beneficiary-kind"
          aria-describedby="beneficiary-kinds-hint" aria-invalid={wrong("beneficiary-kinds") || undefined}>
          {BENEFICIARY_KINDS.map(kind => <button key={kind.value} type="button" role="radio" aria-checked={beneficiaryKind === kind.value}
            className={styles.causeType} onClick={() => setBeneficiaryKind(kind.value)}><span><strong>{c(kind.value)}</strong></span><i /></button>)}
        </div>
        <p className={styles.fieldLabel}>{c("Who receives the money")}</p>
        <div className={styles.recipient}>
          {!live ? <img className={styles.avatarImage} src="/prototype-causes/avatar-mei.png" alt="" /> // eslint-disable-line @next/next/no-img-element
            : <span className={styles.avatarInitials} aria-hidden="true">{payout ? initials(payout) : "?"}</span>}
          <span><strong>{payout ? `@${payout}` : c("No account yet")}</strong><small>{payout ? location.trim() || `@${payout}` : c("Set a Salapi username in your account.")}</small></span>
          {payout && <span className={styles.recipientChip}>{kycChip}</span>}
        </div>
        <FieldHint>{v5 ? c("Donations go to your own exchange when you withdraw. Your share goes to this Salapi account.") : c("Released funds go to your own Salapi account.")}</FieldHint>
        {live && sessionReady && ownerId && !payout && <p className={styles.hint} id="beneficiary-account-hint" data-tone={hintTone("beneficiary-account")}>{c("Set a Salapi username before launching.")} <button id="beneficiary-account" aria-describedby="beneficiary-account-hint" type="button" className={styles.inlineLink} onClick={() => router.push("/you")}>{c("Open your account")}</button></p>}
        <KycRow kyc={kyc} c={c} busy={live && saving} onAction={() => void verifyIdentity()} tone={hintTone("beneficiary-kyc")}
          gate={!live ? undefined : kycRequired ? "required" : "soon"} />
        <label htmlFor="beneficiary-name">{c("Name")}</label>
        <input id="beneficiary-name" maxLength={80} value={beneficiaryName} placeholder={c(nameHint)}
          aria-invalid={wrong("beneficiary-name") || undefined} aria-describedby="beneficiary-name-hint" onChange={event => setBeneficiaryName(event.target.value)} />
        {/* Always there, as step 1's lines are: it only changes colour, so no field below moves. */}
        <FieldHint id="beneficiary-name-hint" tone={hintTone("beneficiary-name")}>{c("Use at least 2 characters.")}</FieldHint>
        <label htmlFor="beneficiary-location">{c("Location")}</label>
        <input id="beneficiary-location" maxLength={60} value={location} placeholder={c("City and country")}
          aria-invalid={wrong("beneficiary-location") || undefined} aria-describedby="beneficiary-location-hint" onChange={event => setLocation(event.target.value)} />
        <FieldHint id="beneficiary-location-hint" tone={hintTone("beneficiary-location")}>{c("Use at least 2 characters.")}</FieldHint>
        {optional(<label htmlFor="beneficiary-about">{c("About them")}</label>)}
        <textarea className={styles.about} id="beneficiary-about" maxLength={400} value={about} placeholder={c("How do you know them, and what do they need?")} onChange={event => setAbout(event.target.value)} />
        {optional(<label htmlFor="beneficiary-links">{c("Links")}</label>)}
        <input id="beneficiary-links" inputMode="url" autoCapitalize="none" spellCheck={false} maxLength={240} value={links} placeholder={c("A website, a page or a news story")}
          aria-invalid={wrong("beneficiary-links") || undefined} aria-describedby="beneficiary-links-hint" onChange={event => setLinks(event.target.value)} />
        <FieldHint id="beneficiary-links-hint" tone={hintTone("beneficiary-links")}>{c("Use a full link that starts with https://")}</FieldHint>
        {/* K7 (Ariq, 20 Dec 2026): an optional partner NGO; the cause page shows it under the organizer, as named by them.
            No board for this form: the plainest fields, in step 2's own label, input and hint. */}
        {optional(<p className={styles.fieldLabel} id="partner-ngo">{c("Partner NGO")}</p>)}
        <div className={styles.partnerRow} role="group" aria-labelledby="partner-ngo">
          <span className={styles.partnerLogo}>
            {partnerLogoShown ? <>
              {/* eslint-disable-next-line @next/next/no-img-element -- the logo just picked, or Salapi's 256 px copy of it */}
              <img src={partnerLogoShown} alt="" width={64} height={64} />
              <button className={styles.removePhoto} type="button" aria-label={c("Remove the logo")} onClick={removePartnerLogo}>×</button>
            </> : <button className={styles.photoAdd} type="button" disabled={logoBusy} aria-busy={logoBusy || undefined}
              onClick={() => document.getElementById("partner-logo")?.click()}><RiAddLine size={18} aria-hidden="true" /><small>{logoBusy ? c("Saving…") : c("Logo")}</small></button>}
          </span>
          <span className={styles.partnerName}>
            <label htmlFor="partner-name">{c("NGO name")}</label>
            <input id="partner-name" maxLength={CAUSE_PARTNER_NAME_MAX} value={partner.name} autoComplete="organization"
              aria-invalid={wrong("partner-name") || undefined} aria-describedby={partnerNameMissing ? "partner-name-hint" : undefined} onChange={event => setPartner(current => ({ ...current, name: event.target.value }))} />
          </span>
        </div>
        <input id="partner-logo" className={styles.hiddenInput} type="file" accept="image/jpeg,image/png,image/webp"
          onChange={event => { void pickPartnerLogo(event.target.files?.[0]); event.currentTarget.value = ""; }} />
        {logoError && <p className={styles.error} role="alert">{logoError}</p>}
        {partnerNameMissing && <FieldHint id="partner-name-hint" tone={hintTone("partner-name")}>{c("Add the NGO's name, or clear the partner fields.")}</FieldHint>}
        <label htmlFor="partner-line">{c("One line about them")}</label>
        <input id="partner-line" maxLength={CAUSE_PARTNER_LINE_MAX} value={partner.line} placeholder={c("What they do for this cause")}
          onChange={event => setPartner(current => ({ ...current, line: event.target.value }))} />
        <label htmlFor="partner-website">{c("Website")}</label>
        <input id="partner-website" inputMode="url" autoCapitalize="none" spellCheck={false} maxLength={CAUSE_PARTNER_WEBSITE_MAX} value={partner.website}
          placeholder="https://" aria-invalid={wrong("partner-website") || undefined} aria-describedby="partner-website-hint" onChange={event => setPartner(current => ({ ...current, website: event.target.value }))} />
        <FieldHint id="partner-website-hint" tone={hintTone("partner-website")}>{c("Use a full link that starts with https://")}</FieldHint>
        <FieldHint>{c("Donors see it under your name, marked as named by you; Salapi does not check it. A logo is public once you add it.")}</FieldHint>
        {optional(<p className={styles.fieldLabel}>{c("Proof · {count} of 5", { count: proofFiles.length })}</p>)}
        <div className={styles.photoGrid} role="group" aria-label={c("Proof for the beneficiary")}>
          {proofFiles.map((file, index) => <div className={styles.photo} key={`${file.name}-${index}`}>
            {file.kind === "image" ? <MediaImg src={file.url} alt="" sizes="120px" maxWidth={384} /> : <video src={file.url} muted playsInline preload="metadata" aria-label={file.name} />}
            <button className={styles.removePhoto} type="button" aria-label={c("Remove {name}", { name: file.name })} onClick={() => removeProofFile(index)}>×</button>
          </div>)}
          {proofFiles.length < 5 && <button className={styles.photoAdd} type="button" onClick={() => document.getElementById("beneficiary-proof")?.click()}><RiAddLine size={20} aria-hidden="true" /><small>{c("Photo or video")}</small></button>}
        </div>
        <input id="beneficiary-proof" className={styles.hiddenInput} type="file" accept={MEDIA_ACCEPT} multiple onChange={event => { addProofFiles(event.target.files); event.currentTarget.value = ""; }} />
        {proofIssue && <p className={styles.error} role="alert">{proofIssue}</p>}
        <FieldHint>{c("A letter, a registration paper, or a photo or video that shows the need. 50 MB a video. Donors see it on the cause page.")}</FieldHint>
      </section>}

      {step === 3 && <section className={styles.card} data-step="3">
        <h1>{c("Show the cause.")}</h1>
        <p className={styles.sub}>{c("Photos and videos · {count} of {max}", { count: photos.length, max: MEDIA_MAX })}</p>
        <div className={styles.photoGrid} role="group" aria-label={c("Photos and videos of the cause")}>
        {photos.map((photo, index) => <div className={styles.photo} key={`${photo.name}-${index}`} data-main={index === effectiveMainPhotoIndex || undefined}>
          {photo.kind === "image" ? <MediaImg src={photo.url} alt="" sizes="120px" maxWidth={384} /> : <video src={photo.url} muted playsInline preload="metadata" aria-label={photo.name} />}
          <button className={styles.removePhoto} type="button" aria-label={c("Remove {name}", { name: photo.name })} onClick={() => removePhoto(index)}>×</button>
          {photo.kind === "image" ? index === effectiveMainPhotoIndex ? <span className={styles.photoMain}>{c("Main banner")}</span> : <button className={styles.photoMain} type="button" onClick={() => setMainPhotoUrl(photo.url)}>{c("Set as main")}</button> : null}
        </div>)}
        {photos.length < MEDIA_MAX && <button id="cause-photo-add" aria-describedby="cause-photo-add-hint" data-tone={hintTone("cause-photo-add")} className={styles.photoAdd} type="button" onClick={() => document.getElementById("cause-photos")?.click()}><RiAddLine size={20} aria-hidden="true" /><small>{c("Photo or video")}</small></button>}
        </div>
        <input id="cause-photos" className={styles.hiddenInput} type="file" accept={MEDIA_ACCEPT} multiple onChange={event => { addCauseFiles(event.target.files); event.currentTarget.value = ""; }} />
        {photoIssue && <p className={styles.error} role="alert">{photoIssue}</p>}
        <FieldHint id="cause-photo-add-hint" tone={hintTone("cause-photo-add")}>{c("Add at least 3 photos. A video is optional and does not count toward the 3. 7 files at most, 50 MB a video. The main banner is what donors see first.")}</FieldHint>
      </section>}

      {step === 4 && <section className={styles.card} data-step="4">
        <h1>{v5 ? c("Set the goal and your fee.") : c("Set the goal and the payout.")}</h1>
        <label htmlFor="cause-goal">{c("Goal amount · USD")}</label>
        <input id="cause-goal" className={styles.goalInput} inputMode="decimal" autoComplete="off" value={goal}
          aria-invalid={wrong("cause-goal") || undefined} aria-describedby="cause-goal-hint" onChange={amountChange(goal, text => { if (isAmountDraft(text)) setGoal(text); })} />
        <FieldHint id="cause-goal-hint" tone={hintTone("cause-goal")}><HintOrError wrong={goal !== "" && !validGoal || wrong("cause-goal")} error={c("Enter a goal of $1 or more.")}
          hint={v5 ? c("Donations stay open after the goal is reached.") : recurring ? c("The stages add up to the goal, so it is fixed after launch.") : c("You can change the goal after launch.")} /></FieldHint>
        {/* K13 (Ariq, 20 Dec 2026, board k13-phone-create): an optional budget whose lines add up to the goal. */}
        {optional(<p className={styles.fieldLabel} id="cause-budget">{c("Budget")}</p>)}
        {budget.length > 0 && <div className={styles.budgetTable} id="cause-budget-lines" role="group" aria-labelledby="cause-budget"
          aria-describedby={budgetHalf || budgetLines.length > 0 && validGoal ? "cause-budget-hint" : undefined}>
          <div className={styles.budgetRow} data-head="" aria-hidden="true"><span>{c("Item")}</span><span>{c("Qty")}</span><span>{c("Unit $")}</span><span>{c("Total")}</span></div>
          {budget.map((row, index) => {
            const line = budgetRows[index];
            const half = line === null && wrong("cause-budget-lines");
            const off = index === budgetOffLine && wrong("cause-budget-lines");
            const qty = budgetQty(row.qty);
            return <div className={styles.budgetRow} key={index}>
              <input aria-label={c("Item {n}", { n: index + 1 })} maxLength={CAUSE_BUDGET_ITEM_MAX} autoComplete="off" value={row.item}
                aria-invalid={half && !row.item.trim() || undefined} onChange={event => updateBudget(index, { item: event.target.value })} />
              <input aria-label={c("Quantity of item {n}", { n: index + 1 })} inputMode="numeric" autoComplete="off" value={row.qty}
                aria-invalid={half && (qty < 1 || qty > CAUSE_BUDGET_QTY_MAX) || undefined}
                onChange={amountChange(row.qty, text => { if (/^\d{0,5}\.?$/.test(text)) updateBudget(index, { qty: text }); }, null, 0)} />
              <input aria-label={c("Unit price of item {n}, in USD", { n: index + 1 })} inputMode="decimal" autoComplete="off" value={row.unit}
                aria-invalid={off || half && !((parseCents(row.unit) ?? 0) >= 1) || undefined} aria-describedby={off ? "cause-budget-hint" : undefined}
                onChange={amountChange(row.unit, text => { if (isAmountDraft(text)) updateBudget(index, { unit: text }); })} />
              <output>{line && line !== "blank" ? money(line.qty * line.unitCents) : ""}</output>
            </div>;
          })}
        </div>}
        {budget.length < CAUSE_BUDGET_LINES_MAX
          ? <button className={styles.addItem} type="button" onClick={() => setBudget(current => [...current, { item: "", qty: "", unit: "" }])}><RiAddLine size={18} aria-hidden="true" />{c("Add item")}</button>
          : <p className={styles.stagesMax}>{c("{max} items at most.", { max: CAUSE_BUDGET_LINES_MAX })}</p>}
        {budgetHalf ? <FieldHint id="cause-budget-hint" tone={hintTone("cause-budget-lines")}>{c("Fill in each line's item, quantity and unit price, or clear the line.")}</FieldHint>
          : budgetLines.length > 0 && validGoal ? <p className={styles.budgetSum} id="cause-budget-hint" data-tone={budgetTotal === targetCents ? "ok" : hintTone("cause-budget-lines")}>
            <span>{budgetTotal === targetCents ? <><RiCheckLine size={16} aria-hidden="true" />{c("Matches the {goal} goal", { goal: money(targetCents) })}</>
              : budgetTotal > targetCents ? c("{over} over the {goal} goal", { over: money(budgetTotal - targetCents), goal: money(targetCents) })
                : c("{left} short of the {goal} goal", { left: money(targetCents - budgetTotal), goal: money(targetCents) })}</span>
            <strong>{money(budgetTotal)}</strong></p> : null}
        {budget.length > 0 && <FieldHint>{v5 ? c("Donors see this table above your story. Fees come out of the goal, so give them a line.")
          : c("Donors see this table above your story. Receipts in Proof should match these lines.")}</FieldHint>}
        {!v5 && <><p className={styles.fieldLabel} id="cause-kind">{c("Cause type")}</p>
        <div className={styles.causeTypes} role="radiogroup" aria-labelledby="cause-kind">
          <button type="button" role="radio" aria-checked={!recurring} className={styles.causeType} onClick={() => setRecurring(false)}><span><strong>{c("One time")}</strong><small>{c("A single need, like a surgery.")}</small></span><i /></button>
          <button type="button" role="radio" aria-checked={recurring} className={styles.causeType} onClick={() => { setRecurring(true); setStages(current => current.length ? current : blankStages()); }}><span><strong>{c("Recurring")}</strong><small>{c("A need that comes back, like dialysis.")}</small></span><i /></button>
        </div></>}
        {recurring && <div className={styles.stages}>
          <p className={styles.fieldLabel} id="cause-stages">{live ? c("Payout stages") : "Planned payout stages · local preview"}</p>
          {!live && <p className={styles.recurringNotice} role="note">{RECURRING_CAMPAIGN_PREVIEW_NOTICE}</p>}
          <p className={styles.stagesIntro}>{live ? c("Split the goal into stages. Each stage is paid after donors rate its proof.") : "Set example amounts and target dates. This schedule does not create payouts."}</p>
          <div className={styles.stageList} role="group" aria-labelledby="cause-stages">
            {stages.map((stage, index) => {
              const previousDue = index > 0 ? stages[index - 1].dueDate : "";
              const tomorrow = dateInDays(1);
              const minDue = previousDue && previousDue > tomorrow ? previousDue : tomorrow;
              const amountText = stage.amountText ?? (stage.amountCents === null ? "" : (stage.amountCents / 100).toFixed(2));
              const need = stagesNeeds[index].find(field => field.typed || checked.has(field.id));
              const hintId = (id: string) => need?.id === id ? `${id}-hint` : undefined;
              return <fieldset className={styles.stageBlock} key={index}>
                <legend className={styles.srOnly}>{c("Stage {n}", { n: index + 1 })}</legend>
                <div className={styles.stageHeading}><span className={styles.stageNumber} aria-hidden="true">{c("Stage {n}", { n: index + 1 })}</span>{stages.length > STAGES_MIN && <button type="button" aria-label={c("Remove stage {n}", { n: index + 1 })} onClick={() => setStages(current => current.filter((_, at) => at !== index))}>{c("Remove")}</button>}</div>
                <label htmlFor={`stage-title-${index}`}>{c("Title")}</label>
                <input id={`stage-title-${index}`} aria-invalid={wrong(`stage-title-${index}`) || undefined} aria-describedby={hintId(`stage-title-${index}`)} maxLength={STAGE_TITLE_MAX} value={stage.title} placeholder={c("What this stage pays for")} onChange={event => updateStage(index, { title: event.target.value })} />
                <div className={styles.stageFields}>
                  <div><label htmlFor={`stage-amount-${index}`}>{c("Amount · USD")}</label><input id={`stage-amount-${index}`} inputMode="decimal" autoComplete="off" value={amountText} aria-invalid={wrong(`stage-amount-${index}`) || undefined} aria-describedby={hintId(`stage-amount-${index}`)} onChange={amountChange(amountText, text => {
                    if (isAmountDraft(text)) updateStage(index, { amountText: text, amountCents: parseCents(text) });
                  })} /></div>
                  <div><label htmlFor={`stage-due-${index}`}>{c("Due date")}</label><DatePicker id={`stage-due-${index}`} describedBy={hintId(`stage-due-${index}`)} min={minDue} max={dateInDays(730)} value={stage.dueDate} onChange={dueDate => updateStage(index, { dueDate })} c={c} tag={tag} /></div>
                </div>
                {need && <FieldHint id={`${need.id}-hint`} tone={hintTone(need.id)}>{need.text}</FieldHint>}
              </fieldset>;
            })}
          </div>
          {stages.length < STAGES_MAX ? <button id="stage-add" className={styles.addStage} type="button" onClick={() => setStages(current => [...current, { title: "", amountCents: null, dueDate: "" }])}><RiAddLine size={18} aria-hidden="true" />{c("Add stage")}</button> : <p className={styles.stagesMax}>{c("{max} stages at most.", { max: STAGES_MAX })}</p>}
          <FieldHint tone={stageSum.tone === "error" ? hintTone(`stage-amount-${stages.length - 1}`) : stageSum.tone}>{stageSum.text}</FieldHint>
        </div>}
        <div className={styles.dateGrid}><div><label htmlFor="cause-end">{c("Funding ends on")}</label><DatePicker id="cause-end" min={dateInDays(1)} max={dateInDays(365)} value={endDate} onChange={setEndDate} c={c} tag={tag} /></div><div><label htmlFor="cause-time">{c("At")}</label><TimePicker id="cause-time" value={endTime} onChange={setEndTime} c={c} /></div></div>
        {/* Its line is kept while the phone's date is read (a frame after mount), so the fee below does not move. */}
        <FieldHint>{daysUntilEnd === null ? " " : c(daysUntilEnd === 1 ? "{days} day from today." : "{days} days from today.", { days: daysUntilEnd })}</FieldHint>
        <div className={styles.feeHeader}>
          <label htmlFor="cause-fee">{c("Organizer fee")}</label>
          <button className={styles.feeInfo} type="button" aria-label={c("What is the organizer fee?")} aria-haspopup="dialog" onClick={() => setFeeStory("story")}><RiInformationFill size={16} aria-hidden="true" /></button>
          <output htmlFor="cause-fee" className={styles.feeValue}>{feeLabel}</output>
        </div>
        <input id="cause-fee" className={styles.range} type="range" min="0" max="5" step="0.5" value={fee} aria-valuetext={feeLabel} style={{ "--fill": `${fee * 20}%` } as CSSProperties} onChange={event => setFee(Number(event.target.value))} />
        <div className={styles.rangeLabels} aria-hidden="true"><span>0%</span><span>5%</span></div>
        <div className={styles.feeBox}>
          <strong>{c("If the goal is reached")}</strong>
          {projection ? <dl>
            <div><dt>{c("Donors give")}</dt><dd>{money(projection.donation)}<span className={styles.feeSlot} aria-hidden="true" /></dd></div>
            <div><dt>{c("Your organizer fee · {fee}", { fee: feeLabel })}</dt><dd>{money(projection.organizerFee)}{feeRowInfo("organizer", c("What is the organizer fee?"))}</dd></div>
            {/* Salapi's one fee, as on Donate, each row with Donate's i. */}
            <div><dt>{c("Salapi · 2%")}</dt><dd>{money(projection.salapi)}{feeRowInfo("platform", c("What is the platform fee?"))}</dd></div>
            <div className={styles.total}><dt>{c("The cause receives")}</dt><dd>{money(projection.campaignReceives)}{feeRowInfo("cause", c("What does the cause receive?"))}</dd></div>
          </dl> : <p>{c("Enter a goal to see what the fee comes to.")}</p>}
        </div>
        <FieldHint>{v5 ? c("You set the fee, from 0 to 5%. It comes out each time you withdraw, and donors see it before they give.")
          : c("You set the fee, from 0 to 5%. It comes out of each donation and donors see it before they give.")}</FieldHint>
        {recurring && !live && <p className={styles.recurringNotice} role="note">{RECURRING_CAMPAIGN_FEE_PREVIEW_NOTICE}</p>}
        <p className={styles.soft}>{v5 ? c("You can withdraw at any time. Your fee and tips open after you add photos of what the money bought.") : live || !recurring
          ? recurring ? c("Funds stay in escrow and leave it one stage at a time, each after donors rate your proof for that stage.") : c("Funds stay in escrow until donors rate your proof of delivery.")
          : "The schedule stays in this browser preview; no Testnet or production payout is created."}</p>
      </section>}

      {step === 5 && <>
        <p className={styles.reviewEyebrow}>{c("Preview · how donors will see it")}</p>
        <section className={styles.reviewCard}>
          <div className={styles.cover}>
            {effectiveMainPhotoIndex >= 0 ? <MediaImg src={photos[effectiveMainPhotoIndex].url} alt="" sizes="(max-width: 639px) 100vw, (pointer: coarse) 100vw, 390px" minWidth={384} /> : <span>{c("No photo yet")}</span>}
            <span className={styles.category} data-cat={category.toLowerCase().replace(/[^a-z]+/g, "-")}>{categoryLabel(category)}</span>
          </div>
          <div className={styles.reviewBody}>
            <h1 className="sl-cause-title">{title.trim() || c("Your cause title")}</h1>
            <div className={styles.organizer}>
              {!live ? <img className={styles.reviewAvatar} src="/prototype-causes/avatar-mei.png" alt="" /> // eslint-disable-line @next/next/no-img-element
                : <span className={styles.reviewInitials} aria-hidden="true">{payout ? initials(payout) : "?"}</span>}
              <span className={styles.organizerName}>{payout ? `@${payout}` : c("Organizer")}</span>
              {kycChip}
            </div>
            <p className={styles.reviewRaised}>$0.00 <span>{c("raised of {goal}", { goal: validGoal ? money(targetCents) : c("your goal") })}</span></p>
            <div className={styles.emptyProgress} />
            <p className={styles.reviewMeta}>{daysUntilEnd === null ? "\u00a0" : c(daysUntilEnd === 1 ? "No donors yet · {days} day left" : "No donors yet · {days} days left", { days: daysUntilEnd })}</p>
            <p className={styles.reviewStory}>{story.trim()}</p>
            {beneficiaryName.trim() && <p className={styles.reviewFor}>{c("For {who}", { who: [beneficiaryName.trim(), beneficiaryKind && c(beneficiaryKind)].filter(Boolean).join(" · ") })}</p>}
          </div>
        </section>
        <section className={styles.card} data-review>
          <h1 className={styles.reviewTitle}>{c("Check before you launch.")}</h1>
          {reviewRows.map(([label, value, at]) => <div key={label} className={styles.reviewRow}><span>{label}</span><span className={styles.reviewValue}><strong>{value}</strong><button type="button" aria-label={c("Edit {field}", { field: label.toLocaleLowerCase() })} onClick={() => editStep(at)}>{c("Edit")}</button></span></div>)}
        </section>
        {recurring && <section className={styles.card}>
          <div className={styles.stagesReviewHead}><h1>{c("Payout stages")}</h1><button type="button" aria-label={c("Edit payout stages")} onClick={() => editStep(4)}>{c("Edit")}</button></div>
          {!live && <><p className={styles.recurringNotice} role="note">{RECURRING_CAMPAIGN_PREVIEW_NOTICE}</p><p className={styles.recurringNotice} role="note">{RECURRING_CAMPAIGN_FEE_PREVIEW_NOTICE}</p></>}
          {live && <p className={styles.stagesExplainer}>{c("Each stage is paid after donors rate its proof.")}</p>}
          <CauseStageList>{stages.map((stage, index) => <CauseStageRow key={index} title={stage.title.trim() || c("Stage {n}", { n: index + 1 })}
            sub={stage.dueDate ? c("Due {date}", { date: causeDay(new Date(`${stage.dueDate}T12:00:00`), tag) }) : c("No due date yet")}
            right={<span className={styles.stageAmount}>{stage.amountCents === null ? c("Not set") : money(stage.amountCents)}</span>} />)}</CauseStageList>
          {stageFieldsFilled && validGoal && stagesTotal !== targetCents && <FieldHint tone="error">{c("The stages add up to {total}. The goal is {goal}.", { total: money(stagesTotal), goal: money(targetCents) })}</FieldHint>}
        </section>}
      </>}
      </div>
      {/* Back from step 2 on (step 1's back is the title bar's, which leaves Create), and Edit's way back to the review. */}
      {actionsInCard && <div className={styles.webActions}>
        {backInCard && <Btn kind="secondary" full={false} onClick={previous}>{c("Back")}</Btn>}
        {action}
      </div>}
      </WebColumn>

      {step === 1 && <div className={styles.powered}><PoweredByStellar /></div>}
    </>

    {frame && !actionsInCard && createPortal(<div className={styles.cta}>{action}</div>, frame)}
    {actionsInCard && <WebCreatePreview eyebrow={c("Preview · how donors will see it")} title={title.trim() || c("Your cause title")}
      category={categoryLabel(category)} categoryArt={<CategoryArt name={category} size={24} />} photos={previewPhotos}
      goalCents={validGoal ? targetCents : 0} daysLeft={daysUntilEnd ?? undefined} organizer={payout ? `@${payout}` : c("Organizer")} wallet={wallet}
      place={location.trim()} />}
    {portalHost && (reviewOpen || feeStory) && createPortal(<>
    {reviewOpen && <div className={styles.backdrop} role="presentation" onClick={event => { if (event.target === event.currentTarget && !pendingPublish) void closeLaunchReview(); }}>
        <Guarded className={styles.sheet} step={String(pendingPublish)} role="dialog" aria-modal="true" aria-labelledby="launch-confirm-title">
        <div className={styles.handle} /><h2 id="launch-confirm-title">{pendingPublish ? c("Checking your launch") : c("Launch cause?")}</h2>
        <p>{live ? pendingPublish ? c("The transaction was sent. Do not submit the cause again while its status is pending.") : c("Confirm the exact Testnet transaction and make the cause page public.") : c("This prototype flow is local only. No cause will be published and no funds will move.")}</p>
        {live && launchSummary && !pendingPublish && <p className={styles.hint}>{launchSummary}</p>}
        {live && launchNote && !pendingPublish && <p className={styles.hint} data-testid="cause-launch-usdc-note">{launchNote}</p>}
        {live && liveError && <p role="alert" className={styles.error}>{causeOrganizerText(locale, liveError)}</p>}
        {!live && persistError && <p role="alert" className={styles.error}>{c("Could not save this preview in the browser. Check local storage and try again.")}</p>}
        {live && pendingPublish && transactionLink && <a href={transactionLink} target="_blank" rel="noreferrer">{c("View pending transaction")}</a>}
        <Btn disabled={saving} onClick={() => live ? pendingPublish ? void reconcileLaunch() : void confirmLaunch() : void finishLocalPreview()}>{saving ? pendingPublish ? c("Checking…") : c("Confirming…") : live ? pendingPublish ? c("Check status") : c("Confirm launch") : c("Finish local preview")}</Btn>
        {!pendingPublish && <button type="button" onClick={() => live ? void closeLaunchReview() : setReviewOpen(false)}>{c("Go back")}</button>}
      </Guarded>
    </div>}
    {feeStory && <div className={styles.backdrop} role="presentation" onClick={event => { if (event.target === event.currentTarget) setFeeStory(null); }}>
      <section className={`${styles.sheet} ${styles.storySheet}`} role="dialog" aria-modal="true" aria-label={c("Organizer fee")}>
        <div className={styles.handle} />
        <PrototypeFeeStory slides={organizerFeeStory(c, v5)} start={organizerStoryStart[feeStory]} ariaLabel={c("Organizer fee")} onDone={() => setFeeStory(null)} />
      </section>
    </div>}
    </>, portalHost)}
  </div>;
}

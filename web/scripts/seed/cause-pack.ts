// The Cause v2 seed pack: types, the rules every cause must meet, and the exact /create form a cause becomes.
// Pure module (no I/O) so the pack test, the cover renderer and the seed script share one definition.
// Limits mirror the create wizard (components/screens/PrototypeCreateCauseScreen.tsx), the draft validator
// (lib/server/causeV1Drafts.ts parseDraftForm), the publish check (app/cause-v1-actions.ts checkedPayload) and
// the contract (contracts/cause-campaign-v2 `create`). Where the brief is stricter (title, goal, duration,
// stages), the brief's limit is used and the pipeline's limit is noted beside it.
import { CAUSE_CATEGORIES } from "../../lib/donate-catalog.ts";

export const SEED_COUNTRIES = ["ID", "PH", "VN"] as const;
export const BENEFICIARY_KINDS = ["Person", "Organization", "Community"] as const;

export const SEED_LIMITS = {
  causes: 24,
  perCategory: 2,
  titleMaxChars: 60, // brief; wizard and contract allow 90 bytes
  titleMinChars: 3,
  titleMaxBytes: 90,
  storyMinWords: 120,
  storyMaxWords: 220,
  storyMaxChars: 1500, // wizard/draft validator
  summaryMaxChars: 160,
  nameMaxChars: 80,
  kindMaxChars: 80,
  locationMaxChars: 60, // draft validator and catalog projection
  aboutMaxChars: 400,
  goalMinCents: 15_000, // brief: $150
  goalMaxCents: 600_000, // brief: $6,000
  fundingMinDays: 14, // brief; contract allows 1-365
  fundingMaxDays: 45,
  feeMaxBps: 500, // contract MAX_ORGANIZER_FEE_BPS, 0.5% steps
  feeStepBps: 50,
  stagesMin: 2, // contract MIN_STAGES
  stagesMax: 3, // brief; contract allows 6
  stageTitleMaxBytes: 40,
  stageMaxDays: 730, // contract MAX_STAGE_DAYS
  recurringMin: 4,
  recurringMax: 6,
  imagesPerCause: 3, // contract MIN_PHOTOS is 3 (max 7), so every cause needs a cover and two gallery images
} as const;

/** The title the wizard gives the single stage of a one-time cause (formForSave). */
export const ONE_TIME_STAGE_TITLE = "One-time payout";

export type SeedCountry = typeof SEED_COUNTRIES[number];
export type BeneficiaryKind = typeof BENEFICIARY_KINDS[number];
export type SeedStage = { title: string; amountCents: number; dueDays: number };
export type SeedCause = {
  slug: string;
  country: SeedCountry;
  title: string;
  category: string;
  summary: string;
  story: string;
  beneficiary: { kind: BeneficiaryKind; name: string; about: string };
  location: string;
  links: string;
  goalCents: number;
  budget: Array<{ item: string; cents: number }>;
  fundingDays: number;
  organizerFeeBps: number;
  recurring: boolean;
  stages?: SeedStage[];
  /** Paths relative to scripts/seed/. The first image is the cover. Code-drawn fallback when there are no photos. */
  images: string[];
  /** Gemini concept photos (photos/<slug>-{1,2,3}.jpg, 1500x1000 JPEG ≤ 400 KB) with their alt text. When present
   *  the seed uploads these instead of `images`. Cause metadata has no alt field, so alt stays in the pack. */
  photos?: SeedPhoto[];
};
export type SeedPhoto = { file: string; alt: string };

/** The files the seed uploads for a cause, cover first: its photos when it has them, else the drawn covers. */
export function causeImageFiles(cause: Pick<SeedCause, "images" | "photos">): string[] {
  return cause.photos?.length ? cause.photos.map(photo => photo.file) : cause.images;
}
/** Seed rule for photos (stricter than the app's 10 MB upload limit). */
export const SEED_PHOTO_MAX_BYTES = 400 * 1024;
export type CausePack = { schemaVersion: 1; network: "testnet"; note?: string; causes: SeedCause[] };

/** The draft form `/create` saves (PrototypeCreateCauseScreen `formForSave`), field for field. */
export type CauseDraftForm = {
  title: string; story: string; category: string; beneficiaryKind: string; beneficiaryName: string;
  location: string; about: string; links: string; payout: string; goalCents: number; fundingDeadline: string;
  organizerFeeBps: number; recurring: boolean;
  stages: Array<{ title: string; amountCents: number; dueAt: string }>;
};

const DAY_MS = 86_400_000;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const URL_LIKE = /https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|org|net|io|app|id|ph|vn|co)\b/i;

export const byteLength = (value: string) => new TextEncoder().encode(value).length;
export const wordCount = (value: string) => value.trim().split(/\s+/).filter(Boolean).length;

/** "$1,450" or "$2.40": how a whole-cent USD amount is written in a story. */
export function usd(cents: number): string {
  const whole = Math.floor(cents / 100).toLocaleString("en-US");
  return cents % 100 ? `$${whole}.${String(cents % 100).padStart(2, "0")}` : `$${whole}`;
}

/** The on-chain summary `/create` derives from the story (app/cause-v1-actions.ts summaryText). */
export function causeSummaryText(story: string): string {
  const bytes = new TextEncoder().encode(story).subarray(0, 280);
  let value = new TextDecoder().decode(bytes).replace(/�+$/g, "").trim();
  if (byteLength(value) < 40) value = story;
  return value;
}

function textProblems(label: string, value: unknown, min: number, max: number): string[] {
  if (typeof value !== "string") return [`${label} must be text`];
  const problems: string[] = [];
  if (value !== value.trim()) problems.push(`${label} has leading or trailing spaces`);
  if (value.length < min || value.length > max) problems.push(`${label} must be ${min}-${max} characters (has ${value.length})`);
  if (CONTROL.test(value)) problems.push(`${label} contains a control character`);
  return problems;
}

/** Every rule a cause must meet before it can be planned. Returns human-readable problems; empty means valid. */
export function validateCause(cause: SeedCause): string[] {
  const p: string[] = [];
  const at = (message: string) => p.push(`${cause.slug || "(no slug)"}: ${message}`);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(cause.slug ?? "") || cause.slug.length > 40) at("slug must be kebab-case, 40 characters at most");
  if (!SEED_COUNTRIES.includes(cause.country)) at("country must be ID, PH or VN");
  textProblems("title", cause.title, SEED_LIMITS.titleMinChars, SEED_LIMITS.titleMaxChars).forEach(at);
  if (typeof cause.title === "string" && byteLength(cause.title) > SEED_LIMITS.titleMaxBytes) at("title is longer than 90 bytes");
  if (!CAUSE_CATEGORIES.includes(cause.category)) at(`category "${cause.category}" is not a create-wizard category`);
  textProblems("summary", cause.summary, 40, SEED_LIMITS.summaryMaxChars).forEach(at);
  if (typeof cause.summary === "string" && /\n/.test(cause.summary)) at("summary must be one line");
  textProblems("story", cause.story, 40, SEED_LIMITS.storyMaxChars).forEach(at);
  if (typeof cause.story === "string") {
    const words = wordCount(cause.story);
    if (words < SEED_LIMITS.storyMinWords || words > SEED_LIMITS.storyMaxWords) at(`story must be ${SEED_LIMITS.storyMinWords}-${SEED_LIMITS.storyMaxWords} words (has ${words})`);
    if (typeof cause.summary === "string" && !cause.story.startsWith(cause.summary)) at("story must open with the summary sentence");
    const onChain = causeSummaryText(cause.story);
    if (byteLength(onChain) < 40 || byteLength(onChain) > 280) at("derived on-chain summary must be 40-280 bytes");
  }
  const b = cause.beneficiary;
  if (!b || typeof b !== "object") at("beneficiary is missing");
  else {
    if (!BENEFICIARY_KINDS.includes(b.kind)) at("beneficiary.kind must be Person, Organization or Community");
    textProblems("beneficiary.name", b.name, 2, SEED_LIMITS.nameMaxChars).forEach(at);
    textProblems("beneficiary.about", b.about, 0, SEED_LIMITS.aboutMaxChars).forEach(at);
  }
  textProblems("location", cause.location, 2, SEED_LIMITS.locationMaxChars).forEach(at);
  if (cause.links !== "") at("links must stay empty: the wizard does not require one and the pack must not invent URLs");
  if (!Number.isSafeInteger(cause.goalCents) || cause.goalCents < SEED_LIMITS.goalMinCents || cause.goalCents > SEED_LIMITS.goalMaxCents)
    at("goal must be $150-$6,000 in whole cents");
  if (!Array.isArray(cause.budget) || !cause.budget.length) at("budget breakdown is missing");
  else {
    if (cause.budget.some(line => !Number.isSafeInteger(line.cents) || line.cents <= 0 || typeof line.item !== "string" || !line.item.trim()))
      at("every budget line needs an item and a positive amount");
    const total = cause.budget.reduce((sum, line) => sum + line.cents, 0);
    if (total !== cause.goalCents) at(`budget adds up to ${usd(total)}, not the goal ${usd(cause.goalCents)}`);
    for (const line of cause.budget) if (typeof cause.story === "string" && !cause.story.includes(usd(line.cents)))
      at(`story does not show the budget amount ${usd(line.cents)} (${line.item})`);
    if (typeof cause.story === "string" && !cause.story.includes(usd(cause.goalCents))) at(`story does not show the goal ${usd(cause.goalCents)}`);
  }
  if (!Number.isInteger(cause.fundingDays) || cause.fundingDays < SEED_LIMITS.fundingMinDays || cause.fundingDays > SEED_LIMITS.fundingMaxDays)
    at("funding must last 14-45 days");
  if (!Number.isInteger(cause.organizerFeeBps) || cause.organizerFeeBps < 0 || cause.organizerFeeBps > SEED_LIMITS.feeMaxBps
    || cause.organizerFeeBps % SEED_LIMITS.feeStepBps !== 0) at("organizer fee must be 0-5% in 0.5% steps");
  if (typeof cause.recurring !== "boolean") at("recurring must be true or false");
  if (cause.recurring) {
    const stages = cause.stages;
    if (!Array.isArray(stages) || stages.length < SEED_LIMITS.stagesMin || stages.length > SEED_LIMITS.stagesMax) at("a recurring cause needs 2-3 stages");
    else {
      const total = stages.reduce((sum, stage) => sum + stage.amountCents, 0);
      if (total !== cause.goalCents) at(`stages add up to ${usd(total)}, not the goal ${usd(cause.goalCents)}`);
      stages.forEach((stage, index) => {
        textProblems(`stage ${index + 1} title`, stage.title, 2, SEED_LIMITS.stageTitleMaxBytes).forEach(at);
        if (byteLength(stage.title) > SEED_LIMITS.stageTitleMaxBytes) at(`stage ${index + 1} title is longer than 40 bytes`);
        if (!Number.isSafeInteger(stage.amountCents) || stage.amountCents < 100) at(`stage ${index + 1} must be at least $1`);
        if (!Number.isInteger(stage.dueDays) || stage.dueDays <= cause.fundingDays || stage.dueDays > SEED_LIMITS.stageMaxDays)
          at(`stage ${index + 1} must be due after funding ends and within 730 days`);
        if (index > 0 && stage.dueDays < stages[index - 1].dueDays) at(`stage ${index + 1} is due before stage ${index}`);
      });
    }
  } else if (cause.stages !== undefined) at("a one-time cause has no stages (the wizard adds the one-time payout itself)");
  if (!Array.isArray(cause.images) || cause.images.length !== SEED_LIMITS.imagesPerCause
    || cause.images.some((image, index) => image !== `covers/${cause.slug}-${index + 1}.webp`))
    at("images must be covers/<slug>-1.webp (cover), -2.webp and -3.webp");
  if (cause.photos !== undefined) {
    if (!Array.isArray(cause.photos) || cause.photos.length !== SEED_LIMITS.imagesPerCause
      || cause.photos.some((photo, index) => photo?.file !== `photos/${cause.slug}-${index + 1}.jpg`))
      at("photos must be photos/<slug>-1.jpg (cover), -2.jpg and -3.jpg");
    else cause.photos.forEach((photo, index) => {
      if (typeof photo.alt !== "string" || photo.alt.length < 40 || photo.alt.length > 400 || !photo.alt.endsWith(" AI concept scene."))
        at(`photo ${index + 1} needs alt text (40-400 characters) ending "AI concept scene."`);
    });
  }
  const text = JSON.stringify(cause);
  if (URL_LIKE.test(text)) at("the cause contains something that looks like a URL or domain");
  return p;
}

/** Pack-level rules: size, coverage, uniqueness and mix. */
export function validateCausePack(pack: CausePack): string[] {
  const p: string[] = [];
  if (!pack || pack.schemaVersion !== 1 || pack.network !== "testnet" || !Array.isArray(pack.causes)) return ["pack header is invalid"];
  if (pack.causes.length !== SEED_LIMITS.causes) p.push(`pack must hold ${SEED_LIMITS.causes} causes (has ${pack.causes.length})`);
  for (const cause of pack.causes) p.push(...validateCause(cause));
  for (const category of CAUSE_CATEGORIES) {
    const count = pack.causes.filter(cause => cause.category === category).length;
    if (count !== SEED_LIMITS.perCategory) p.push(`category ${category} has ${count} causes, needs exactly ${SEED_LIMITS.perCategory}`);
  }
  const duplicate = (values: string[]) => values.filter((value, index) => values.indexOf(value) !== index);
  for (const slug of duplicate(pack.causes.map(cause => cause.slug))) p.push(`duplicate slug ${slug}`);
  for (const title of duplicate(pack.causes.map(cause => cause.title.trim().toLowerCase()))) p.push(`duplicate title ${title}`);
  const recurring = pack.causes.filter(cause => cause.recurring).length;
  if (recurring < SEED_LIMITS.recurringMin || recurring > SEED_LIMITS.recurringMax) p.push(`pack needs 4-6 recurring causes (has ${recurring})`);
  const byCountry = (country: SeedCountry) => pack.causes.filter(cause => cause.country === country).length;
  if (!(byCountry("ID") > byCountry("PH") && byCountry("ID") > byCountry("VN") && byCountry("PH") > 0 && byCountry("VN") > 0))
    p.push("most causes must be set in Indonesia, with some in the Philippines and Vietnam");
  return p;
}

/** Days after `from`, at the same instant, rounded down to the whole minute like the wizard's time picker. */
function daysAfter(from: Date, days: number): Date {
  const at = new Date(from.getTime() + days * DAY_MS);
  at.setUTCSeconds(0, 0);
  return at;
}

/** Noon UTC of the day `days` after `from`, like the wizard's stage date picker (`${date}T12:00:00`). */
function stageDue(from: Date, days: number): string {
  const day = new Date(from.getTime() + days * DAY_MS);
  return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 12)).toISOString();
}

/** The exact draft `/create` would save for this cause, paid out to the organizer's own @username. */
export function causeDraftForm(cause: SeedCause, options: { payout: string; launchAt: Date }): CauseDraftForm {
  if (!/^[a-z0-9_]{3,32}$/.test(options.payout)) throw new Error("The payout must be a registered Salapi username.");
  return {
    title: cause.title, story: cause.story, category: cause.category,
    beneficiaryKind: cause.beneficiary.kind, beneficiaryName: cause.beneficiary.name,
    location: cause.location, about: cause.beneficiary.about, links: cause.links, payout: options.payout,
    goalCents: cause.goalCents, fundingDeadline: daysAfter(options.launchAt, cause.fundingDays).toISOString(),
    organizerFeeBps: cause.organizerFeeBps, recurring: cause.recurring,
    stages: cause.recurring
      ? (cause.stages ?? []).map(stage => ({ title: stage.title, amountCents: stage.amountCents, dueAt: stageDue(options.launchAt, stage.dueDays) }))
      : [{ title: ONE_TIME_STAGE_TITLE, amountCents: cause.goalCents, dueAt: "" }],
  };
}

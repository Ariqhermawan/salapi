// Pure rules for the organizer-history runner (scripts/seed-cause-history.mts): the history plan and its checks, the
// hard refusal of the 12 live causes, the chain-anchored schedule, the closer math and the photo, proof and lock rules.
// No network here, so every rule has a unit test (scripts/cause-seed-history.test.mts).
//
// What a history cause is: one finished one-time cause per seed organizer, created through the app's own /create
// pipeline and taken to Released only through the app's own actions, each signed by the synthetic account that acts:
// the organizer creates, other simulation accounts donate (raters first, the closer last), the organizer sends proof,
// three donors rate with a written comment, the organizer claims through release_testnet, and accounts follow the
// organizer. Nothing is typed into a table.
import { createHash } from "node:crypto";
import { closeSync, existsSync, openSync, readFileSync, unlinkSync, writeSync } from "node:fs";
import { causeV1DonationSplit } from "../../lib/cause-v1-money.ts";
import { causeV2ReviewProblem, causeV2ReviewText } from "../../lib/cause-v2-reviews.ts";
import { marketUsdToStroops } from "../../lib/money.ts";
import { SEED_PHOTO_MAX_BYTES, validateCause, type CausePack, type SeedCause } from "./cause-pack.ts";

/** The six seed organizers (synthetic simulation accounts), one finished history cause each. */
export const SEED_ORGANIZERS = ["intanlestari", "rizkymaulana", "ekofirmanto", "francissantiago", "angelamercado", "mikaelareyes"] as const;
/** The 12 live causes those organizers run today (v2-42..v2-53). The runner refuses every action on them. */
export const LIVE_CAMPAIGNS = { from: 42n, to: 53n } as const;
export const HISTORY_PHOTOS_DIR = "history-photos";
export const PHOTO_WIDTH = 1500;
export const PHOTO_HEIGHT = 1000;
export const MINUTE = 60;
export const HOUR = 3_600;
export const DAY = 86_400;
/** Contract windows (cause-campaign-v2 lib.rs): proof within 7 days of close, ratings within 7 days of proof, payout
 *  within 30 days of approval. The runner aims far inside them and warns when less than WARN_SECONDS is left. */
export const PROOF_WINDOW = 7 * DAY;
export const REVIEW_WINDOW = 7 * DAY;
export const RELEASE_WINDOW = 30 * DAY;
export const WARN_SECONDS = 2 * DAY;
/** A written comment is accepted for 24 hours after its rating is confirmed (lib/cause-v2-reviews.ts). */
export const COMMENT_WINDOW = DAY;

// ── Plan types ─────────────────────────────────────────────────────────────────────────────────────────
export type Region = "ID" | "PH";
export type HistoryDonor = { username: string; usd: string; show: boolean };
export type HistoryRater = { username: string; stars: number; comment: string };
export type HistoryPhoto = { file: string; alt: string };
export type HistoryCause = {
  slug: string;
  organizer: string;
  wave: string;
  /** Narrator edits applied to the pack story and beneficiary "about" so the narrator matches the organizer. */
  edits?: { story?: Array<{ find: string; replace: string }>; about?: string };
  /** Gemini concept photos in history-photos/<slug>-{1,2,3}.jpg; the first is the cover. */
  photos: HistoryPhoto[];
  /** history-photos/<slug>-proof.jpg and the public proof note, sent exactly as written (owner decision 2026-12-05: no label). */
  proof: { image: string; note: string };
  /** Every planned donation except the closer, raters included. Listed by amount; the runner orders them. */
  donors: HistoryDonor[];
  /** Gives the remaining net goal (+ $1) last, computed from the chain right before signing. */
  closer: { username: string; show: boolean };
  /** Exactly three donors of this cause, each with stars and the written review comment saved with the rating. */
  raters: HistoryRater[];
};
export type FollowKind = "rater" | "donor" | "fan";
export type HistoryFollow = { organizer: string; follower: string; kind: FollowKind };
export type MinuteRange = { from: number; to: number };
export type HistorySchedule = {
  timeZone: string;
  /** Local hours [from, to) in which steps are scheduled; a time outside moves to the next window start. */
  activeHours: { from: number; to: number };
  /** Minutes after the cause's created_at for the three rater donations, in rater order. */
  raterDonationMinutes: number[];
  /** The other donations spread over this window after created_at, in donation order. */
  otherDonationMinutes: MinuteRange;
  closerMinutes: number;
  proofAfterCloseMinutes: MinuteRange;
  /** Minutes after the proof (review_deadline − 7 days) for the three ratings, in rater order. */
  ratingAfterProofMinutes: number[];
  releaseAfterApprovalMinutes: MinuteRange;
  follow: Record<FollowKind, MinuteRange>;
};
export type HistoryWave = {
  id: string;
  causes: string[];
  /** A wave starts only once this wave's causes have this step on chain (canary pacing, CRITIQUE C5). */
  gate?: { wave: string; step: "proof" };
  /** Creates are due this long after the gate wave's first created_at, then spaced by createSpacingMinutes. */
  createAfterGateCreateMinutes?: number;
  createSpacingMinutes?: number;
};
export type HistoryCaps = {
  /** No account gives more than this share of its starting history balance across the run (organizers: organizerMaxShare). */
  maxShareOfBalance: number;
  organizerMaxShare: number;
  /** Every account keeps at least this much XLM after a donation and its fee. */
  minKeepXlm: number;
  /** The closer's planned share of the gross goal, so a quote drift does not close funding before the plan ends. */
  minCloserShare: number;
};
export type HistoryPlan = {
  schemaVersion: 1;
  network: "testnet";
  note?: string;
  caps: HistoryCaps;
  fallbackClosers: Record<Region, string[]>;
  waves: HistoryWave[];
  schedule: HistorySchedule;
  causes: HistoryCause[];
  follows: HistoryFollow[];
  /** Dry run only: a donate prepare captured as this donor on this (non-live, non-history) campaign; nothing is sent. */
  dryRunCapture?: { campaignId: string; donor: string; usd: string };
};

const USERNAME = /^[a-z0-9_]{3,32}$/;
const USD = /^\d{1,6}(?:\.\d{1,2})?$/;

// ── The live causes ────────────────────────────────────────────────────────────────────────────────────
export type HistoryAction = "create-check" | "donate" | "capture" | "end" | "update_goal" | "proof" | "rate" | "review"
  | "release" | "unlist" | "read-write";

export function isLiveCampaign(campaignId: string | bigint | number): boolean {
  let id: bigint;
  try { id = BigInt(campaignId); } catch { return false; }
  return id >= LIVE_CAMPAIGNS.from && id <= LIVE_CAMPAIGNS.to;
}

/** Refuse any action, a prepare-only capture included, on v2-42..v2-53. */
export function refuseLiveCampaign(campaignId: string | bigint | number, action: HistoryAction): void {
  if (isLiveCampaign(campaignId))
    throw new Error(`Refused: v2-${String(campaignId)} is one of the 12 live causes (v2-${LIVE_CAMPAIGNS.from}..v2-${LIVE_CAMPAIGNS.to}); `
      + `the history runner never acts on them (${action}).`);
}

/** Proof, rate, review, release and end only on a campaign this history created (by its organizer and title). */
export function refuseForeignCampaign(campaignId: string, historyCampaignIds: ReadonlySet<string>, action: HistoryAction): void {
  refuseLiveCampaign(campaignId, action);
  if (!historyCampaignIds.has(campaignId)) throw new Error(`Refused: v2-${campaignId} was not created by this history run (${action}).`);
}

// ── The pack cause a history cause becomes ─────────────────────────────────────────────────────────────
export function causeRegion(cause: Pick<SeedCause, "country">): Region {
  return cause.country === "ID" ? "ID" : "PH";
}

/** The pack cause with the narrator edits applied and the history photos in place of any pack images. */
export function historySeedCause(pack: CausePack, cause: HistoryCause): SeedCause {
  const base = pack.causes.find(item => item.slug === cause.slug);
  if (!base) throw new Error(`${cause.slug}: not a seed pack cause.`);
  let story = base.story;
  for (const edit of cause.edits?.story ?? []) {
    const count = story.split(edit.find).length - 1;
    if (count !== 1) throw new Error(`${cause.slug}: story edit must match exactly once (matches ${count}): "${edit.find.slice(0, 60)}"`);
    story = story.replace(edit.find, edit.replace);
  }
  return { ...structuredClone(base), story,
    beneficiary: { ...base.beneficiary, about: cause.edits?.about ?? base.beneficiary.about },
    photos: cause.photos.map(photo => ({ file: photo.file, alt: photo.alt })) };
}

/** The public proof note, exactly as the plan writes it (nothing is appended). */
export function proofNote(cause: Pick<HistoryCause, "proof">): string {
  return cause.proof.note;
}

// ── Money ──────────────────────────────────────────────────────────────────────────────────────────────
export function usdCents(value: string): number {
  if (!USD.test(value)) throw new Error(`"${value}" is not a USD amount`);
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}
export const centsText = (cents: number) => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;

/** XLM stroops for a USD amount at a quote, exactly as the app converts (lib/money.ts marketUsdToStroops). */
export function stroopsForUsd(usd: string, quoteUsdPerXlm: number): bigint {
  const value = marketUsdToStroops(usd, quoteUsdPerXlm);
  if (value === null || value <= 0n) throw new Error(`$${usd} could not be converted at ${quoteUsdPerXlm} USD/XLM`);
  return value;
}

/** The net a gross donation adds to the goal (lib/cause-v1-money.ts causeV1DonationSplit). */
export function netOf(grossStroops: bigint, organizerFeeBps: number): bigint {
  return causeV1DonationSplit(grossStroops, organizerFeeBps).net;
}

/** The smallest gross whose net reaches `netStroops` under the cause's fees (1% vault + 1% Salapi + organizer fee). */
export function grossForNet(netStroops: bigint, organizerFeeBps: number): bigint {
  if (netStroops <= 0n) return 0n;
  const bps = 10_000n - 200n - BigInt(organizerFeeBps);
  // Fees round half-up per component, so start just below the estimate and walk up to the first gross that is enough.
  let gross = (netStroops * 10_000n) / bps - 3n;
  if (gross < 1n) gross = 1n;
  while (netOf(gross, organizerFeeBps) < netStroops) gross += 1n;
  return gross;
}

/** The margin a closer adds on top of the exact remaining gross: 1% of it, at least $1 (whole dollars). */
export const closerMargin = (usd: number) => Math.max(1, Math.ceil(usd * 0.01));

/**
 * The closer's USD input: the gross that brings the remaining net to the goal at this quote, rounded up to a whole
 * dollar (what a person types), plus a margin (closerMargin, or `extraUsd`) so a quote refresh inside the app's
 * prepare step still closes funding. An overflow is fine (the contract puts it in the last stage); a closer that is
 * still short is cancelled and prepared again with one more margin.
 */
export function closerUsd(input: { remainingNetStroops: bigint; organizerFeeBps: number; quoteUsdPerXlm: number; extraUsd?: number }): string {
  if (input.remainingNetStroops <= 0n) return "0.00";
  const exact = Number(grossForNet(input.remainingNetStroops, input.organizerFeeBps)) / 1e7 * input.quoteUsdPerXlm;
  const dollars = Math.ceil(exact) + (input.extraUsd ?? closerMargin(exact));
  return centsText(Math.max(Math.round(dollars), 1) * 100);
}

/** Whether a prepared donation's net closes funding (the app's prepare returns netStroops from its own fresh quote). */
export const closesFunding = (netStroops: bigint, remainingNetStroops: bigint) => netStroops >= remainingNetStroops;

/** The gross USD a cause needs for its net goal, at the pack's USD goal (planning estimate; the XLM goal is fixed at create). */
export function grossUsdNeeded(goalCents: number, organizerFeeBps: number): number {
  return goalCents / 100 / (1 - (200 + organizerFeeBps) / 10_000);
}

/** The planned closer USD for a cause given its pack goal: what the planned non-closer donations leave, plus $1. */
export function plannedCloserUsd(cause: HistoryCause, goalCents: number, organizerFeeBps: number): number {
  const others = cause.donors.reduce((sum, donor) => sum + usdCents(donor.usd), 0) / 100;
  const exact = grossUsdNeeded(goalCents, organizerFeeBps) - others;
  return Math.ceil(exact) + closerMargin(exact);
}

// ── Plan validation ────────────────────────────────────────────────────────────────────────────────────
/** Every rule a history plan must meet before anything runs. Empty means valid. */
export function validateHistoryPlan(plan: HistoryPlan, pack: CausePack): string[] {
  const p: string[] = [];
  if (!plan || plan.schemaVersion !== 1 || plan.network !== "testnet" || !Array.isArray(plan.causes) || !Array.isArray(plan.follows))
    return ["history plan header is invalid"];
  if ("proofLabel" in plan) p.push("proofLabel is no longer used: the proof note is sent exactly as written");
  const caps = plan.caps;
  if (!caps || !(caps.maxShareOfBalance > 0 && caps.maxShareOfBalance <= 0.6) || !(caps.organizerMaxShare > 0 && caps.organizerMaxShare <= caps.maxShareOfBalance)
    || !(caps.minKeepXlm >= 100) || !(caps.minCloserShare >= 0 && caps.minCloserShare < 0.6)) p.push("caps are invalid");
  const organizers = plan.causes.map(cause => cause.organizer);
  if (plan.causes.length !== SEED_ORGANIZERS.length) p.push(`the plan needs exactly ${SEED_ORGANIZERS.length} causes (has ${plan.causes.length})`);
  for (const organizer of SEED_ORGANIZERS)
    if (organizers.filter(name => name === organizer).length !== 1) p.push(`@${organizer} needs exactly one history cause`);
  const slugs = plan.causes.map(cause => cause.slug);
  if (new Set(slugs).size !== slugs.length) p.push("a cause slug is listed twice");
  const waveIds = plan.waves.map(wave => wave.id);
  const waved = plan.waves.flatMap(wave => wave.causes);
  if (new Set(waveIds).size !== waveIds.length) p.push("a wave id is listed twice");
  if (waved.length !== slugs.length || slugs.some(slug => waved.filter(item => item === slug).length !== 1)) p.push("every cause must be in exactly one wave");
  for (const wave of plan.waves) {
    if (wave.gate && (!waveIds.includes(wave.gate.wave) || wave.gate.wave === wave.id || wave.gate.step !== "proof")) p.push(`wave ${wave.id}: invalid gate`);
    if (wave.gate && !(Number.isInteger(wave.createAfterGateCreateMinutes) && Number.isInteger(wave.createSpacingMinutes))) p.push(`wave ${wave.id}: gated waves need create offsets`);
  }
  for (const cause of plan.causes) {
    const at = (message: string) => p.push(`${cause.slug}: ${message}`);
    const base = pack.causes.find(item => item.slug === cause.slug);
    if (!base) { at("not a seed pack cause"); continue; }
    if (base.recurring) at("history causes must be one-time (a recurring stage needs 24 h+ before proof)");
    if (!SEED_ORGANIZERS.includes(cause.organizer as typeof SEED_ORGANIZERS[number])) at(`@${cause.organizer} is not a seed organizer`);
    if (!waveIds.includes(cause.wave) || !plan.waves.find(wave => wave.id === cause.wave)?.causes.includes(cause.slug)) at("wave does not list this cause");
    let edited: SeedCause | null = null;
    try { edited = historySeedCause(pack, cause); } catch (error) { at(error instanceof Error ? error.message : String(error)); }
    if (edited) for (const problem of validateCause({ ...edited, photos: undefined })) p.push(`${problem} (after narrator edits)`);
    if (!Array.isArray(cause.photos) || cause.photos.length !== 3
      || cause.photos.some((photo, index) => photo?.file !== `${HISTORY_PHOTOS_DIR}/${cause.slug}-${index + 1}.jpg`))
      at(`photos must be ${HISTORY_PHOTOS_DIR}/<slug>-1.jpg (cover), -2.jpg and -3.jpg`);
    else cause.photos.forEach((photo, index) => {
      if (typeof photo.alt !== "string" || photo.alt.length < 40 || photo.alt.length > 400 || !photo.alt.endsWith(" AI concept scene."))
        at(`photo ${index + 1} needs alt text (40-400 characters) ending "AI concept scene."`);
    });
    if (cause.proof?.image !== `${HISTORY_PHOTOS_DIR}/${cause.slug}-proof.jpg`) at(`proof image must be ${HISTORY_PHOTOS_DIR}/<slug>-proof.jpg`);
    const note = typeof cause.proof?.note === "string" ? proofNote(cause) : "";
    if (!note.trim() || note.length > 200 || note !== note.trim()) at("proof note must be 1-200 characters with no leading or trailing spaces");
    else if (/AI concept image|Testnet example/i.test(note)) at("proof note must not carry the AI-image label (owner decision 2026-12-05)");
    const donors = Array.isArray(cause.donors) ? cause.donors : [];
    const names = donors.map(donor => donor.username);
    if (new Set(names).size !== names.length) at("a donor is listed twice");
    for (const donor of donors) {
      if (!USERNAME.test(donor.username)) at(`@${donor.username} is not a username`);
      if (donor.username === cause.organizer) at(`@${donor.username} is this cause's organizer and cannot donate to it`);
      if (!USD.test(donor.usd) || usdCents(donor.usd) < 100) at(`@${donor.username}: amount must be at least $1 in whole cents`);
      if (typeof donor.show !== "boolean") at(`@${donor.username}: show must be true or false`);
    }
    if (!cause.closer || !USERNAME.test(cause.closer.username) || typeof cause.closer.show !== "boolean") at("closer is invalid");
    else {
      if (cause.closer.username === cause.organizer) at("the closer cannot be the organizer");
      if (names.includes(cause.closer.username)) at("the closer is also a planned donor");
      const gross = grossUsdNeeded(base.goalCents, base.organizerFeeBps);
      const closer = plannedCloserUsd(cause, base.goalCents, base.organizerFeeBps);
      if (closer < 2) at("the planned donations already reach the goal; the closer has nothing to close");
      else if (closer / gross < caps.minCloserShare) at(`the closer's share is ${(closer / gross * 100).toFixed(1)}% of gross; needs at least ${caps.minCloserShare * 100}%`);
    }
    const raters = Array.isArray(cause.raters) ? cause.raters : [];
    if (raters.length !== 3) at("exactly three raters are needed (the third rating approves; a fourth is refused)");
    if (new Set(raters.map(rater => rater.username)).size !== raters.length) at("a rater is listed twice");
    for (const rater of raters) {
      if (!names.includes(rater.username)) at(`rater @${rater.username} is not a planned (non-closer) donor of this cause`);
      if (rater.username === cause.organizer) at("the organizer cannot rate its own cause");
      if (rater.username === cause.closer?.username) at("the closer cannot be a rater (raters donate first)");
      if (!Number.isInteger(rater.stars) || rater.stars < 1 || rater.stars > 5) at(`@${rater.username}: stars must be 1-5`);
      const text = causeV2ReviewText(rater.comment);
      const problem = causeV2ReviewProblem(text);
      if (problem) at(`@${rater.username}: review comment is refused by the app (${problem})`);
      else if (text !== rater.comment) at(`@${rater.username}: review comment changes when the app cleans it; store the cleaned text`);
    }
  }
  const byOrganizer = new Map(plan.causes.map(cause => [cause.organizer, cause]));
  const pairs = new Set<string>();
  const perFollower = new Map<string, number>();
  for (const follow of plan.follows) {
    const at = (message: string) => p.push(`follow @${follow.follower} → @${follow.organizer}: ${message}`);
    const cause = byOrganizer.get(follow.organizer);
    if (!cause) { at("not a seed organizer"); continue; }
    if (!USERNAME.test(follow.follower)) at("not a username");
    if (follow.follower === follow.organizer) at("an organizer cannot follow itself");
    const key = `${follow.follower}>${follow.organizer}`;
    if (pairs.has(key)) at("listed twice");
    pairs.add(key);
    perFollower.set(follow.follower, (perFollower.get(follow.follower) ?? 0) + 1);
    const donated = cause.donors.some(donor => donor.username === follow.follower) || cause.closer.username === follow.follower;
    if (follow.kind === "rater" && !cause.raters.some(rater => rater.username === follow.follower)) at("kind rater, but not a rater of this organizer's cause");
    else if (follow.kind === "donor" && (!donated || cause.raters.some(rater => rater.username === follow.follower))) at("kind donor, but not a (non-rater) donor of this organizer's cause");
    else if (follow.kind === "fan" && donated) at("kind fan, but a donor of this organizer's cause");
    else if (!["rater", "donor", "fan"].includes(follow.kind)) at("unknown kind");
  }
  for (const [follower, count] of perFollower) if (count > 5) p.push(`@${follower} follows ${count} organizers (at most 5)`);
  for (const organizer of SEED_ORGANIZERS) {
    const cause = byOrganizer.get(organizer);
    if (cause) for (const rater of cause.raters)
      if (!plan.follows.some(follow => follow.organizer === organizer && follow.follower === rater.username)) p.push(`rater @${rater.username} should follow @${organizer}`);
  }
  for (const region of ["ID", "PH"] as const) {
    const list = plan.fallbackClosers?.[region];
    if (!Array.isArray(list) || !list.length || list.some(name => !USERNAME.test(name) || SEED_ORGANIZERS.includes(name as typeof SEED_ORGANIZERS[number])))
      p.push(`fallbackClosers.${region} must list non-organizer usernames`);
  }
  const s = plan.schedule;
  const range = (value: MinuteRange | undefined) => !!value && Number.isInteger(value.from) && Number.isInteger(value.to) && value.from >= 0 && value.to >= value.from;
  if (!s || s.raterDonationMinutes?.length !== 3 || s.ratingAfterProofMinutes?.length !== 3 || !range(s.otherDonationMinutes)
    || !(s.closerMinutes > s.otherDonationMinutes.to) || s.raterDonationMinutes.some(value => value >= s.otherDonationMinutes.from)
    || !range(s.proofAfterCloseMinutes) || s.proofAfterCloseMinutes.to * MINUTE > PROOF_WINDOW - WARN_SECONDS
    || s.ratingAfterProofMinutes.some(value => value * MINUTE > REVIEW_WINDOW - WARN_SECONDS) || !range(s.releaseAfterApprovalMinutes)
    || !range(s.follow?.rater) || !range(s.follow?.donor) || !range(s.follow?.fan) || typeof s.timeZone !== "string"
    || !s.activeHours || !Number.isInteger(s.activeHours.from) || !Number.isInteger(s.activeHours.to) || s.activeHours.from < 0
    || s.activeHours.to > 24 || s.activeHours.to - s.activeHours.from < 8)
    p.push("schedule is invalid (raters before others, closer last, every window well inside the contract limits)");
  if (plan.dryRunCapture) {
    const capture = plan.dryRunCapture;
    if (isLiveCampaign(capture.campaignId)) p.push("dryRunCapture must not name a live cause");
    if (!USERNAME.test(capture.donor) || !USD.test(capture.usd)) p.push("dryRunCapture is invalid");
  }
  return p;
}

/** Every username the plan acts as (organizers, donors, closers, raters, fallback closers, followers), sorted. */
export function planAccounts(plan: HistoryPlan): string[] {
  const names = new Set<string>();
  for (const cause of plan.causes) {
    names.add(cause.organizer);
    names.add(cause.closer.username);
    for (const donor of cause.donors) names.add(donor.username);
  }
  for (const list of Object.values(plan.fallbackClosers)) for (const name of list) names.add(name);
  for (const follow of plan.follows) names.add(follow.follower);
  if (plan.dryRunCapture) names.add(plan.dryRunCapture.donor);
  return [...names].sort();
}

// ── Order and spread ───────────────────────────────────────────────────────────────────────────────────
const hashNumber = (seed: string) => Number.parseInt(createHash("sha256").update(seed).digest("hex").slice(0, 12), 16);
/** A deterministic whole number of minutes in [from, to] for this seed. */
export function spread(seed: string, range: MinuteRange): number {
  return range.from + (range.to > range.from ? hashNumber(seed) % (range.to - range.from + 1) : 0);
}
const shuffled = <T>(items: T[], seed: (item: T) => string) => [...items].sort((a, b) => hashNumber(seed(a)) - hashNumber(seed(b)));

export type PlannedDonation = HistoryDonor & { role: "rater" | "donor" | "closer"; index: number };
/** The order donations are sent: the three raters first (shuffled), then the others (shuffled), the closer last. */
export function donationOrder(cause: HistoryCause): PlannedDonation[] {
  const raterNames = new Set(cause.raters.map(rater => rater.username));
  const raters = shuffled(cause.donors.filter(donor => raterNames.has(donor.username)), donor => `${cause.slug}:rater:${donor.username}`);
  const others = shuffled(cause.donors.filter(donor => !raterNames.has(donor.username)), donor => `${cause.slug}:donor:${donor.username}`);
  return [
    ...raters.map((donor, index) => ({ ...donor, role: "rater" as const, index })),
    ...others.map((donor, index) => ({ ...donor, role: "donor" as const, index })),
    { username: cause.closer.username, usd: "close", show: cause.closer.show, role: "closer" as const, index: 0 },
  ];
}

// ── Chain state and steps ──────────────────────────────────────────────────────────────────────────────
/** What the chain (and the app's tables, for comments and follows) says about one history cause. Times are unix seconds. */
export type CauseChainState = {
  campaignId: string | null;
  createdAt: number | null;
  fundingClosedAt: number | null;
  /** When the proof landed (stage review_deadline − 7 days), or null. */
  proofAt: number | null;
  approvedAt: number | null;
  releasedAt: number | null;
  goalStroops: bigint | null;
  netTotalStroops: bigint | null;
  /** username → gross contribution on chain (0 when none). */
  contributions: Record<string, bigint>;
  /** username → has a rating on stage 0. */
  ratings: Record<string, boolean>;
  /** username → has a written comment row; null when it could not be read. */
  comments: Record<string, boolean | null>;
};
export const emptyChainState = (): CauseChainState => ({ campaignId: null, createdAt: null, fundingClosedAt: null, proofAt: null,
  approvedAt: null, releasedAt: null, goalStroops: null, netTotalStroops: null, contributions: {}, ratings: {}, comments: {} });

export type StepKind = "create" | "donate" | "proof" | "rate" | "comment" | "release" | "follow";
export type StepStatus = "done" | "due" | "waiting" | "blocked" | "skipped";
export type HistoryStep = {
  id: string;
  kind: StepKind;
  slug: string;
  organizer: string;
  wave: string;
  actor: string;
  notBefore: number | null;
  /** The contract's hard limit for this step, when there is one. */
  deadline: number | null;
  status: StepStatus;
  reason: string;
  donation?: PlannedDonation;
  rater?: HistoryRater;
  follow?: HistoryFollow;
};

export type ScheduleInput = {
  plan: HistoryPlan;
  chain: Record<string, CauseChainState>;
  /** follower>organizer → following (from the app's follow table). Missing means not following. */
  follows: Record<string, boolean>;
  now: number;
  /** slug → problems with that cause's photos or proof image (missing, wrong size or type). */
  imageProblems?: Record<string, { photos: string[]; proof: string[] }>;
  /** The first wave's create may not start before this (unix seconds); null = whenever the operator runs it. */
  startAt?: number | null;
  /** Step ids the operator chose to skip (only non-rater, non-closer donations may be skipped). */
  skip?: ReadonlySet<string>;
};

const at = (anchor: number | null, minutes: number) => anchor === null ? null : anchor + minutes * MINUTE;

/** The local hour and minute of a time in a time zone. */
function localClock(seconds: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(seconds * 1000));
  return { hour: Number(parts.find(part => part.type === "hour")?.value), minute: Number(parts.find(part => part.type === "minute")?.value) };
}

/** Move a time outside the active local hours to the start of the next active window (same minute offset kept small). */
export function intoActiveHours(seconds: number | null, timeZone: string, hours: { from: number; to: number }): number | null {
  if (seconds === null) return null;
  const { hour, minute } = localClock(seconds, timeZone);
  if (hour >= hours.from && hour < hours.to) return seconds;
  const until = hour < hours.from ? hours.from - hour : 24 - hour + hours.from;
  const windowStart = seconds + until * HOUR - minute * MINUTE - (seconds % MINUTE);
  return windowStart + (Math.floor(seconds / MINUTE) % 21) * MINUTE; // spread the morning queue over 20 minutes
}

/** Every step of the plan with its status, from chain anchors only, so a crash or reboot keeps the calendar. */
export function buildSteps(input: ScheduleInput): HistoryStep[] {
  const { plan, chain, now } = input;
  const s = plan.schedule;
  const steps: HistoryStep[] = [];
  const state = (slug: string) => chain[slug] ?? emptyChainState();
  const waveOf = new Map(plan.waves.flatMap(wave => wave.causes.map(slug => [slug, wave] as const)));
  const act = (value: number | null) => intoActiveHours(value, s.timeZone, s.activeHours);
  const statusOf = (notBefore: number | null, ready: boolean, waitingReason: string): { status: StepStatus; reason: string } =>
    !ready || notBefore === null ? { status: "waiting", reason: waitingReason }
      : now >= notBefore ? { status: "due", reason: "due" } : { status: "waiting", reason: "scheduled" };

  for (const cause of plan.causes) {
    const c = state(cause.slug);
    const wave = waveOf.get(cause.slug)!;
    const base = { slug: cause.slug, organizer: cause.organizer, wave: wave.id };
    const images = input.imageProblems?.[cause.slug] ?? { photos: [], proof: [] };
    const live = c.campaignId !== null && isLiveCampaign(c.campaignId);

    // create
    let createAt: number | null;
    let gateOpen = true;
    if (wave.gate) {
      const gateWave = plan.waves.find(item => item.id === wave.gate!.wave)!;
      const gateStates = gateWave.causes.map(state);
      gateOpen = gateStates.every(item => item.proofAt !== null);
      const firstCreate = gateStates.map(item => item.createdAt).filter((value): value is number => value !== null).sort((a, b) => a - b)[0] ?? null;
      // A day after the gate wave started, and never before 20 minutes after its last proof landed; then spaced out.
      const lastProof = gateOpen ? Math.max(...gateStates.map(item => item.proofAt!)) + 20 * MINUTE : null;
      const earliest = at(firstCreate, wave.createAfterGateCreateMinutes ?? 0);
      createAt = act(earliest === null ? null : at(Math.max(earliest, lastProof ?? earliest), wave.causes.indexOf(cause.slug) * (wave.createSpacingMinutes ?? 0)));
    } else {
      createAt = act((input.startAt ?? now) + wave.causes.indexOf(cause.slug) * (wave.createSpacingMinutes ?? 0) * MINUTE);
    }
    if (c.campaignId) steps.push({ ...base, id: `${cause.slug}:create`, kind: "create", actor: cause.organizer, notBefore: createAt, deadline: null,
      status: live ? "blocked" : "done", reason: live ? "REFUSED: resolves to a live cause" : `v2-${c.campaignId}` });
    // A cause starts only with all four images in place (3 photos + the proof image), so it can never stall at proof.
    else if (images.photos.length || images.proof.length) steps.push({ ...base, id: `${cause.slug}:create`, kind: "create", actor: cause.organizer, notBefore: createAt, deadline: null,
      status: "blocked", reason: `images not ready: ${[...images.photos, ...images.proof].join("; ")}` });
    else steps.push({ ...base, id: `${cause.slug}:create`, kind: "create", actor: cause.organizer, notBefore: createAt, deadline: null,
      ...statusOf(createAt, gateOpen, wave.gate ? `waits for wave ${wave.gate.wave}'s proof on chain` : "waiting") });

    // donations
    const order = donationOrder(cause);
    const raters = order.filter(item => item.role === "rater");
    const others = order.filter(item => item.role === "donor");
    const ratersIn = raters.every(item => (c.contributions[item.username] ?? 0n) > 0n);
    const othersSettled = others.every(item => (c.contributions[item.username] ?? 0n) > 0n || input.skip?.has(`${cause.slug}:donate:${item.username}`));
    const span = Math.max(1, others.length);
    for (const donation of order) {
      const id = `${cause.slug}:donate:${donation.username}`;
      const given = (c.contributions[donation.username] ?? 0n) > 0n;
      let notBefore: number | null;
      if (donation.role === "rater") notBefore = act(at(c.createdAt, s.raterDonationMinutes[donation.index] + spread(`${id}:j`, { from: 0, to: 6 })));
      else if (donation.role === "donor") {
        const slot = s.otherDonationMinutes.from + Math.round((s.otherDonationMinutes.to - s.otherDonationMinutes.from) * (donation.index + 0.5) / span);
        notBefore = act(at(c.createdAt, slot + spread(`${id}:j`, { from: -8, to: 8 }) + 8));
      } else notBefore = act(at(c.createdAt, s.closerMinutes + spread(`${id}:j`, { from: 0, to: 12 })));
      const step: HistoryStep = { ...base, id, kind: "donate", actor: donation.username, notBefore, deadline: null, status: "waiting", reason: "", donation };
      // The closer's step is the close itself: done once funding is closed, whoever gave the last part (a fallback closer
      // may finish it when the planned closer reaches its cap).
      if (live) Object.assign(step, { status: "blocked", reason: "REFUSED: live cause" });
      else if (donation.role === "closer" && c.fundingClosedAt !== null) Object.assign(step, { status: "done", reason: "funding closed" });
      else if (donation.role !== "closer" && given) Object.assign(step, { status: "done", reason: `gave ${c.contributions[donation.username]} stroops` });
      else if (!c.campaignId) Object.assign(step, { status: "waiting", reason: "after create" });
      else if (c.fundingClosedAt !== null) Object.assign(step, donation.role === "rater"
        ? { status: "blocked", reason: "funding closed before this rater gave; the cause cannot reach 3 ratings" }
        : { status: "skipped", reason: "not needed: funding already closed" });
      else if (input.skip?.has(id) && donation.role === "donor") Object.assign(step, { status: "skipped", reason: "skipped by the operator (--skip)" });
      else if (donation.role === "rater") Object.assign(step, statusOf(notBefore, true, "after create"));
      else if (!ratersIn) Object.assign(step, { status: "waiting", reason: "raters give first" });
      else if (donation.role === "closer" && !othersSettled) Object.assign(step, { status: "waiting", reason: "the closer gives last" });
      else Object.assign(step, statusOf(notBefore, true, "after create"));
      steps.push(step);
    }

    // proof
    const proofAt = act(at(c.fundingClosedAt, spread(`${cause.slug}:proof`, s.proofAfterCloseMinutes)));
    const proofDeadline = c.fundingClosedAt === null ? null : c.fundingClosedAt + PROOF_WINDOW;
    const proof: HistoryStep = { ...base, id: `${cause.slug}:proof`, kind: "proof", actor: cause.organizer, notBefore: proofAt, deadline: proofDeadline, status: "waiting", reason: "" };
    if (live) Object.assign(proof, { status: "blocked", reason: "REFUSED: live cause" });
    else if (c.proofAt !== null) Object.assign(proof, { status: "done", reason: "proof on chain" });
    else if (c.fundingClosedAt === null) Object.assign(proof, { status: "waiting", reason: "after funding closes" });
    else if (now >= proofDeadline!) Object.assign(proof, { status: "blocked", reason: "the 7-day proof window has passed (the cause is Refundable)" });
    else if (images.proof.length) Object.assign(proof, { status: "blocked", reason: `proof image not ready: ${images.proof.join("; ")}` });
    else Object.assign(proof, statusOf(proofAt, true, "after funding closes"));
    steps.push(proof);

    // ratings (each with its written comment) and comment retries
    cause.raters.forEach((rater, index) => {
      const id = `${cause.slug}:rate:${rater.username}`;
      const notBefore = act(at(c.proofAt, s.ratingAfterProofMinutes[index] + spread(`${id}:j`, { from: 0, to: 20 })));
      const deadline = c.proofAt === null ? null : c.proofAt + REVIEW_WINDOW;
      const rate: HistoryStep = { ...base, id, kind: "rate", actor: rater.username, notBefore, deadline, status: "waiting", reason: "", rater };
      const rated = c.ratings[rater.username] === true;
      if (live) Object.assign(rate, { status: "blocked", reason: "REFUSED: live cause" });
      else if (rated) Object.assign(rate, { status: "done", reason: `${rater.stars}★ on chain` });
      else if (c.approvedAt !== null) Object.assign(rate, { status: "blocked", reason: "the stage was approved by other ratings first" });
      else if (c.proofAt === null) Object.assign(rate, { status: "waiting", reason: "after proof" });
      else if ((c.contributions[rater.username] ?? 0n) <= 0n) Object.assign(rate, { status: "blocked", reason: "this rater has no contribution on chain" });
      else if (now >= deadline!) Object.assign(rate, { status: "blocked", reason: "the 7-day review window has passed" });
      else Object.assign(rate, statusOf(notBefore, true, "after proof"));
      steps.push(rate);
      if (rated && c.comments[rater.username] === false)
        steps.push({ ...base, id: `${cause.slug}:comment:${rater.username}`, kind: "comment", actor: rater.username, notBefore: now, deadline: null,
          status: live ? "blocked" : "due", reason: live ? "REFUSED: live cause" : "rating confirmed without its comment (accepted for 24 h)", rater });
    });

    // release (release_testnet)
    const releaseAt = act(at(c.approvedAt, spread(`${cause.slug}:release`, s.releaseAfterApprovalMinutes)));
    const releaseDeadline = c.approvedAt === null ? null : c.approvedAt + RELEASE_WINDOW;
    const release: HistoryStep = { ...base, id: `${cause.slug}:release`, kind: "release", actor: cause.organizer, notBefore: releaseAt, deadline: releaseDeadline, status: "waiting", reason: "" };
    if (live) Object.assign(release, { status: "blocked", reason: "REFUSED: live cause" });
    else if (c.releasedAt !== null) Object.assign(release, { status: "done", reason: "Released" });
    else if (c.approvedAt === null) Object.assign(release, { status: "waiting", reason: "after the third rating" });
    else if (now >= releaseDeadline!) Object.assign(release, { status: "blocked", reason: "the 30-day payout window has passed" });
    else Object.assign(release, statusOf(releaseAt, true, "after the third rating"));
    steps.push(release);

    // follows of this organizer, anchored on this cause's milestones
    for (const follow of plan.follows.filter(item => item.organizer === cause.organizer)) {
      const id = `follow:${follow.follower}>${follow.organizer}`;
      const anchor = follow.kind === "rater" ? c.approvedAt : follow.kind === "donor" ? c.fundingClosedAt : c.releasedAt;
      const notBefore = act(at(anchor, spread(id, s.follow[follow.kind])));
      const done = input.follows[`${follow.follower}>${follow.organizer}`] === true;
      const anchorName = follow.kind === "rater" ? "after the third rating" : follow.kind === "donor" ? "after funding closes" : "after release";
      steps.push({ ...base, id, kind: "follow", actor: follow.follower, notBefore, deadline: null, follow,
        ...(done ? { status: "done" as const, reason: "following" } : statusOf(notBefore, true, anchorName)) });
    }
  }
  return steps;
}

/** The due steps in the order they should run: earliest notBefore first, then plan order. */
export function dueSteps(steps: readonly HistoryStep[]): HistoryStep[] {
  return steps.map((step, index) => ({ step, index })).filter(item => item.step.status === "due")
    .sort((a, b) => (a.step.notBefore ?? 0) - (b.step.notBefore ?? 0) || a.index - b.index).map(item => item.step);
}

/** Loud warnings for any open step whose contract deadline is less than WARN_SECONDS away. */
export function deadlineWarnings(steps: readonly HistoryStep[], now: number): string[] {
  return steps.filter(step => step.deadline !== null && step.status !== "done" && step.status !== "skipped" && step.deadline - now < WARN_SECONDS)
    .map(step => `${step.id}: ${step.deadline! <= now ? "deadline PASSED" : `only ${((step.deadline! - now) / HOUR).toFixed(1)} h left`} (contract limit ${new Date(step.deadline! * 1000).toISOString()})`);
}

// ── Projection (dry run) ───────────────────────────────────────────────────────────────────────────────
export type ProjectedStep = HistoryStep & { at: number; usd: string | null };

/**
 * The whole run as the scheduler would execute it, assuming every step lands at its notBefore and every amount is
 * exactly as planned: steps are taken from buildSteps one at a time and their effect applied to a simulated chain.
 */
export function projectRun(input: { plan: HistoryPlan; pack: CausePack; quoteUsdPerXlm: number; startAt: number; compressed?: boolean }): ProjectedStep[] {
  const { plan, pack, quoteUsdPerXlm } = input;
  const chain: Record<string, CauseChainState> = Object.fromEntries(plan.causes.map(cause => [cause.slug, emptyChainState()]));
  const follows: Record<string, boolean> = {};
  const out: ProjectedStep[] = [];
  let now = input.startAt;
  let nextId = 900_001;
  for (let guard = 0; guard < 2_000; guard++) {
    const steps = buildSteps({ plan, chain, follows, now, startAt: input.startAt });
    const open = steps.filter(step => step.status === "due" || step.status === "waiting" && step.notBefore !== null && step.reason === "scheduled");
    if (!open.length) break;
    const next = open.sort((a, b) => (a.notBefore ?? 0) - (b.notBefore ?? 0))[0];
    now = input.compressed ? now + MINUTE : Math.max(now, next.notBefore ?? now);
    const c = chain[next.slug];
    const base = pack.causes.find(item => item.slug === next.slug)!;
    let usd: string | null = null;
    if (next.kind === "create") {
      c.campaignId = String(nextId++); c.createdAt = now;
      c.goalStroops = stroopsForUsd(centsText(base.goalCents), quoteUsdPerXlm); c.netTotalStroops = 0n;
    } else if (next.kind === "donate") {
      const remaining = c.goalStroops! - c.netTotalStroops!;
      usd = next.donation!.role === "closer" ? closerUsd({ remainingNetStroops: remaining, organizerFeeBps: base.organizerFeeBps, quoteUsdPerXlm }) : next.donation!.usd;
      const gross = stroopsForUsd(usd, quoteUsdPerXlm);
      c.contributions[next.actor] = gross;
      c.netTotalStroops! += netOf(gross, base.organizerFeeBps);
      if (c.netTotalStroops! >= c.goalStroops!) c.fundingClosedAt = now;
    } else if (next.kind === "proof") c.proofAt = now;
    else if (next.kind === "rate") {
      c.ratings[next.actor] = true; c.comments[next.actor] = true;
      if (Object.values(c.ratings).filter(Boolean).length >= 3) c.approvedAt = now;
    } else if (next.kind === "release") c.releasedAt = now;
    else if (next.kind === "follow") follows[`${next.follow!.follower}>${next.follow!.organizer}`] = true;
    out.push({ ...next, status: "done", at: now, usd });
  }
  return out;
}

/** Planned XLM per account from a projection (gross donations only; network fees are budgeted separately). */
export function projectedSpend(projection: readonly ProjectedStep[], quoteUsdPerXlm: number): Map<string, bigint> {
  const spend = new Map<string, bigint>();
  for (const step of projection) if (step.kind === "donate" && step.usd)
    spend.set(step.actor, (spend.get(step.actor) ?? 0n) + stroopsForUsd(step.usd, quoteUsdPerXlm));
  return spend;
}

export type SpendRow = { username: string; balanceStroops: bigint; plannedStroops: bigint; share: number; leftStroops: bigint; organizer: boolean; problem: string | null };
/** Each account's planned spend against its balance and the caps (planning check; the runner re-checks before each gift). */
export function spendCheck(plan: HistoryPlan, spend: ReadonlyMap<string, bigint>, balances: ReadonlyMap<string, bigint | null>): SpendRow[] {
  const rows: SpendRow[] = [];
  const minKeep = BigInt(Math.round(plan.caps.minKeepXlm * 1e7));
  for (const [username, planned] of spend) {
    const balance = balances.get(username) ?? null;
    const organizer = SEED_ORGANIZERS.includes(username as typeof SEED_ORGANIZERS[number]);
    const cap = organizer ? plan.caps.organizerMaxShare : plan.caps.maxShareOfBalance;
    if (balance === null) { rows.push({ username, balanceStroops: 0n, plannedStroops: planned, share: Infinity, leftStroops: 0n, organizer, problem: "no Testnet balance" }); continue; }
    const share = Number(planned) / Number(balance);
    const left = balance - planned;
    const problem = share > cap ? `${(share * 100).toFixed(1)}% > ${cap * 100}% cap` : left < minKeep ? `keeps ${Number(left) / 1e7} XLM < ${plan.caps.minKeepXlm}` : null;
    rows.push({ username, balanceStroops: balance, plannedStroops: planned, share, leftStroops: left, organizer, problem });
  }
  return rows.sort((a, b) => b.share - a.share);
}

/**
 * Before one gift: refuse it when the account would keep less than minKeep after the gift and its fee, or when its
 * history gifts so far plus this one exceed its cap of the balance it started the history with (current + given).
 */
export function giftAllowed(input: { plan: HistoryPlan; username: string; balanceStroops: bigint; givenInHistoryStroops: bigint;
  giftStroops: bigint; feeStroops: bigint }): string | null {
  const organizer = SEED_ORGANIZERS.includes(input.username as typeof SEED_ORGANIZERS[number]);
  const cap = organizer ? input.plan.caps.organizerMaxShare : input.plan.caps.maxShareOfBalance;
  const minKeep = BigInt(Math.round(input.plan.caps.minKeepXlm * 1e7));
  const left = input.balanceStroops - input.giftStroops - input.feeStroops;
  if (left < minKeep) return `@${input.username} would keep ${Number(left) / 1e7} XLM (< ${input.plan.caps.minKeepXlm} XLM)`;
  const start = input.balanceStroops + input.givenInHistoryStroops;
  const share = Number(input.givenInHistoryStroops + input.giftStroops) / Number(start);
  if (share > cap) return `@${input.username} would give ${(share * 100).toFixed(1)}% of its starting balance (> ${cap * 100}% cap)`;
  return null;
}

// ── Images ─────────────────────────────────────────────────────────────────────────────────────────────
export type ImageFacts = { exists: boolean; bytes?: Uint8Array; width?: number; height?: number; format?: string };
const isJpeg = (bytes: Uint8Array) => bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

/** The seed's photo rule for a history photo or proof image: a 1500x1000 JPEG of at most 400 KB (never a drawn cover). */
export function imageProblems(file: string, facts: ImageFacts): string[] {
  if (!facts.exists || !facts.bytes) return [`${file} is missing`];
  const p: string[] = [];
  if (!isJpeg(facts.bytes) || (facts.format && facts.format !== "jpeg")) p.push(`${file} is not a JPEG`);
  if (facts.bytes.byteLength > SEED_PHOTO_MAX_BYTES) p.push(`${file} is ${(facts.bytes.byteLength / 1024).toFixed(0)} KB (> 400 KB)`);
  if (facts.width !== PHOTO_WIDTH || facts.height !== PHOTO_HEIGHT) p.push(`${file} is ${facts.width ?? "?"}x${facts.height ?? "?"} (needs ${PHOTO_WIDTH}x${PHOTO_HEIGHT})`);
  return p;
}

export const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");

/**
 * Proof retries need new bytes: the proof row is unique on its metadata hash, which the note and the image bytes fix.
 * Encodings are tried in order (the original first, then re-encodes of the same image); the first whose sha256 no
 * earlier proof row of this stage used is chosen. Null when every encoding was used.
 */
export function nextProofEncoding<T extends { sha256: string }>(encodings: readonly T[], usedImageSha256: ReadonlySet<string>): T | null {
  return encodings.find(encoding => !usedImageSha256.has(encoding.sha256)) ?? null;
}

// ── Lock ───────────────────────────────────────────────────────────────────────────────────────────────
export type LockInfo = { pid: number; startedAt: string; mode: string };
/**
 * One runner at a time (the contract accepts repeat donations, so two runners could double-give). The lock file is
 * created exclusively. A lock whose process is gone is only removed when the operator says so (--clear-stale-lock).
 */
export function acquireLock(path: string, input: { pid: number; mode: string; now?: Date; isAlive: (pid: number) => boolean; clearStale?: boolean }): () => void {
  const info: LockInfo = { pid: input.pid, startedAt: (input.now ?? new Date()).toISOString(), mode: input.mode };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(path, "wx", 0o644);
      writeSync(fd, `${JSON.stringify(info)}\n`);
      closeSync(fd);
      return () => { try { if (existsSync(path) && (JSON.parse(readFileSync(path, "utf8")) as LockInfo).pid === input.pid) unlinkSync(path); } catch { /* already gone */ } };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      let held: LockInfo | null = null;
      try { held = JSON.parse(readFileSync(path, "utf8")) as LockInfo; } catch { held = null; }
      if (held && Number.isInteger(held.pid) && input.isAlive(held.pid))
        throw new Error(`Another history runner holds ${path} (pid ${held.pid}, ${held.mode}, since ${held.startedAt}). Nothing was done.`);
      if (!input.clearStale)
        throw new Error(`${path} is left from a runner that is no longer running (${held ? `pid ${held.pid}, since ${held.startedAt}` : "unreadable"}). `
          + "Check that no runner is active, then rerun with --clear-stale-lock.");
      unlinkSync(path);
    }
  }
  throw new Error(`Could not take ${path}.`);
}

// ── Formatting ─────────────────────────────────────────────────────────────────────────────────────────
/** "2026-12-08 09:20" in the plan's time zone. */
export function localTime(seconds: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(seconds * 1000));
  const get = (type: string) => parts.find(part => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
}

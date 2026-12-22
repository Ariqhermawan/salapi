import { causeApiNamespace, causeV5RouteId } from "./cause-deployment.ts";
import type { Locale } from "./i18n/config";
import { seedCauseText } from "./i18n/cause-seed-content.ts";
import { readWebCauseV5Story } from "./web-cause-v5.ts";

/** A cause's full story and who receives it, from the metadata it committed on Stellar (Quick donate's story mode,
 *  Galeri v2.6). Shown as text only; a field that is not plain text is left out. */
export type QuickStory = { story: string; beneficiary: { kind: string; name: string; about: string } | null };
/** The story as read for one cause, with its title on chain (what tells a seeded cause apart, localizeQuickStory) and the
 *  organizer fee it was made with (K3: shown in Raised by / Goes to), null when the record does not carry a valid one. */
export type QuickStoryRead = QuickStory & { title: string; organizerFeeBps?: number | null };

/** A contract fee as stored on chain: whole basis points from 0 to 500 (0 to 5%), else null. */
export function quickStoryFeeBps(value: unknown): number | null {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 500 ? value as number : null;
}

const text = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";

/** The parts of the published metadata the popup shows, or null when it holds no story. */
export function quickStoryFrom(metadata: unknown): QuickStory | null {
  if (!metadata || typeof metadata !== "object") return null;
  const record = metadata as Record<string, unknown>;
  const story = text(record.story, 6000) || text(record.summary, 600);
  if (!story) return null;
  const raw = record.beneficiary && typeof record.beneficiary === "object" ? record.beneficiary as Record<string, unknown> : null;
  const name = text(raw?.name, 120);
  return { story, beneficiary: name ? { kind: text(raw?.kind, 40), name, about: text(raw?.about, 1200) } : null };
}

/** The story's paragraphs (a blank line apart); one that opens "Timeline: …" or "Proof: …" keeps that label apart, set in bold. */
export function storyParagraphs(story: string): { label: string | null; text: string }[] {
  return story.split(/\n\s*\n/).map(part => part.trim()).filter(Boolean).map(part => {
    const labelled = /^([A-Z][\w ]{1,24}):\s+([\s\S]+)$/.exec(part);
    return labelled ? { label: labelled[1], text: labelled[2] } : { label: null, text: part };
  });
}

/**
 * The story /cause/<id> shows (C18, tester, 19 Dec 2026): a seeded or illustrated cause reads seedCauseText, the text
 * localizeSeedCampaign gives the cause page, so the haze showcase (v3-6) never shows the storm story it is drawn over and
 * a seeded cause reads in your language. The chain's recipient belongs to the story that text replaces and goes with it;
 * the cause page shows none. Any other cause keeps its organizer's own text. `read.title` is the title on chain.
 */
export function localizeQuickStory(id: string, read: QuickStoryRead, locale: Locale | string | undefined): QuickStory {
  const text = seedCauseText({ routeId: id }, read.title, locale);
  return text ? { story: text.story, beneficiary: null } : read;
}

const read = new Map<string, Promise<QuickStoryRead | null>>();
/** The cause's record (its title on chain kept), then the metadata link it committed (same origin, its path only),
 *  each read once per page load. */
export function readQuickStory(id: string): Promise<QuickStoryRead | null> {
  const known = read.get(id);
  if (known) return known;
  if (causeV5RouteId(id)) return readWebCauseV5Story(id);
  const route = /^(v[234])-([1-9]\d{0,19})$/.exec(id);
  if (!route) return Promise.resolve(null);
  const namespace = causeApiNamespace(route[1] as "v2" | "v3" | "v4");
  const get = async (path: string) => {
    const response = await fetch(path, { credentials: "same-origin", redirect: "error", headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error("Cause story unavailable");
    return response.json() as Promise<unknown>;
  };
  const story = (async () => {
    const detail = await get(`/api/public/${namespace}/${route[2]}`) as { campaign?: { title?: unknown; metadataUri?: unknown; config?: { organizerFeeBps?: unknown } } };
    const uri = typeof detail?.campaign?.metadataUri === "string" ? detail.campaign.metadataUri : "";
    const path = /^https:\/\/[^/]+(\/api\/public\/cause-campaign-v[234]\/metadata\/[A-Za-z0-9-]{1,64})$/.exec(uri)?.[1];
    if (!path?.startsWith(`/api/public/${namespace}/`)) return null;
    const story = quickStoryFrom(await get(path));
    return story && { ...story, title: typeof detail.campaign?.title === "string" ? detail.campaign.title : "",
      organizerFeeBps: quickStoryFeeBps(detail.campaign?.config?.organizerFeeBps) };
  })();
  read.set(id, story);
  story.catch(() => read.delete(id));
  return story;
}

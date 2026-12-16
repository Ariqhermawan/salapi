import { causeApiNamespace } from "./cause-deployment.ts";

/** A cause's full story and who receives it, from the metadata it committed on Stellar (Quick donate's story mode,
 *  Galeri v2.6). Shown as text only; a field that is not plain text is left out. */
export type QuickStory = { story: string; beneficiary: { kind: string; name: string; about: string } | null };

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

const read = new Map<string, Promise<QuickStory | null>>();
/** The cause's record, then the metadata link it committed (same origin, its path only), each read once per page load. */
export function readQuickStory(id: string): Promise<QuickStory | null> {
  const known = read.get(id);
  if (known) return known;
  const route = /^(v[23])-([1-9]\d{0,19})$/.exec(id);
  if (!route) return Promise.resolve(null);
  const namespace = causeApiNamespace(route[1] as "v2" | "v3");
  const get = async (path: string) => {
    const response = await fetch(path, { credentials: "same-origin", redirect: "error", headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error("Cause story unavailable");
    return response.json() as Promise<unknown>;
  };
  const story = (async () => {
    const detail = await get(`/api/public/${namespace}/${route[2]}`) as { campaign?: { metadataUri?: unknown } };
    const uri = typeof detail?.campaign?.metadataUri === "string" ? detail.campaign.metadataUri : "";
    const path = /^https:\/\/[^/]+(\/api\/public\/cause-campaign-v[23]\/metadata\/[A-Za-z0-9-]{1,64})$/.exec(uri)?.[1];
    if (!path?.startsWith(`/api/public/${namespace}/`)) return null;
    return quickStoryFrom(await get(path));
  })();
  read.set(id, story);
  story.catch(() => read.delete(id));
  return story;
}

import test from "node:test";
import assert from "node:assert/strict";
import { appRequire } from "./app-require.ts";
import { giveView } from "../lib/cause-v5-give-preview.ts";
import type { CauseV5PublicView } from "../lib/cause-v5-view.ts";

/*
 * The web Activity's cause panel (components/web/WebActivityCause.tsx). Every deployment counts its causes from 1, so a
 * gift to v5-1 must never open v3-1: the real panel runs here over fixed public answers, and what it asked is checked.
 */

const now = 2_000_000, DAY = 86_400;
const contractId = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4";
const row = (title: string) => ({ id: "1", title, category: "Medical", summary: "Care.", creatorWallet: "G" + "A".repeat(55), creatorUsername: null,
  location: "Manila, PH", coverSrc: "https://media.example/cause.jpg", media: [], createdAt: String(now - DAY), fundingDeadline: String(now + DAY),
  goal: "1000", total: "100", netTotal: "100", goalUsdCents: null, donorCount: 1, recentDonorCount: 0, state: "Funding", paused: false, recurring: false });
const catalog = (causes: unknown[], listed = true) => Response.json({ ok: true, role: "current", listed, page: { contractId, now: listed ? String(now) : "0", nextOffset: null, causes } });
const activity = (key: string, change: Record<string, unknown> = {}) => Response.json({ ok: true, contractId, ...change, campaign: { id: "1", donorCount: 3, key },
  activity: { donations: [], donationsAvailable: true, updates: [], updatesAvailable: true } });

type Answers = Record<string, () => Response>;
/** v3-1 and v4-1 are listed, and v5-1 is not (`preview`, or hidden): its own page alone answers for it. */
const answers = (view: CauseV5PublicView | null = giveView("open")): Answers => ({
  "cause-campaign-v3/catalog": () => catalog([row("The v3 cause")]), "cause-campaign-v4/catalog": () => catalog([row("The v4 cause")]),
  "cause-campaign-v5/catalog": () => catalog([], false),
  "cause-campaign-v3/1/activity": () => activity("v3"), "cause-campaign-v4/1/activity": () => activity("v4"),
  "cause-campaign-v5/1": () => view ? Response.json({ ok: true, cause: view }) : new Response("{}", { status: 503 }),
});

type Element = { type: unknown; props: Record<string, unknown> & { children?: unknown } };
const nodes = (value: unknown): Element[] => Array.isArray(value) ? value.flatMap(nodes)
  : value && typeof value === "object" && "props" in value ? [value as Element, ...nodes((value as Element).props.children)] : [];

function panel(causeId: string, read: Answers) {
  const slots: unknown[] = [], effects: (() => void)[] = [], asked: string[] = [];
  let cursor = 0, tree: unknown;
  const jsx = (type: unknown, props: Record<string, unknown>) => ({ type, props });
  const { default: Panel } = appRequire({
    globals: { fetch: async (input: string) => {
      const path = new URL(input, "https://salapi.invalid").pathname.replace("/api/public/", "");
      asked.push(path);
      if (!read[path]) throw new Error(`Not asked for ${causeId}: ${path}`);
      return read[path]();
    } },
    stubs: {
      "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "Fragment" },
      react: {
        useState(first: unknown) {
          const at = cursor++;
          if (!(at in slots)) slots[at] = typeof first === "function" ? first() : first;
          return [slots[at], (next: unknown) => { slots[at] = typeof next === "function" ? next(slots[at]) : next; }];
        },
        useEffect(run: () => void, on: unknown[]) {
          const at = cursor++, before = slots[at] as unknown[] | undefined;
          if (before && on.every((value, index) => Object.is(value, before[index]))) return;
          slots[at] = on;
          effects.push(run);
        },
      },
      "@/components/I18nProvider": { useT: () => ({ locale: "en" }) },
      "@/components/cause/CauseActivityFeed": { default: "CauseActivityFeed" }, "@/components/cause/CauseProofOfDelivery": { default: "CauseProofOfDelivery" },
      "@/components/cause-v5/MoneyWent": { default: "MoneyWent" }, "@/components/web/WebCauseParts": { WebCauseCard: "WebCauseCard" },
      "@/lib/ui/useLiveGiftAt": { useLiveGiftAt: () => "" }, "@/lib/ui/usePublicAccountPhotos": { usePublicAccountPhotos: () => new Map() },
    },
  })<{ default(props: Record<string, unknown>): unknown }>("@/components/web/WebActivityCause");
  const draw = () => { cursor = 0; tree = Panel({ causeId, head: "head", gifts: "gifts", wait: "wait" }); for (const run of effects.splice(0)) run(); return tree; };
  const find = (type: string) => nodes(tree).find(node => node.type === type);
  return { find, draw,
    /** What it read beside the lists. */
    causesAsked: () => asked.filter(path => !path.endsWith("/catalog")),
    async settle() { for (let step = 0; step < 20; step++) { draw(); await new Promise(done => setImmediate(done)); } return draw(); },
    open(tab: "activity" | "proof") { (nodes(tree).find(node => node.props.id === `web-cause-tab-${tab}`)!.props.onClick as () => void)(); draw(); },
    card: () => (find("WebCauseCard")?.props.cause ?? null) as { id: string; title: string; organizer: string; organizerRatingUnread: boolean } | null };
}

test("a gift to v5-1 opens Cause v5's own card, donations and proof, and reads nothing of v3-1", async () => {
  const h = panel("v5-1", answers());
  assert.equal(h.draw(), "wait", "the card's place alone, until its cause is read");
  await h.settle();
  assert.deepEqual([h.card()?.id, h.card()?.title, h.card()?.organizer, h.card()?.organizerRatingUnread], ["v5-1", "Solar lamps for Sitio Malinis", "@miraluz", false]);
  h.open("activity");
  const feed = h.find("CauseActivityFeed")!.props as { donorCount: number; activity: { donations: { donor: string | null; grossStroops: string }[] } };
  assert.equal(feed.donorCount, 9);
  assert.deepEqual(feed.activity.donations.map(gift => [gift.donor, gift.grossStroops]), [["@anaruiz", "200000000"], [null, "500000000"], ["@bagussaputra", "500000000"]]);
  h.open("proof");
  assert.equal((h.find("MoneyWent")!.props.view as CauseV5PublicView).routeId, "v5-1");
  assert.ok(Math.abs(Number(h.find("MoneyWent")!.props.now) - Date.now()) < 60_000, "in milliseconds");
  assert.equal(h.find("MoneyWent")!.props.alone, true, "nothing over it says where the cause stands");
  assert.equal(h.find("CauseProofOfDelivery"), undefined);
  assert.deepEqual(h.causesAsked(), ["cause-campaign-v5/1"], "one read of its own page answers all of them");
});

test("v3-1 and v4-1 read their own Activity, and never Cause v5's page", async () => {
  for (const key of ["v3", "v4"]) {
    const h = panel(`${key}-1`, answers());
    await h.settle();
    assert.deepEqual([h.card()?.id, h.card()?.title], [`${key}-1`, `The ${key} cause`]);
    h.open("proof");
    const proof = h.find("CauseProofOfDelivery")!.props;
    assert.deepEqual([(proof.campaign as { key: string }).key, proof.routeId, proof.contractId, proof.now, proof.held, proof.alone], [key, `${key}-1`, contractId, String(now), false, true]);
    assert.equal(h.find("MoneyWent"), undefined);
    assert.deepEqual(h.causesAsked(), [`cause-campaign-${key}/1/activity`]);
    // Held by an admin, and the lists down: the panel says it is held, and its days are counted from this device's clock, never from 0.
    const down = () => new Response("{}", { status: 503 });
    const held = panel(`${key}-1`, { ...answers(), [`cause-campaign-${key}/1/activity`]: () => activity(key, { held: true }),
      ...Object.fromEntries(["v1", "v2", "v3", "v4", "v5"].map(version => [`cause-campaign-${version}/catalog`, down])) });
    await held.settle();
    held.open("proof");
    const shown = held.find("CauseProofOfDelivery")!.props;
    assert.equal(shown.held, true);
    assert.ok(Math.abs(Number(shown.now) - Date.now() / 1000) < 60);
  }
});

test("a Cause v5 that can't be read keeps the History's head and offers Try again; without the lists its card still stands", async () => {
  const lost = panel("v5-1", answers(null));
  assert.ok(nodes(await lost.settle()).length, "it does not wait for good");
  assert.equal(lost.card(), null);
  lost.open("activity");
  assert.equal(lost.find("CauseActivityFeed"), undefined);
  assert.equal(nodes(lost.draw()).find(node => node.type === "p")?.props.className, "causeWait");
  const down = () => new Response("{}", { status: 503 });
  const alone = panel("v5-1", { ...answers(), "cause-campaign-v3/catalog": down, "cause-campaign-v4/catalog": down, "cause-campaign-v5/catalog": down,
    "cause-campaign-v1/catalog": down, "cause-campaign-v2/catalog": down });
  await alone.settle();
  assert.deepEqual([alone.card()?.id, alone.card()?.organizerRatingUnread], ["v5-1", true], "their rating is not known, so it is not said to have none");
});

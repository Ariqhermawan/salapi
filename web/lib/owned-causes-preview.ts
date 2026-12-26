/**
 * Local preview only (NEXT_PUBLIC_LOCAL_PREVIEW=1, never Production): sample causes for Your causes, in the states of its
 * canvas. `/you?causes=none|one|old|xlm|many|money`; without it, three causes of which two need the organizer. `money`: a payment
 * that did not reach the exchange, one that waits to be confirmed, and one cause Salapi stopped. `xlm`: one cause of the
 * contract that held XLM, its first stage paid and its second one with its donors. Loaded on demand, so a real build
 * never carries it to anyone. No key, account or transaction is behind any of them.
 */
import type { CauseV2Campaign } from "./cause-campaign-v2";
import type { CauseHistoryItem } from "./cause-history";
import { grossForArrival, homeMoney, withdrawSplit } from "./cause-v5-money";
import type { CauseV5HomeRow } from "./cause-v5-view";
import { addOwnedCauses, type OwnedCauses } from "./owned-causes";

const usd = (dollars: number) => BigInt(Math.round(dollars * 100)) * 100_000n;
const photo = (name: string) => `/circles/generated/${name}.png`;
const DAY = 86_400, NOW = Math.floor(Date.now() / 1000);

type V5 = { id: number; title: string; image: string; state?: CauseV5HomeRow["state"]; goal: number; given: number; donors: number; out?: number; percent?: number;
  unproven?: number; locked?: number; lockedFee?: number; open?: number; moved?: number; unsettled?: CauseV5HomeRow["unsettled"] };
function v5({ id, title, image, state = "Open", goal, given, donors, out = 0, percent = 3, unproven = 0, locked = 0, lockedFee = 0, open = 0, moved = 0, unsettled = null }: V5): CauseV5HomeRow {
  const organizerFeeBps = percent * 100, pool = usd(given) - usd(out);
  return { routeId: `v5-${id}`, title, photoUrl: photo(image), state, organizerFeeBps, category: "Community", createdAt: (NOW - (10 - id) * DAY) * 1000, donorCount: donors,
    unlisted: false, donatedUnits: String(usd(given)), goalUnits: String(usd(goal)), withdrawableUnits: String(pool), withdrawnUnits: String(usd(out)), poolUnits: String(pool), onProfile: true, unsettled,
    money: homeMoney({ state, pool, withdrawn: usd(out), feeBase: usd(unproven), organizerFeeBps, incomeHeld: usd(locked), feeHeld: usd(lockedFee), incomeClaimable: usd(open), incomeClaimed: usd(moved) }) };
}

type Earlier = { id: number; title: string; state?: CauseV2Campaign["state"]; goal: number; raised: number; donors: number; paused?: boolean; escrow?: number; stages?: unknown[] };
/** A stage donors were shown photos of, and one that was paid too. */
const PROVEN = { proofHash: "a".repeat(64), released: false, funded: "0", organizerFee: "0" }, PAID = { ...PROVEN, released: true };
const v4 = ({ id, title, state = "Funding", goal, raised, donors, paused = false, escrow = raised, stages = [] }: Earlier) => ({ id: String(id), title, category: "Community", state, paused, unlisted: false,
  goal: String(usd(goal)), total: String(usd(raised)), netTotal: String(usd(raised)), escrow: String(usd(escrow)), donorCount: donors, createdAt: String(NOW - (30 - id) * DAY),
  currentStage: 0, stages, feeClaims: [] }) as unknown as CauseV2Campaign;

const ACEH = { id: 3, title: "Shelter and clean water for coastal families", image: "cebu-family-home", goal: 1200, given: 640, donors: 22, out: 215.79, unproven: 215.79, locked: 26.07, lockedFee: 6.47 };
const HAZE = { id: 2, title: "Masks and clean water for families in the West Kalimantan haze", image: "forest-fire-water-station", goal: 1000, given: 1000, donors: 41, percent: 2, locked: 17.64 };
const GARUT = { id: 1, title: "Seed packets for a school garden in Garut", image: "quezon-learning-corner", state: "Ended" as const, goal: 50, given: 50.22, donors: 3, out: 50.22, percent: 5, open: 5.45 };
const SHED = { id: 4, title: "A covered waiting shed for our barangay jeepney stop", image: "quezon-roof-repair", state: "Ended" as const, goal: 2600, given: 2600, donors: 61, out: 2600, percent: 4, moved: 148.1 };
const PHOTOS: Record<string, string> = { "v4-1": photo("quezon-learning-corner"), "v4-2": photo("forest-fire-water-station"), "v4-3": photo("cebu-family-home"),
  "v4-6": photo("tarlac-school-kits"), "v4-7": photo("bohol-reading-shelves"), "v4-8": photo("jakarta-lane-mural"), "v4-9": photo("flood-volunteer-logistics"), "v4-10": photo("dogs-rescue-care"), "v4-11": photo("river-cleanup-round"),
  "v2-61": photo("cebu-community-water") };
const OLD = [v4({ id: 3, title: ACEH.title, goal: 1200, raised: 0, donors: 0 }), v4({ id: 2, title: HAZE.title, goal: 1000, raised: 1.96, donors: 1 }),
  v4({ id: 1, title: GARUT.title, goal: 50, raised: 50.22, donors: 3, state: "Released", escrow: 0, stages: [PAID] })];
const XLM = [v4({ id: 61, title: "Rain barrels for a hillside village in Benguet", goal: 1200, raised: 936.4, donors: 14, state: "InReview", escrow: 468.2, stages: [PAID, PROVEN] })];
const MORE = [v4({ id: 6, title: "School kits for 25 fishing-village kids in Kupang", goal: 1200, raised: 418.5, donors: 17 }),
  v4({ id: 7, title: "Storybooks and a reading corner for a day-care in Benguet", goal: 640, raised: 640, donors: 26, state: "InReview", stages: [PROVEN] }),
  v4({ id: 8, title: "Solar lamps for a dark village lane in Central Lombok", goal: 1450, raised: 92, donors: 6 }),
  v4({ id: 9, title: "First-aid training and kits for 20 barangay volunteers", goal: 950, raised: 120, donors: 5, paused: true }),
  v4({ id: 10, title: "Sterilise and vaccinate 40 village dogs in Gianyar", goal: 1350, raised: 1350, donors: 48, state: "Released", escrow: 0, stages: [PAID] }),
  v4({ id: 11, title: "Plant 6,000 mangrove seedlings on the Cà Mau coastline", goal: 2400, raised: 310, donors: 12, state: "Closed", escrow: 0 })];

const FIRST = { out: 15.79, unproven: 15.79, locked: 0.47, lockedFee: 0.47 };
const MONEY: V5[] = [{ ...ACEH, ...FIRST, unsettled: { state: "not_sent", units: String(usd(15)) } }, { ...HAZE, ...FIRST, unsettled: { state: "sent", units: String(usd(15)) } },
  { ...GARUT, id: 5, state: "Frozen", out: 0, open: 0 }];

const SETS: Record<string, [V5[], CauseV2Campaign[], CauseV2Campaign[]?]> = { money: [MONEY, []], none: [[], []], one: [[ACEH], []], old: [[], OLD], xlm: [[], [], XLM], many: [[ACEH, HAZE, GARUT, SHED], MORE], act: [[ACEH, HAZE, GARUT], []] };

export function previewOwnedCauses(name: string | null): OwnedCauses {
  const [mine, earlier, xlm = []] = SETS[name ?? "act"] ?? SETS.act;
  return addOwnedCauses(null, { v1: { ok: true, causes: [], nextBefore: null }, v2: { ok: true, causes: xlm, nextBefore: null }, v3: { ok: true, causes: [], nextBefore: null },
    v4: { ok: true, causes: earlier, nextBefore: null }, v5: { ok: true, rows: mine.map(v5) }, photos: PHOTOS, reported: [], controls: { held: [], hidden: [] } });
}

export function previewHistory(routeId: string): CauseHistoryItem[] {
  const at = (days: number) => (NOW - days * DAY) * 1000, hash = "a".repeat(64);
  const out = (percent: number, index: number, dollars: number, days: number, note?: string): CauseHistoryItem => {
    const { vault, salapi, organizer } = withdrawSplit(grossForArrival(usd(dollars), percent * 100), percent * 100);
    return { id: `out:${index}`, kind: "out", at: at(days), units: String(usd(dollars)), fees: { salapi: String(vault + salapi), organizer: String(organizer) }, note, hash };
  };
  const proof = (index: number, days: number, ...names: string[]): CauseHistoryItem => ({ id: `proof:${index}`, kind: "proof", at: at(days), photos: names.map(photo) });
  const first = (percent: number, days = 5) => out(percent, 0, 15, days, "First small withdrawal to check the address");
  const fee = (index: number, dollars: number, days: number): CauseHistoryItem => ({ id: `fee:${index}`, kind: "moved", fee: true, at: at(days), units: String(usd(dollars)), hash });
  return ({
    "v5-1": [proof(0, 1, "quezon-learning-corner", "bohol-reading-shelves"), out(5, 1, 31.7, 3, "Seeds and trays from the Garut market"), first(5)],
    "v5-3": [out(3, 1, 190, 3, "Tents and rope for 30 families"), first(3)],
    "v5-4": [{ id: "moved:a", kind: "moved", at: at(1), units: String(usd(148.1)), hash }, proof(1, 2, "quezon-roof-repair", "quezon-family-roof"),
      { ...out(4, 2, 1400, 3, "Roof sheets and paint"), underway: true }, proof(0, 4, "quezon-roof-repair"), out(4, 1, 1029, 6, "Cement, steel and the carpenter's first week"), first(4, 8)],
    "v4-1": [fee(0, 2.7, 4), out(5, 0, 50.22, 5), { ...proof(0, 7, "quezon-learning-corner"), note: "Seeds, trays and soil for the school garden" }],
    "v4-7": [{ ...proof(0, 1, "bohol-reading-shelves"), note: "Two shelves and forty storybooks" }],
    "v4-10": [out(0, 0, 1350, 2), proof(0, 4, "dogs-rescue-care")],
    "v2-61": [{ ...proof(1, 1, "cebu-community-water"), stage: 2 }, { ...fee(0, 14.79, 6), stage: 1 }, { ...out(3, 0, 468.2, 6), stage: 1 }, { ...proof(0, 9, "cebu-community-water"), stage: 1 }],
  } as Record<string, CauseHistoryItem[]>)[routeId] ?? [];
}

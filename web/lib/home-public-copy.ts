import type { HomeCauseCatalog, HomeListedCauses, HomePublicDonation } from "./home-campaigns.ts";
import type { HomeVaultFigure } from "./home-vault.ts";
import { catalogFreshSince } from "./catalog-fresh.ts";

type HomeCatalogCopy = HomeCauseCatalog & { status: "ready"; listed?: HomeListedCauses };
/** Owner decisions 1 and 2 (10 Dec 2026): each public section as last read on this device, drawn before the first paint
 *  while it is under ten minutes old and always read again behind. Public data only, the same for every visitor (no
 *  account, no photo from another origin), so it is not a private-cache entry. A first-ever open has none: its LIVE row
 *  may come in late, and no empty space is held for it. */
const PUBLIC_COPY = "salapi:home-public:v1";
const PUBLIC_COPY_MS = 10 * 60_000;
type Kept<T> = { at: number; value: T };
type PublicCopy = { catalog?: Kept<HomeCatalogCopy>; recent?: Kept<{ ids: string; donations: [string, HomePublicDonation[]][] }>;
  vault?: Kept<HomeVaultFigure> };
const digits = (value: unknown) => typeof value === "string" && /^\d{1,40}$/.test(value);
const keptCatalog = (value: HomeCatalogCopy) => value?.status === "ready" && digits(value.now) && Array.isArray(value.causes)
  && value.causes.every(cause => typeof cause?.id === "string" && typeof cause.title === "string"
    && [cause.createdAt, cause.fundingDeadline, cause.goal, cause.netTotal].every(digits));
const keptRecent = (value: { ids: string; donations: [string, HomePublicDonation[]][] }) => typeof value?.ids === "string"
  && Array.isArray(value.donations) && value.donations.every(([id, list]) => typeof id === "string" && Array.isArray(list)
    && list.every(gift => typeof gift?.id === "string" && digits(gift.amountStroops) && digits(gift.createdAt)
      && (gift.display?.kind === "anonymous" || gift.display?.kind === "public_handle" && typeof gift.display.handle === "string"
        && (gift.display.photoUrl === undefined || /^\/(?!\/)/.test(gift.display.photoUrl)))));
const keptVault = (value: HomeVaultFigure) => digits(value?.balance) && (value.asset === "XLM" || value.asset === "USDC");
export function readPublicCopy(now = Date.now()): PublicCopy {
  try {
    const copy = JSON.parse(window.localStorage.getItem(PUBLIC_COPY) ?? "{}") as PublicCopy;
    // The causes and the LIVE strip read before this tab's own confirmed gift are not drawn (owner decision 4).
    const gift = catalogFreshSince(undefined, now);
    const fresh = <T,>(kept: Kept<T> | undefined, valid: (value: T) => boolean, afterGift = false) => kept && typeof kept.at === "number"
      && kept.at <= now && now - kept.at < PUBLIC_COPY_MS && (!afterGift || gift === null || kept.at > gift) && valid(kept.value) ? kept : undefined;
    return { catalog: fresh(copy?.catalog, keptCatalog, true), recent: fresh(copy?.recent, keptRecent, true), vault: fresh(copy?.vault, keptVault) };
  } catch { return {}; }
}
export function keepPublicCopy<K extends keyof PublicCopy>(part: K, value: NonNullable<PublicCopy[K]>["value"], at = Date.now()) {
  try {
    const copy: unknown = JSON.parse(window.localStorage.getItem(PUBLIC_COPY) ?? "{}");
    window.localStorage.setItem(PUBLIC_COPY, JSON.stringify({ ...(copy && typeof copy === "object" ? copy : {}), [part]: { at, value } }));
  } catch { /* Storage can be unavailable or full: the screen still has it. */ }
}

import { homeTickerCauses, homeTickerDonations, openHomeCauses, type HomeCauseCatalog, type HomeListedCauses, type HomePublicDonation } from "./home-campaigns.ts";
import type { HomeVaultFigure } from "./home-vault.ts";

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
    // Drawn after this tab's own gift too (owner, 10 Dec 2026, option A): the screen is whole at once, and the read
    // behind (`&fresh=`, lib/catalog-fresh.ts) replaces the figures, which roll to the new total (MoneyFlow).
    const fresh = <T,>(kept: Kept<T> | undefined, valid: (value: T) => boolean) => kept && typeof kept.at === "number"
      && kept.at <= now && now - kept.at < PUBLIC_COPY_MS && valid(kept.value) ? kept : undefined;
    return { catalog: fresh(copy?.catalog, keptCatalog), recent: fresh(copy?.recent, keptRecent), vault: fresh(copy?.vault, keptVault) };
  } catch { return {}; }
}
/** Whether a page load draws the LIVE strip from this copy, exactly as Home draws it (the catalog's open causes, with the
 *  donations read for those very causes, else what the catalog's rows carry): [while those donations are under ten
 *  minutes old, once they are not], or null when the catalog is not. */
function liveMark({ catalog, recent }: PublicCopy, dollarsOnly: boolean): [boolean, boolean] | null {
  if (!catalog) return null;
  const causes = openHomeCauses(catalog.value);
  const read = recent?.value.ids === homeTickerCauses(causes).map(cause => cause.id).join(",") ? recent : undefined;
  const draws = (kept?: typeof read) => homeTickerDonations(causes, kept && new Map(kept.value.donations), dollarsOnly).length > 0;
  return [draws(read), draws()];
}
/** Kept beside the copy for HOME_LIVE_BOOT_SCRIPT: whether the next page load draws the strip (a part kept again with the
 *  same value keeps the same answer, with its own new time). Home calls it in the same task as every keepPublicCopy of
 *  the catalog or the donations, so a Home left right after never leaves a mark for another copy. */
export function keepLiveMark(dollarsOnly: boolean, now = Date.now()) {
  try {
    const copy: unknown = JSON.parse(window.localStorage.getItem(PUBLIC_COPY) ?? "{}");
    const kept = copy && typeof copy === "object" ? copy as Record<string, unknown> : {};
    const live = liveMark(readPublicCopy(now), dollarsOnly);
    if (JSON.stringify(kept.live ?? null) !== JSON.stringify(live)) window.localStorage.setItem(PUBLIC_COPY, JSON.stringify({ ...kept, live }));
  } catch { /* Storage can be unavailable or full: nothing is held, as on a first open. */ }
}
/** Before the first paint of a page load of Home: `<html data-home-live="<now>">` while the catalog is under ten minutes
 *  old and the mark says the strip is drawn, with the kept donations or, once they are ten minutes old, without them
 *  (readPublicCopy's own test), so the server's HTML holds the strip's row (components/HomeDonationTicker.tsx) and the
 *  picks never move when React draws it from this copy. Home reads the copy at that same time, and drops the mark once
 *  the strip's own read answers. An older copy (owner, 13 Dec 2026: after a longer break the strip came in late and
 *  pushed the picks down) still holds the row when it last drew the strip; the strip is then drawn from the fresh read. */
export const HOME_LIVE_BOOT_SCRIPT = `(function(){try{var p=location.pathname;if(p!=="/"&&p!=="/app")return;` +
  `var c=JSON.parse(localStorage.getItem(${JSON.stringify(PUBLIC_COPY)})||"{}")||{},l=c.live,n=Date.now(),` +
  `f=function(k){var a=c[k]&&c[k].at;return typeof a==="number"&&a<=n&&n-a<${PUBLIC_COPY_MS}};` +
  `if(Array.isArray(l)&&c.catalog&&(f("catalog")?l[f("recent")?0:1]===true:l[0]===true||l[1]===true))` +
  `document.documentElement.setAttribute("data-home-live",String(n))}catch(e){}})()`;
export function keepPublicCopy<K extends keyof PublicCopy>(part: K, value: NonNullable<PublicCopy[K]>["value"], at = Date.now()) {
  try {
    const copy: unknown = JSON.parse(window.localStorage.getItem(PUBLIC_COPY) ?? "{}");
    window.localStorage.setItem(PUBLIC_COPY, JSON.stringify({ ...(copy && typeof copy === "object" ? copy : {}), [part]: { at, value } }));
  } catch { /* Storage can be unavailable or full: the screen still has it. */ }
}

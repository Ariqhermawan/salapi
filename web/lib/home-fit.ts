// How Home fits a phone's window. The stylesheet draws it (PrototypeHomeScreen.module.css: --home-zoom and
// `@container phone`), so nothing is measured after the first paint; the tests hold the stylesheet to these numbers.
export type HomeFit = { tier: "full" | "short"; zoom: number };

export const HOME_BASE = { width: 360, height: 640 };
export const HOME_SHORT_MAX = 700;
export const HOME_MIN_ZOOM = 0.75;

export function homeFit(width: number, height: number): HomeFit {
  if (!(width > 0) || !(height > 0)) return { tier: "full", zoom: 1 };
  const zoom = Math.max(HOME_MIN_ZOOM, Math.min(1, width / HOME_BASE.width, height / HOME_BASE.height));
  return { tier: height / zoom <= HOME_SHORT_MAX ? "short" : "full", zoom: Math.floor(zoom * 1000) / 1000 };
}

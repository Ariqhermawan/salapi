export type HomeFit = { tier: "full" | "short"; zoom: number };

export const HOME_BASE = { width: 360, height: 640 };
export const HOME_SHORT_MAX = 700;
export const HOME_MIN_ZOOM = 0.75;
export const HOME_FRAME_WIDTH = 390;

export function homeFit(width: number, height: number): HomeFit {
  if (!(width > 0) || !(height > 0)) return { tier: "full", zoom: 1 };
  const wanted = Math.min(1, width / HOME_BASE.width, height / HOME_BASE.height);
  const zoom = Math.max(HOME_MIN_ZOOM, Math.floor(wanted * 1000) / 1000);
  return { tier: height / zoom <= HOME_SHORT_MAX ? "short" : "full", zoom };
}

export const homeGreetingWraps = (width: number): boolean => width > 0 && width < HOME_FRAME_WIDTH;

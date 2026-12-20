/** Seen on this device. The account keeps it too, in Auth user_metadata, so a new device or browser skips it. */
export const HOME_TOUR_KEY = "salapi.home-tour.v1";
export const HOME_TOUR_METADATA_KEY = "salapi_home_tour";

/** Each step's line, in order: Top up, Withdraw, Send, Receive, the Donate, Cause and Activity tabs, the Disaster Vault
 *  card and the account photo (components/HomeTour.tsx finds each on screen). Home's copy table holds all four languages. */
export const TOUR_LINES = [
  "Add money to your Salapi balance.",
  "Takes money out of Salapi: to a bank, an exchange or your own wallet. To pay a friend, use Send.",
  "Pay a friend on Salapi by their @username.",
  "Your wallet address and QR code, to get USDC from another wallet.",
  "Find causes and give to the ones you care about.",
  "Start your own cause and raise money for it.",
  "Every gift, payment and receipt, in one place.",
  "A shared fund for disaster relief. 1% of every gift goes here, and you can add to it.",
  "Tap your photo for your profile, wallet, language and more.",
] as const;

/** True once the account has seen the tour (user_metadata is the account's own: a convenience, never a permission). */
export function tourDone(metadata: unknown): boolean {
  return !!metadata && typeof metadata === "object" && (metadata as Record<string, unknown>)[HOME_TOUR_METADATA_KEY] === true;
}

export type TourBox = { x: number; y: number; w: number; h: number };
export type TourPlace = { below: boolean; left: number; width: number; top?: number; bottom?: number; arrow: number };

const INSET = 16;
const GAP = 12;
const WIDTH = 360;

/** The bubble under a lit part in the top half, over one in the bottom half (the tab bar), kept 16 px inside the layer;
 *  the arrow points at the part's centre. Layer pixels throughout. */
export function placeBubble(spot: TourBox, layer: { w: number; h: number }): TourPlace {
  const width = Math.min(WIDTH, layer.w - INSET * 2);
  const centre = spot.x + spot.w / 2;
  const left = Math.max(INSET, Math.min(centre - width / 2, layer.w - width - INSET));
  const below = spot.y + spot.h / 2 < layer.h / 2;
  const arrow = Math.max(14, Math.min(centre - left - 6, width - 26));
  return below ? { below, left, width, top: spot.y + spot.h + GAP, arrow } : { below, left, width, bottom: layer.h - spot.y + GAP, arrow };
}

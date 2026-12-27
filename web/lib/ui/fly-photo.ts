/** One easing for the popup and the photo that grows into it, so the two arrive together (CausePeek.module.css .sheet). */
const EASE = "cubic-bezier(0.32, 0.72, 0, 1)", MS = 320;

type Box = Pick<DOMRect, "left" | "top" | "width" | "height">;

/** Where the copy starts, from its own place in the popup: the card's photo, centre on centre, as wide as it. One scale for
 *  both ways, so the picture is never squeezed; a taller card photo keeps what stands over and under it. */
export function flightFrom(card: Box, place: Box): { x: number; y: number; scale: number } {
  const scale = card.width / place.width;
  return { x: card.left - place.left, y: card.top + card.height / 2 - place.top - place.height * scale / 2, scale };
}

/**
 * The tapped card's photo grows into the popup's own (a shared element, as React Bits' AnimatedContent moves one): a copy goes
 * from the card to the popup's photo while the sheet rises under it. Only `transform` moves and nothing takes part in either
 * layout. The card's own photo is out of sight meanwhile: it is seen once. Without a photo on both sides, under reduced motion or in a browser without it, the sheet rises alone.
 * @returns stops it at once and leaves the popup's own photo in view.
 */
export function flyPhoto(card: HTMLElement | null | undefined, photo: HTMLElement | null, sheet: HTMLElement): () => void {
  const from = card?.querySelector("img"), layer = sheet.parentElement;
  if (!from?.complete || !from.naturalWidth || !photo || photo.dataset.photo === "none" || !layer || typeof photo.animate !== "function"
    || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return () => {};
  const frame = layer.getBoundingClientRect(), own = photo.getBoundingClientRect(), start = from.getBoundingClientRect();
  // The handset picture on a computer is scaled; and the sheet is measured where its rise starts, below its place.
  const unit = frame.width / layer.offsetWidth || 1, below = sheet.getBoundingClientRect().bottom - frame.bottom;
  if (!start.width || !own.width) return () => {};
  const place = { left: own.left, top: own.top - below, width: own.width, height: own.height };
  const { x, y, scale } = flightFrom(start, place);
  const copy = new Image();
  copy.alt = "";
  copy.decoding = "sync";
  copy.src = from.currentSrc || from.src;
  Object.assign(copy.style, { position: "absolute", left: `${(place.left - frame.left) / unit}px`, top: `${(place.top - frame.top) / unit}px`, width: `${place.width / unit}px`,
    height: `${place.height / unit}px`, maxWidth: "none", objectFit: "cover", borderRadius: getComputedStyle(photo).borderRadius, transformOrigin: "0 0", pointerEvents: "none", willChange: "transform" });
  layer.append(copy);
  photo.style.visibility = from.style.visibility = "hidden";
  let over = false;
  const land = () => { if (over) return; over = true; photo.style.visibility = from.style.visibility = ""; copy.remove(); };
  copy.animate([{ transform: `translate(${x / unit}px, ${y / unit}px) scale(${scale})` }, { transform: "none" }], { duration: MS, easing: EASE, fill: "both" })
    .finished.then(land, land);
  // A page put to sleep mid-flight keeps no copy over the popup.
  window.setTimeout(land, MS * 3);
  return land;
}

/**
 * The gift poster of a finished donation (v4.2 prototype `src/lib/poster.ts`: `drawDonationPoster`). Drawn on a
 * canvas in the browser, so no server sees it. Light only. A cover that cannot be read across origins is left out
 * rather than tainting the canvas. The cause share poster itself lives in `./cause-poster.ts`.
 */

const W = 1080;
const H = 1920;
const FONT = '"Outfit Variable", system-ui, sans-serif';
const MARK = "/salapi-mark-prototype.svg";
const PATTERN = "/illustrations/home-card-pattern.png";

function load(src: string) {
  return new Promise<HTMLImageElement | null>(resolve => {
    const image = new Image();
    try {
      if (new URL(src, window.location.href).origin !== window.location.origin) image.crossOrigin = "anonymous";
    } catch { resolve(null); return; }
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

function rounded(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
}

/** Breaks `text` into lines no wider than `max`, at most `limit`; the last one ends in an ellipsis. */
function wrap(c: CanvasRenderingContext2D, text: string, max: number, limit: number) {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (c.measureText(next).width <= max) line = next;
    else { if (line) out.push(line); line = word; }
  }
  if (line) out.push(line);
  if (out.length <= limit) return out;
  const kept = out.slice(0, limit);
  let last = kept[limit - 1];
  while (last.length > 1 && c.measureText(`${last}…`).width > max) last = last.slice(0, -1);
  kept[limit - 1] = `${last}…`;
  return kept;
}

function toBlob(canvas: HTMLCanvasElement) {
  return new Promise<Blob | null>(resolve => {
    try { canvas.toBlob(resolve, "image/png"); } catch { resolve(null); }
  });
}

/** The gift poster of a finished donation (prototype `drawDonationPoster`): "compact" on the success screen,
 *  "story" (9:16) for the share sheet. `lines` are already translated. */
export async function drawGiftPoster(input: { cover?: string | null; title: string; amountLine: string; destinationLine: string;
  lines: string[]; layout: "story" | "compact" }): Promise<Blob | null> {
  await document.fonts?.ready;
  const canvas = document.createElement("canvas");
  const c = canvas.getContext("2d");
  if (!c) return null;
  const [photo, logo, mesh] = await Promise.all([input.cover ? load(input.cover) : null, load(MARK), load(PATTERN)]);
  const story = input.layout === "story";
  const width = 350;
  const inset = story ? 28 : 16;
  const textX = inset + (story ? 18 : 0);
  const textWidth = width - 2 * textX;
  const apart = !story;
  const titleFont = apart ? `600 19px ${FONT}` : `600 20px ${FONT}`;
  c.font = titleFont;
  const title = wrap(c, apart ? input.destinationLine : `${input.amountLine} ${input.destinationLine}`, textWidth, 3);
  c.font = `400 14px ${FONT}`;
  const details = story ? input.lines.flatMap(line => wrap(c, line, textWidth, 2)) : wrap(c, input.lines.join(" · "), textWidth, 3);
  const amountHeight = apart ? 37 : 0;
  const captionHeight = amountHeight + title.length * 24 + 9 + details.length * 19;
  const imageHeight = story ? 240 : 192;
  const brandSpace = story || !photo ? 48 : 0;
  const introHeight = brandSpace + (photo ? imageHeight : 0) + (photo || story ? 16 : 0);
  const contentHeight = introHeight + captionHeight + (story ? 20 : 0);
  const height = story ? width * H / W : 8 + contentHeight + 16;
  const topY = story ? (height - contentHeight) / 2 : 8;
  const amountY = topY + introHeight;
  const titleY = amountY + amountHeight;
  const detailsY = titleY + title.length * 24 + 9;
  canvas.width = W;
  canvas.height = story ? H : Math.round(height * W / width);
  c.scale(W / width, W / width);
  const blue = c.createLinearGradient(0, 0, width, height);
  blue.addColorStop(0, "#335cff");
  blue.addColorStop(1, "#203eaf");
  c.fillStyle = blue;
  c.fillRect(0, 0, width, height);
  if (mesh) {
    c.globalAlpha = story ? 1 : 0.22;
    c.drawImage(mesh, 0, 0, width, height);
    c.globalAlpha = 1;
  }
  if (story) {
    c.save();
    c.fillStyle = "#fff";
    c.shadowColor = "rgba(14, 18, 27, 0.25)";
    c.shadowBlur = 16 * W / width;
    c.shadowOffsetY = 6 * W / width;
    rounded(c, inset, topY + brandSpace, width - 2 * inset, contentHeight - brandSpace, 16);
    c.fill();
    c.restore();
  }
  if (photo) {
    const px = story ? inset : 8;
    const py = topY + brandSpace;
    const pw = width - 2 * px;
    const scale = Math.max(pw / photo.width, imageHeight / photo.height);
    c.save();
    if (story) {
      rounded(c, px, py, pw, contentHeight - brandSpace, 16);
      c.clip();
      c.beginPath();
      c.rect(px, py, pw, imageHeight);
      c.clip();
    } else {
      rounded(c, px, py, pw, imageHeight, 12);
      c.clip();
    }
    c.drawImage(photo, px + (pw - photo.width * scale) / 2, py + (imageHeight - photo.height * scale) / 2, photo.width * scale, photo.height * scale);
    if (!story) {
      const shade = c.createLinearGradient(0, py, 0, py + 72);
      shade.addColorStop(0, "rgba(0,0,0,0.55)");
      shade.addColorStop(1, "rgba(0,0,0,0)");
      c.fillStyle = shade;
      c.fillRect(px, py, pw, 72);
    }
    c.restore();
  }
  c.textBaseline = "top";
  c.textAlign = "left";
  c.fillStyle = "#fff";
  c.font = `600 16px ${FONT}`;
  const logoSpace = logo ? 30 : 0;
  const brandX = story ? (width - logoSpace - c.measureText("Salapi").width) / 2 : inset + 2;
  const brandY = story ? topY : topY + 10;
  if (logo) c.drawImage(logo, brandX, brandY, 24, 24);
  c.fillText("Salapi", brandX + logoSpace, brandY + 2);
  c.fillStyle = story ? "#0e121b" : "#fff";
  if (apart) {
    c.font = `600 30px ${FONT}`;
    c.fillText(input.amountLine, textX, amountY, textWidth);
  }
  c.font = titleFont;
  title.forEach((line, index) => c.fillText(line, textX, titleY + index * 24, textWidth));
  c.font = `400 14px ${FONT}`;
  c.fillStyle = story ? "#525866" : "#fff";
  details.forEach((line, index) => c.fillText(line, textX, detailsY + index * 19, textWidth));
  return toBlob(canvas);
}

// The same canvas, brand and helpers for the other receipt posters (the transfer poster in ./transfer-poster.ts),
// so every shared receipt is drawn alike.
export {
  W as POSTER_WIDTH, H as POSTER_HEIGHT, FONT as POSTER_FONT, MARK as POSTER_MARK, PATTERN as POSTER_PATTERN,
  load as loadPosterImage, rounded as posterRoundRect, wrap as wrapPosterText, toBlob as posterBlob,
};

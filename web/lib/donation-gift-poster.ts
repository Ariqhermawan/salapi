// The thank-you poster of a gift to a cause, ported from the prototype's drawGiftPoster /
// drawDonationPoster (salapi-prototype src/lib/poster.ts). The cause variant only: left-aligned
// words, the cause title SemiBold, and no photo box when the cause has no cover to draw.

const W = 1080;
const H = 1920;
const FONT = '"Outfit Variable", system-ui, sans-serif';

const load = (src: string) => new Promise<HTMLImageElement | null>((resolve) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => resolve(null);
  image.src = src;
});

/** Breaks `text` into lines no wider than `max`, at most `limit`; the last one ends in an ellipsis. */
function wrap(context: CanvasRenderingContext2D, text: string, max: number, limit: number) {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (context.measureText(next).width <= max) line = next;
    else {
      if (line) out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  if (out.length <= limit) return out;
  const kept = out.slice(0, limit);
  let last = kept[limit - 1];
  while (last.length > 1 && context.measureText(`${last}…`).width > max) last = last.slice(0, -1);
  kept[limit - 1] = `${last}…`;
  return kept;
}

export type GiftPosterText = { amountLine: string; destination: string; details: string[] };

/** `story` is the 1080 × 1920 poster the Share sheet hands over; `compact` is the card. */
export async function drawDonationGiftPoster(cover: string | null, text: GiftPosterText, layout: "story" | "compact"): Promise<Blob | null> {
  await document.fonts.ready;
  const canvas = document.createElement("canvas");
  const c = canvas.getContext("2d");
  if (!c) return null;
  const [photo, logo, mesh] = await Promise.all([cover ? load(cover) : null, load("/salapi-mark-prototype.svg"), load("/illustrations/home-card-pattern.png")]);
  const story = layout === "story";
  const width = 350;
  const inset = story ? 28 : 16;
  const textX = inset + (story ? 18 : 0);
  const textWidth = width - 2 * textX;
  // "I gave …" on its own line over the destination on the card; one headline on the poster.
  const apart = !story;
  const titleFont = apart ? `600 19px ${FONT}` : `600 20px ${FONT}`;
  c.font = titleFont;
  const title = wrap(c, apart ? text.destination : `${text.amountLine} ${text.destination}`, textWidth, 3);
  c.font = `400 14px ${FONT}`;
  const details = story ? text.details.flatMap(line => wrap(c, line, textWidth, 2)) : wrap(c, text.details.join(" · "), textWidth, 3);
  const amountHeight = apart ? 37 : 0;
  const captionHeight = amountHeight + title.length * 24 + 9 + details.length * 19;
  const imageHeight = story ? 240 : 192;
  const brandSpace = story || !photo ? 48 : 0;
  const introHeight = brandSpace + (photo ? imageHeight : 0) + (photo || story ? 16 : 0);
  const contentHeight = introHeight + captionHeight + (story ? 20 : 0);
  const height = story ? width * H / W : 8 + contentHeight + 16;
  const top = story ? (height - contentHeight) / 2 : 8;
  const amountY = top + introHeight;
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
    c.beginPath();
    c.roundRect(inset, top + brandSpace, width - 2 * inset, contentHeight - brandSpace, 16);
    c.fill();
    c.restore();
  }
  if (photo) {
    const x = story ? inset : 8;
    const y = top + brandSpace;
    const w = width - 2 * x;
    const scale = Math.max(w / photo.width, imageHeight / photo.height);
    c.save();
    c.beginPath();
    if (story) c.rect(x, y, w, imageHeight);
    else c.roundRect(x, y, w, imageHeight, 12);
    c.clip();
    c.drawImage(photo, x + (w - photo.width * scale) / 2, y + (imageHeight - photo.height * scale) / 2, photo.width * scale, photo.height * scale);
    if (!story) {
      const shade = c.createLinearGradient(0, y, 0, y + 72);
      shade.addColorStop(0, "rgba(0,0,0,0.55)");
      shade.addColorStop(1, "rgba(0,0,0,0)");
      c.fillStyle = shade;
      c.fillRect(x, y, w, 72);
    }
    c.restore();
  }
  c.textBaseline = "top";
  c.textAlign = "left";
  c.fillStyle = "#fff";
  c.font = `600 16px ${FONT}`;
  const logoSpace = logo ? 30 : 0;
  const brandX = story ? (width - logoSpace - c.measureText("Salapi").width) / 2 : inset + 2;
  const brandY = story ? top : top + 10;
  if (logo) c.drawImage(logo, brandX, brandY, 24, 24);
  c.fillText("Salapi", brandX + logoSpace, brandY + 2);
  c.fillStyle = story ? "#0e121b" : "#fff";
  if (apart) {
    c.font = `600 30px ${FONT}`;
    c.fillText(text.amountLine, textX, amountY, textWidth);
  }
  c.font = titleFont;
  title.forEach((line, i) => c.fillText(line, textX, titleY + i * 24, textWidth));
  c.font = `400 14px ${FONT}`;
  c.fillStyle = story ? "#525866" : "#fff";
  details.forEach((line, i) => c.fillText(line, textX, detailsY + i * 19, textWidth));
  return new Promise(resolve => canvas.toBlob(resolve, "image/png"));
}

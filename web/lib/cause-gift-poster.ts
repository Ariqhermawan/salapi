/**
 * The gift poster of a finished donation (v4.2 prototype `src/lib/poster.ts`: `drawDonationPoster`, laid out as the
 * Thank you card since 9 Dec 2026). Drawn on a canvas in the browser, so no server sees it. Light only. An image that
 * cannot be read across origins is left out rather than tainting the canvas. The cause share poster itself lives in `./cause-poster.ts`.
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

const INK = "#0e121b";
const SOFT = "#525866";
const BLUE = "#335cff";
const TINT = "#ebf1ff";

/** A round avatar: the photo when it loaded, else the initials on the brand blue at 10%. `ring` draws a 3px ring. */
function avatar(c: CanvasRenderingContext2D, cx: number, cy: number, size: number, photo: HTMLImageElement | null, initials: string, ring: string | null) {
  const r = size / 2;
  if (ring) {
    c.beginPath();
    c.arc(cx, cy, r + 3, 0, Math.PI * 2);
    c.fillStyle = ring;
    c.fill();
  }
  c.save();
  c.beginPath();
  c.arc(cx, cy, r, 0, Math.PI * 2);
  c.clip();
  c.fillStyle = "#fff";
  c.fillRect(cx - r, cy - r, size, size);
  if (photo) {
    const scale = Math.max(size / photo.width, size / photo.height);
    c.drawImage(photo, cx - photo.width * scale / 2, cy - photo.height * scale / 2, photo.width * scale, photo.height * scale);
  } else {
    // The receipt's initials mark: the brand blue at 10% on white, dark letters.
    c.fillStyle = "#476cff1a";
    c.fillRect(cx - r, cy - r, size, size);
    c.fillStyle = "#171717";
    c.font = `600 ${Math.round(size * 0.36)}px ${FONT}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(initials, cx, cy + 1);
  }
  c.restore();
}

/** The Disaster Vault mark when its piggy bank cannot be read: a shield on the blue tint, `size` across. */
function shield(c: CanvasRenderingContext2D, cx: number, cy: number, size: number) {
  const k = size / 20;
  c.beginPath();
  c.arc(cx, cy, 10 * k, 0, Math.PI * 2);
  c.fillStyle = TINT;
  c.fill();
  c.beginPath();
  c.moveTo(cx, cy - 5 * k);
  c.lineTo(cx + 4 * k, cy - 3.4 * k);
  c.lineTo(cx + 4 * k, cy);
  c.quadraticCurveTo(cx + 4 * k, cy + 3.6 * k, cx, cy + 5.2 * k);
  c.quadraticCurveTo(cx - 4 * k, cy + 3.6 * k, cx - 4 * k, cy);
  c.lineTo(cx - 4 * k, cy - 3.4 * k);
  c.closePath();
  c.strokeStyle = BLUE;
  c.lineWidth = 1.4 * k;
  c.stroke();
}

/** The organizer's photo and the vault's piggy bank on the poster, as on the Thank you card (owner decision, 9 Dec 2026). */
const FOOT_MARK = 28;

const initial = (name: string) => name.replace(/^@/, "").charAt(0).toUpperCase();

/** A person on the poster: the @username (or short address) and the photo the screen shows, when there is one. */
export type GiftPosterPerson = { name: string; photoUrl?: string | null };

/** Remix's heart-3-fill, the mark an Anonymous gift wears on the Thank you card and in the comment sheet. */
const HEART = "M16.5 3C19.5376 3 22 5.5 22 9C22 16 14.5 20 12 21.5C9.5 20 2 16 2 9C2 5.5 4.5 3 7.5 3C9.35997 3 11 4 12 5C13 4 14.64 3 16.5 3Z";

/** K15 (Ariq, 20 Dec 2026): an Anonymous donor's avatar, a grey heart on the light fill inside the same white ring. */
function heartAvatar(c: CanvasRenderingContext2D, cx: number, cy: number, size: number) {
  c.beginPath();
  c.arc(cx, cy, size / 2 + 3, 0, Math.PI * 2);
  c.fillStyle = "#fff";
  c.fill();
  c.beginPath();
  c.arc(cx, cy, size / 2, 0, Math.PI * 2);
  c.fillStyle = "#f2f2f2";
  c.fill();
  const k = size / 2.5 / 24;
  c.save();
  c.translate(cx - 12 * k, cy - 12 * k);
  c.scale(k, k);
  c.fillStyle = "#5c5c5c";
  c.fill(new Path2D(HEART));
  c.restore();
}

export type GiftPosterInput = {
  cover?: string | null;
  title: string;
  /** The donor; null draws no name and no avatar. `anonymous` (K15) draws the heart and no photo is asked for. */
  donor: (GiftPosterPerson & { anonymous?: boolean }) | null;
  /** The amount as written in `amountLine` ("$1"), drawn in a chip. */
  amount: string;
  amountLine: string;
  destinationLine: string;
  organizer: GiftPosterPerson & { label: string };
  /** `art`: the vault's piggy bank (a same-origin image), drawn at the organizer photo's size. */
  vault: { label: string; line: string; art?: string | null };
};

/**
 * The 9:16 gift poster the Share sheet hands over (owner decision 9 Dec 2026, mockup "Revamp Thank you"): Salapi's
 * mark over a white card with the cause photo, the donor's photo and @username, "gave $1" with the amount in a chip,
 * the cause, and the organizer and the Disaster Vault's 1% side by side, each with its 28 px photo or piggy bank and the
 * vault's line wrapped to at most three lines. The Thank you screen shows the same card.
 * Words come translated; photos load as `load` allows, and one that cannot be read falls back to the initials.
 */
export async function drawGiftPoster(input: GiftPosterInput): Promise<Blob | null> {
  await document.fonts?.ready;
  const canvas = document.createElement("canvas");
  const c = canvas.getContext("2d");
  if (!c) return null;
  const [photo, logo, mesh, face, host, pig] = await Promise.all([input.cover ? load(input.cover) : null, load(MARK), load(PATTERN),
    input.donor?.photoUrl && !input.donor.anonymous ? load(input.donor.photoUrl) : null, input.organizer.photoUrl ? load(input.organizer.photoUrl) : null,
    input.vault.art ? load(input.vault.art) : null]);
  const width = 350;
  const height = width * H / W;
  const cardX = 28;
  const cardW = width - 2 * cardX;
  const textX = cardX + 18;
  const textW = cardW - 36;
  const photoH = photo ? 200 : 56;
  // "gave $1": the amount sits in a chip; when the line is too long the words before it take a row of their own.
  c.font = `600 30px ${FONT}`;
  const at = input.amountLine.indexOf(input.amount);
  const lead = (at < 0 ? input.amountLine : input.amountLine.slice(0, at)).trim();
  const rest = at < 0 ? "" : input.amountLine.slice(at + input.amount.length).trim();
  const chipW = at < 0 ? 0 : c.measureText(input.amount).width + 22;
  const space = c.measureText(" ").width;
  const oneRow = c.measureText(lead).width + (lead ? space : 0) + chipW + (rest ? space + c.measureText(rest).width : 0) <= textW;
  c.font = `500 19px ${FONT}`;
  const title = wrap(c, input.destinationLine, textW, 3);
  const amountY = photoH + (input.donor ? 30 : 18);
  const titleY = amountY + (oneRow ? 1 : 2) * 44 + 2;
  const footY = titleY + title.length * 24 + 14;
  // Organizer | Disaster Vault: two columns from the text's left edge to 12 px inside the card, a 28 px mark in each,
  // and the value beside it (the vault's line on up to three lines).
  const footW = cardX + cardW - 12 - textX;
  const half = footW / 2;
  const valueW = half - 10 - FOOT_MARK - 6;
  c.font = `500 13px ${FONT}`;
  const organizerLines = wrap(c, input.organizer.name, valueW, 1);
  const vaultLines = wrap(c, input.vault.line, valueW, 3);
  const block = Math.max(FOOT_MARK, vaultLines.length * 16);
  const cardH = footY + 34 + block + 14;
  const top = (height - 48 - cardH) / 2;
  const cardY = top + 48;
  canvas.width = W;
  canvas.height = H;
  c.scale(W / width, W / width);

  const blue = c.createLinearGradient(0, 0, width, height);
  blue.addColorStop(0, BLUE);
  blue.addColorStop(1, "#203eaf");
  c.fillStyle = blue;
  c.fillRect(0, 0, width, height);
  if (mesh) c.drawImage(mesh, 0, 0, width, height);
  c.textBaseline = "top";
  c.textAlign = "left";
  c.fillStyle = "#fff";
  c.font = `600 16px ${FONT}`;
  const logoSpace = logo ? 30 : 0;
  const brandX = (width - logoSpace - c.measureText("Salapi").width) / 2;
  if (logo) c.drawImage(logo, brandX, top, 24, 24);
  c.fillText("Salapi", brandX + logoSpace, top + 2);

  c.save();
  c.fillStyle = "#fff";
  c.shadowColor = "rgba(14, 18, 27, 0.25)";
  c.shadowBlur = 16 * W / width;
  c.shadowOffsetY = 6 * W / width;
  rounded(c, cardX, cardY, cardW, cardH, 16);
  c.fill();
  c.restore();
  // The cause photo across the card's top (a blue tint band when the cause has none).
  c.save();
  rounded(c, cardX, cardY, cardW, cardH, 16);
  c.clip();
  c.beginPath();
  c.rect(cardX, cardY, cardW, photoH);
  c.clip();
  if (photo) {
    const scale = Math.max(cardW / photo.width, photoH / photo.height);
    c.drawImage(photo, cardX + (cardW - photo.width * scale) / 2, cardY + (photoH - photo.height * scale) / 2, photo.width * scale, photo.height * scale);
  } else {
    c.fillStyle = TINT;
    c.fillRect(cardX, cardY, cardW, photoH);
  }
  c.restore();

  if (input.donor) {
    if (input.donor.anonymous) heartAvatar(c, textX + 23, cardY + photoH, 46);
    else avatar(c, textX + 23, cardY + photoH, 46, face, initial(input.donor.name), "#fff");
    c.textAlign = "left";
    c.textBaseline = "top";
    c.fillStyle = INK;
    c.font = `600 18px ${FONT}`;
    c.fillText(input.donor.name, textX + 56, cardY + photoH + 4, textW - 56);
  }

  c.font = `600 30px ${FONT}`;
  c.textAlign = "left";
  c.textBaseline = "middle";
  let x = textX;
  let y = cardY + amountY + 21;
  c.fillStyle = INK;
  if (lead) {
    c.fillText(lead, x, y, textW);
    if (oneRow) x += c.measureText(lead).width + space;
    else y += 44;
  }
  if (chipW) {
    c.fillStyle = BLUE;
    rounded(c, x, y - 21, chipW, 42, 12);
    c.fill();
    c.fillStyle = "#fff";
    c.fillText(input.amount, x + 11, y + 1);
    x += chipW + space;
  }
  if (rest) {
    c.fillStyle = INK;
    c.fillText(rest, x, y, Math.max(1, textX + textW - x));
  }

  c.textBaseline = "top";
  c.font = `500 19px ${FONT}`;
  c.fillStyle = INK;
  title.forEach((line, index) => c.fillText(line, textX, cardY + titleY + index * 24, textW));

  // Organizer | Disaster Vault, as two columns under a hairline.
  const lineY = cardY + footY;
  const middle = lineY + 34 + block / 2;
  c.fillStyle = "#e1e4ea";
  c.fillRect(textX, lineY, footW, 1);
  c.fillRect(textX + half, lineY + 12, 1, block + 22);
  const column = (left: number, label: string, lines: string[], mark: (cx: number, cy: number) => void) => {
    c.textAlign = "left";
    c.textBaseline = "top";
    c.font = `400 12px ${FONT}`;
    c.fillStyle = SOFT;
    c.fillText(label, left, lineY + 12, half - 10);
    mark(left + FOOT_MARK / 2, middle);
    c.textAlign = "left";
    c.textBaseline = "middle";
    c.font = `500 13px ${FONT}`;
    c.fillStyle = INK;
    lines.forEach((line, index) => c.fillText(line, left + FOOT_MARK + 6, middle + (index - (lines.length - 1) / 2) * 16 + 1, valueW));
  };
  column(textX, input.organizer.label, organizerLines, (cx, cy) => avatar(c, cx, cy, FOOT_MARK, host, initial(input.organizer.name), null));
  column(textX + half + 10, input.vault.label, vaultLines, (cx, cy) => pig
    ? c.drawImage(pig, cx - FOOT_MARK * 0.75, cy - FOOT_MARK / 2, FOOT_MARK * 1.5, FOOT_MARK)
    : shield(c, cx, cy, FOOT_MARK));
  return toBlob(canvas);
}

// The same canvas, brand and helpers for the other receipt posters (the transfer poster in ./transfer-poster.ts),
// so every shared receipt is drawn alike.
export {
  W as POSTER_WIDTH, H as POSTER_HEIGHT, avatar as posterAvatar, FONT as POSTER_FONT, MARK as POSTER_MARK, PATTERN as POSTER_PATTERN,
  load as loadPosterImage, rounded as posterRoundRect, wrap as wrapPosterText, toBlob as posterBlob,
};

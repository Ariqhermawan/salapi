/**
 * The poster of a plain transfer, in the look of the gift poster (`./cause-gift-poster.ts`, the prototype's
 * drawDonationPoster): the brand blue with the wave mesh, Salapi's mark and name, and for the 9:16 story a white
 * card that holds the send doodle, the other person's avatar, one headline, the date and a small
 * "Stellar Testnet" note. Drawn on a canvas in the browser, so nothing is uploaded. Light only.
 *
 * The words come from `transferShareWords` (./transfer-share.ts): an amount, an @username and the date, never a
 * wallet address or a transaction hash. A photo is drawn only when the receipt itself already shows it (the
 * owner's photo consent); one that cannot be read across origins falls back to the initials, so the canvas is
 * never tainted.
 */
import {
  POSTER_FONT as FONT, POSTER_HEIGHT as H, POSTER_MARK, POSTER_PATTERN, POSTER_WIDTH as W,
  loadPosterImage, posterBlob, posterRoundRect, wrapPosterText,
} from "./cause-gift-poster.ts";

const DOODLE = "/prototype-ui/doodle-coins.png";
const INK = "#0e121b";
const SOFT = "#525866";
const BLUE = "#335cff";

export type TransferPosterInput = {
  headline: string;
  date: string;
  network: string;
  /** Two letters for the avatar circle; empty draws no avatar. */
  initials: string;
  /** Only a photo the receipt already shows with the owner's consent. */
  photoUrl?: string | null;
  layout: "story" | "compact";
};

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
  if (photo) {
    const scale = Math.max(size / photo.width, size / photo.height);
    c.drawImage(photo, cx - photo.width * scale / 2, cy - photo.height * scale / 2, photo.width * scale, photo.height * scale);
  } else {
    // The receipt's initials mark: the brand blue at 10% on white, dark letters.
    c.fillStyle = "#fff";
    c.fillRect(cx - r, cy - r, size, size);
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

/** "story" (1080 × 1920) is what the Share sheet hands over; "compact" is the card, as the gift poster has. */
export async function drawTransferPoster(input: TransferPosterInput): Promise<Blob | null> {
  await document.fonts?.ready;
  const canvas = document.createElement("canvas");
  const c = canvas.getContext("2d");
  if (!c) return null;
  const story = input.layout === "story";
  const named = input.initials.length > 0;
  const [logo, mesh, doodle, photo] = await Promise.all([
    loadPosterImage(POSTER_MARK), loadPosterImage(POSTER_PATTERN), story ? loadPosterImage(DOODLE) : null,
    named && input.photoUrl ? loadPosterImage(input.photoUrl) : null,
  ]);

  const width = 350;
  const inset = story ? 28 : 16;
  const textX = inset + (story ? 18 : 0);
  const textWidth = width - 2 * textX;
  const headlineFont = story ? `600 22px ${FONT}` : `600 20px ${FONT}`;
  const headlineLine = story ? 28 : 26;
  c.font = headlineFont;
  const headline = wrapPosterText(c, input.headline, textWidth, 3);
  c.font = `400 14px ${FONT}`;
  const details = story ? [input.date].filter(Boolean) : wrapPosterText(c, [input.date, input.network].filter(Boolean).join(" · "), textWidth, 2);

  const brandSpace = 48;
  const avatarSize = story ? 56 : 48;
  const doodleHeight = doodle ? 168 : 0;
  // Story: the white card's padding, the doodle, the avatar, the headline, the date and the network pill.
  const cardTop = 20;
  const doodleY = cardTop;
  const avatarY = doodleY + doodleHeight + (doodle ? 8 : 0);
  const headlineY = (named ? avatarY + avatarSize + 14 : avatarY + 4);
  const detailsY = headlineY + headline.length * headlineLine + 6;
  const pillY = detailsY + details.length * 19 + 12;
  const pillHeight = story ? 24 : 0;
  const cardHeight = story ? pillY + pillHeight + 22 : 0;
  // Compact: the brand line, the avatar, the headline and one line of date and network on the blue.
  const compactAvatarY = brandSpace + 8;
  const compactHeadlineY = compactAvatarY + (named ? avatarSize + 14 : 0);
  const compactDetailsY = compactHeadlineY + headline.length * headlineLine + 6;
  const compactHeight = compactDetailsY + details.length * 19 + 18;

  const contentHeight = brandSpace + cardHeight;
  const height = story ? width * H / W : compactHeight;
  const top = story ? (height - contentHeight) / 2 : 0;
  canvas.width = W;
  canvas.height = story ? H : Math.round(height * W / width);
  c.scale(W / width, W / width);

  const blue = c.createLinearGradient(0, 0, width, height);
  blue.addColorStop(0, BLUE);
  blue.addColorStop(1, "#203eaf");
  c.fillStyle = blue;
  c.fillRect(0, 0, width, height);
  if (mesh) {
    c.globalAlpha = story ? 1 : 0.22;
    c.drawImage(mesh, 0, 0, width, height);
    c.globalAlpha = 1;
  }

  // Salapi's mark beside its name: centred over the story's card, top left on the compact card.
  c.textBaseline = "top";
  c.textAlign = "left";
  c.fillStyle = "#fff";
  c.font = `600 16px ${FONT}`;
  const logoSpace = logo ? 30 : 0;
  const brandX = story ? (width - logoSpace - c.measureText("Salapi").width) / 2 : inset + 2;
  const brandY = story ? top : 14;
  if (logo) c.drawImage(logo, brandX, brandY, 24, 24);
  c.fillText("Salapi", brandX + logoSpace, brandY + 2);

  const middle = width / 2;
  if (story) {
    const cardY = top + brandSpace;
    c.save();
    c.fillStyle = "#fff";
    c.shadowColor = "rgba(14, 18, 27, 0.25)";
    c.shadowBlur = 16 * W / width;
    c.shadowOffsetY = 6 * W / width;
    posterRoundRect(c, inset, cardY, width - 2 * inset, cardHeight, 16);
    c.fill();
    c.restore();
    if (doodle) {
      const scale = Math.min((width - 2 * inset - 32) / doodle.width, doodleHeight / doodle.height);
      c.drawImage(doodle, middle - doodle.width * scale / 2, cardY + doodleY, doodle.width * scale, doodle.height * scale);
    }
    if (named) avatar(c, middle, cardY + avatarY + avatarSize / 2, avatarSize, photo, input.initials, null);
    c.textBaseline = "top";
    c.textAlign = "center";
    c.fillStyle = INK;
    c.font = headlineFont;
    headline.forEach((line, index) => c.fillText(line, middle, cardY + headlineY + index * headlineLine, textWidth));
    c.font = `400 14px ${FONT}`;
    c.fillStyle = SOFT;
    details.forEach((line, index) => c.fillText(line, middle, cardY + detailsY + index * 19, textWidth));
    // The network note: a small pill, so it reads as a label and not as part of the sentence.
    c.font = `600 12px ${FONT}`;
    const pillWidth = c.measureText(input.network).width + 20;
    c.fillStyle = "#ebf1ff";
    posterRoundRect(c, middle - pillWidth / 2, cardY + pillY, pillWidth, pillHeight, 12);
    c.fill();
    c.fillStyle = BLUE;
    c.textBaseline = "middle";
    c.fillText(input.network, middle, cardY + pillY + pillHeight / 2 + 1);
  } else {
    if (named) avatar(c, textX + avatarSize / 2, compactAvatarY + avatarSize / 2, avatarSize, photo, input.initials, "#ffffff");
    c.textBaseline = "top";
    c.textAlign = "left";
    c.fillStyle = "#fff";
    c.font = headlineFont;
    headline.forEach((line, index) => c.fillText(line, textX, compactHeadlineY + index * headlineLine, textWidth));
    c.font = `400 14px ${FONT}`;
    details.forEach((line, index) => c.fillText(line, textX, compactDetailsY + index * 19, textWidth));
  }
  return posterBlob(canvas);
}

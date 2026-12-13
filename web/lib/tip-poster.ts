/**
 * The poster a tipper shares (owner pick A4, 14 Dec 2026): written for the friends who see it, so they tip the
 * organizer too. The transfer poster's look (./transfer-poster.ts): the brand blue with the wave mesh, Salapi's mark
 * and name, a white card; inside it the tip doodle, the organizer's photo in the tip's gold ring, "I tipped @x $1.00",
 * a thank-you that names no cause, the "Tip @x too" button and the organizer's profile, then the Stellar Testnet pill
 * under the card. No tipper photo or name and no cause (owner, 14 Dec 2026). Drawn in the browser, nothing uploaded.
 * The words come from `tipShareWords` (./transfer-share.ts).
 */
import {
  POSTER_FONT as FONT, POSTER_HEIGHT as H, POSTER_MARK, POSTER_PATTERN, POSTER_WIDTH as W,
  loadPosterImage, posterAvatar as avatar, posterBlob, posterRoundRect, wrapPosterText,
} from "./cause-gift-poster.ts";

const DOODLE = "/prototype-causes/doodle-tip-thanks.png";
const INK = "#0e121b";
const SOFT = "#525866";
const BLUE = "#335cff";
/** The gold of the tip card (ActivityRevamp.module.css), as the photo's ring. */
const GOLD_LINE = "#efcb7b";

export type TipPosterInput = {
  headline: string;
  body: string;
  action: string;
  link: string;
  network: string;
  /** The organizer's two letters, drawn when there is no photo. */
  initials: string;
  /** Only the organizer's profile photo the screen already shows. */
  photoUrl?: string | null;
};

export async function drawTipPoster(input: TipPosterInput): Promise<Blob | null> {
  await document.fonts?.ready;
  const canvas = document.createElement("canvas");
  const c = canvas.getContext("2d");
  if (!c) return null;
  const [logo, mesh, doodle, photo] = await Promise.all([
    loadPosterImage(POSTER_MARK), loadPosterImage(POSTER_PATTERN), loadPosterImage(DOODLE), input.photoUrl ? loadPosterImage(input.photoUrl) : null,
  ]);

  const width = 350;
  const height = width * H / W;
  const inset = 28;
  const middle = width / 2;
  const cardWidth = width - 2 * inset;
  c.font = `600 22px ${FONT}`;
  const headline = wrapPosterText(c, input.headline, cardWidth - 36, 3);
  c.font = `400 14px ${FONT}`;
  const body = wrapPosterText(c, input.body, cardWidth - 44, 4);
  const buttonWidth = cardWidth - 36;

  // The card, from its top: the doodle, the photo in its ring, the headline, the thank-you, the button, the profile.
  const doodleScale = doodle ? Math.min((cardWidth - 32) / doodle.width, 132 / doodle.height) : 0;
  const doodleHeight = doodle ? doodle.height * doodleScale : 0;
  const photoY = 18 + doodleHeight + 8;
  const headlineY = photoY + 70;
  const bodyY = headlineY + headline.length * 28 + 6;
  const buttonY = bodyY + body.length * 19 + 16;
  const linkY = buttonY + 44 + 8;
  const cardHeight = linkY + 16 + 22;
  const top = (height - 48 - cardHeight - 38) / 2;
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
  posterRoundRect(c, inset, cardY, cardWidth, cardHeight, 16);
  c.fill();
  c.restore();
  if (doodle) c.drawImage(doodle, middle - doodle.width * doodleScale / 2, cardY + 18, doodle.width * doodleScale, doodleHeight);
  avatar(c, middle, cardY + photoY + 30, 60, photo, input.initials, GOLD_LINE);

  c.textBaseline = "top";
  c.textAlign = "center";
  c.fillStyle = INK;
  c.font = `600 22px ${FONT}`;
  headline.forEach((line, index) => c.fillText(line, middle, cardY + headlineY + index * 28, cardWidth - 36));
  c.fillStyle = SOFT;
  c.font = `400 14px ${FONT}`;
  body.forEach((line, index) => c.fillText(line, middle, cardY + bodyY + index * 19, cardWidth - 44));

  const button = c.createLinearGradient(0, cardY + buttonY, 0, cardY + buttonY + 44);
  button.addColorStop(0, "#2547d0");
  button.addColorStop(1, "#4d82ff");
  c.fillStyle = button;
  posterRoundRect(c, middle - buttonWidth / 2, cardY + buttonY, buttonWidth, 44, 22);
  c.fill();
  c.fillStyle = "#fff";
  c.font = `600 15px ${FONT}`;
  c.textBaseline = "middle";
  c.fillText(input.action, middle, cardY + buttonY + 23, buttonWidth - 24);
  c.textBaseline = "top";
  c.fillStyle = SOFT;
  c.font = `500 12px ${FONT}`;
  c.fillText(input.link.replace(/^https:\/\//, ""), middle, cardY + linkY, cardWidth - 24);

  // The network note under the card, as a small pill.
  c.font = `600 12px ${FONT}`;
  const pillWidth = c.measureText(input.network).width + 20;
  const pillY = cardY + cardHeight + 14;
  c.fillStyle = "#ebf1ff";
  posterRoundRect(c, middle - pillWidth / 2, pillY, pillWidth, 24, 12);
  c.fill();
  c.fillStyle = BLUE;
  c.textBaseline = "middle";
  c.fillText(input.network, middle, pillY + 13);
  return posterBlob(canvas);
}

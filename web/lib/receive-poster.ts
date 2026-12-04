export type ReceivePosterCopy = {
  posterEyebrow: string;
  addressPosterTitle: string;
  posterNetworkNote: string;
  memoPosterNote: string;
  previewPosterWarning: string;
  poweredBy: string;
};

// Port of the v4.2 source's `drawPoster` (src/lib/poster.ts) with Receive's poster (src/screens/Receive49.tsx):
// the brand gradient with Home's wave mesh, Salapi's mark beside its name, the eyebrow as the poster's heading,
// a white card with the QR, the @username, the full address in lower case over two lines, the network line,
// and "Powered by" with Stellar's logo. Light only. The QR is drawn from the same canvas Receive shows.
const W = 1080;
const H = 1920;
const FONT = '"Outfit Variable", system-ui, sans-serif';
const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';
const MARK = "/prototype-ui/salapi-mark.svg";
const MESH = "/illustrations/home-card-pattern.png";
const STELLAR = "/prototype-ui/stellar.png";

function load(src: string): Promise<HTMLImageElement | null> {
  if (typeof Image === "undefined") return Promise.resolve(null);
  return new Promise(resolve => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

function roundedRect(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  context.beginPath();
  context.roundRect(x, y, width, height, radius);
}

/** Breaks `text` into lines no wider than `max`, at most `limit` of them; the last one ends in an ellipsis. */
function wrap(context: CanvasRenderingContext2D, text: string, max: number, limit: number) {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (!line || context.measureText(next).width <= max) line = next;
    else { out.push(line); line = word; }
  }
  if (line) out.push(line);
  if (out.length <= limit) return out;
  const kept = out.slice(0, limit);
  let last = kept[limit - 1];
  while (last.length > 1 && context.measureText(`${last}…`).width > max) last = last.slice(0, -1);
  kept[limit - 1] = `${last}…`;
  return kept;
}

/** Draws a downloadable poster from the same QR canvas shown on Receive. */
export async function drawReceivePoster(
  qr: HTMLCanvasElement,
  address: string,
  username: string | null,
  preview: boolean,
  copy: ReceivePosterCopy,
  memo: string | null = null,
): Promise<Blob | null> {
  await (typeof document !== "undefined" ? document.fonts?.ready : undefined);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const [logo, mesh, stellar] = await Promise.all([load(MARK), load(MESH), load(STELLAR)]);
  const ink = "#0e121b";
  const soft = "#525866";

  // The brand gradient with the wave mesh of Home's balance card over it.
  const sky = context.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#2547d0");
  sky.addColorStop(1, "#4d82ff");
  context.fillStyle = sky;
  context.fillRect(0, 0, W, H);
  if (mesh) context.drawImage(mesh, 0, 0, W, H);

  // Salapi's own mark beside its name, under the eyebrow that is the poster's heading.
  context.fillStyle = "#fff";
  context.textBaseline = "alphabetic";
  context.textAlign = "left";
  if (logo) context.drawImage(logo, 90, 150, 74, 74);
  context.font = `600 48px ${FONT}`;
  context.fillText("Salapi", logo ? 182 : 90, 204);
  let eyebrowSize = 72;
  context.font = `600 ${eyebrowSize}px ${FONT}`;
  // A longer translation steps down so the heading stays one line over the card.
  while (eyebrowSize > 44 && context.measureText(copy.posterEyebrow).width > W - 180) {
    eyebrowSize -= 2;
    context.font = `600 ${eyebrowSize}px ${FONT}`;
  }
  context.fillText(copy.posterEyebrow, 90, 300);

  const x = 90, y = 360, width = W - 180, height = 1330, inner = width - 120;
  context.shadowColor = "#00000040";
  context.shadowBlur = 60;
  context.shadowOffsetY = 20;
  context.fillStyle = "#fff";
  roundedRect(context, x, y, width, height, 56);
  context.fill();
  context.shadowColor = "transparent";
  context.shadowBlur = 0;
  context.shadowOffsetY = 0;

  let at = y + 120;
  const qrSize = 680;
  context.drawImage(qr, x + (width - qrSize) / 2, at, qrSize, qrSize);
  at += qrSize + 90;

  context.fillStyle = ink;
  context.textAlign = "center";
  context.font = `600 60px ${FONT}`;
  for (const line of wrap(context, username ? `@${username}` : copy.addressPosterTitle, inner, 2)) {
    context.fillText(line, W / 2, at);
    at += 74;
  }
  at += 6;
  // Two equal halves in a fixed-width face, so the 56 characters line up and none is dropped. Never shortened.
  const shown = address.toLowerCase();
  const half = Math.ceil(shown.length / 2);
  context.font = `500 34px ${MONO}`;
  for (const part of [shown.slice(0, half), shown.slice(half)]) {
    context.fillText(part, W / 2, at);
    at += 46;
  }
  at += 12;
  context.fillStyle = soft;
  context.font = `400 36px ${FONT}`;
  const lines = preview ? [copy.previewPosterWarning]
    : [memo ? `Memo (required): ${memo}` : copy.memoPosterNote, copy.posterNetworkNote];
  for (const text of lines) {
    for (const line of wrap(context, text, inner, 2)) {
      context.fillText(line, W / 2, at);
      at += 50;
    }
    at += 8;
  }

  // "Powered by" and Stellar's own logo, as at the foot of every screen.
  context.fillStyle = "#fff";
  context.globalAlpha = 0.9;
  context.font = `400 34px ${FONT}`;
  const named = /^(.*)\bStellar$/.exec(copy.poweredBy);
  if (named && stellar) {
    const lead = named[1].trimEnd();
    const lh = 44;
    const lw = (stellar.width / stellar.height) * lh;
    const tw = context.measureText(lead).width;
    const from = (W - (tw + 18 + lw)) / 2;
    context.textAlign = "left";
    context.fillText(lead, from, H - 80);
    context.drawImage(stellar, from + tw + 18, H - 80 - 12 - lh / 2, lw, lh);
  } else {
    context.textAlign = "center";
    context.fillText(copy.poweredBy, W / 2, H - 80);
  }
  context.globalAlpha = 1;

  return new Promise(resolve => canvas.toBlob(blob => resolve(blob), "image/png"));
}

/**
 * The cause poster of the v4.2 source (`lib/poster.ts`: `causePoster` and `drawPoster`), ported for the
 * "Share cause" sheet after launch. Drawn on a canvas in the browser, so nothing is uploaded. Only the
 * parts a cause poster uses are kept: the brand line, the cover, the title, one line of story, the
 * progress bar and the "Powered by Stellar" footer. Light only, as the product targets.
 */
export type CausePoster = {
  eyebrow: string;
  title: string;
  lines: string[];
  cover?: string;
  progress?: { part: number; text: string; note?: string };
  footer?: string;
};

const W = 1080;
const H = 1920;
const FONT = '"Outfit Variable", system-ui, sans-serif';

const load = (src: string) => new Promise<HTMLImageElement | null>(resolve => {
  const image = new Image();
  // A cover from the media store is cross-origin: ask for CORS so drawing it does not taint the canvas.
  try { if (new URL(src, window.location.href).origin !== window.location.origin) image.crossOrigin = "anonymous"; }
  catch { resolve(null); return; }
  image.onload = () => resolve(image);
  image.onerror = () => resolve(null);
  image.src = src;
});

function rounded(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
}

/** Lines no wider than `max`, at most `limit` of them; the last one ends in an ellipsis. */
function wrap(c: CanvasRenderingContext2D, text: string, max: number, limit: number) {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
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

export async function drawCausePoster(p: CausePoster): Promise<Blob | null> {
  await document.fonts?.ready;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext("2d");
  if (!c) return null;
  const top = "#2547d0";
  const bottom = "#335cff";
  const paper = "#fff";
  const ink = "#0e121b";
  const soft = "#525866";

  const sky = c.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, top);
  sky.addColorStop(1, bottom);
  c.fillStyle = sky;
  c.fillRect(0, 0, W, H);
  const [mesh, logo, cover] = await Promise.all([
    load("/illustrations/home-card-pattern.png"), load("/salapi-mark-prototype.svg"), p.cover ? load(p.cover) : Promise.resolve(null),
  ]);
  if (mesh) c.drawImage(mesh, 0, 0, W, H);

  c.fillStyle = "#fff";
  c.textBaseline = "alphabetic";
  c.save();
  c.translate(0, 100);
  if (logo) c.drawImage(logo, 90, 70, 80, 80);
  c.font = `600 56px ${FONT}`;
  c.fillText("Salapi", logo ? 192 : 90, 130);
  c.font = `400 38px ${FONT}`;
  c.globalAlpha = 0.85;
  c.fillText(p.eyebrow, 90, 202);
  c.globalAlpha = 1;
  c.restore();

  const x = 90;
  const w = W - 180;
  const inner = w - 120;
  let y = 360;
  let h = 1330;
  if (!cover) {
    c.font = `600 60px ${FONT}`;
    const titleHeight = 74 * wrap(c, p.title, inner, 2).length;
    c.font = `400 36px ${FONT}`;
    const descriptionHeight = p.lines.reduce((sum, line) => sum + 50 * wrap(c, line, inner, 2).length + 8, 0);
    h = 160 + titleHeight + descriptionHeight + (p.progress ? 148 : 0);
    y += (1330 - h) / 2;
  }
  c.shadowColor = "#00000040";
  c.shadowBlur = 60;
  c.shadowOffsetY = 20;
  c.fillStyle = paper;
  rounded(c, x, y, w, h, 56);
  c.fill();
  c.shadowColor = "transparent";

  let at = y + 100;
  if (cover) {
    const ch = 760;
    c.save();
    rounded(c, x, y, w, ch, 56);
    c.clip();
    const scale = Math.max(w / cover.width, ch / cover.height);
    c.drawImage(cover, x + (w - cover.width * scale) / 2, y + (ch - cover.height * scale) / 2, cover.width * scale, cover.height * scale);
    c.restore();
    at = y + ch + 80;
  }

  c.fillStyle = ink;
  c.textAlign = cover ? "left" : "center";
  const tx = cover ? x + 60 : W / 2;
  c.font = `600 60px ${FONT}`;
  for (const line of wrap(c, p.title, inner, 2)) { c.fillText(line, tx, at); at += 74; }
  at += 6;
  c.fillStyle = soft;
  c.font = `400 36px ${FONT}`;
  for (const text of p.lines) {
    for (const line of wrap(c, text, inner, 2)) { c.fillText(line, tx, at); at += 50; }
    at += 8;
  }
  if (p.progress) {
    at += 4;
    c.fillStyle = "#e1e4ea";
    rounded(c, x + 60, at, inner, 18, 9);
    c.fill();
    c.fillStyle = bottom;
    rounded(c, x + 60, at, Math.max(18, inner * Math.min(1, Math.max(0, p.progress.part))), 18, 9);
    c.fill();
    at += 72;
    c.fillStyle = ink;
    c.font = `600 40px ${FONT}`;
    c.fillText(p.progress.text, tx, at);
    if (p.progress.note) {
      at += 54;
      c.fillStyle = soft;
      c.font = `400 34px ${FONT}`;
      // Never wider than the bar above it: "Goal met, still open", many donors and the days left are a long line in some languages.
      c.fillText(p.progress.note, tx, at, inner);
    }
  }

  if (p.footer) {
    c.textAlign = "center";
    c.fillStyle = "#fff";
    c.globalAlpha = 0.9;
    c.font = `400 34px ${FONT}`;
    const named = /^(.*)\bStellar$/.exec(p.footer);
    const badge = named ? await load("/stellar-white.png") : null;
    if (named && badge) {
      const lead = named[1].trimEnd();
      const lh = 44;
      const lw = (badge.width / badge.height) * lh;
      const tw = c.measureText(lead).width;
      const from = (W - (tw + 18 + lw)) / 2;
      c.textAlign = "left";
      c.fillText(lead, from, H - 80);
      c.drawImage(badge, from + tw + 18, H - 80 - 12 - lh / 2, lw, lh);
    } else c.fillText(p.footer, W / 2, H - 80);
    c.globalAlpha = 1;
  }
  return new Promise(resolve => { try { canvas.toBlob(resolve, "image/png"); } catch { resolve(null); } });
}

/** Hands the picture to the phone's share sheet. `false` when this browser cannot share a file. */
export async function shareCausePoster(blob: Blob, name: string, text: string): Promise<boolean> {
  const file = new File([blob], name, { type: "image/png" });
  if (typeof navigator.share !== "function" || !navigator.canShare?.({ files: [file] })) return false;
  try {
    await navigator.share({ files: [file], text });
  } catch (error) {
    if ((error as DOMException).name !== "AbortError") return false;
  }
  return true;
}

export function downloadCausePoster(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyCauseText(text: string): Promise<"copied" | "failed"> {
  try {
    await navigator.clipboard.writeText(text);
    return "copied";
  } catch {
    return "failed";
  }
}

/** The phone's own share sheet on touch devices, the clipboard everywhere else (source `shareText`). */
export async function shareCauseText(text: string): Promise<"shared" | "copied" | "failed"> {
  const touch = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  if (touch && typeof navigator.share === "function") {
    try {
      await navigator.share({ text });
      return "shared";
    } catch (error) {
      if ((error as DOMException).name === "AbortError") return "shared";
    }
  }
  return copyCauseText(text);
}

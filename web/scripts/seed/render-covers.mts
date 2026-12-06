// Renders the seed pack's illustrated covers (SVG built in covers.ts) to WebP with sharp, the same image library the
// app's media pipeline uses, and optionally a labelled contact sheet for review. Offline: no network, no database.
//
//   node --experimental-strip-types scripts/seed/render-covers.mts [--contact-sheet <file.png>] [--check]
//
// --check re-renders in memory and fails if a committed WebP differs, so a changed scene cannot drift silently.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import type { CausePack } from "./cause-pack.ts";
import { usd } from "./cause-pack.ts";
import { causeCoverSvgs } from "./covers.ts";

const here = dirname(fileURLToPath(import.meta.url));

export const COVER_WIDTH = 1500;
export const COVER_HEIGHT = 1000;
export const COVER_QUALITY = 86;

export async function renderCover(svgText: string): Promise<Buffer> {
  return sharp(Buffer.from(svgText), { density: 72 }).resize(COVER_WIDTH, COVER_HEIGHT).flatten({ background: "#ffffff" })
    .webp({ quality: COVER_QUALITY, effort: 5, smartSubsample: true }).toBuffer();
}

export function readPack(path = resolve(here, "causes.json")): CausePack {
  return JSON.parse(readFileSync(path, "utf8")) as CausePack;
}

const escapeXml = (value: string) => value.replace(/[<>&"']/g, char => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[char]!);

async function contactSheet(pack: CausePack, output: string, frames: "cover" | "all") {
  const columns = frames === "cover" ? 4 : 6, cellW = frames === "cover" ? 480 : 330, cellH = Math.round(cellW * 2 / 3), labelH = frames === "cover" ? 92 : 0, gap = 24, header = 90;
  const tiles = pack.causes.flatMap(cause => (frames === "cover" ? [cause.images[0]] : cause.images).map(image => ({ cause, image })));
  const rows = Math.ceil(tiles.length / columns);
  const width = columns * cellW + (columns + 1) * gap, height = header + rows * (cellH + labelH + gap) + gap;
  const labels: string[] = [];
  const composites = await Promise.all(tiles.map(async ({ cause, image }, index) => {
    const x = gap + (index % columns) * (cellW + gap), y = header + gap + Math.floor(index / columns) * (cellH + labelH + gap);
    if (labelH) {
      const kind = cause.recurring ? `recurring · ${cause.stages?.length} stages` : "one-time";
      labels.push(`<text x="${x}" y="${y + cellH + 26}" font-size="15" font-weight="700" fill="#171717">${index + 1}. ${escapeXml(cause.title)}</text>`,
        `<text x="${x}" y="${y + cellH + 50}" font-size="14" fill="#5c5c5c">${escapeXml(`${cause.category} · ${cause.location}`)}</text>`,
        `<text x="${x}" y="${y + cellH + 72}" font-size="14" fill="#335cff">${escapeXml(`${usd(cause.goalCents)} · ${kind} · fee ${cause.organizerFeeBps / 100}% · ${cause.fundingDays} days`)}</text>`);
    }
    return { input: await sharp(resolve(here, image)).resize(cellW, cellH).toBuffer(), left: x, top: y };
  }));
  const title = frames === "cover" ? "Salapi Cause v2 seed pack · 24 covers (Stellar Testnet, fictional causes)" : "Salapi Cause v2 seed pack · all 72 images (cover, what it buys, result)";
  const overlay = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><style>text{font-family:Helvetica,Arial,sans-serif}</style>`
    + `<text x="${gap}" y="56" font-size="30" font-weight="700" fill="#171717">${escapeXml(title)}</text>${labels.join("")}</svg>`;
  mkdirSync(dirname(output), { recursive: true });
  await sharp({ create: { width, height, channels: 3, background: "#f7f7f7" } })
    .composite([...composites, { input: Buffer.from(overlay), left: 0, top: 0 }]).png({ compressionLevel: 9 }).toFile(output);
}

export async function main(argv = process.argv.slice(2)) {
  const check = argv.includes("--check");
  const sheetIndex = argv.indexOf("--contact-sheet");
  const sheet = sheetIndex >= 0 ? argv[sheetIndex + 1] : null;
  if (sheetIndex >= 0 && (!sheet || sheet.startsWith("--"))) throw new Error("--contact-sheet needs a PNG path");
  const pack = readPack();
  const stale: string[] = [];
  let bytes = 0;
  for (const cause of pack.causes) {
    const svgs = causeCoverSvgs(cause.slug);
    for (const [index, image] of cause.images.entries()) {
      const rendered = await renderCover(svgs[index]);
      const file = resolve(here, image);
      bytes += rendered.length;
      if (check) { if (!existsSync(file) || !readFileSync(file).equals(rendered)) stale.push(image); continue; }
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, rendered);
    }
  }
  if (check && stale.length) throw new Error(`Covers differ from their scenes; re-render: ${stale.join(", ")}`);
  console.log(`${check ? "Checked" : "Rendered"} ${pack.causes.length * 3} images, ${(bytes / 1024 / 1024).toFixed(2)} MB total.`);
  if (sheet) {
    await contactSheet(pack, resolve(sheet), "cover");
    await contactSheet(pack, resolve(sheet).replace(/\.png$/i, "-all.png"), "all");
    console.log(`Contact sheets: ${resolve(sheet)} and ${resolve(sheet).replace(/\.png$/i, "-all.png")}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();

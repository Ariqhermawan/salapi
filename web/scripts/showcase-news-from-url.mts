// Paste a news link, get a Disaster Vault showcase news entry (lib/disaster-showcase.ts `ShowcaseNews`) and the
// publisher's logo as a local file (owner, 17 Dec 2026: "ketika paste link, itu perusahaan news nya juga ke generate").
//
//   node --experimental-strip-types scripts/showcase-news-from-url.mts <article-url> [--outlet "CNN Indonesia"] [--logo <image-url>]
//
// Dev only. The app never reads a news site at runtime: the logo is saved under public/news-outlets/ (a 64 px PNG,
// never an SVG, which could carry script on our origin) and the entry is printed to paste into the showcase. The page
// gives the headline, the date and the publisher; check the outlet name before pasting, sites name it loosely (CNN
// Indonesia's og:site_name is the section, "nasional"). A site that turns scripts away (ReliefWeb) still gets its
// official favicon through Google's favicon service; pass --outlet and fill the headline and date by hand then.
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import sharp from "sharp";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36";
const MAX_BYTES = 3_000_000;
const LOGO_PX = 64;
const OUT_DIR = fileURLToPath(new URL("../public/news-outlets/", import.meta.url));

type Page = { html: string; ok: boolean; status: number };

async function get(url: string, accept: string): Promise<{ status: number; type: string; body: Buffer }> {
  const response = await fetch(url, { headers: { "user-agent": UA, accept, "accept-language": "en,id;q=0.8" }, signal: AbortSignal.timeout(20_000) });
  const body = Buffer.from(await response.arrayBuffer());
  if (body.length > MAX_BYTES) throw new Error(`${url}: larger than ${MAX_BYTES} bytes`);
  return { status: response.status, type: response.headers.get("content-type") ?? "", body };
}

const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i"))?.slice(2).find(v => v !== undefined) ?? null;
const decode = (text: string) => text.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();

function meta(html: string, key: string): string | null {
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi))
    if ((attr(tag, "property") ?? attr(tag, "name"))?.toLowerCase() === key) return decode(attr(tag, "content") ?? "") || null;
  return null;
}

/** Every JSON-LD object on the page, flattened (@graph and arrays). */
function jsonLd(html: string): Record<string, unknown>[] {
  const found: Record<string, unknown>[] = [];
  const walk = (value: unknown) => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object") { found.push(value as Record<string, unknown>); walk((value as Record<string, unknown>)["@graph"]); }
  };
  for (const [, body] of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { walk(JSON.parse(body)); } catch { /* A broken block: the meta tags still answer. */ }
  }
  return found;
}

/** The publisher's name as the page gives it, most brand-like first; the caller checks it. */
export function outletCandidates(html: string, ld: Record<string, unknown>[], host: string): string[] {
  const publisher = ld.map(item => item.publisher).find(p => p && typeof p === "object") as Record<string, unknown> | undefined;
  const twitter = meta(html, "twitter:site")?.replace(/^@/, "") ?? null;
  const names = [meta(html, "og:site_name"), typeof publisher?.name === "string" ? publisher.name : null, meta(html, "application-name"), twitter, host.replace(/^www\./, "")];
  const unique = [...new Set(names.filter((name): name is string => !!name))];
  // A brand reads with a capital or a space ("detikHealth", "CNN Indonesia"); a section ("nasional") or a domain does not.
  return [...unique.filter(name => /[A-Z ]/.test(name) && !/\.\w{2,}$/.test(name)), ...unique.filter(name => !/[A-Z ]/.test(name) || /\.\w{2,}$/.test(name))];
}

function published(html: string, ld: Record<string, unknown>[]): Date | null {
  const raw = meta(html, "article:published_time") ?? ld.map(item => item.datePublished).find(v => typeof v === "string") as string | undefined
    ?? meta(html, "publishdate")?.replace(/^(\d{4})\/(\d\d)\/(\d\d) /, "$1-$2-$3T") ?? null;
  const date = raw ? new Date(raw) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

/** Icon links, largest first: apple-touch-icon, then sized icons, then the rest. */
function iconLinks(html: string, base: URL): string[] {
  const icons: { href: string; score: number }[] = [];
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const rel = attr(tag, "rel")?.toLowerCase() ?? "";
    const href = attr(tag, "href");
    if (!href || !/\bicon\b/.test(rel)) continue;
    const size = Number(attr(tag, "sizes")?.split("x")[0]) || 0;
    icons.push({ href: new URL(decode(href), base).href, score: (rel.includes("apple-touch-icon") ? 1000 : 0) + size });
  }
  return [...icons.sort((a, b) => b.score - a.score).map(icon => icon.href), new URL("/favicon.ico", base).href];
}

/** The largest picture in a .ico: a PNG inside is used as is, a 32-bit bitmap is turned into RGBA. */
export function fromIco(buffer: Buffer): { png?: Buffer; raw?: { data: Buffer; width: number; height: number } } | null {
  if (buffer.readUInt16LE(0) !== 0 || buffer.readUInt16LE(2) !== 1) return null;
  const entries = Array.from({ length: buffer.readUInt16LE(4) }, (_, i) => {
    const at = 6 + i * 16;
    return { width: buffer[at] || 256, size: buffer.readUInt32LE(at + 8), offset: buffer.readUInt32LE(at + 12) };
  }).sort((a, b) => b.width - a.width);
  const best = entries[0];
  if (!best) return null;
  const data = buffer.subarray(best.offset, best.offset + best.size);
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { png: data };
  const header = data.readUInt32LE(0), width = data.readInt32LE(4), height = data.readInt32LE(8) / 2, bits = data.readUInt16LE(14);
  if (bits !== 32) return null;
  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const from = header + ((height - 1 - y) * width + x) * 4, to = (y * width + x) * 4;
    rgba[to] = data[from + 2]; rgba[to + 1] = data[from + 1]; rgba[to + 2] = data[from]; rgba[to + 3] = data[from + 3];
  }
  return { raw: { data: rgba, width, height } };
}

/** A logo file as a square 64 px PNG, or null when it is not a picture sharp reads. */
async function toPng(body: Buffer, type: string): Promise<Buffer | null> {
  const ico = /icon|ico/.test(type) || (body.readUInt16LE(0) === 0 && body.readUInt16LE(2) === 1) ? fromIco(body) : null;
  const input = ico?.png ? sharp(ico.png) : ico?.raw ? sharp(ico.raw.data, { raw: { width: ico.raw.width, height: ico.raw.height, channels: 4 } }) : sharp(body);
  try {
    const { width = 0 } = await input.metadata();
    if (width < 16) return null; // 1 px trackers and placeholders (ReliefWeb's /favicon.ico is a 1 px GIF).
    return await input.resize(LOGO_PX, LOGO_PX, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  } catch { return null; }
}

async function logo(page: Page, base: URL, override: string | null): Promise<{ png: Buffer; from: string } | null> {
  const tries = override ? [override] : [...(page.ok ? iconLinks(page.html, base) : [new URL("/favicon.ico", base).href]),
    `https://www.google.com/s2/favicons?domain=${encodeURIComponent(base.hostname)}&sz=64`];
  for (const url of tries) {
    try {
      if (new URL(url).protocol !== "https:") continue;
      const file = await get(url, "image/*");
      if (file.status !== 200) continue;
      const png = await toPng(file.body, file.type);
      if (png) return { png, from: url };
    } catch { /* The next one. */ }
  }
  return null;
}

/** The logo's main colour, for the letter mark drawn while (or if) the picture cannot load. */
async function tone(png: Buffer): Promise<string> {
  const { dominant } = await sharp(png).flatten({ background: "#ffffff" }).stats();
  return `#${[dominant.r, dominant.g, dominant.b].map(v => v.toString(16).padStart(2, "0")).join("")}`;
}

const initials = (name: string) => (name.match(/[A-Z]/g)?.join("") || name.slice(0, 2)).slice(0, 3).toUpperCase();
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "21 Sep 2026" in WIB, as the showcase writes dates (en-GB would say "Sept"). */
export const day = (date: Date) => { const wib = new Date(date.getTime() + 7 * 3_600_000); return `${wib.getUTCDate()} ${MONTHS[wib.getUTCMonth()]} ${wib.getUTCFullYear()}`; };

async function main() {
  const args = process.argv.slice(2);
  const flag = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] ?? null : null; };
  const outletFlag = flag("--outlet"), logoFlag = flag("--logo");
  const target = new URL(args[0] ?? "");
  if (target.protocol !== "https:") throw new Error("Give an https:// article link.");

  const fetched = await get(target.href, "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8").catch(error => ({ status: 0, type: "", body: Buffer.from(String(error)) }));
  const page: Page = { html: fetched.body.toString("utf8"), ok: fetched.status === 200 && /html/.test(fetched.type), status: fetched.status };
  const ld = page.ok ? jsonLd(page.html) : [];
  const candidates = page.ok ? outletCandidates(page.html, ld, target.hostname) : [target.hostname.replace(/^www\./, "")];
  const outlet = outletFlag ?? candidates[0];
  const headline = page.ok ? meta(page.html, "og:title") ?? decode(page.html.match(/<title>([^<]*)/i)?.[1] ?? "") : "";
  const date = page.ok ? published(page.html, ld) : null;

  const picture = await logo(page, target, logoFlag);
  let file: string | null = null;
  if (picture) {
    mkdirSync(OUT_DIR, { recursive: true });
    const slug = target.hostname.replace(/^www\./, "").replace(/[^a-z0-9]+/gi, "-").toLowerCase();
    writeFileSync(path.join(OUT_DIR, `${slug}.png`), picture.png);
    file = `/news-outlets/${slug}.png`;
  }
  const entry = {
    outlet, mark: initials(outlet), tone: picture ? await tone(picture.png) : "#525866", ...(file ? { logo: file } : {}),
    date: date ? day(date) : "TODO", headline: headline || "TODO", url: target.href,
  };
  if (!page.ok) console.warn(`! The page answered ${page.status || "nothing"}: fill the headline and the date by hand, and pass --outlet.`);
  if (!outletFlag) console.warn(`! Outlet picked from: ${candidates.map(name => JSON.stringify(name)).join(", ")}. Check it, or pass --outlet.`);
  console.warn(picture ? `Logo: ${file} (from ${picture.from})` : "! No logo found: the letter mark shows. Pass --logo <image-url>.");
  console.log(JSON.stringify(entry, null, 2));
}

// Run as a command; a test imports the helpers above without fetching anything.
if (path.resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url))
  main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exit(1); });

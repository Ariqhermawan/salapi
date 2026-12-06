// Flat illustration primitives for the seed covers, in Salapi's light palette and doodle line style (round
// ink outlines, flat fills, the yellow accent of the app's tiles). Pure string builders: no text, no logos,
// no photographic or real-person detail. People are generic figures with dot eyes.
export const W = 1500;
export const H = 1000;
export const INK = "#1f2024";
export const SW = 6;

export const C = {
  blue: "#335cff", blueMid: "#7f9cff", blueLight: "#dfe8ff", bluePale: "#f1f5ff", navy: "#2547d0",
  yellow: "#f6b51e", yellowLight: "#fff3c4", accent: "#f8c030",
  green: "#1fc16b", greenDark: "#14965a", greenLight: "#d6f5e3", leaf: "#58c27d",
  orange: "#fa7319", orangeLight: "#ffe2cc", red: "#e8574a", pink: "#f6a6b2",
  white: "#ffffff", paper: "#f7f7f7", line: "#ebebeb", grey: "#a3a3a3", greyDark: "#5c5c5c",
  soil: "#c9a27a", soilDark: "#9c7653", sand: "#ecd3a4", wood: "#b9814f", woodDark: "#8a5a32",
  terracotta: "#d7653f", mud: "#8d6e4f", water: "#7fb2ff", waterLight: "#c4dcff", sky: "#e6eeff",
  skinA: "#f2c7a5", skinB: "#d9a27c", skinC: "#b97a57", skinD: "#8d5a3b", hair: "#2b2523", hairGrey: "#c9c9c9",
} as const;

export type Svg = string;
const n = (value: number) => Number(value.toFixed(1));
export const join = (...parts: Array<Svg | false | null | undefined>) => parts.filter(Boolean).join("");
export const g = (transform: string, ...children: Svg[]) => `<g transform="${transform}">${children.join("")}</g>`;
export const at = (x: number, y: number, s = 1, ...children: Svg[]) => g(`translate(${n(x)} ${n(y)}) scale(${n(s * 100) / 100})`, ...children);
export const flip = (...children: Svg[]) => g("scale(-1 1)", ...children);

type Stroke = { sw?: number; stroke?: string; opacity?: number };
const st = (o: Stroke = {}) => `stroke="${o.stroke ?? INK}" stroke-width="${o.sw ?? SW}" stroke-linejoin="round" stroke-linecap="round"${o.opacity !== undefined ? ` opacity="${o.opacity}"` : ""}`;
export const rect = (x: number, y: number, w: number, h: number, fill: string, rx = 0, o: Stroke = {}) =>
  `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${rx}" fill="${fill}" ${st(o)}/>`;
export const circle = (cx: number, cy: number, r: number, fill: string, o: Stroke = {}) =>
  `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="${fill}" ${st(o)}/>`;
export const ellipse = (cx: number, cy: number, rx: number, ry: number, fill: string, o: Stroke = {}) =>
  `<ellipse cx="${n(cx)}" cy="${n(cy)}" rx="${n(rx)}" ry="${n(ry)}" fill="${fill}" ${st(o)}/>`;
export const path = (d: string, fill = "none", o: Stroke = {}) => `<path d="${d}" fill="${fill}" ${st(o)}/>`;
export const line = (x1: number, y1: number, x2: number, y2: number, o: Stroke = {}) =>
  `<path d="M${n(x1)} ${n(y1)}L${n(x2)} ${n(y2)}" fill="none" ${st(o)}/>`;
export const poly = (points: Array<[number, number]>, fill: string, o: Stroke = {}) =>
  `<path d="M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}Z" fill="${fill}" ${st(o)}/>`;
/** A thick limb: ink outline under a coloured core, so arms and poles read as outlined strokes. */
export const limb = (d: string, color: string, width = 16) =>
  `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${width + SW * 2}" stroke-linecap="round" stroke-linejoin="round"/>`
  + `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;

/** Deterministic pseudo-random numbers so a cover renders identically every time. */
export function seeded(seedText: string) {
  let seed = 2166136261;
  for (const char of seedText) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619) >>> 0;
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
}

// ── Backgrounds ──────────────────────────────────────────────────────────────────────────────────────────
let gradientId = 0;
export function outdoor(o: { top: string; bottom: string; ground: string; horizon?: number; hills?: string; sun?: string | null }) {
  const id = `sky${gradientId++}`;
  const horizon = o.horizon ?? 700;
  return join(
    `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${o.top}"/><stop offset="1" stop-color="${o.bottom}"/></linearGradient></defs>`,
    `<rect width="${W}" height="${H}" fill="url(#${id})"/>`,
    o.sun !== null && circle(1240, 190, 70, o.sun ?? C.accent, { sw: 0 }),
    o.hills && path(`M-20 ${horizon}C200 ${horizon - 170} 420 ${horizon - 120} 600 ${horizon - 60}C780 ${horizon - 150} 1100 ${horizon - 190} 1520 ${horizon - 40}L1520 ${horizon + 20}L-20 ${horizon + 20}Z`, o.hills, { sw: 0 }),
    `<rect x="-10" y="${horizon}" width="${W + 20}" height="${H - horizon + 10}" fill="${o.ground}"/>`,
    line(-10, horizon, W + 10, horizon, { sw: 5, opacity: 0.25 }),
  );
}
export function indoor(o: { wall: string; floor: string; floorY?: number }) {
  const floorY = o.floorY ?? 760;
  return join(`<rect width="${W}" height="${H}" fill="${o.wall}"/>`, `<rect x="-10" y="${floorY}" width="${W + 20}" height="${H - floorY + 10}" fill="${o.floor}"/>`,
    line(-10, floorY, W + 10, floorY, { sw: 5, opacity: 0.3 }));
}
/** A flat-lay mat for the "what the money buys" gallery image. */
export function mat(color: string, accent: string) {
  return join(`<rect width="${W}" height="${H}" fill="${accent}"/>`, rect(150, 130, 1200, 740, color, 48, { sw: 0 }),
    rect(150, 130, 1200, 740, "none", 48, { sw: 5, opacity: 0.15 }));
}
export const cloud = (x: number, y: number, s = 1, fill: string = C.white) => at(x, y, s,
  path("M-90 30C-120 30-120-10-90-12C-88-50-40-60-22-34C-10-70 50-70 58-28C96-34 110 30 70 30Z", fill, { sw: 5 }));
export const rays = (x: number, y: number, s = 1) => at(x, y, s, line(-30, -10, -46, -26, { sw: 6 }), line(0, -20, 0, -42, { sw: 6 }), line(30, -10, 46, -26, { sw: 6 }));
export const sparkle = (x: number, y: number, s = 1, fill: string = C.accent) => at(x, y, s,
  path("M0-26C4-8 8-4 26 0C8 4 4 8 0 26C-4 8-8 4-26 0C-8-4-4-8 0-26Z", fill, { sw: 4 }));
export const raindrops = (x: number, y: number, w: number, h: number, rand: () => number, count = 40) =>
  Array.from({ length: count }, () => { const px = x + rand() * w, py = y + rand() * h; return line(px, py, px - 10, py + 34, { sw: 4, stroke: C.blue, opacity: 0.55 }); }).join("");

// ── People ───────────────────────────────────────────────────────────────────────────────────────────────
export type PersonStyle = {
  skin?: string; shirt?: string; pants?: string; hair?: string; scarf?: string; pose?: "down" | "wave" | "hold" | "reach" | "carry" | "work";
  skirt?: boolean; cap?: string; child?: boolean; facing?: 1 | -1;
};
/** A standing figure with its feet at (0,0), about 300 units tall before scaling. */
export function figure(p: PersonStyle = {}): Svg {
  const skin = p.skin ?? C.skinB, shirt = p.shirt ?? C.blue, pants = p.pants ?? C.greyDark;
  const arms: Record<NonNullable<PersonStyle["pose"]>, [string, string]> = {
    down: ["M-40 -205Q-60 -170 -58 -128", "M40 -205Q60 -170 58 -128"],
    wave: ["M-40 -205Q-60 -170 -58 -128", "M40 -205Q78 -235 84 -290"],
    hold: ["M-40 -205Q-56 -160 -14 -150", "M40 -205Q56 -160 14 -150"],
    reach: ["M-40 -205Q-60 -170 -58 -128", "M40 -205Q90 -200 120 -190"],
    carry: ["M-40 -205Q-70 -240 -40 -290", "M40 -205Q70 -240 40 -290"],
    work: ["M-40 -205Q-10 -150 40 -120", "M40 -205Q80 -160 70 -110"],
  };
  const [left, right] = arms[p.pose ?? "down"];
  const hand = (d: string) => { const m = d.match(/(-?[\d.]+) (-?[\d.]+)$/)!; return circle(Number(m[1]), Number(m[2]), 11, skin, { sw: 5 }); };
  const body = join(
    p.skirt ? poly([[-46, -120], [46, -120], [58, -40], [-58, -40]], pants) : "",
    rect(-30, -122, 24, 118, pants, 10), rect(6, -122, 24, 118, pants, 10),
    ellipse(-20, -4, 20, 9, INK, { sw: 0 }), ellipse(20, -4, 20, 9, INK, { sw: 0 }),
    limb(left, shirt, 18), limb(right, shirt, 18), hand(left), hand(right),
    path("M-48 -112L-40 -214Q0 -236 40 -214L48 -112Z", shirt),
    circle(0, -262, 36, skin),
    p.scarf ? path("M-42 -262C-44 -320 44 -320 42 -262C44 -228 30 -212 0 -208C-30 -212 -44 -228 -42 -262Z", p.scarf)
      + path("M-26 -270C-24 -300 24 -300 26 -270L26 -246C20 -232 -20 -232 -26 -246Z", skin, { sw: 4 })
      : path("M-37 -264C-40 -310 40 -312 37 -264C26 -282 -10 -290 -37 -264Z", p.hair ?? C.hair, { sw: 5 }),
    p.cap ? path("M-36 -280C-34 -318 34 -318 36 -280Z", p.cap, { sw: 5 }) + path("M20 -284L64 -278", "none", { sw: 8 }) : "",
    circle(-12, -258, 3.5, INK, { sw: 0 }), circle(12, -258, 3.5, INK, { sw: 0 }),
    path("M-9 -244Q0 -237 9 -244", "none", { sw: 4 }),
  );
  return (p.facing ?? 1) === -1 ? flip(body) : body;
}
/** People are drawn 1.3x their nominal scale so they read at card size. */
export const FIGURE_SCALE = 1.3;
export const person = (x: number, y: number, s: number, p: PersonStyle = {}) => at(x, y, (p.child ? s * 0.62 : s) * FIGURE_SCALE, figure(p));
/** A seated figure (on a stool or the floor) with its seat at (0,0). */
export function seated(x: number, y: number, s: number, p: PersonStyle = {}): Svg {
  const skin = p.skin ?? C.skinB, shirt = p.shirt ?? C.orange, pants = p.pants ?? C.greyDark;
  const body = join(
    rect(-20, -16, 110, 26, pants, 12), rect(64, -16, 26, 86, pants, 10), ellipse(84, 70, 22, 9, INK, { sw: 0 }),
    limb("M-30 -100Q10 -60 70 -70", shirt, 18), circle(70, -70, 11, skin, { sw: 5 }),
    path("M-48 0L-40 -110Q-4 -128 34 -110L42 0Z", shirt),
    circle(-4, -152, 36, skin),
    p.scarf ? path("M-46 -152C-48 -210 40 -210 38 -152C40 -118 26 -102 -4 -98C-34 -102 -48 -118 -46 -152Z", p.scarf)
      + path("M-30 -160C-28 -190 20 -190 22 -160L22 -136C16 -122 -24 -122 -30 -136Z", skin, { sw: 4 })
      : path("M-41 -154C-44 -200 36 -202 33 -154C22 -172 -14 -180 -41 -154Z", p.hair ?? C.hair, { sw: 5 }),
    circle(-14, -148, 3.5, INK, { sw: 0 }), circle(10, -148, 3.5, INK, { sw: 0 }), path("M-12 -134Q-2 -127 7 -134", "none", { sw: 4 }),
  );
  return at(x, y, (p.child ? s * 0.62 : s) * FIGURE_SCALE, (p.facing ?? 1) === -1 ? flip(body) : body);
}

// ── Buildings and landscape ─────────────────────────────────────────────────────────────────────────────
export function house(x: number, y: number, w: number, h: number, o: { wall?: string; roof?: string; door?: string; stilts?: number; broken?: boolean } = {}) {
  const roofH = h * 0.55, stilts = o.stilts ?? 0, base = y - stilts;
  return join(
    stilts ? join(rect(x + 12, base, 14, stilts, C.woodDark), rect(x + w - 26, base, 14, stilts, C.woodDark), rect(x + w / 2 - 7, base, 14, stilts, C.woodDark)) : "",
    rect(x, base - h, w, h, o.wall ?? C.white),
    o.broken
      ? poly([[x - 24, base - h], [x + w * 0.45, base - h - roofH * 0.9], [x + w * 0.55, base - h - roofH * 0.5], [x + w * 0.62, base - h - roofH * 0.95], [x + w + 24, base - h]], o.roof ?? C.terracotta)
      : poly([[x - 24, base - h], [x + w / 2, base - h - roofH], [x + w + 24, base - h]], o.roof ?? C.terracotta),
    rect(x + w * 0.4, base - h * 0.62, w * 0.2, h * 0.62, o.door ?? C.wood, 4),
    rect(x + w * 0.1, base - h * 0.7, w * 0.2, h * 0.24, C.bluePale, 4), rect(x + w * 0.7, base - h * 0.7, w * 0.2, h * 0.24, C.bluePale, 4),
  );
}
export const tree = (x: number, y: number, s = 1, leaf: string = C.leaf) => at(x, y, s,
  rect(-12, -150, 24, 150, C.woodDark, 8), circle(0, -200, 80, leaf), circle(-55, -160, 48, leaf), circle(58, -165, 50, leaf));
export const palm = (x: number, y: number, s = 1, lean = 0) => at(x, y, s,
  path(`M0 0C${10 + lean} -120 ${20 + lean * 2} -220 ${30 + lean * 3} -320`, "none", { sw: 26 }), path(`M0 0C${10 + lean} -120 ${20 + lean * 2} -220 ${30 + lean * 3} -320`, "none", { sw: 14, stroke: C.wood }),
  g(`translate(${30 + lean * 3} -320)`,
    path("M0 0C-60 -40 -120 -20 -170 30C-110 0 -60 -4 0 0Z", C.leaf), path("M0 0C60 -40 120 -20 170 30C110 0 60 -4 0 0Z", C.leaf),
    path("M0 0C-30 -70 -90 -90 -130 -80C-80 -60 -40 -40 0 0Z", C.greenDark), path("M0 0C30 -70 90 -90 130 -80C80 -60 40 -40 0 0Z", C.greenDark),
    circle(-10, 14, 13, C.woodDark), circle(12, 16, 13, C.woodDark)));
export const waves = (y: number, color: string = C.water, rand?: () => number) => join(
  `<rect x="-10" y="${y}" width="${W + 20}" height="${H - y + 10}" fill="${color}"/>`,
  ...Array.from({ length: 9 }, (_, index) => { const x = 60 + index * 170 + (rand ? rand() * 40 : 0), yy = y + 50 + (index % 3) * 70;
    return path(`M${x} ${yy}q20 -14 40 0t40 0`, "none", { sw: 5, stroke: C.white, opacity: 0.8 }); }));
export const boat = (x: number, y: number, s = 1, hull: string = C.blue) => at(x, y, s,
  path("M-150 -40L150 -40L110 20L-110 20Z", hull), rect(-100, -60, 200, 20, C.white, 4), line(-200, -10, -150, -30, { sw: 8 }), line(200, -10, 150, -30, { sw: 8 }));
export const bench = (x: number, y: number, w = 260) => join(rect(x, y - 70, w, 22, C.wood, 6), rect(x + 16, y - 48, 16, 48, C.woodDark), rect(x + w - 32, y - 48, 16, 48, C.woodDark));
export const fence = (x1: number, x2: number, y: number) => join(line(x1, y - 50, x2, y - 50, { sw: 6 }),
  ...Array.from({ length: Math.floor((x2 - x1) / 60) + 1 }, (_, index) => rect(x1 + index * 60 - 6, y - 80, 12, 80, C.wood, 3)));

// ── Objects ─────────────────────────────────────────────────────────────────────────────────────────────
export const solarLamp = (x: number, y: number, h = 420, lit = false) => join(
  lit && path(`M${x + 72} ${y - h + 36}L${x - 30} ${y}L${x + 190} ${y}Z`, C.yellowLight, { sw: 0, opacity: 0.85 }),
  rect(x - 9, y - h, 18, h, C.greyDark, 4),
  path(`M${x} ${y - h + 10}L${x + 70} ${y - h + 20}`, "none", { sw: 10 }),
  rect(x + 40, y - h + 14, 70, 22, lit ? C.yellow : C.white, 8),
  poly([[x - 60, y - h - 10], [x - 40, y - h - 70], [x + 50, y - h - 70], [x + 40, y - h - 10]], C.navy),
  line(x - 50, y - h - 40, x + 45, y - h - 40, { sw: 3, stroke: C.blueMid }), line(x, y - h - 70, x - 4, y - h - 10, { sw: 3, stroke: C.blueMid }),
);
export const bag = (x: number, y: number, w: number, h: number, fill: string, band: string = C.white) => join(
  path(`M${x} ${y}L${x + 10} ${y - h}Q${x + w / 2} ${y - h - 18} ${x + w - 10} ${y - h}L${x + w} ${y}Z`, fill),
  rect(x + w * 0.18, y - h * 0.62, w * 0.64, h * 0.3, band, 6, { sw: 4 }));
export const box = (x: number, y: number, w: number, h: number, fill: string = C.soil) => join(rect(x, y - h, w, h, fill, 6), line(x + w / 2, y - h, x + w / 2, y - h * 0.6, { sw: 5 }), line(x, y - h * 0.6, x + w, y - h * 0.6, { sw: 4, opacity: 0.4 }));
export const sheet = (x: number, y: number, w: number, h: number, fill: string = C.blueMid) => join(rect(x, y - h, w, h, fill, 4),
  ...Array.from({ length: Math.floor(w / 36) }, (_, index) => line(x + 18 + index * 36, y - h + 6, x + 18 + index * 36, y - 6, { sw: 3, opacity: 0.35 })));
export const beam = (x: number, y: number, w: number, h = 34, fill: string = C.greyDark) => join(rect(x, y - h, w, h, fill, 4), line(x + 10, y - h / 2, x + w - 10, y - h / 2, { sw: 3, opacity: 0.3 }));
export const plank = (x: number, y: number, w: number, h = 30, fill: string = C.wood) => join(rect(x, y - h, w, h, fill, 6), path(`M${x + 30} ${y - h / 2}q30 -8 60 0`, "none", { sw: 3, opacity: 0.4 }));
export const bucket = (x: number, y: number, s = 1, fill: string = C.blue) => at(x, y, s, path("M-50 -100L50 -100L38 0L-38 0Z", fill), path("M-46 -100Q0 -170 46 -100", "none", { sw: 6 }), line(-48, -78, 48, -78, { sw: 4, opacity: 0.35 }));
export const shovel = (x: number, y: number, s = 1, angle = -20) => g(`translate(${x} ${y}) rotate(${angle}) scale(${s})`,
  limb("M0 -320L0 -90", C.wood, 14), rect(-26, -340, 52, 22, C.woodDark, 8), path("M-44 -96L44 -96L40 -10Q0 30 -40 -10Z", C.grey));
export const boot = (x: number, y: number, s = 1, fill: string = C.yellow) => at(x, y, s, path("M-30 -150L20 -150L22 -40L70 -30Q86 -26 84 0L-30 0Z", fill), line(-30, -120, 20, -120, { sw: 4, opacity: 0.4 }));
export const glove = (x: number, y: number, s = 1, fill: string = C.orange) => at(x, y, s,
  path("M-40 0L-40 -70Q-60 -90 -50 -110Q-38 -112 -30 -96L-30 -150Q-20 -164 -10 -150L-8 -110L-6 -160Q6 -172 16 -158L16 -108L22 -150Q34 -160 42 -146L40 -100L48 -126Q60 -132 64 -118L50 -40L46 0Z", fill));
export const jerrycan = (x: number, y: number, s = 1, fill: string = C.blue) => at(x, y, s, rect(-60, -150, 120, 150, fill, 16), rect(-40, -184, 46, 34, fill, 8), rect(18, -176, 30, 24, C.white, 6), line(-40, -110, 40, -110, { sw: 4, opacity: 0.35 }));
export const tarpRoll = (x: number, y: number, s = 1, fill: string = C.blue) => at(x, y, s, rect(-130, -70, 260, 70, fill, 35), ellipse(130, -35, 20, 35, C.blueMid), line(-80, -70, -80, 0, { sw: 4, opacity: 0.35 }), line(60, -70, 60, 0, { sw: 4, opacity: 0.35 }));
export const riceSack = (x: number, y: number, s = 1) => at(x, y, s, path("M-70 0L-80 -150Q-40 -176 0 -160Q40 -176 80 -150L70 0Z", C.paper), rect(-44, -110, 88, 50, C.green, 8, { sw: 4 }), circle(0, -85, 12, C.white, { sw: 3 }));
export const shoes = (x: number, y: number, s = 1, fill: string = INK) => at(x, y, s,
  path("M-120 0L-120 -40Q-90 -70 -60 -50Q-30 -40 -10 -30Q8 -20 6 0Z", fill, { sw: 5 }), path("M10 0L10 -40Q40 -70 70 -50Q100 -40 120 -30Q138 -20 136 0Z", fill, { sw: 5 }),
  line(-112, -12, 0, -12, { sw: 4, stroke: C.white }), line(18, -12, 128, -12, { sw: 4, stroke: C.white }));
export const backpack = (x: number, y: number, s = 1, fill: string = C.blue) => at(x, y, s,
  rect(-80, -200, 160, 200, fill, 40), rect(-56, -110, 112, 80, C.yellow, 18), path("M-40 -200Q0 -250 40 -200", "none", { sw: 10 }), line(-56, -84, 56, -84, { sw: 4 }));
export const book = (x: number, y: number, w: number, h: number, fill: string, angle = 0) =>
  g(`translate(${x} ${y}) rotate(${angle})`, rect(-w / 2, -h, w, h, fill, 6), rect(-w / 2 + 10, -h + 12, w - 20, 10, C.white, 3, { sw: 3 }), line(-w / 2 + 14, -h, -w / 2 + 14, 0, { sw: 4, opacity: 0.35 }));
export const bookStack = (x: number, y: number, s = 1, colors: string[] = [C.blue, C.yellow, C.green, C.orange]) => at(x, y, s,
  ...colors.map((color, index) => rect(-90 + (index % 2) * 10, -40 - index * 40, 180 - (index % 2) * 20, 40, color, 6)),
  ...colors.map((_, index) => line(-70 + (index % 2) * 10, -20 - index * 40, 60, -20 - index * 40, { sw: 3, opacity: 0.35 })));
export const notebook = (x: number, y: number, s = 1, fill: string = C.green) => at(x, y, s, rect(-60, -160, 120, 160, fill, 8),
  rect(-36, -130, 72, 30, C.white, 4, { sw: 4 }), ...[0, 1, 2, 3, 4].map(index => circle(-60, -140 + index * 30, 6, C.white, { sw: 3 })));
export const pencil = (x: number, y: number, s = 1, angle = -30, fill: string = C.yellow) => g(`translate(${x} ${y}) rotate(${angle}) scale(${s})`,
  rect(-12, -150, 24, 120, fill, 4), poly([[-12, -30], [12, -30], [0, 0]], C.sand), rect(-12, -168, 24, 18, C.pink, 4));
export function shelf(x: number, y: number, w: number, h: number, rand: () => number) {
  const colors = [C.blue, C.yellow, C.green, C.orange, C.red, C.blueMid];
  const books = [0, 1, 2].flatMap(row => Array.from({ length: Math.floor((w - 20) / 34) }, (_, index) => {
    const bottom = y - (h * row) / 3 - 4, bookH = (h / 3) * (0.55 + rand() * 0.25);
    return rect(x + 12 + index * 34, bottom - bookH, 26, bookH, colors[Math.floor(rand() * colors.length)], 3, { sw: 4 });
  }));
  return join(rect(x, y - h, w, h, C.wood, 8), ...books, line(x, y - h / 3, x + w, y - h / 3, { sw: 6 }), line(x, y - (2 * h) / 3, x + w, y - (2 * h) / 3, { sw: 6 }));
}
export const sewingMachine = (x: number, y: number, s = 1) => at(x, y, s,
  rect(-170, -30, 340, 30, C.wood, 6), path("M-140 -30L-140 -190Q-140 -220 -110 -220L120 -220Q150 -220 150 -190L150 -150L60 -150L60 -30Z", C.white),
  rect(110, -150, 40, 70, C.white, 6), line(130, -80, 130, -40, { sw: 5 }), circle(-150, -150, 34, C.yellow), rect(-110, -200, 90, 20, C.blue, 6, { sw: 4 }));
export const glasses = (x: number, y: number, s = 1) => at(x, y, s, circle(-60, 0, 46, C.bluePale), circle(60, 0, 46, C.bluePale), path("M-14 -6Q0 -18 14 -6", "none"), line(-106, -6, -150, -30), line(106, -6, 150, -30));
export const dropper = (x: number, y: number, s = 1, fill: string = C.blue) => at(x, y, s, rect(-30, -110, 60, 110, fill, 12), path("M-18 -110L-12 -150L12 -150L18 -110Z", C.white), rect(-20, -80, 40, 40, C.white, 6, { sw: 4 }));
export const ticket = (x: number, y: number, s = 1, fill: string = C.yellow, angle = -8) => g(`translate(${x} ${y}) rotate(${angle}) scale(${s})`,
  path("M-110 -60L110 -60L110 -20Q92 0 110 20L110 60L-110 60L-110 20Q-92 0 -110 -20Z", fill), line(40, -50, 40, 50, { sw: 4, opacity: 0.5 }), rect(-90, -30, 100, 16, C.white, 4, { sw: 3 }), rect(-90, 4, 70, 16, C.white, 4, { sw: 3 }));
export const groceryBag = (x: number, y: number, s = 1) => at(x, y, s, circle(-40, -170, 34, C.orange), path("M0 -150Q30 -230 60 -200Q40 -170 30 -150Z", C.leaf),
  rect(-80, -160, 160, 160, C.sand, 10), path("M-50 -160Q0 -120 50 -160", "none", { sw: 5 }));
export const crutch = (x: number, y: number, s = 1, angle = 0) => g(`translate(${x} ${y}) rotate(${angle}) scale(${s})`,
  path("M-24 -260L-10 0M24 -260L10 0", "none", { sw: 10 }), rect(-36, -280, 72, 20, C.grey, 8), rect(-22, -150, 44, 14, C.grey, 6));
export const brace = (x: number, y: number, s = 1) => at(x, y, s, rect(-50, -220, 100, 220, C.blue, 40), circle(0, -110, 30, C.white), rect(-56, -190, 112, 26, INK, 8, { sw: 0 }), rect(-56, -50, 112, 26, INK, 8, { sw: 0 }));
export const band = (x: number, y: number, s = 1, fill: string = C.green) => at(x, y, s, path("M-140 0C-140 -80 140 -80 140 0C140 80 -140 80 -140 0Z", "none", { sw: 34 }), path("M-140 0C-140 -80 140 -80 140 0C140 80 -140 80 -140 0Z", "none", { sw: 22, stroke: fill }));
export const calendar = (x: number, y: number, s = 1, marks = 3) => at(x, y, s, rect(-150, -200, 300, 200, C.white, 14), rect(-150, -200, 300, 50, C.red, 14),
  ...Array.from({ length: 12 }, (_, index) => rect(-125 + (index % 4) * 64, -132 + Math.floor(index / 4) * 42, 46, 30, index < marks * 4 && index % 4 === 0 ? C.green : C.line, 6, { sw: 3 })));
export const squeegee = (x: number, y: number, s = 1) => at(x, y, s, limb("M0 -300L0 -40", C.blue, 12), rect(-90, -44, 180, 26, C.yellow, 8), rect(-80, -18, 160, 14, INK, 4, { sw: 0 }));
export const pump = (x: number, y: number, s = 1) => at(x, y, s, rect(-110, -130, 220, 130, C.orange, 18), circle(-40, -66, 40, C.white), circle(-40, -66, 14, C.greyDark),
  rect(30, -110, 60, 30, C.greyDark, 6), path("M90 -60C180 -60 200 20 300 10", "none", { sw: 26 }), path("M90 -60C180 -60 200 20 300 10", "none", { sw: 14, stroke: C.green }));
export const pot = (x: number, y: number, s = 1, fill: string = C.grey) => at(x, y, s, path("M-110 -140L110 -140L96 0L-96 0Z", fill), rect(-124, -160, 248, 24, C.greyDark, 10), line(-140, -110, -110, -110, { sw: 10 }), line(110, -110, 140, -110, { sw: 10 }));
export const steam = (x: number, y: number, s = 1) => at(x, y, s, ...[-40, 0, 40].map(dx => path(`M${dx} 0c-20 -30 20 -50 0 -80`, "none", { sw: 6, stroke: C.grey })));
export const stove = (x: number, y: number, s = 1) => at(x, y, s, rect(-150, -60, 300, 60, C.greyDark, 10), circle(-70, -30, 18, C.white), circle(70, -30, 18, C.white));
export const mealBox = (x: number, y: number, s = 1) => at(x, y, s, rect(-150, -110, 300, 110, C.white, 16), line(0, -110, 0, 0), line(0, -55, 150, -55),
  circle(-75, -55, 38, C.paper), circle(-90, -62, 6, C.line, { sw: 0 }), circle(-62, -48, 6, C.line, { sw: 0 }),
  circle(50, -82, 18, C.white), circle(50, -82, 8, C.yellow, { sw: 0 }), rect(84, -100, 50, 30, C.sand, 6, { sw: 4 }),
  path("M20 -30q20 -20 40 0q20 -20 40 0", "none", { sw: 8, stroke: C.leaf }), circle(120, -28, 16, C.orange));
export const egg = (x: number, y: number, s = 1) => at(x, y, s, ellipse(0, -40, 32, 40, C.white));
export const banana = (x: number, y: number, s = 1, angle = 0) => g(`translate(${x} ${y}) rotate(${angle}) scale(${s})`, path("M-90 -20Q0 60 90 -30Q70 -10 40 -2Q-20 14 -80 -30Z", C.yellow), line(90, -30, 100, -44, { sw: 8 }));
export const bowl = (x: number, y: number, s = 1, food: string = C.sand) => at(x, y, s, ellipse(0, -60, 100, 24, food), path("M-100 -60Q0 70 100 -60Z", C.white), line(-60, -24, 60, -24, { sw: 4, opacity: 0.3 }));
export const babyScale = (x: number, y: number, s = 1) => at(x, y, s, rect(-130, -50, 260, 50, C.white, 12), rect(-40, -36, 80, 22, C.greenLight, 6, { sw: 4 }), path("M-150 -50Q0 -130 150 -50Z", C.bluePale));
export const syringe = (x: number, y: number, s = 1, angle = -20) => g(`translate(${x} ${y}) rotate(${angle}) scale(${s})`,
  rect(-90, -20, 150, 40, C.white, 8), rect(-90, -20, 80, 40, C.blueLight, 8, { sw: 0 }), line(60, 0, 120, 0, { sw: 5 }), rect(-120, -12, 30, 24, C.greyDark, 4), line(-150, 0, -120, 0, { sw: 8 }));
export const vial = (x: number, y: number, s = 1, fill: string = C.orange) => at(x, y, s, rect(-24, -90, 48, 90, C.white, 8), rect(-24, -50, 48, 50, fill, 8), rect(-18, -110, 36, 20, C.greyDark, 4));
export const cone = (x: number, y: number, s = 1) => at(x, y, s, path("M-80 0L-40 -110L40 -110L80 0Z", C.bluePale), ellipse(0, -110, 40, 12, C.white), ellipse(0, 0, 80, 20, "none"));
export function dog(x: number, y: number, s = 1, fur: string = C.sand, o: { cone?: boolean; facing?: 1 | -1 } = {}) {
  const body = join(
    path("M-120 -60Q-150 -80 -160 -120", "none", { sw: 18 }), path("M-120 -60Q-150 -80 -160 -120", "none", { sw: 8, stroke: fur }),
    rect(-110, -40, 22, 40, fur, 8), rect(50, -40, 22, 40, fur, 8), ellipse(-20, -70, 110, 50, fur),
    rect(-80, -40, 22, 40, fur, 8), rect(80, -40, 22, 40, fur, 8),
    ellipse(110, -130, 52, 46, fur), path("M80 -168Q70 -210 100 -196L108 -170Z", C.woodDark), path("M136 -168Q150 -210 124 -198L116 -172Z", C.woodDark),
    ellipse(156, -120, 18, 14, fur), circle(166, -124, 7, INK, { sw: 0 }), circle(100, -138, 5, INK, { sw: 0 }), circle(124, -138, 5, INK, { sw: 0 }),
    o.cone ? path("M70 -100L40 -190L180 -210L170 -110Z", C.bluePale, { sw: 5, opacity: 0.9 }) : "",
  );
  return at(x, y, s, (o.facing ?? 1) === -1 ? flip(body) : body);
}
export function cat(x: number, y: number, s = 1, fur: string = C.orange, o: { facing?: 1 | -1; sitting?: boolean } = {}) {
  const body = o.sitting
    ? join(path("M-30 0C-90 -10 -100 40 -40 30", "none", { sw: 16 }), path("M-30 0C-90 -10 -100 40 -40 30", "none", { sw: 6, stroke: fur }),
      path("M-50 0Q-60 -110 0 -120Q60 -110 50 0Z", fur), circle(0, -150, 44, fur), poly([[-40, -170], [-32, -214], [-8, -186]], fur), poly([[40, -170], [32, -214], [8, -186]], fur),
      circle(-15, -152, 4.5, INK, { sw: 0 }), circle(15, -152, 4.5, INK, { sw: 0 }), path("M-6 -136L0 -132L6 -136", "none", { sw: 4 }))
    : join(path("M-90 -60Q-140 -90 -130 -150", "none", { sw: 16 }), path("M-90 -60Q-140 -90 -130 -150", "none", { sw: 6, stroke: fur }),
      ellipse(-10, -60, 90, 40, fur), rect(-80, -40, 18, 40, fur, 8), rect(40, -40, 18, 40, fur, 8),
      circle(80, -100, 40, fur), poly([[50, -122], [56, -160], [76, -134]], fur), poly([[108, -122], [102, -160], [84, -134]], fur),
      circle(68, -102, 4.5, INK, { sw: 0 }), circle(94, -102, 4.5, INK, { sw: 0 }));
  return at(x, y, s, (o.facing ?? 1) === -1 ? flip(body) : body);
}
export const petBag = (x: number, y: number, s = 1, fill: string = C.green) => at(x, y, s, path("M-80 0L-90 -200L90 -200L80 0Z", fill), rect(-90, -220, 180, 24, C.white, 6),
  circle(0, -110, 38, C.white, { sw: 4 }), circle(-12, -116, 6, fill, { sw: 0 }), circle(12, -116, 6, fill, { sw: 0 }), circle(0, -100, 8, fill, { sw: 0 }));
export const carrier = (x: number, y: number, s = 1, fill: string = C.blue) => at(x, y, s, rect(-140, -150, 280, 150, fill, 30), rect(60, -120, 60, 90, C.white, 12),
  ...[0, 1, 2].map(index => line(74 + index * 16, -116, 74 + index * 16, -34, { sw: 4 })), path("M-60 -150Q0 -210 60 -150", "none", { sw: 12 }));
export const net = (x: number, y: number, s = 1, angle = -25) => g(`translate(${x} ${y}) rotate(${angle}) scale(${s})`, limb("M0 0L0 -320", C.wood, 12),
  ellipse(0, -370, 60, 50, C.white), path("M-50 -380L50 -380M-40 -350L40 -350M0 -420L0 -322M-30 -410L-30 -330M30 -410L30 -330", "none", { sw: 3 }));
export const rake = (x: number, y: number, s = 1, angle = 20) => g(`translate(${x} ${y}) rotate(${angle}) scale(${s})`, limb("M0 0L0 -320", C.wood, 12),
  rect(-70, -340, 140, 22, C.greyDark, 6), ...[-56, -28, 0, 28, 56].map(dx => line(dx, -318, dx, -290, { sw: 6 })));
export const lifeJacket = (x: number, y: number, s = 1) => at(x, y, s, path("M-90 0L-100 -180Q-80 -220 -40 -220L-30 -150L30 -150L40 -220Q80 -220 100 -180L90 0Z", C.orange),
  line(-30, -150, -30, 0, { sw: 5 }), line(30, -150, 30, 0, { sw: 5 }), rect(-96, -100, 192, 20, C.white, 4, { sw: 4 }));
export const firstAid = (x: number, y: number, s = 1) => at(x, y, s, rect(-130, -160, 260, 160, C.red, 20), rect(-40, -200, 80, 44, "none", 14, { sw: 10 }),
  rect(-18, -120, 36, 90, C.white, 4, { sw: 0 }), rect(-45, -93, 90, 36, C.white, 4, { sw: 0 }));
export const manikin = (x: number, y: number, s = 1) => at(x, y, s, path("M-150 0L-130 -90Q0 -120 130 -90L150 0Z", C.blueLight), circle(-210, -50, 50, C.blueLight), circle(0, -60, 16, C.blue, { sw: 4 }));
export const vest = (x: number, y: number, s = 1) => at(x, y, s, path("M-80 0L-90 -180L-30 -200L0 -150L30 -200L90 -180L80 0Z", C.orange), rect(-86, -90, 172, 22, C.yellowLight, 4, { sw: 4 }));
export const bpMonitor = (x: number, y: number, s = 1) => at(x, y, s, rect(-80, -120, 160, 120, C.white, 18), rect(-56, -96, 112, 50, C.greenLight, 8, { sw: 4 }), circle(0, -24, 10, C.blue, { sw: 4 }),
  path("M80 -60C160 -60 160 30 240 30", "none", { sw: 8 }), rect(230, 0, 90, 60, C.blue, 16));
export const comic = (x: number, y: number, s = 1, cover: string = C.yellow, angle = 0) => g(`translate(${x} ${y}) rotate(${angle}) scale(${s})`,
  rect(-110, -300, 220, 300, cover, 8), rect(-90, -280, 180, 120, C.white, 6, { sw: 4 }), circle(-30, -220, 30, C.orange, { sw: 4 }), path("M10 -170L50 -250L90 -170Z", C.blue, { sw: 4 }),
  rect(-90, -140, 85, 120, C.bluePale, 6, { sw: 4 }), rect(5, -140, 85, 120, C.greenLight, 6, { sw: 4 }), circle(-48, -90, 18, C.skinB, { sw: 4 }));
export const drawingBoard = (x: number, y: number, s = 1) => at(x, y, s, poly([[-220, 0], [-180, -260], [200, -260], [240, 0]], C.white),
  rect(-150, -230, 150, 100, C.bluePale, 6, { sw: 4 }), rect(20, -230, 150, 100, C.yellowLight, 6, { sw: 4 }), rect(-160, -110, 340, 90, C.greenLight, 6, { sw: 4 }),
  circle(-80, -180, 24, C.orange, { sw: 4 }), path("M60 -150L100 -210L140 -150Z", C.blue, { sw: 4 }));
export const ceramicBowl = (x: number, y: number, s = 1, glaze: string = C.blueMid) => at(x, y, s, path("M-90 -70Q-80 0 0 0Q80 0 90 -70Z", glaze), ellipse(0, -70, 90, 20, C.white),
  path("M-80 -50Q0 -30 80 -50", "none", { sw: 4, stroke: C.white, opacity: 0.6 }));
export const glazeJar = (x: number, y: number, s = 1, fill: string = C.green) => at(x, y, s, rect(-50, -120, 100, 120, C.white, 16), rect(-50, -70, 100, 70, fill, 16), rect(-56, -140, 112, 26, C.greyDark, 8));
export const kilnShelf = (x: number, y: number, s = 1) => at(x, y, s, rect(-160, -30, 320, 30, C.grey, 6), rect(-150, -100, 30, 70, C.greyDark, 4), rect(120, -100, 30, 70, C.greyDark, 4), rect(-170, -130, 340, 30, C.grey, 6));
export const kiln = (x: number, y: number, s = 1, open = true) => at(x, y, s, rect(-200, -420, 400, 420, C.greyDark, 24), rect(-160, -380, 320, 320, open ? C.orangeLight : C.grey, 12),
  ...(open ? [rect(-150, -250, 300, 18, C.grey, 4), rect(-150, -140, 300, 18, C.grey, 4)] : []), rect(-60, -470, 120, 50, C.greyDark, 8), circle(160, -40, 14, C.yellow, { sw: 4 }));
export const wheel = (x: number, y: number, s = 1) => at(x, y, s, rect(-120, -110, 240, 110, C.blue, 16), ellipse(0, -110, 140, 28, C.white), path("M-50 -120Q-60 -200 -30 -230L30 -230Q60 -200 50 -120Z", C.terracotta));
export const tiles = (x: number, y: number, s = 1, fill: string = C.white) => at(x, y, s, ...[0, 1, 2, 3, 4].map(index => rect(-100 + index * 6, -26 - index * 26, 200, 26, fill, 4, { sw: 5 })));
export const roofTiles = (x: number, y: number, s = 1) => at(x, y, s, ...Array.from({ length: 6 }, (_, index) => path(`M-120 ${-index * 28}Q-60 ${-index * 28 - 40} 0 ${-index * 28}Q60 ${-index * 28 - 40} 120 ${-index * 28}L120 ${-index * 28 - 20}Q60 ${-index * 28 - 60} 0 ${-index * 28 - 20}Q-60 ${-index * 28 - 60} -120 ${-index * 28 - 20}Z`, C.terracotta, { sw: 5 })));
export const rods = (x: number, y: number, s = 1) => at(x, y, s, ...[0, 1, 2, 3, 4].map(index => line(-160, -10 - index * 14, 160, -30 - index * 14, { sw: 7, stroke: C.greyDark })));
export const ruler = (x: number, y: number, h: number, s = 1) => at(x, y, s, rect(-16, -h, 32, h, C.yellow, 4), ...Array.from({ length: Math.floor(h / 30) }, (_, index) => line(-16, -30 - index * 30, index % 2 ? -4 : 4, -30 - index * 30, { sw: 4 })));
export const sandPile = (x: number, y: number, s = 1, fill: string = C.sand) => at(x, y, s, path("M-170 0Q-120 -120 0 -130Q120 -120 170 0Z", fill), circle(-40, -60, 5, C.soilDark, { sw: 0 }), circle(40, -40, 5, C.soilDark, { sw: 0 }), circle(10, -90, 5, C.soilDark, { sw: 0 }));
export const ladder = (x: number, y: number, h: number, angle = 12) => g(`translate(${x} ${y}) rotate(${angle})`, line(-40, 0, -40, -h, { sw: 12 }), line(40, 0, 40, -h, { sw: 12 }),
  ...Array.from({ length: Math.floor(h / 60) }, (_, index) => line(-40, -40 - index * 60, 40, -40 - index * 60, { sw: 9 })));
export const hammer = (x: number, y: number, s = 1, angle = -30) => g(`translate(${x} ${y}) rotate(${angle}) scale(${s})`, limb("M0 0L0 -200", C.wood, 14), rect(-60, -240, 120, 44, C.greyDark, 8));
export const compostBucket = (x: number, y: number, s = 1, fill: string = C.green) => at(x, y, s, path("M-70 -190L70 -190L60 0L-60 0Z", fill), rect(-80, -214, 160, 30, C.greenDark, 10),
  rect(50, -60, 36, 20, C.greyDark, 4), circle(-10, -110, 26, C.white, { sw: 4 }), path("M-20 -112q10 -18 20 0", "none", { sw: 4, stroke: C.greenDark }));
export const seedling = (x: number, y: number, s = 1, potColor: string = C.terracotta) => at(x, y, s, path("M-44 -70L44 -70L34 0L-34 0Z", potColor), line(0, -70, 0, -150, { sw: 7, stroke: C.greenDark }),
  path("M0 -120Q-50 -150 -60 -110Q-30 -100 0 -120Z", C.leaf), path("M0 -140Q50 -180 64 -136Q30 -122 0 -140Z", C.leaf));
export const mangrove = (x: number, y: number, s = 1) => at(x, y, s, path("M0 0L0 -120M0 -40Q-40 -30 -60 0M0 -40Q40 -30 60 0M0 -70Q-30 -50 -44 0", "none", { sw: 8, stroke: C.woodDark }),
  ellipse(-30, -150, 40, 22, C.leaf), ellipse(30, -160, 40, 22, C.greenDark), ellipse(0, -190, 36, 22, C.leaf));
export const stake = (x: number, y: number, h = 180) => join(rect(x - 7, y - h, 14, h, C.sand, 4), line(x - 7, y - h * 0.6, x + 7, y - h * 0.6, { sw: 4 }));
export const waterJar = (x: number, y: number, s = 1, fill: string = C.greyDark) => at(x, y, s, path("M-90 0Q-150 -120 -100 -230L100 -230Q150 -120 90 0Z", fill), ellipse(0, -230, 100, 22, C.grey),
  rect(-110, -262, 220, 22, C.wood, 8), rect(70, -70, 40, 18, C.blue, 4), line(-80, -150, 80, -150, { sw: 4, opacity: 0.3 }));
export const tank = (x: number, y: number, s = 1, fill: string = C.blue) => at(x, y, s, rect(-130, -300, 260, 300, fill, 40), ellipse(0, -300, 130, 30, C.blueMid),
  ...[-90, -45, 0].map(dy => line(-128, dy - 100, 128, dy - 100, { sw: 4, opacity: 0.35 })), rect(-30, -340, 60, 26, C.greyDark, 6));
export const tankStand = (x: number, y: number, h: number, w = 300) => join(rect(x - w / 2, y - h, 30, h, C.grey), rect(x + w / 2 - 30, y - h, 30, h, C.grey), rect(x - w / 2 - 10, y - h - 24, w + 20, 24, C.grey, 4), line(x - w / 2 + 30, y - h * 0.4, x + w / 2 - 30, y - h * 0.4, { sw: 8 }));
export const pipeCoil = (x: number, y: number, s = 1) => at(x, y, s, ...[110, 84, 58].map(r => circle(0, -120, r, "none", { sw: 26 })), ...[110, 84, 58].map(r => circle(0, -120, r, "none", { sw: 14, stroke: C.greyDark })));
export const solarPanel = (x: number, y: number, s = 1) => at(x, y, s, poly([[-160, -60], [-110, -220], [160, -220], [130, -60]], C.navy),
  line(-135, -140, 145, -140, { sw: 4, stroke: C.blueMid }), line(-30, -220, -40, -60, { sw: 4, stroke: C.blueMid }), line(60, -220, 50, -60, { sw: 4, stroke: C.blueMid }), rect(-10, -60, 20, 60, C.greyDark));
export const tap = (x: number, y: number, s = 1, running = false) => at(x, y, s, rect(-14, -120, 28, 120, C.greyDark, 4), path("M14 -110L60 -110L60 -84", "none", { sw: 12 }), rect(40, -136, 40, 16, C.blue, 4),
  running ? path("M60 -80Q66 -40 60 0", "none", { sw: 10, stroke: C.water }) : "");
export const freezer = (x: number, y: number, s = 1) => at(x, y, s, rect(-170, -180, 340, 180, C.white, 18), rect(-180, -200, 360, 40, C.bluePale, 14), rect(-40, -194, 80, 14, C.greyDark, 6, { sw: 0 }), rect(-150, -60, 60, 30, C.blueLight, 6, { sw: 4 }));
export const can = (x: number, y: number, s = 1, fill: string = C.red) => at(x, y, s, rect(-40, -100, 80, 100, fill, 8), rect(-40, -70, 80, 40, C.white, 2, { sw: 4 }), ellipse(0, -100, 40, 10, C.grey, { sw: 4 }));
export const noodles = (x: number, y: number, s = 1, fill: string = C.yellow) => at(x, y, s, rect(-70, -100, 140, 100, fill, 10), path("M-40 -50q10 -20 20 0t20 0t20 0t20 0", "none", { sw: 5 }));
export const padlock = (x: number, y: number, s = 1) => at(x, y, s, path("M-36 -90L-36 -130Q-36 -170 0 -170Q36 -170 36 -130L36 -90", "none", { sw: 14 }), rect(-56, -100, 112, 100, C.yellow, 14), circle(0, -56, 12, INK, { sw: 0 }));
export const tin = (x: number, y: number, s = 1, fill: string = C.bluePale) => at(x, y, s, rect(-50, -130, 100, 130, fill, 10), rect(-56, -146, 112, 22, C.blue, 8), circle(0, -64, 24, C.white, { sw: 4 }), path("M-10 -64q10 -14 20 0", "none", { sw: 4, stroke: C.blue }));
export const diapers = (x: number, y: number, s = 1) => at(x, y, s, rect(-110, -200, 220, 200, C.pink, 26), path("M-60 -120Q0 -60 60 -120L60 -150L-60 -150Z", C.white, { sw: 4 }), rect(-80, -40, 160, 18, C.white, 6, { sw: 3 }));
export const babyBundle = (x: number, y: number, s = 1, fill: string = C.yellowLight) => at(x, y, s, ellipse(0, 0, 70, 46, fill), circle(-40, -16, 28, C.skinA), path("M-62 -26Q-40 -54 -18 -26", "none", { sw: 5 }));
export const motorbike = (x: number, y: number, s = 1, fill: string = C.green) => at(x, y, s, circle(-150, -60, 60, C.greyDark), circle(150, -60, 60, C.greyDark), circle(-150, -60, 24, C.white), circle(150, -60, 24, C.white),
  path("M-110 -80L80 -80L130 -160L170 -160L150 -80Z", fill), rect(-100, -150, 170, 40, INK, 16, { sw: 0 }), line(130, -160, 150, -230, { sw: 10 }), line(130, -230, 180, -230, { sw: 10 }));
export const jeepney = (x: number, y: number, s = 1) => at(x, y, s, rect(-260, -230, 520, 170, C.white, 20), rect(-280, -260, 560, 40, C.red, 16), rect(180, -150, 120, 90, C.yellow, 16),
  ...[-220, -130, -40, 50].map(dx => rect(dx, -210, 70, 60, C.bluePale, 8, { sw: 4 })), line(-260, -110, 180, -110, { sw: 8, stroke: C.blue }),
  circle(-160, -60, 50, C.greyDark), circle(170, -60, 50, C.greyDark), circle(-160, -60, 18, C.white), circle(170, -60, 18, C.white));
export const bus = (x: number, y: number, s = 1) => at(x, y, s, rect(-300, -260, 600, 200, C.blue, 30), ...[-260, -150, -40, 70].map(dx => rect(dx, -230, 90, 70, C.bluePale, 10, { sw: 4 })),
  rect(190, -230, 80, 160, C.bluePale, 10, { sw: 4 }), line(-300, -120, 190, -120, { sw: 8, stroke: C.yellow }), circle(-180, -60, 50, C.greyDark), circle(180, -60, 50, C.greyDark), circle(-180, -60, 18, C.white), circle(180, -60, 18, C.white));
export const parallelBars = (x: number, y: number, w: number) => join(line(x, y - 150, x + w, y - 150, { sw: 12 }), line(x, y - 120, x + w, y - 120, { sw: 12, opacity: 0.6 }),
  rect(x - 8, y - 150, 16, 150, C.grey), rect(x + w - 8, y - 150, 16, 150, C.grey));
export const counter = (x: number, y: number, w: number, h: number, fill: string = C.wood) => join(rect(x, y - h, w, h, fill, 6), rect(x - 10, y - h - 20, w + 20, 20, C.woodDark, 6));
export const storeShelf = (x: number, y: number, w: number, h: number, rand: () => number) => join(rect(x, y - h, w, h, C.white, 8),
  ...[0.33, 0.66].map(level => line(x, y - h * level, x + w, y - h * level, { sw: 6 })),
  ...[0, 1, 2].flatMap(row => Array.from({ length: Math.floor(w / 46) }, (_, index) => {
    const colors = [C.red, C.yellow, C.green, C.blue, C.orange]; const top = y - h * (row + 1) / 3 + 10;
    return rect(x + 10 + index * 46, top + 20 - rand() * 14, 36, h / 3 - 36 + rand() * 10, colors[Math.floor(rand() * colors.length)], 5, { sw: 4 });
  })));
export const canalBank = (y: number, color: string = C.greenLight) => join(`<rect x="-10" y="${y}" width="${W + 20}" height="60" fill="${color}"/>`, line(-10, y, W + 10, y, { sw: 5, opacity: 0.4 }));
export const trash = (x: number, y: number, s = 1, rand: () => number) => at(x, y, s, ...Array.from({ length: 5 }, () => {
  const dx = rand() * 120 - 60, dy = rand() * 30; const colors = [C.white, C.orange, C.blueMid, C.pink];
  return rect(dx, dy - 20, 40, 22, colors[Math.floor(rand() * colors.length)], 6, { sw: 4 }); }));
export const gateway = (x: number, y: number, s = 1) => at(x, y, s, poly([[-260, 0], [-240, -300], [-200, -380], [-160, -300], [-140, 0]], C.terracotta), poly([[140, 0], [160, -300], [200, -380], [240, -300], [260, 0]], C.terracotta),
  ...[-100, -200].map(dy => line(-250, dy, -150, dy, { sw: 5, opacity: 0.4 })), ...[-100, -200].map(dy => line(150, dy, 250, dy, { sw: 5, opacity: 0.4 })));
export const kennel = (x: number, y: number, s = 1, fill: string = C.wood) => at(x, y, s, rect(-130, -150, 260, 150, fill, 8), poly([[-150, -150], [0, -240], [150, -150]], C.terracotta), path("M-50 0L-50 -80Q0 -130 50 -80L50 0Z", INK, { sw: 0 }));
export const waterLine = (y: number, opacity = 0.6) => join(`<rect x="-10" y="${y}" width="${W + 20}" height="${H - y + 10}" fill="${C.water}" opacity="${opacity}"/>`,
  ...Array.from({ length: 8 }, (_, index) => path(`M${80 + index * 180} ${y + 30}q20 -12 40 0t40 0`, "none", { sw: 5, stroke: C.white, opacity: 0.8 })));
export const mudLine = (x: number, y: number, w: number) => path(`M${x} ${y}q${w / 8} -14 ${w / 4} 0t${w / 4} 0t${w / 4} 0t${w / 4} 0L${x + w} ${y + 40}L${x} ${y + 40}Z`, C.mud, { sw: 4 });
export const gutter = (x1: number, x2: number, y: number) => join(rect(x1, y, x2 - x1, 20, C.grey, 6), rect(x2 - 20, y, 20, 140, C.grey, 6));

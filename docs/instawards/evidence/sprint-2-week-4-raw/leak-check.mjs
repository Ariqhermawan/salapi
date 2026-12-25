// Looks for secrets in what salapi.app sends to a visitor who is not signed in: six pages, every script and style sheet
// they lead to, and a few public answers. It also scans the published Instawards evidence. Public GETs only: it needs
// no packages, keys or sign-in, and it never prints a value it finds.
//   node leak-check.mjs > leak-check.txt
import { randomBytes } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SITE = "https://salapi.app", REPO = fileURLToPath(new URL("../../../../", import.meta.url));
const PAGES = ["/", "/causes", "/send", "/signin", "/sprint-2/settlement", "/you"];
const ANSWERS = ["/.well-known/stellar.toml", "/api/federation?type=name&q=no_such_zz9*salapi.app", "/api/public/campaigns",
  "/api/public/landing-stats", "/api/receipts/export", "/manifest.webmanifest"];

// --- What counts as a secret -----------------------------------------------------------------------------------------
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function crc16(bytes) {
  let crc = 0;
  for (const byte of bytes) { crc ^= byte << 8; for (let bit = 0; bit < 8; bit++) crc = crc & 0x8000 ? (crc << 1 ^ 0x1021) & 0xffff : crc << 1; }
  return crc;
}
/** The key type of a 56-character StrKey with a right checksum: S seed, G account, C contract. Otherwise null. */
function strKeyType(text) {
  let bits = 0, value = 0; const bytes = [];
  for (const char of text) { value = value << 5 | BASE32.indexOf(char); bits += 5; if (bits >= 8) { bits -= 8; bytes.push(value >> bits & 255); value &= (1 << bits) - 1; } }
  return bytes.length === 35 && crc16(bytes.slice(0, 33)) === (bytes[34] << 8 | bytes[33]) ? { 0x90: "S", 0x30: "G", 0x10: "C" }[bytes[0]] ?? null : null;
}
function encodeSeed(raw) {
  const body = [0x90, ...raw], crc = crc16(body); let bits = 0, value = 0, text = "";
  for (const byte of [...body, crc & 255, crc >> 8]) { value = value << 8 | byte; bits += 8; while (bits >= 5) { bits -= 5; text += BASE32[value >> bits & 31]; value &= (1 << bits) - 1; } }
  return text;
}
const count = (text, pattern) => [...text.matchAll(pattern)].length;
const strKeys = (text, letter) => new Set([...text.matchAll(new RegExp(`(?=(${letter}[A-Z2-7]{55}))`, "g"))].map(match => match[1]).filter(key => strKeyType(key) === letter));
function tokenRoles(text) {
  return [...text.matchAll(/eyJ[\w-]{8,}\.(eyJ[\w-]{8,})\.[\w-]{10,}/g)].map(match => {
    try { return JSON.parse(Buffer.from(match[1], "base64url").toString("utf8")).role ?? "no role"; } catch { return "unreadable"; }
  });
}
const SECRETS = {
  "Stellar secret seeds (S..., checksum right)": text => strKeys(text, "S").size,
  "Supabase secret keys (sb_secret_...)": text => count(text, /sb_secret_[\w-]{10,}/g),
  "signed tokens with a role other than anon": text => tokenRoles(text).filter(role => role !== "anon").length,
  "private key blocks": text => count(text, /-----BEGIN [A-Z ]*PRIVATE KEY-----(?:\\[rn]|\s)*[A-Za-z0-9+/=]{40}/g),
};

// The scan has to catch planted fakes, made here and never real, before its zeros mean anything.
const seed = encodeSeed(randomBytes(32)), part = value => Buffer.from(JSON.stringify(value)).toString("base64url");
const planted = [`a="${seed}"`, `sb_secret_${"x".repeat(24)}`, `${part({ alg: "HS256" })}.${part({ role: "service_role" })}.${"s".repeat(43)}`,
  `-----BEGIN PRIVATE KEY-----\n${"M".repeat(64)}`];
Object.values(SECRETS).forEach((find, i) => { if (find(planted[i]) !== 1) throw new Error(`The scan misses planted fake ${i + 1}.`); });
const broken = seed.slice(0, 55) + (seed[55] === "A" ? "B" : "A");
if (strKeys(broken, "S").size) throw new Error("The scan accepts a seed with a wrong checksum.");

/** A server-only name with 16 or more characters after it, as code, as a page writes it (\"NAME\":\"...\") or as HTML. */
const QUOTE = "(?:\\\\*[\"'`]|&quot;|&#34;)?";
const hasValue = (text, name) => new RegExp(`\\b${name}${QUOTE}\\s*[:=]\\s*${QUOTE}[\\w+/=.:-]{16,}`).test(text);
const long = "x".repeat(16);
for (const text of [`CRON_SECRET=${long}`, `{"CRON_SECRET":"${long}"}`, String.raw`{\"CRON_SECRET\":\"${long}\"}`, `CRON_SECRET&quot;:&quot;${long}`]) {
  if (!hasValue(text, "CRON_SECRET")) throw new Error(`The scan misses a value in ${text}`);
}
if (hasValue("env.CRON_SECRET, other", "CRON_SECRET")) throw new Error("The scan sees a value where there is only a name.");

// --- The names of settings only the server may read ------------------------------------------------------------------
const files = (folder, keep) => readdirSync(`${REPO}${folder}`, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile() && keep.test(entry.name)).map(entry => `${entry.parentPath}/${entry.name}`);
const source = folders => folders.flatMap(folder => files(folder, /\.tsx?$/)).map(path => readFileSync(path, "utf8")).join("\n");
const serverNames = [...new Set([
  ...[...source(["web/app", "web/lib", "web/components"]).matchAll(/\benv\.([A-Z][A-Z0-9_]+)/g)].map(match => match[1]),
  ...source(["web/app/api", "web/lib/server"]).match(/\b[A-Z][A-Z0-9_]*_(?:SECRET|KEY|TOKEN)(?:_[A-Z0-9]+)*\b/g),
  // Read through a variable: attestorEnv and secretEnv hold the name, and didit.ts puts it together from a prefix.
  ...[...source(["web/lib"]).matchAll(/\b(?:attestorEnv|secretEnv)\s*:\s*"([A-Z0-9_]+)"/g)].map(match => match[1]),
  "DIDIT_API_KEY", "DIDIT_LIVE_API_KEY",
])].filter(name => !/^(NEXT_PUBLIC_|VERCEL|NODE_ENV$|CI$)/.test(name)).sort();

// --- Download --------------------------------------------------------------------------------------------------------
async function get(path) {
  const response = await fetch(new URL(path, SITE), { signal: AbortSignal.timeout(30_000) });
  return { path, status: response.status, text: await response.text(), landed: new URL(response.url).pathname };
}
const version = async () => JSON.parse((await get("/version.json")).text);
/** Same-site scripts and style sheets a page or a script names: tags, quoted paths and Next.js chunk names. */
function assets(text) {
  const chunks = [...text.matchAll(/static\/[\w./~-]+?\.(?:js|css)(?![\w.])/g)].map(match => `/_next/${match[0]}`);
  const quoted = [...text.matchAll(/["'`](\/[\w./~-]+\.(?:js|css))(?:\?[^"'`\s]*)?["'`]/g)].map(match => match[1]);
  return [...chunks, ...quoted];
}

const before = await version(), pages = await Promise.all(PAGES.map(get)), answers = await Promise.all(ANSWERS.map(get));
const seen = new Set(), scripts = [], missing = [];
let queue = pages.flatMap(page => assets(page.text));
while ((queue = [...new Set(queue)].filter(path => !seen.has(path))).length) {
  queue.forEach(path => seen.add(path));
  const found = [];
  for (let i = 0; i < queue.length; i += 12) found.push(...await Promise.all(queue.slice(i, i + 12).map(get)));
  missing.push(...found.filter(file => file.status !== 200));
  const good = found.filter(file => file.status === 200);
  scripts.push(...good);
  queue = good.filter(file => file.path.endsWith(".js")).flatMap(file => assets(file.text));
}
const after = await version();

// --- Report ----------------------------------------------------------------------------------------------------------
const evidence = files("docs/instawards", /\.(md|json|txt|mjs)$/).map(path => ({ path, text: readFileSync(path, "utf8") }));
const size = list => list.reduce((sum, file) => sum + Buffer.byteLength(file.text), 0).toLocaleString("en-US");
console.log(`${new Date().toISOString()}  ${SITE} ${before.version}, commit ${before.commit}, build ${before.build}`);
if (after.build !== before.build) { console.log("FAIL  the site was deployed again during the check: run it again"); process.exitCode = 1; }
console.log("\nPages, without signing in");
for (const page of pages) console.log(`  ${page.status}  ${page.path}${page.landed === page.path ? "" : ` -> ${page.landed}`}, ${Buffer.byteLength(page.text).toLocaleString("en-US")} bytes`);
console.log("Public answers");
for (const answer of answers) console.log(`  ${answer.status}  ${answer.path}`);
const js = scripts.filter(file => file.path.endsWith(".js")), css = scripts.filter(file => file.path.endsWith(".css"));
console.log(`Files they lead to\n  ${js.length} scripts, ${size(js)} bytes\n  ${css.length} style sheets, ${size(css)} bytes\n  ${missing.length} named but not served${missing.length ? `: ${missing.map(file => `${file.path} (${file.status})`).join(", ")}` : ""}`);
console.log(`Published evidence in docs/instawards\n  ${evidence.length} files, ${size(evidence)} bytes`);

const site = [...pages, ...answers, ...scripts];
console.log("\nThe scan works: it caught a planted fake for each search and refused a seed with a wrong checksum.");
const all = site.map(file => file.text).join("\n"), roles = tokenRoles(all);
console.log(`It also reads the public values that belong there: ${strKeys(all, "C").size} contract and ${strKeys(all, "G").size} account addresses with a right checksum, ${count(all, /sb_publishable_[\w-]{10,}/g)} publishable keys, ${roles.length} tokens${roles.length ? ` (${[...new Set(roles)].join(", ")})` : ""}.\n`);
for (const [label, list] of [["salapi.app", site], ["docs/instawards", evidence]]) for (const [what, find] of Object.entries(SECRETS)) {
  const hits = list.filter(file => find(file.text) > 0);
  if (hits.length) process.exitCode = 1;
  console.log(`${hits.length ? "FAIL" : "PASS"}  ${label}: ${hits.length} files with ${what}${hits.length ? `: ${hits.map(file => file.path.replaceAll("\\", "/").split("/docs/").pop()).join(", ")}` : ""}`);
}
const named = serverNames.flatMap(name => site.filter(file => new RegExp(`\\b${name}\\b`).test(file.text)).map(file => ({ name, path: file.path,
  value: hasValue(file.text, name) })));
const valued = named.filter(found => found.value);
if (valued.length) process.exitCode = 1;
console.log(`${valued.length ? "FAIL" : "PASS"}  salapi.app: ${valued.length} of ${serverNames.length} names of server settings and constants have a value of 16 or more characters there${valued.map(found => `\n        ${found.name} in ${found.path}`).join("")}`);
console.log(`NOTE  a name appears without such a value in ${named.length - valued.length}${named.filter(found => !found.value).map(found => `\n        ${found.name} in ${found.path}`).join("")}`);

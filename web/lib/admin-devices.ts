// Devices behind each account, for the admin panel's Users section (admin.salapi.app). Pure, no I/O, no dependency:
// a small User-Agent reader and the period's device breakdown (device type, OS, browser), in the spirit of Google
// Play Console's device report. Rows come from public.user_devices (lib/server/userDevices.ts). No IP address is
// stored or shown anywhere.

export type DeviceKind = "phone" | "tablet" | "desktop" | "bot" | "unknown";

/** One row of public.user_devices: one browser (User-Agent string) one account was seen on. */
export interface UserDevice {
  userId: string;
  deviceKey: string;
  userAgent: string;
  firstSeenAt: string;
  lastSeenAt: string;
  /** "sign_in": the request that finished a sign-in; "auth_session": a live Supabase Auth session. */
  source: "sign_in" | "auth_session";
}

export interface ParsedDevice {
  kind: DeviceKind;
  /** "Android", "iOS", "iPadOS", "Windows", "macOS", "ChromeOS", "Linux" or "Lainnya". */
  os: string;
  /** "14", "18.1", "10/11"; "" when the agent does not say. */
  osVersion: string;
  /** "Chrome", "Safari", "Samsung Internet", "Instagram (in-app)", ... or "Lainnya". */
  browser: string;
  /** Major version, e.g. "131"; "" when unknown. */
  browserVersion: string;
  /** Phone model when the agent names one (most Chrome builds now send only "K"). */
  model: string;
}

export const DEVICE_KIND_LABEL: Record<DeviceKind, string> = {
  phone: "Ponsel", tablet: "Tablet", desktop: "Desktop", bot: "Bot / otomasi", unknown: "Tidak dikenal",
};
const KIND_ORDER: readonly DeviceKind[] = ["phone", "tablet", "desktop", "bot", "unknown"];
const MAX_AGENT = 512;

/** The stored form of a User-Agent header: trimmed, at most 512 characters, no control characters; else null. */
export function normalizeUserAgent(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const agent = value.trim().slice(0, MAX_AGENT).trim();
  return agent && !/[\u0000-\u001f\u007f]/.test(agent) ? agent : null;
}

// "Cubot" phones must not read as bots: a bot names itself as "...bot/<version>" or the word "bot".
const BOT = /\b[\w-]*bot\/|\bbot\b|crawl|spider|slurp|headless|phantomjs|puppeteer|playwright|selenium|webdriver|lighthouse|pagespeed|python|curl\/|wget|node-fetch|undici|axios|okhttp|go-http-client|java\/|^node$|postman/i;
const major = (version: string | undefined) => version?.split(".")[0] ?? "";
const dotted = (version: string | undefined, parts = 2) => version ? version.replace(/_/g, ".").split(".").slice(0, parts).join(".") : "";
const WINDOWS: Record<string, string> = { "10.0": "10/11", "6.3": "8.1", "6.2": "8", "6.1": "7", "6.0": "Vista", "5.1": "XP" };

/** Device type, OS and browser from a User-Agent string. Never throws; anything unrecognised is "Lainnya". */
export function parseUserAgent(agent: string): ParsedDevice {
  const ua = agent ?? "";
  let kind: DeviceKind = "unknown", os = "Lainnya", osVersion = "", model = "";
  let match: RegExpMatchArray | null;
  if ((match = ua.match(/\b(iPhone|iPod)\b.*?\bOS (\d+(?:[_.]\d+)*)/)) || /\b(iPhone|iPod)\b/.test(ua)) {
    kind = "phone"; os = "iOS"; osVersion = dotted(match?.[2]);
  } else if ((match = ua.match(/\biPad\b.*?\bOS (\d+(?:[_.]\d+)*)/)) || /\biPad\b/.test(ua)) {
    kind = "tablet"; os = "iPadOS"; osVersion = dotted(match?.[1]);
  } else if ((match = ua.match(/\bAndroid(?:[ /](\d+(?:\.\d+)*))?/))) {
    // Android tablets drop "Mobile" from the agent; phones keep it.
    kind = /\bMobile\b/.test(ua) ? "phone" : "tablet"; os = "Android"; osVersion = dotted(match[1], 1);
    const named = ua.match(/\bAndroid[^;)]*;\s*(?:[a-z]{2}[-_][a-z]{2};\s*)?([^;)]+?)(?:\s+Build\/[^;)]*)?\s*[;)]/i)?.[1]?.trim() ?? "";
    model = named && !/^(K|wv|Linux|U|Mobile)$/i.test(named) ? named.slice(0, 40) : "";
    // Chrome's reduced agent always says "Android 10; K": that version is frozen, not the phone's.
    if (named === "K" && osVersion === "10") osVersion = "";
  } else if ((match = ua.match(/\bWindows NT (\d+\.\d+)/))) {
    kind = "desktop"; os = "Windows"; osVersion = WINDOWS[match[1]] ?? match[1];
  } else if (/\bCrOS\b/.test(ua)) {
    kind = "desktop"; os = "ChromeOS";
  } else if ((match = ua.match(/\bMac OS X (\d+(?:[_.]\d+)*)/)) || /\bMacintosh\b/.test(ua)) {
    // iPads in desktop mode also say "Macintosh"; the agent alone cannot tell them apart.
    // Every current Mac browser freezes the version at 10.15(.7), so only older ones say something true.
    kind = "desktop"; os = "macOS"; osVersion = dotted(match?.[1]);
    if (osVersion === "10.15") osVersion = "";
  } else if (/\bLinux\b|\bX11\b/.test(ua)) {
    kind = "desktop"; os = "Linux";
  }

  const browsers: [RegExp, string][] = [
    [/\bHeadlessChrome\/(\d+)/, "Headless Chrome"],
    [/\bEdg(?:e|A|iOS)?\/(\d+)/, "Edge"],
    [/\b(?:OPR|Opera|OPT|OPX)\/(\d+)/, "Opera"],
    [/\bSamsungBrowser\/(\d+)/, "Samsung Internet"],
    [/\bMiuiBrowser\/(\d+)/, "Mi Browser"],
    [/\bHeyTapBrowser\/(\d+)/, "HeyTap Browser"],
    [/\bVivoBrowser\/(\d+)/, "Vivo Browser"],
    [/\bUCBrowser\/(\d+)/, "UC Browser"],
    [/\bYaBrowser\/(\d+)/, "Yandex"],
    [/\b(?:FBAN|FBAV|FB_IAB)\b(?:\/(\d+))?/, "Facebook (in-app)"],
    [/\bInstagram (\d+)/, "Instagram (in-app)"],
    [/\b(?:musical_ly|BytedanceWebview|TikTok)\b(?:[_/](\d+))?/, "TikTok (in-app)"],
    [/\bLine\/(\d+)/, "LINE (in-app)"],
    [/\b(?:Firefox|FxiOS)\/(\d+)/, "Firefox"],
    [/\bCriOS\/(\d+)/, "Chrome"],
    [/; wv\).*?\bChrome\/(\d+)/, "Android WebView"],
    [/\bChrome\/(\d+)/, "Chrome"],
    [/\bVersion\/(\d+)(?:\.\d+)*.*\bSafari\//, "Safari"],
  ];
  let browser = "Lainnya", browserVersion = "";
  for (const [pattern, name] of browsers) {
    const found = ua.match(pattern);
    if (found) { browser = name; browserVersion = major(found[1]); break; }
  }
  // Safari's engine without the Safari token: a home-screen web app or another iOS app's web view.
  if (browser === "Lainnya" && (os === "iOS" || os === "iPadOS") && /AppleWebKit\//.test(ua)) browser = "iOS WebView";
  if (BOT.test(ua) || browser === "Headless Chrome") kind = "bot";
  return { kind, os, osVersion, browser, browserVersion, model };
}

/** "Android 14", "iOS 18.1", "Windows 10/11", or the bare OS name. */
export function osLabel(device: ParsedDevice): string {
  return device.osVersion ? `${device.os} ${device.osVersion}` : device.os;
}

/** "Chrome 131", or the bare browser name. */
export function browserLabel(device: ParsedDevice): string {
  return device.browserVersion ? `${device.browser} ${device.browserVersion}` : device.browser;
}

/** Each account's devices, first seen first (ties by key, so the order is stable). */
export function devicesByUser(rows: readonly UserDevice[]): Map<string, UserDevice[]> {
  const byUser = new Map<string, UserDevice[]>();
  for (const row of rows) {
    const id = row.userId.toLowerCase();
    byUser.set(id, [...(byUser.get(id) ?? []), row]);
  }
  for (const list of byUser.values()) list.sort((a, b) => time(a.firstSeenAt) - time(b.firstSeenAt) || a.deviceKey.localeCompare(b.deviceKey));
  return byUser;
}

const time = (iso: string) => { const value = Date.parse(iso); return Number.isFinite(value) ? value : Number.MAX_SAFE_INTEGER; };

/** When an account was last seen, in ms: its last sign-in, or the last time Supabase Auth renewed one of its sessions (what
 *  `lastSeenAt` is). Null: never. */
export function lastSeen(signedInAt: string | null | undefined, devices: readonly UserDevice[] = []): number | null {
  const at = [signedInAt, ...devices.map(device => device.lastSeenAt)].map(iso => Date.parse(iso ?? "")).filter(Number.isFinite);
  return at.length ? Math.max(...at) : null;
}

export interface DeviceShare { label: string; count: number }
export interface DeviceSummary {
  /** Accounts in view. */
  accounts: number;
  /** Accounts with at least one recorded device. */
  recorded: number;
  /** Distinct (account, browser) pairs among them. */
  devices: number;
  /** Accounts seen on more than one device. */
  multiDevice: number;
  /** Accounts with any device that reads as a bot or automation tool. */
  bots: number;
  /** Breakdowns of each recorded account's first device, largest first. */
  byKind: DeviceShare[];
  byOs: DeviceShare[];
  byBrowser: DeviceShare[];
}

/** The device report for these accounts: one vote per account (its first device), as an install-base breakdown. */
export function summarizeDevices(userIds: Iterable<string>, devices: ReadonlyMap<string, readonly UserDevice[]>, top = 6): DeviceSummary {
  const kinds = new Map<string, number>(), oses = new Map<string, number>(), browsers = new Map<string, number>();
  let accounts = 0, recorded = 0, count = 0, multiDevice = 0, bots = 0;
  const add = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);
  for (const id of new Set([...userIds].map(value => value.toLowerCase()))) {
    accounts += 1;
    const list = devices.get(id) ?? [];
    if (!list.length) continue;
    recorded += 1;
    count += list.length;
    if (list.length > 1) multiDevice += 1;
    const parsed = list.map(row => parseUserAgent(row.userAgent));
    if (parsed.some(device => device.kind === "bot")) bots += 1;
    const first = parsed[0];
    add(kinds, first.kind);
    add(oses, first.os === "Android" || first.os === "iOS" || first.os === "iPadOS" ? osLabel({ ...first, osVersion: major(first.osVersion) }) : first.os);
    add(browsers, first.browser);
  }
  return {
    accounts, recorded, devices: count, multiDevice, bots,
    byKind: KIND_ORDER.filter(kind => kinds.has(kind)).map(kind => ({ label: DEVICE_KIND_LABEL[kind], count: kinds.get(kind) ?? 0 }))
      .sort((a, b) => b.count - a.count),
    byOs: ranked(oses, top),
    byBrowser: ranked(browsers, top),
  };
}

/** Largest first (ties alphabetical), the tail folded into "Lainnya". */
function ranked(counts: ReadonlyMap<string, number>, top: number): DeviceShare[] {
  const other = counts.get("Lainnya") ?? 0;
  const rows = [...counts].filter(([label]) => label !== "Lainnya").map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  const keep = rows.length + (other ? 1 : 0) <= top ? rows.length : top - 1;
  const rest = other + rows.slice(keep).reduce((sum, row) => sum + row.count, 0);
  return rest ? [...rows.slice(0, keep), { label: "Lainnya", count: rest }] : rows;
}

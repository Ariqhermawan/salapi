// An organizer's public social links (owner request, 14 Dec 2026): Instagram, TikTok, Facebook and X, set in Account
// details and shown as icons on the organizer page. Only the username is stored (Auth app_metadata `salapi_socials`,
// written by the server alone); every link is built here from a fixed site and a username that passed its pattern, so a
// stored or served value can never point anywhere else.

export const SOCIAL_PLATFORMS = ["instagram", "tiktok", "facebook", "x"] as const;
export type SocialPlatform = typeof SOCIAL_PLATFORMS[number];
export type OrganizerSocials = Partial<Record<SocialPlatform, string>>;

export const SOCIAL_LABELS: Record<SocialPlatform, string> = { instagram: "Instagram", tiktok: "TikTok", facebook: "Facebook", x: "X" };

const RULES: Record<SocialPlatform, { pattern: RegExp; hosts: readonly string[]; reserved: readonly string[] }> = {
  instagram: { pattern: /^[A-Za-z0-9._]{1,30}$/, hosts: ["instagram.com", "instagr.am"], reserved: ["p", "reel", "reels", "explore", "stories", "accounts", "tv"] },
  // A TikTok profile link is tiktok.com/@name; short vm.tiktok.com links name no one and are refused.
  tiktok: { pattern: /^[A-Za-z0-9._]{2,24}$/, hosts: ["tiktok.com"], reserved: [] },
  // A page or profile username, or the number a profile without one has (facebook.com/<number> opens it too).
  facebook: { pattern: /^[A-Za-z0-9.]{1,50}$/, hosts: ["facebook.com", "fb.com"], reserved: ["share", "groups", "people", "pages", "watch", "events", "photo", "story.php", "permalink.php", "login", "home.php"] },
  x: { pattern: /^[A-Za-z0-9_]{1,15}$/, hosts: ["x.com", "twitter.com"], reserved: ["i", "home", "search", "intent", "share", "explore", "settings", "messages", "notifications"] },
};

/** What a person typed or pasted (a username, @username or a profile link) as the username to store: null for an empty
 *  field, undefined when it is not a profile on that site. */
export function socialUsername(platform: SocialPlatform, input: string): string | null | undefined {
  const raw = input.trim();
  if (!raw) return null;
  if (raw.length > 200) return undefined;
  const rule = RULES[platform];
  let name = raw;
  if (raw.includes("/")) {
    let url: URL;
    try { url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { return undefined; }
    const host = url.hostname.toLowerCase().replace(/^(www|m|mobile|web)\./, "");
    if (!rule.hosts.includes(host)) return undefined;
    if (platform === "facebook" && url.pathname === "/profile.php") name = url.searchParams.get("id") ?? "";
    else {
      const first = url.pathname.split("/").filter(Boolean)[0] ?? "";
      if (platform === "tiktok" && !first.startsWith("@")) return undefined;
      name = first;
    }
  }
  name = name.replace(/^@/, "");
  if (!rule.pattern.test(name) || rule.reserved.includes(name.toLowerCase())) return undefined;
  return name;
}

/** The profile link for a username that passed socialUsername. */
export function socialUrl(platform: SocialPlatform, name: string): string {
  if (platform === "instagram") return `https://www.instagram.com/${name}/`;
  if (platform === "tiktok") return `https://www.tiktok.com/@${name}`;
  if (platform === "facebook") return `https://www.facebook.com/${name}`;
  return `https://x.com/${name}`;
}

/** Only well-formed usernames from a stored or served value; anything else is dropped, never shown. */
export function parseOrganizerSocials(value: unknown): OrganizerSocials {
  const socials: OrganizerSocials = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return socials;
  for (const platform of SOCIAL_PLATFORMS) {
    const name = (value as Record<string, unknown>)[platform];
    // A stored value is the bare username itself: "@name", a link or padding all come back different.
    if (typeof name === "string" && socialUsername(platform, name) === name) socials[platform] = name;
  }
  return socials;
}

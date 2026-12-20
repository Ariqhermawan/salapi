/** K7 (Ariq, 20 Dec 2026): a partner NGO the organizer names in Create, shown under the organizer on the cause page
 *  as the organizer's own claim ("Named by the organizer"). Salapi does not check it, and pays it nothing. Empty
 *  strings stand for the parts the organizer left out; the name is the only part a partner needs. */
export type CausePartner = { name: string; line: string; website: string; logo: string };

export const CAUSE_PARTNER_NAME_MAX = 60;
export const CAUSE_PARTNER_LINE_MAX = 120;
export const CAUSE_PARTNER_WEBSITE_MAX = 200;
/** The logo is only ever one Salapi itself re-encoded for this draft (uploadCauseV1PartnerLogo), never a link typed in. */
const LOGO_PATH = /^\/storage\/v1\/object\/public\/cause-campaign-v1-media\/public\/[0-9a-f-]{36}\/partner-[0-9a-f-]{36}\.jpg$/;
const CONTROL = /[\u0000-\u001f\u007f]/;

function https(value: string): URL | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url : null;
  } catch { return null; }
}

export function causePartnerLogoOk(value: string, origin?: string): boolean {
  const url = https(value);
  return !!url && !url.search && !url.hash && LOGO_PATH.test(url.pathname) && (!origin || url.origin === origin);
}

/** The website as people read it: its host, no "www.". */
export function causePartnerHost(website: string): string {
  return https(website)?.hostname.replace(/^www\./, "") ?? "";
}

/** null when no partner is named; undefined when the value is not a valid partner. `logoOrigin` (the server's storage
 *  origin) also pins the logo to Salapi's own bucket; without it the path is still checked. */
export function parseCausePartner(value: unknown, logoOrigin?: string): CausePartner | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const text = (field: unknown, max: number) => {
    if (field === undefined || field === null) return "";
    if (typeof field !== "string" || CONTROL.test(field)) return null;
    const trimmed = field.trim();
    return trimmed.length <= max ? trimmed : null;
  };
  const name = text(raw.name, CAUSE_PARTNER_NAME_MAX), line = text(raw.line, CAUSE_PARTNER_LINE_MAX);
  const website = text(raw.website, CAUSE_PARTNER_WEBSITE_MAX), logo = text(raw.logo, 400);
  if (name === null || line === null || website === null || logo === null) return undefined;
  if (!name) return line || website || logo ? undefined : null;
  if (name.length < 2 || website && !https(website) || logo && !causePartnerLogoOk(logo, logoOrigin)) return undefined;
  return { name, line, website, logo };
}

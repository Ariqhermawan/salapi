import type { Campaign } from "./campaign";
import type { Locale } from "./i18n/config";

export const HOME_CAMPAIGN_LIMIT = 3;
export const HOME_CAMPAIGN_PAGE_SIZE = 10;
export const HOME_CAMPAIGN_MAX_PAGES = 4;

export type HomeCampaignPage = { ok: true; now: string; campaigns: Omit<Campaign, "contribution">[]; circleLinks?: Record<string, string> }
  | { ok: false; error: string };

/** Read enough newest pages to find up to three eligible campaigns without hiding older open campaigns. */
export async function readHomeCampaignPages(readPage: (before: string) => Promise<HomeCampaignPage>) {
  const campaigns = new Map<string, Omit<Campaign, "contribution">>();
  const circleLinks: Record<string, string> = {};
  let now = "0";
  let before = "0";
  for (let pageIndex = 0; pageIndex < HOME_CAMPAIGN_MAX_PAGES; pageIndex++) {
    const page = await readPage(before);
    if (!page.ok) throw new Error(page.error);
    now = page.now;
    for (const campaign of page.campaigns) campaigns.set(campaign.id, campaign);
    Object.assign(circleLinks, page.circleLinks ?? {});
    const all = [...campaigns.values()];
    if (selectHomeCampaigns(all, now).length >= HOME_CAMPAIGN_LIMIT || page.campaigns.length < HOME_CAMPAIGN_PAGE_SIZE) break;
    const next = page.campaigns.at(-1)?.id;
    if (!next || !/^[1-9]\d{0,19}$/.test(next) || (before !== "0" && BigInt(next) >= BigInt(before)))
      throw new Error("Campaign page cursor did not advance");
    before = next;
  }
  return { campaigns: [...campaigns.values()], now, circleLinks };
}

function unsignedInteger(value: unknown): bigint | null {
  if (typeof value !== "string" || !/^(?:0|[1-9]\d{0,38})$/.test(value)) return null;
  try { return BigInt(value); } catch { return null; }
}

/** Latest D4 campaigns that are still open at the contract's ledger time. */
export function selectHomeCampaigns(
  campaigns: readonly Omit<Campaign, "contribution">[],
  ledgerTime: string | null | undefined,
  limit = HOME_CAMPAIGN_LIMIT,
): Omit<Campaign, "contribution">[] {
  const now = unsignedInteger(ledgerTime);
  if (now === null || !Number.isSafeInteger(limit) || limit < 1 || limit > 10) return [];
  return campaigns.filter(campaign => {
    const id = unsignedInteger(campaign.id);
    const total = unsignedInteger(campaign.total);
    const deadline = unsignedInteger(campaign.config?.funding_deadline);
    const escrow = unsignedInteger(campaign.escrow);
    return id !== null && id > 0n && total !== null && deadline !== null && deadline > now
      && escrow !== null && campaign.state === "Funding";
  }).sort((left, right) => {
    const a = BigInt(left.id), b = BigInt(right.id);
    return a === b ? 0 : a > b ? -1 : 1;
  }).slice(0, limit);
}

/** Exact display of Testnet XLM stroops. This is never a fiat estimate. */
export function formatHomeXlm(stroops: string, locale: Locale): string | null {
  const amount = unsignedInteger(stroops);
  if (amount === null) return null;
  const whole = amount / 10_000_000n;
  const fraction = (amount % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  const decimal = new Intl.NumberFormat(locale, { minimumFractionDigits: 1 }).formatToParts(1.1)
    .find(part => part.type === "decimal")?.value ?? ".";
  return `${whole.toLocaleString(locale)}${fraction ? `${decimal}${fraction}` : ""}`;
}

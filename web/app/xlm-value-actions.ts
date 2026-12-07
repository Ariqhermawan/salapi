"use server";

import { MAX_SCREEN_VALUES, xlmValuesAtTime } from "@/lib/server/marketPriceHistory";
import { xlmDisplayFlags } from "@/lib/server/xlmDisplay";

const STROOPS = /^[1-9]\d{0,38}$/;

/**
 * The dollars of earlier XLM movements at their own time, for a screen whose viewer's money is USDC (owner decision,
 * Farrel, 7 Dec 2026): seven-decimal dollar units per movement, or null ("Value unavailable"). Read-only and display
 * only: public hourly prices, never a balance, a receipt or anything that moves money. For a viewer still on XLM nothing
 * is read (every value null), since that screen shows the XLM itself.
 */
export async function readXlmValuesAtTime(items: unknown): Promise<(string | null)[]> {
  if (!Array.isArray(items) || items.length > MAX_SCREEN_VALUES) return [];
  const checked = items.map(item => {
    const record = item && typeof item === "object" ? item as { stroops?: unknown; at?: unknown } : {};
    const stroops = typeof record.stroops === "string" && STROOPS.test(record.stroops) ? record.stroops : null;
    const at = typeof record.at === "string" && record.at.length <= 40 || typeof record.at === "number" && Number.isSafeInteger(record.at)
      ? record.at as string | number : null;
    return stroops !== null && at !== null ? { stroops, at } : null;
  });
  if (!(await xlmDisplayFlags()).viewer) return checked.map(() => null);
  const valid = checked.filter((item): item is { stroops: string; at: string | number } => item !== null);
  const values = await xlmValuesAtTime(valid).catch(() => valid.map(() => null));
  let next = 0;
  return checked.map(item => item === null ? null : values[next++] ?? null);
}

/**
 * K13 (Ariq, 20 Dec 2026): an optional budget the organizer sets in Create step 4 and donors see above the story. Each
 * line is an item, a whole quantity and a unit price in cents, the goal's own unit, never a float. When a budget is set
 * its lines add up exactly to the goal; a cause without one shows nothing.
 */
export type CauseBudgetLine = { item: string; qty: number; unitCents: number };

export const CAUSE_BUDGET_LINES_MAX = 12;
export const CAUSE_BUDGET_ITEM_MAX = 60;
export const CAUSE_BUDGET_QTY_MAX = 10_000;
/** The goal's own ceiling ($100M). 12 lines × 10,000 × this stays far inside Number.MAX_SAFE_INTEGER. */
const UNIT_MAX_CENTS = 100_000_000_00;

const wholeIn = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;

export const causeBudgetLineCents = (line: CauseBudgetLine) => line.qty * line.unitCents;
export const causeBudgetTotal = (lines: readonly CauseBudgetLine[]) => lines.reduce((sum, line) => sum + causeBudgetLineCents(line), 0);

/** A stored budget (draft form or published metadata): its lines, [] when there is none, or null when it is not a budget. */
export function parseCauseBudget(value: unknown): CauseBudgetLine[] | null {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > CAUSE_BUDGET_LINES_MAX) return null;
  const lines: CauseBudgetLine[] = [];
  for (const row of value) {
    if (!row || typeof row !== "object" || Array.isArray(row)) return null;
    const { item, qty, unitCents } = row as Record<string, unknown>;
    const name = typeof item === "string" ? item.trim() : "";
    if (!name || name.length > CAUSE_BUDGET_ITEM_MAX || /[\u0000-\u001f\u007f]/.test(name)) return null;
    if (!wholeIn(qty, 1, CAUSE_BUDGET_QTY_MAX) || !wholeIn(unitCents, 1, UNIT_MAX_CENTS)) return null;
    lines.push({ item: name, qty, unitCents });
  }
  return lines;
}

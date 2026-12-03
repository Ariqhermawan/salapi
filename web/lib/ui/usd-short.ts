/**
 * A typed dollar amount as the v4.2 source's `usdShort` prints it in headings (src/lib/money.ts): "$5" for whole
 * dollars and "$3.30" otherwise, with thousands grouped. The amount is read as text, never through a float.
 */
export function usdShort(amount: string): string {
  const [whole = "", fraction = ""] = amount.trim().split(".");
  const groupedWhole = BigInt(/^\d+$/.test(whole) ? whole : "0").toLocaleString("en-US");
  const cents = /^\d*$/.test(fraction) ? fraction : "";
  return /^0*$/.test(cents) ? `$${groupedWhole}` : `$${groupedWhole}.${cents.padEnd(2, "0")}`;
}

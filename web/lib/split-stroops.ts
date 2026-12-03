/** Split a verified stroop total without floating-point rounding. An odd stroop goes to the second share.
 *  Kept free of the Stellar SDK so display screens (the Disaster Vault) can use it without shipping the SDK. */
export function splitStroopsEqually(total: unknown): [bigint, bigint] | null {
  if (typeof total !== "string" || !/^(?:0|[1-9]\d*)$/.test(total)) return null;
  const amount = BigInt(total);
  const first = amount / 2n;
  return [first, amount - first];
}

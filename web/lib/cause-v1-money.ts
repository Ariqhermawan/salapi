const MAX_DONATION = 9_223_372_036_854_775_807n;

function roundedFee(gross: bigint, basisPoints: number) {
  return (gross * BigInt(basisPoints) + 5_000n) / 10_000n;
}

/** Mirrors the Cause v1 contract's per-donation nearest-stroop fee calculation. */
export function causeV1DonationSplit(gross: bigint, organizerFeeBps: number) {
  if (gross <= 0n || gross > MAX_DONATION || !Number.isInteger(organizerFeeBps)
    || organizerFeeBps < 0 || organizerFeeBps > 500 || organizerFeeBps % 50 !== 0)
    throw new Error("Donation amount or cause fee is outside the supported range.");
  const vault = roundedFee(gross, 100);
  const salapi = roundedFee(gross, 100);
  const organizer = roundedFee(gross, organizerFeeBps);
  const net = gross - vault - salapi - organizer;
  if (net <= 0n) throw new Error("The donation is too small after cause fees.");
  return { gross, vault, salapi, organizer, net };
}

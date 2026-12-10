export const SPRINT2_CAMPAIGN_VERSION = 1;
export const MAX_ORGANIZER_BPS = 1000;
export const MAX_COMBINED_BPS = 1200;

export function validSettlementFees(platformBps: number, capBps: number) {
  return Number.isInteger(platformBps) && Number.isInteger(capBps)
    && platformBps > 0 && platformBps <= capBps && capBps <= MAX_COMBINED_BPS;
}

export function settlementSplit(gross: bigint, organizerBps: number, platformBps: number, capBps: number) {
  if (gross < 0n || !validSettlementFees(platformBps, capBps)
    || !Number.isInteger(organizerBps) || organizerBps < 0 || organizerBps > MAX_ORGANIZER_BPS
    || organizerBps + platformBps > capBps) throw new Error("Invalid settlement amounts or shares.");
  const organizer = gross * BigInt(organizerBps) / 10_000n;
  const platform = gross * BigInt(platformBps) / 10_000n;
  return { organizer, platform, beneficiary: gross - organizer - platform };
}

export function settlementPreviewAllowed(vercelEnv: string | undefined, nodeEnv: string | undefined) {
  return vercelEnv === "preview" || (!vercelEnv && nodeEnv === "development");
}

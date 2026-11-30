export async function selectCauseV2PayoutKycMode<T>(input: {
  waiverOptIn: unknown;
  waiverEnabled: boolean;
  readSumsubPass: () => Promise<T | null>;
  recordSumsubPass: (pass: T) => Promise<void>;
  recordTestnetWaiver: () => Promise<void>;
}): Promise<"sumsub" | "testnet_waiver"> {
  let pass: T | null = null;
  let lookupFailure: unknown;
  let lookupFailed = false;
  try {
    pass = await input.readSumsubPass();
  } catch (error) {
    lookupFailed = true;
    lookupFailure = error;
  }

  if (pass !== null) {
    await input.recordSumsubPass(pass);
    return "sumsub";
  }

  if (input.waiverOptIn !== true) {
    if (lookupFailed) throw lookupFailure instanceof Error ? lookupFailure : new Error("Sumsub approval binding is unavailable.");
    throw new Error("The payout wallet must pass Sumsub Sandbox verification before claiming.");
  }
  if (!input.waiverEnabled) throw new Error("The Testnet-only KYC waiver is disabled.");

  await input.recordTestnetWaiver();
  return "testnet_waiver";
}

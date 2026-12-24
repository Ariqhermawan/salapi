export async function selectCauseV2PayoutKycMode<T>(input: {
  waiverOptIn: unknown;
  waiverEnabled: boolean;
  readPass: () => Promise<T | null>;
  recordPass: (pass: T) => Promise<void>;
}): Promise<"identity" | "testnet_waiver"> {
  if (input.waiverOptIn === true) {
    if (!input.waiverEnabled) throw new Error("The Testnet-only KYC waiver is disabled.");
    return "testnet_waiver";
  }

  let pass: T | null = null;
  let lookupFailure: unknown;
  let lookupFailed = false;
  try {
    pass = await input.readPass();
  } catch (error) {
    lookupFailed = true;
    lookupFailure = error;
  }

  if (pass !== null) {
    await input.recordPass(pass);
    return "identity";
  }

  if (lookupFailed) throw lookupFailure instanceof Error ? lookupFailure : new Error("The identity check approval is unavailable.");
  throw new Error("The payout wallet must pass the identity check before claiming.");
}

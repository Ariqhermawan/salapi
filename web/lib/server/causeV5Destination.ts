import "server-only";

import { createHash } from "node:crypto";
import { MuxedAccount, StrKey } from "@stellar/stellar-sdk";
import { classifyExchangeAddress, parseExchangeMemo } from "@/lib/cause-v5-money";
import type { CauseV5AddressCode, CauseV5Exchange } from "@/lib/cause-v5-view";
import { readTestnetAccount, testnetUsdcBalance } from "@/lib/server/usdcWallet";

/*
 * Whether the exchange address and memo an organizer gave can be paid. Read on Stellar before a withdrawal is reviewed
 * and again before every payment to it: a payment an exchange cannot credit is money nobody gets back.
 */

export type ExchangeDestination = { exchange: CauseV5Exchange; address: string; memo: string };

/** Null when it can be paid. `own`: the organizer's Personal wallet and the cause wallet, which are never an exchange. */
export async function destinationRefusal({ exchange, address, memo }: ExchangeDestination, own: string[]): Promise<CauseV5AddressCode | null> {
  const kind = classifyExchangeAddress(address);
  if (kind !== "stellar" && kind !== "stellar_muxed") return "not_stellar";
  const parsed = parseExchangeMemo(memo);
  if (parsed.type === "invalid") return parsed.reason === "leading_zero" ? "memo_leading_zero" : "memo_invalid";
  const muxed = kind === "stellar_muxed";
  if (muxed && parsed.type !== "none") return "memo_with_muxed";
  const account = muxed ? MuxedAccount.fromAddress(address, "0").baseAccount().accountId() : address;
  if (own.includes(account)) return "own_wallet";
  try {
    const target = await readTestnetAccount(account);
    if (!target) return "no_account";
    const line = testnetUsdcBalance(target);
    if (!line.trustline) return "no_trustline";
    if (!line.authorized) return "unauthorized";
    // SEP-29: the account asks for a memo. Binance gives every customer the same address, so without one it is lost.
    return !muxed && parsed.type === "none" && (target.memoRequired || exchange === "binance") ? "memo_required" : null;
  } catch { return "unavailable"; }
}

/**
 * The Testnet practice exchange: a real Testnet account the owner names (CAUSE_V5_PRACTICE_EXCHANGE), with a memo of
 * nine digits that is always the same for one organizer, as a real exchange gives. Null when none is named.
 */
export function practiceExchange(ownerId: string): { address: string; memo: string } | null {
  const address = process.env.CAUSE_V5_PRACTICE_EXCHANGE?.trim() ?? "";
  if (!StrKey.isValidEd25519PublicKey(address)) return null;
  const seed = createHash("sha256").update(`salapi:practice-exchange:${ownerId}`).digest("hex").slice(0, 12);
  return { address, memo: (100_000_000n + BigInt(`0x${seed}`) % 900_000_000n).toString() };
}

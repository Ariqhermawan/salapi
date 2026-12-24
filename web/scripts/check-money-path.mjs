import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// This is the committed D1 inventory boundary. UI formatting may use numbers,
// but every value entering a contract must pass through this exact module.
// The USDC boundary (dollars to USDC units, the USDC spend rule, the USDC
// amount parser, and USDC Send's tagged amount) is inventoried with it, and so is the 100 USDC grant [C31].
// Later money modules join here too: the historic XLM value (stroops × the price at the transaction time,
// PR-13) is one.
const INVENTORIED_PATHS = ["lib/money.ts", "lib/campaign-money.ts", "lib/server/walletReadiness.ts",
  "lib/circles/donation.ts", "app/circle-donation-actions.ts",
  "lib/usdc-money.ts", "lib/local-amount.ts", "lib/usdc-spend-check.ts", "lib/usdc.ts", "lib/send-asset.ts", "lib/market-price-history.ts",
  "lib/server/usdcGrants.ts", "lib/cause-v5-money.ts", "lib/cause-campaign-v5.ts", "lib/cause-v5-view-model.ts",
  "lib/server/causeCampaignV5.ts", "lib/server/causeForwardPayment.ts", "lib/cause-v5-withdrawal.ts", "app/cause-v5-actions.ts",
  "lib/server/causeV5Withdrawals.ts", "lib/server/causeV5Attestation.ts", "lib/server/causeV5Destination.ts", "lib/server/causeV5Views.ts",
  "lib/server/causeV5Operations.ts", "lib/server/causeV5Proofs.ts", "lib/cause-v5-income.ts", "lib/server/causeV5Income.ts",
  "lib/server/causeV5Gifts.ts", "lib/server/causeV5Request.ts", "app/cause-v5-gift-actions.ts",
  "lib/server/causeV5Refunds.ts", "app/cause-v5-refund-actions.ts", "lib/cause-v5-returns.ts", "lib/server/causeV5Returns.ts",
  "lib/server/causeV5Launch.ts", "lib/server/causeV5Pages.ts", "app/cause-v5-create-actions.ts", "lib/server/causeV5Lists.ts",
  "lib/server/causeWallet.ts",
  "lib/ramp.ts", "lib/server/rampAnchor.ts", "lib/server/rampOrders.ts", "app/ramp-actions.ts"];
const FORBIDDEN = [
  ["Number or Number.*", /\bNumber\s*(?:\.|\()/g],
  ["parseFloat", /\bparseFloat\s*\(/g],
  ["parseInt", /\bparseInt\s*\(/g],
  ["Math rounding", /\bMath\s*\.\s*(?:round|floor|ceil)\s*\(/g],
  ["toFixed", /\.toFixed\s*\(/g],
  ["decimal numeric literal", /\b\d+\.\d+(?:[eE][+-]?\d+)?\b/g],
];

function findViolations(source, label) {
  // Comments can explain forbidden APIs without executing them; scan code
  // tokens only so the guard remains useful as documentation evolves.
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");
  const violations = [];
  for (const [kind, pattern] of FORBIDDEN) {
    pattern.lastIndex = 0;
    if (pattern.test(code)) violations.push(`${label}: ${kind}`);
  }
  return violations;
}

if (process.argv.includes("--seeded-violation")) {
  const seeded = "const tokenUnits = Number(rawAmount);";
  const found = findViolations(seeded, "seeded violation");
  if (found.length === 0) {
    console.error("money-path guard failed: seeded violation was not detected");
    process.exit(1);
  }
  console.log("seeded violation detected (expected failure path)");
}

const violations = [];
for (const relative of INVENTORIED_PATHS) {
  const file = resolve(fileURLToPath(new URL("..", import.meta.url)), relative);
  violations.push(...findViolations(readFileSync(file, "utf8"), relative));
}

if (violations.length > 0) {
  console.error("floating-point construct found in inventoried money path:");
  for (const violation of violations) console.error(`- ${violation}`);
  process.exit(1);
}

console.log(`money-path guard passed (${INVENTORIED_PATHS.join(", ")})`);

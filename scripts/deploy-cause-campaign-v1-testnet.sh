#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TOKEN="CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC"
WASM="${CAUSE_V1_WASM:-$ROOT/target/wasm32v1-none/release/cause_campaign.wasm}"

: "${STELLAR_SOURCE:?Set a funded Testnet CLI identity alias}"
: "${CAUSE_V1_VAULT:?Set the Testnet Disaster Vault contract address}"
: "${CAUSE_V1_SALAPI_FEE_RECEIVER:?Set the Salapi Testnet fee receiver account address}"

cd "$ROOT/web"
export CAUSE_V1_VAULT CAUSE_V1_SALAPI_FEE_RECEIVER
node --input-type=module <<'NODE'
import { StrKey } from "@stellar/stellar-sdk";

if (!StrKey.isValidContract(process.env.CAUSE_V1_VAULT)) {
  throw new Error("CAUSE_V1_VAULT must be a Stellar contract address.");
}
if (!StrKey.isValidEd25519PublicKey(process.env.CAUSE_V1_SALAPI_FEE_RECEIVER)) {
  throw new Error("CAUSE_V1_SALAPI_FEE_RECEIVER must be a Stellar account address.");
}
NODE

if [[ ! -f "$WASM" ]]; then
  cargo build --manifest-path "$ROOT/Cargo.toml" -p cause-campaign --target wasm32v1-none --release --locked
fi

if [[ ! -s "$WASM" ]]; then
  echo "Cause Campaign v1 WASM is missing or empty: $WASM" >&2
  exit 1
fi

stellar contract deploy \
  --wasm "$WASM" \
  --source-account "$STELLAR_SOURCE" \
  --network testnet \
  -- \
  --token "$TOKEN" \
  --vault "$CAUSE_V1_VAULT" \
  --salapi "$CAUSE_V1_SALAPI_FEE_RECEIVER"

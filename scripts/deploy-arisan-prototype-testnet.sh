#!/usr/bin/env bash
# Build and deploy the prototype-compatible full-deposit Arisan contract.
# This creates and initializes one fresh Testnet contract; it never creates a room.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SOURCE="${STELLAR_SOURCE:-salapi-d2-demo}"
TOKEN="${STELLAR_NATIVE_TOKEN:-CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC}"
OUT="${CARGO_TARGET_DIR:-$ROOT/target}/arisan-prototype-deploy"

cd "$ROOT"
mkdir -p "$OUT"
stellar contract build --locked --package arisan-rooms --features production-cadences --out-dir "$OUT"

WASM="$OUT/arisan_rooms.wasm"
if [[ ! -s "$WASM" ]]; then
  printf 'Missing contract WASM: %s\n' "$WASM" >&2
  exit 1
fi

WASM_HASH="$(stellar -q contract upload --wasm "$WASM" --source-account "$SOURCE" --network testnet)"
CONTRACT_ID="$(stellar -q contract deploy --wasm-hash "$WASM_HASH" --source-account "$SOURCE" --network testnet)"
printf 'ARISAN_ROOMS_PROTOTYPE_WASM_HASH=%s\n' "$WASM_HASH"
printf 'ARISAN_ROOMS_PROTOTYPE_CONTRACT=%s\n' "$CONTRACT_ID"

stellar -q contract invoke --id "$CONTRACT_ID" --source-account "$SOURCE" --network testnet -- \
  initialize --token "$TOKEN" >/dev/null

VERSION="$(stellar -q contract invoke --id "$CONTRACT_ID" --source-account "$SOURCE" --network testnet -- prototype_rooms_version)"
INFO="$(stellar -q contract invoke --id "$CONTRACT_ID" --source-account "$SOURCE" --network testnet -- installment_contract_info)"
printf 'PROTOTYPE_ROOMS_VERSION=%s\n' "$VERSION"
printf 'INSTALLMENT_CONTRACT_INFO=%s\n' "$INFO"


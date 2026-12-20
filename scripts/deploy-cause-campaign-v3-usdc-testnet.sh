#!/usr/bin/env bash
# Deploy Cause Campaign v3 · USDC on Stellar Testnet: Cause v2 with the organizer fee claimed apart from the cause money
# (owner decision K14, 20 Dec 2026). App route generation `v4`.
#
# Ariq named the constructor arguments on 20 Dec 2026: the same as the live Cause v2 · USDC (CAJB74…), i.e. the USDC
# Disaster Vault, the Salapi fee wallet and the payout attestor key below (CLAUDE.md §0). The constructor runs at deploy
# and the contract has no admin, setter or upgrade, so a wrong argument is permanent: deploy a fresh instance instead.
#
#   STELLAR_SOURCE                  funded Testnet Stellar CLI identity alias (pays the fees, gets no privilege)
#   USDC_VAULT_ID                   the Disaster Vault · USDC contract (CCYTNWES…)
#   USDC_VAULT_SIGNERS              JSON array of its three guardians; the vault's config().signers must be exactly these
#   USDC_CAUSE_SALAPI_FEE_RECEIVER  the Salapi fee wallet (G… with an authorized USDC trustline)
#   USDC_CAUSE_ATTESTOR_HEX         64 lowercase hex: the payout attestor's ed25519 public key
#   CAUSE_V3_WASM                   optional: a cause_campaign_v3.wasm to upload (CI's contract-wasm artifact). Without
#                                   it the script builds one with cargo.
#
# Dry run by default: read-only Testnet checks (scripts/verify-usdc-deployments.mts --predeploy cause), the WASM hash and
# the exact command. Only `--execute` uploads and deploys, then reads everything back by simulation. It never edits app
# configuration, env files or Vercel: pinning the new id is a separate code change.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TOKEN="CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA" # Circle Testnet USDC SAC
RPC_URL="https://soroban-testnet.stellar.org"
PASSPHRASE="Test SDF Network ; September 2015"

usage() {
  echo "Usage: STELLAR_SOURCE=ALIAS USDC_VAULT_ID=C… USDC_VAULT_SIGNERS='[\"G…\",\"G…\",\"G…\"]' \\"
  echo "       USDC_CAUSE_SALAPI_FEE_RECEIVER=G… USDC_CAUSE_ATTESTOR_HEX=<64 hex> [CAUSE_V3_WASM=path] $0 [--execute]"
  echo "Without --execute nothing is uploaded or deployed."
}

EXECUTE=0
for arg in "$@"; do
  case "$arg" in
    --execute) EXECUTE=1 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown argument: $arg" >&2; usage >&2; exit 2 ;;
  esac
done

: "${STELLAR_SOURCE:?Set STELLAR_SOURCE to a funded Testnet Stellar CLI identity alias}"
: "${USDC_VAULT_ID:?Set USDC_VAULT_ID to the Disaster Vault · USDC contract}"
: "${USDC_VAULT_SIGNERS:?Set USDC_VAULT_SIGNERS to the vault guardians (JSON array)}"
: "${USDC_CAUSE_SALAPI_FEE_RECEIVER:?Set USDC_CAUSE_SALAPI_FEE_RECEIVER to the Salapi fee wallet (G…)}"
: "${USDC_CAUSE_ATTESTOR_HEX:?Set USDC_CAUSE_ATTESTOR_HEX to the attestor ed25519 public key (64 lowercase hex)}"
command -v stellar >/dev/null 2>&1 || { echo "The stellar CLI is not installed." >&2; exit 1; }
# The explicit --rpc-url and --network-passphrase below must not be overridden by the shell.
unset STELLAR_NETWORK STELLAR_RPC_URL STELLAR_NETWORK_PASSPHRASE STELLAR_RPC_HEADERS

cd "$ROOT/web"
# Offline validation (exit 2), then read-only checks (exit 1): the vault's token is USDC and its guardians are the
# confirmed three, the fee receiver holds a USDC trustline, the attestor is funded. Refuses on any FAIL.
node --experimental-strip-types scripts/verify-usdc-deployments.mts --predeploy cause \
  --vault "$USDC_VAULT_ID" --signers "$USDC_VAULT_SIGNERS" \
  --fee-receiver "$USDC_CAUSE_SALAPI_FEE_RECEIVER" --attestor "$USDC_CAUSE_ATTESTOR_HEX"

if [[ -n "${CAUSE_V3_WASM:-}" ]]; then
  WASM="$CAUSE_V3_WASM"
else
  TARGET_DIR="${CARGO_TARGET_DIR:-$ROOT/target}"
  (cd "$ROOT" && cargo build -p cause-campaign-v3 --target wasm32v1-none --release --locked)
  WASM="$TARGET_DIR/wasm32v1-none/release/cause_campaign_v3.wasm"
fi
[[ -f "$WASM" ]] || { echo "No WASM at $WASM." >&2; exit 1; }
WASM_HASH="$(sha256sum "$WASM" | cut -d' ' -f1)"
echo "WASM: $WASM"
echo "SHA-256: $WASM_HASH"

cmd=(stellar contract deploy
  --wasm "$WASM"
  --source-account "$STELLAR_SOURCE"
  --rpc-url "$RPC_URL"
  --network-passphrase "$PASSPHRASE"
  --
  --token "$TOKEN"
  --vault "$USDC_VAULT_ID"
  --salapi "$USDC_CAUSE_SALAPI_FEE_RECEIVER"
  --attestor "$USDC_CAUSE_ATTESTOR_HEX")

echo
echo "Command:"
printf ' %q' "${cmd[@]}"
echo

if [[ "$EXECUTE" != "1" ]]; then
  echo "Dry run: nothing was uploaded or deployed. Re-run with --execute to deploy this exact command."
  exit 0
fi

echo "Deploying Cause Campaign v3 · USDC on Stellar Testnet…"
output="$("${cmd[@]}")"
printf '%s\n' "$output"
cause_id="$(printf '%s\n' "$output" | tail -n 1 | tr -d '[:space:]')"
if [[ ! "$cause_id" =~ ^C[A-Z2-7]{55}$ ]]; then
  echo "Could not read the new contract id from the CLI output above. Do not pin anything." >&2
  exit 1
fi
echo "USDC_CAUSE_V3_ID=$cause_id"

# Read-back (simulation only): the instance runs this WASM, version() == 3, token, attestor key, storage Vault, Salapi,
# Attestor, NextId == 1, the vault pairing and its guardians. The vault's own state is INFO: it is live and in use.
verify=(node --experimental-strip-types scripts/verify-usdc-deployments.mts
  --vault "$USDC_VAULT_ID" --cause "$cause_id" --signers "$USDC_VAULT_SIGNERS"
  --fee-receiver "$USDC_CAUSE_SALAPI_FEE_RECEIVER" --attestor "$USDC_CAUSE_ATTESTOR_HEX"
  --cause-wasm-hash "$WASM_HASH" --vault-state-info)
if ! "${verify[@]}"; then
  echo "Read-back did not pass. If it was a network error, re-run from web/:" >&2
  printf ' %q' "${verify[@]}" >&2
  echo >&2
  echo "If any check FAILed, do not pin $cause_id; deploy a fresh instance with the right arguments." >&2
  exit 1
fi
echo "Next: record the id, WASM hash, deploy transaction, arguments and this read-back in docs/operations/deployments.md."

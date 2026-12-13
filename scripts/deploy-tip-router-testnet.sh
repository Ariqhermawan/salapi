#!/usr/bin/env bash
# Deploy the tip router (contracts/tip-router) on Stellar Testnet: a tip pays 1% to the Disaster Vault, 1% to Salapi
# and the rest to the organizer in one call (owner decision, 13 Dec 2026).
#
# Deploy ONLY with the source identity and the vault and Salapi addresses Ariq named (CLAUDE.md §0). The constructor
# runs at deploy and the contract has no admin, setter or upgrade, so a wrong argument is permanent: deploy a fresh
# instance instead.
#
#   STELLAR_SOURCE    funded Testnet Stellar CLI identity alias (pays the fees, gets no privilege)
#   TIP_VAULT_ID      the Disaster Vault · USDC contract the 1% goes to (C…)
#   TIP_SALAPI        the Salapi fee wallet the other 1% goes to (G… with an authorized USDC trustline)
#
# Dry run by default: builds the WASM, prints its hash and the exact command. Only `--execute` deploys, then reads
# config() back by simulation. It never edits app configuration, env files or Vercel: pinning the id is a code change.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TOKEN="CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA" # Circle Testnet USDC SAC
USDC_ISSUER="GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5" # its issuer
RPC_URL="https://soroban-testnet.stellar.org"
PASSPHRASE="Test SDF Network ; September 2015"
TARGET_DIR="${CARGO_TARGET_DIR:-$ROOT/target}"
WASM="$TARGET_DIR/wasm32v1-none/release/tip_router.wasm"

usage() {
  echo "Usage: STELLAR_SOURCE=ALIAS TIP_VAULT_ID=C… TIP_SALAPI=G… $0 [--execute]"
  echo "Without --execute nothing is deployed: the script builds, validates and prints the command."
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
: "${TIP_VAULT_ID:?Set TIP_VAULT_ID to the Disaster Vault · USDC contract (C…)}"
: "${TIP_SALAPI:?Set TIP_SALAPI to the Salapi fee wallet (G…)}"
[[ "$TIP_VAULT_ID" =~ ^C[A-Z2-7]{55}$ ]] || { echo "TIP_VAULT_ID is not a contract address." >&2; exit 2; }
[[ "$TIP_SALAPI" =~ ^G[A-Z2-7]{55}$ ]] || { echo "TIP_SALAPI is not an account address." >&2; exit 2; }

command -v stellar >/dev/null 2>&1 || { echo "The stellar CLI is not installed." >&2; exit 1; }
# The explicit --rpc-url and --network-passphrase below must not be overridden by the shell.
unset STELLAR_NETWORK STELLAR_RPC_URL STELLAR_NETWORK_PASSPHRASE STELLAR_RPC_HEADERS

# Read-only checks first: the vault must hold this same USDC (a 1% sent to an XLM vault would be stuck there), and the
# Salapi wallet must have a USDC trustline (without it every tip fails).
vault_config="$(stellar contract invoke --id "$TIP_VAULT_ID" --source-account "$STELLAR_SOURCE" --rpc-url "$RPC_URL" \
  --network-passphrase "$PASSPHRASE" --send=no -- config)"
grep -q "$TOKEN" <<<"$vault_config" || { echo "FAIL: the vault's config() does not name the USDC SAC $TOKEN." >&2; exit 1; }
echo "PASS: the vault holds USDC ($TOKEN)"
curl -fsS "https://horizon-testnet.stellar.org/accounts/$TIP_SALAPI" | tr -d ' \n' | grep -q "\"asset_code\":\"USDC\",\"asset_issuer\":\"$USDC_ISSUER\"" \
  || { echo "FAIL: $TIP_SALAPI has no Testnet USDC trustline." >&2; exit 1; }
echo "PASS: the Salapi wallet has a USDC trustline"

cd "$ROOT"
cargo build -p tip-router --target wasm32v1-none --release --locked
echo "WASM: $WASM"
echo "SHA-256: $(sha256sum "$WASM" | cut -d' ' -f1)"

cmd=(stellar contract deploy
  --wasm "$WASM"
  --source-account "$STELLAR_SOURCE"
  --rpc-url "$RPC_URL"
  --network-passphrase "$PASSPHRASE"
  --
  --token "$TOKEN"
  --vault "$TIP_VAULT_ID"
  --salapi "$TIP_SALAPI")

echo
echo "Command:"
printf ' %s' "${cmd[@]}"
echo

if [[ "$EXECUTE" != "1" ]]; then
  echo "Dry run: nothing was deployed. Re-run with --execute to deploy this exact command."
  exit 0
fi

echo "Deploying the tip router on Stellar Testnet…"
output="$("${cmd[@]}")"
printf '%s\n' "$output"
router_id="$(printf '%s\n' "$output" | tail -n 1 | tr -d '[:space:]')"
if [[ ! "$router_id" =~ ^C[A-Z2-7]{55}$ ]]; then
  echo "Could not read the new contract id from the CLI output above. Do not pin anything." >&2
  exit 1
fi
echo "TIP_ROUTER_ID=$router_id"

# Read-back by simulation: config() must be exactly (token, vault, salapi).
config="$(stellar contract invoke --id "$router_id" --source-account "$STELLAR_SOURCE" --rpc-url "$RPC_URL" \
  --network-passphrase "$PASSPHRASE" --send=no -- config | tr -d '[:space:]')"
expected="[\"$TOKEN\",\"$TIP_VAULT_ID\",\"$TIP_SALAPI\"]"
if [[ "$config" != "$expected" ]]; then
  echo "Read-back FAIL: config() = $config, expected $expected. Do not pin $router_id." >&2
  exit 1
fi
echo "Read-back PASS: config() = $config"
echo "Next: record the id, deploy transaction, arguments and this read-back in docs/operations/deployments.md."

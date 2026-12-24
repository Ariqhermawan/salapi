#!/usr/bin/env bash
# Deploy the tip router (contracts/tip-router) on Stellar Testnet: a tip pays Salapi's 2% fee and the rest to the
# organizer in one call. The contract pays 1% to each of two addresses that must differ; since 25 Dec 2026 (Ariq) both
# are Salapi's own fee wallets, so its `vault` argument is the second wallet, not the Vault.
#
# Deploy ONLY with the addresses Ariq named (CLAUDE.md §0). The constructor runs at deploy and the contract has no
# admin, setter or upgrade, so a wrong argument is permanent: deploy a fresh instance instead.
#
#   STELLAR_SOURCE          funded Testnet Stellar CLI identity alias (pays the fees, gets no privilege)
#   TIP_SALAPI              the Salapi fee wallet (the contract's `salapi`)
#   TIP_SALAPI_SECOND       the second Salapi fee wallet (the contract's `vault`)
#
# The WASM is the audited one already on Testnet, fetched by its hash and checked, so no new code is uploaded.
# Dry run by default: checks, simulates the fee and prints the command. `--execute --max-fee-xlm N` deploys, then reads
# config() back by simulation. It never edits app configuration, env files or Vercel: pinning the id is a code change.
set -euo pipefail

TOKEN="CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA" # Circle Testnet USDC SAC
USDC_ISSUER="GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5" # its issuer
SALAPI="GAGOVWZZN24VU4UIGJ5KSKMGYPORXKND7IWVP7L6Y6Z5RFLSNJJXNV3F" # Ariq, 25 Dec 2026: replaces GBNLHGO5…7SAT, a personal wallet
SALAPI_SECOND="GBPAVUXDTD5KM6WI2X4AUQGJA55J5JUPF4UI7LBKVAY4RNNW25LUK5FA"
WASM_HASH="e22f349f8f5da8f81b48400f94668580b489eb58d53ba63a1d8d67d6af3b606b"
RPC_URL="https://soroban-testnet.stellar.org"
PASSPHRASE="Test SDF Network ; September 2015"

usage() {
  echo "Usage: STELLAR_SOURCE=ALIAS TIP_SALAPI=G… TIP_SALAPI_SECOND=G… $0 [--execute --max-fee-xlm N]"
  echo "Without --execute nothing is deployed: the script checks, simulates and prints the command."
}

EXECUTE=0 MAX_FEE_XLM=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --execute) EXECUTE=1 ;;
    --max-fee-xlm) MAX_FEE_XLM="${2:-}"; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done

: "${STELLAR_SOURCE:?Set STELLAR_SOURCE to a funded Testnet Stellar CLI identity alias}"
: "${TIP_SALAPI:?Set TIP_SALAPI to the Salapi fee wallet (G…)}"
: "${TIP_SALAPI_SECOND:?Set TIP_SALAPI_SECOND to the second Salapi fee wallet (G…)}"
refuse() { echo "Refused: $1" >&2; exit 2; }
[[ "$STELLAR_SOURCE" =~ ^[a-z0-9][a-z0-9-]{0,62}$ ]] || refuse "STELLAR_SOURCE must be a Stellar CLI alias, never a key."
[[ "$TIP_SALAPI" == "$SALAPI" ]] || refuse "TIP_SALAPI is not the pinned $SALAPI."
[[ "$TIP_SALAPI_SECOND" == "$SALAPI_SECOND" ]] || refuse "TIP_SALAPI_SECOND is not the pinned $SALAPI_SECOND."
if [[ "$EXECUTE" == "1" ]]; then
  [[ "$MAX_FEE_XLM" =~ ^[0-9]+$ && "$MAX_FEE_XLM" -gt 0 ]] || refuse "--execute needs --max-fee-xlm N (a whole number of XLM)."
fi

command -v stellar >/dev/null 2>&1 || { echo "The stellar CLI is not installed." >&2; exit 1; }
# The explicit --rpc-url and --network-passphrase below must not be overridden by the shell.
unset STELLAR_NETWORK STELLAR_RPC_URL STELLAR_NETWORK_PASSPHRASE STELLAR_RPC_HEADERS
NET=(--rpc-url "$RPC_URL" --network-passphrase "$PASSPHRASE")

# Read-only checks first: both wallets hold an authorized USDC trustline (without one every tip fails), and the deployer
# holds no role.
DEPLOYER="$(stellar keys address "$STELLAR_SOURCE")"
echo "Deployer: $DEPLOYER"
for receiver in "$SALAPI" "$SALAPI_SECOND"; do
  [[ "$DEPLOYER" != "$receiver" ]] || { echo "FAIL  the deployer is a fee wallet; use another alias." >&2; exit 1; }
  curl -fsS "https://horizon-testnet.stellar.org/accounts/$receiver" | tr -d ' \n' | tr '{' '\n' \
    | grep "\"asset_code\":\"USDC\",\"asset_issuer\":\"$USDC_ISSUER\"" | grep -q '"is_authorized":true' \
    || { echo "FAIL  $receiver has no authorized Testnet USDC trustline." >&2; exit 1; }
  echo "PASS  $receiver has an authorized USDC trustline"
done

WASM="$(mktemp -d)/tip_router.wasm"
stellar contract fetch --wasm-hash "$WASM_HASH" --out-file "$WASM" "${NET[@]}"
[[ "$(sha256sum "$WASM" | cut -d' ' -f1)" == "$WASM_HASH" ]] || { echo "The fetched WASM is not $WASM_HASH." >&2; exit 1; }
echo "PASS  WASM on Testnet is $WASM_HASH"

ctor=(-- --token "$TOKEN" --vault "$SALAPI_SECOND" --salapi "$SALAPI")
deploy=(stellar contract deploy --wasm-hash "$WASM_HASH" --source-account "$STELLAR_SOURCE" "${NET[@]}" "${ctor[@]}")
# From the file: CLI 26 refuses --wasm-hash together with --build-only. Signs and sends nothing.
fee="$(stellar contract deploy --wasm "$WASM" --source-account "$STELLAR_SOURCE" "${NET[@]}" --build-only "${ctor[@]}" \
  | stellar tx simulate --source-account "$STELLAR_SOURCE" "${NET[@]}" \
  | stellar tx decode --output json | grep -m 1 -o '"resource_fee":"\?[0-9]*' | grep -o '[0-9]*$')"
[[ "$fee" =~ ^[0-9]+$ ]] || { echo "Could not read the simulated deploy fee. Nothing deployed." >&2; exit 1; }
echo "Deploy fee (simulated): $fee stroops = $(awk -v s="$fee" 'BEGIN { printf "%.7f XLM", s / 10000000 }')"
echo "Command:"; printf ' %q' "${deploy[@]}"; echo

if [[ "$EXECUTE" != "1" ]]; then
  echo "Dry run: nothing was deployed. Re-run with --execute --max-fee-xlm N to deploy this exact command."
  exit 0
fi
if [[ "$fee" -gt $(( MAX_FEE_XLM * 10000000 )) ]]; then
  echo "The deploy fee is above --max-fee-xlm $MAX_FEE_XLM. Nothing deployed." >&2
  exit 1
fi

echo "Deploying the tip router on Stellar Testnet…"
output="$("${deploy[@]}")"
printf '%s\n' "$output"
router_id="$(printf '%s\n' "$output" | tail -n 1 | tr -d '[:space:]')"
if [[ ! "$router_id" =~ ^C[A-Z2-7]{55}$ ]]; then
  echo "Could not read the new contract id from the CLI output above. Do not pin anything." >&2
  exit 1
fi
echo "TIP_ROUTER_ID=$router_id"

# Read-back by simulation: version() is 1 and config() is exactly (token, second Salapi wallet, salapi).
read_only() { stellar contract invoke --id "$router_id" --source-account "$STELLAR_SOURCE" "${NET[@]}" --send=no -- "$1" | tr -d '[:space:]'; }
version="$(read_only version)" config="$(read_only config)"
expected="[\"$TOKEN\",\"$SALAPI_SECOND\",\"$SALAPI\"]"
if [[ "$version" != "1" || "$config" != "$expected" ]]; then
  echo "Read-back FAIL: version() = $version, config() = $config, expected $expected. Do not pin $router_id." >&2
  exit 1
fi
echo "Read-back PASS: version() = 1, config() = $config"
echo "Next: record the id, deploy transaction, arguments and this read-back in docs/operations/deployments.md."

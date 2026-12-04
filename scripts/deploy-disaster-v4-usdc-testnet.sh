#!/usr/bin/env bash
# Deploy Disaster Vault v4 · USDC on Stellar Testnet (USDC migration runbook §3.2).
# Deploy it FIRST: the Cause v2 · USDC constructor takes this vault's address.
#
# Deploy ONLY after Ariq has confirmed the three immutable guardian addresses
# (CLAUDE.md §0, owner Q1). The constructor runs atomically at deploy and the
# contract has no admin, setter or upgrade, so a wrong argument is permanent.
#
#   STELLAR_SOURCE      funded Testnet Stellar CLI identity alias (pays fees, gets no privilege)
#   USDC_VAULT_SIGNERS  JSON array of the three guardian G addresses
#
# Dry run by default: validates the inputs, runs read-only Testnet checks
# (scripts/verify-usdc-deployments.mts --predeploy vault) and prints the exact
# command. Only `--execute` deploys. It reuses the installed, audited Vault v4
# WASM by hash (nothing is built or uploaded) and never edits app configuration,
# env files or Vercel: pinning the new id is a separate code change (PR-06).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WASM_HASH="001feb5e6b07183a08a191eba57797c264f1cedf197ef29183960965cb298f74"
TOKEN="CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA" # Circle Testnet USDC SAC
CAP_BPS="2000"
TIMELOCK_LEDGERS="20"
RPC_URL="https://soroban-testnet.stellar.org"
PASSPHRASE="Test SDF Network ; September 2015"

usage() {
  echo "Usage: STELLAR_SOURCE=ALIAS USDC_VAULT_SIGNERS='[\"G…\",\"G…\",\"G…\"]' $0 [--execute]"
  echo "Without --execute nothing is deployed: the script validates, checks Testnet and prints the command."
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
: "${USDC_VAULT_SIGNERS:?Set USDC_VAULT_SIGNERS to a JSON array of the three confirmed guardian G addresses}"
export STELLAR_SOURCE

# Quote one argument for display so the printed command can be pasted as is.
quote() {
  if [[ "$1" =~ ^[A-Za-z0-9_./:=@%+-]+$ ]]; then printf '%s' "$1"
  else printf "'%s'" "$(printf '%s' "$1" | sed "s/'/'\\\\''/g")"; fi
}

cd "$ROOT/web"
# Offline validation first (exit 2), then read-only Testnet checks (exit 1). Refuses on any FAIL.
node --experimental-strip-types scripts/verify-usdc-deployments.mts --predeploy vault --signers "$USDC_VAULT_SIGNERS"

cmd=(stellar contract deploy
  --wasm-hash "$WASM_HASH"
  --source-account "$STELLAR_SOURCE"
  --rpc-url "$RPC_URL"
  --network-passphrase "$PASSPHRASE"
  --
  --signers "$USDC_VAULT_SIGNERS"
  --token "$TOKEN"
  --cap_bps "$CAP_BPS"
  --timelock_ledgers "$TIMELOCK_LEDGERS")

echo
echo "Command:"
printf '  %s' "$(quote "${cmd[0]}")"
for part in "${cmd[@]:1}"; do printf ' %s' "$(quote "$part")"; done
echo

if [[ "$EXECUTE" != "1" ]]; then
  echo "Dry run: nothing was deployed. Re-run with --execute to deploy this exact command."
  exit 0
fi

command -v stellar >/dev/null 2>&1 || { echo "The stellar CLI is not installed." >&2; exit 1; }
# The explicit --rpc-url and --network-passphrase above must not be overridden by the shell.
unset STELLAR_NETWORK STELLAR_RPC_URL STELLAR_NETWORK_PASSPHRASE STELLAR_RPC_HEADERS
echo "Deploying Disaster Vault v4 · USDC on Stellar Testnet…"
output="$("${cmd[@]}")"
printf '%s\n' "$output"
vault_id="$(printf '%s\n' "$output" | tail -n 1 | tr -d '[:space:]')"
if [[ ! "$vault_id" =~ ^C[A-Z2-7]{55}$ ]]; then
  echo "Could not read the new contract id from the CLI output above. Do not pin anything." >&2
  exit 1
fi
echo "USDC_VAULT_ID=$vault_id"

# Read-back (simulation only). A FAIL means: do not pin this id; deploy a fresh instance.
if ! node --experimental-strip-types scripts/verify-usdc-deployments.mts --vault "$vault_id" --signers "$USDC_VAULT_SIGNERS"; then
  echo "Read-back did not pass. If it was a network error, re-run:" >&2
  echo "  cd web && node --experimental-strip-types scripts/verify-usdc-deployments.mts --vault $vault_id --signers $(quote "$USDC_VAULT_SIGNERS")" >&2
  echo "If any check FAILed, do not pin $vault_id; deploy a fresh instance with the right arguments." >&2
  exit 1
fi
echo "Next: record the id, deploy transaction and read-back in docs/operations/deployments.md, then run"
echo "  USDC_VAULT_ID=$vault_id ./scripts/deploy-cause-campaign-v2-usdc-testnet.sh"
echo "with STELLAR_SOURCE, USDC_VAULT_SIGNERS, USDC_CAUSE_SALAPI_FEE_RECEIVER and USDC_CAUSE_ATTESTOR_HEX exported."
echo "The vault starts paused; two guardians unpause it later (runbook §3.5)."

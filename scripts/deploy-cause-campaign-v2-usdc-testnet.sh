#!/usr/bin/env bash
# Deploy Cause Campaign v2 · USDC on Stellar Testnet (USDC migration runbook §3.3).
# Deploy it SECOND, with vault = the Disaster Vault v4 · USDC deployed first.
#
# Deploy ONLY after Ariq has approved the token, fee receiver and attestor
# (CLAUDE.md §0, owner Q2 and Q3). The constructor runs atomically at deploy and
# the contract has no admin, setter, upgrade or vault()/salapi() getter, so a
# wrong argument is permanent.
#
#   STELLAR_SOURCE                  funded Testnet Stellar CLI identity alias (pays fees, gets no privilege)
#   USDC_VAULT_ID                   the new Disaster Vault v4 · USDC contract (never the XLM vault CB76…)
#   USDC_VAULT_SIGNERS              JSON array of the three confirmed guardian G addresses (owner Q1); the
#                                   vault's config().signers must be exactly these
#   USDC_CAUSE_SALAPI_FEE_RECEIVER  G address with an authorized Circle USDC trustline
#   USDC_CAUSE_ATTESTOR_HEX         64 lowercase hex: the payout attestor's ed25519 public key
#
# Dry run by default: validates the inputs, runs read-only Testnet checks
# (scripts/verify-usdc-deployments.mts --predeploy cause, which simulates the
# vault's config() and refuses unless its token is the USDC SAC and its signers
# are the confirmed guardians) and prints the exact command. Only `--execute`
# deploys. It reuses the installed, audited Cause v2 WASM by hash (nothing is
# built or uploaded) and never edits app configuration, env files or Vercel:
# pinning the new id is a separate code change (PR-06).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WASM_HASH="5ac646be1c1d2b263ca231902948d0332fc7399ceaf32c5f365e4a59abc3d851"
TOKEN="CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA" # Circle Testnet USDC SAC
RPC_URL="https://soroban-testnet.stellar.org"
PASSPHRASE="Test SDF Network ; September 2015"

usage() {
  echo "Usage: STELLAR_SOURCE=ALIAS USDC_VAULT_ID=C… USDC_VAULT_SIGNERS='[\"G…\",\"G…\",\"G…\"]' USDC_CAUSE_SALAPI_FEE_RECEIVER=G… USDC_CAUSE_ATTESTOR_HEX=HEX64 $0 [--execute]"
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
: "${USDC_VAULT_ID:?Set USDC_VAULT_ID to the Disaster Vault v4 · USDC contract deployed first}"
: "${USDC_VAULT_SIGNERS:?Set USDC_VAULT_SIGNERS to the JSON array of the three confirmed guardian G addresses}"
: "${USDC_CAUSE_SALAPI_FEE_RECEIVER:?Set USDC_CAUSE_SALAPI_FEE_RECEIVER to a G address with an authorized USDC trustline}"
: "${USDC_CAUSE_ATTESTOR_HEX:?Set USDC_CAUSE_ATTESTOR_HEX to the attestor ed25519 public key (64 lowercase hex)}"
export STELLAR_SOURCE

# Quote one argument for display so the printed command can be pasted as is.
quote() {
  if [[ "$1" =~ ^[A-Za-z0-9_./:=@%+-]+$ ]]; then printf '%s' "$1"
  else printf "'%s'" "$(printf '%s' "$1" | sed "s/'/'\\\\''/g")"; fi
}

cd "$ROOT/web"
# Offline validation first (exit 2), then read-only Testnet checks (exit 1): vault
# config().token == USDC SAC, config().signers == the confirmed guardians, fee
# receiver trustline, attestor funded. Refuses on any FAIL.
node --experimental-strip-types scripts/verify-usdc-deployments.mts --predeploy cause \
  --vault "$USDC_VAULT_ID" \
  --signers "$USDC_VAULT_SIGNERS" \
  --fee-receiver "$USDC_CAUSE_SALAPI_FEE_RECEIVER" \
  --attestor "$USDC_CAUSE_ATTESTOR_HEX"

cmd=(stellar contract deploy
  --wasm-hash "$WASM_HASH"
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
echo "Deploying Cause Campaign v2 · USDC on Stellar Testnet…"
output="$("${cmd[@]}")"
printf '%s\n' "$output"
cause_id="$(printf '%s\n' "$output" | tail -n 1 | tr -d '[:space:]')"
if [[ ! "$cause_id" =~ ^C[A-Z2-7]{55}$ ]]; then
  echo "Could not read the new contract id from the CLI output above. Do not pin anything." >&2
  exit 1
fi
echo "USDC_CAUSE_ID=$cause_id"

# Read-back (simulation only): instance storage Vault, Salapi, Attestor, NextId == 1, the vault pairing and the
# vault's guardians. The vault's state is INFO here: anyone can contribute to it while it is paused, which says
# nothing about this cause. The cause's NextId == 1 stays strict.
verify=(node --experimental-strip-types scripts/verify-usdc-deployments.mts
  --vault "$USDC_VAULT_ID" --cause "$cause_id" --signers "$USDC_VAULT_SIGNERS"
  --fee-receiver "$USDC_CAUSE_SALAPI_FEE_RECEIVER" --attestor "$USDC_CAUSE_ATTESTOR_HEX" --vault-state-info)
if ! "${verify[@]}"; then
  echo "Read-back did not pass. If it was a network error, re-run:" >&2
  printf '  cd web &&' >&2
  for part in "${verify[@]}"; do printf ' %s' "$(quote "$part")" >&2; done
  echo >&2
  echo "If any check FAILed, do not pin $cause_id; deploy a fresh instance with the right arguments." >&2
  exit 1
fi
echo "Next: record both ids, deploy transactions, arguments and this read-back in docs/operations/deployments.md (PR-06)."

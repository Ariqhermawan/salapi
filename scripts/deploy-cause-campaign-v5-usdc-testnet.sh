#!/usr/bin/env bash
# Deploy Cause Campaign v5 · USDC on Stellar Testnet: withdraw anytime, organizer fees and tips held until a proof, and
# a dedicated admin key that can only freeze a reported cause (PR #624; plan-v42 rows "Pencairan Cause: tarik kapan
# saja" and "Dompet organizer dan tarik ke exchange").
#
# Ariq named the authority on 20 Dec 2026: the token and Salapi receiver of Cause v3 · USDC (K14), plus the admin
# account `salapi-cause-v5-admin-20261220`; on 23 Dec 2026 an attestor key of its own for v5
# (`salapi-cause-v5-attestor-20261222`); and on 24 Dec 2026 a 2% Salapi fee with no Disaster Vault. The contract takes
# 1% for each of two addresses that must differ, so its `vault` argument is a second Salapi wallet
# (`salapi-cause-v5-fee2-20261224`). Everything the contract sends to its "Vault" goes there too: 1% of each take-out,
# tip and refund, and what `sweep` finds unclaimed after the refund year. All are pinned below; the script refuses if the
# environment names anything else. The constructor runs at deploy and the contract has no setter or upgrade, so a wrong
# argument is permanent: deploy a fresh instance instead. The constructor also extends the instance and the code to the network's
# maximum TTL, which the deployer pays once (expect several hundred Testnet XLM); the deploy simulation prints it first.
#
#   STELLAR_SOURCE                  a NEW Friendbot-funded Testnet CLI alias that pays the fees and gets no authority:
#                                   stellar keys generate salapi-cause-v5-deployer-YYYYMMDD --network testnet --fund
#   USDC_CAUSE_SALAPI_FEE_RECEIVER  must be the pinned Salapi fee wallet (GBNLHGO5…)
#   USDC_CAUSE_SECOND_FEE_RECEIVER  must be the pinned second Salapi fee wallet (GBPAVUXD…), the constructor's `vault`
#   USDC_CAUSE_ATTESTOR_HEX         must be the pinned attestor key (e81360ee…, i.e. GDUBGYHO…JLJO)
#   CAUSE_V5_ADMIN_PUBLIC           must be the pinned admin address (GDAFWOMN…). The public key only, never the secret.
#
# Arguments:
#   --wasm PATH          cause_campaign_v5.wasm from CI's contract-wasm artifact. The script never builds one.
#   --wasm-sha256 HEX    the artifact's expected sha256 (64 lowercase hex); the file must match it
#   --execute            upload, simulate the deploy, deploy, read back. Without it nothing is uploaded or deployed.
#   --max-fee-xlm N      required with --execute: refuse to deploy if the simulated deploy fee is above N XLM
#
# Dry run by default: offline checks, read-only Testnet checks, the upload fee by simulation, and the exact commands.
# It never edits app configuration, env files or Vercel: pinning the new id is a separate code change.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TOKEN="CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA" # Circle Testnet USDC SAC
SALAPI="GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT"
SALAPI_SECOND="GBPAVUXDTD5KM6WI2X4AUQGJA55J5JUPF4UI7LBKVAY4RNNW25LUK5FA"
ATTESTOR="e81360eef2839ed8616fa1ede63e9ea81bdabcf5fe19f64b3a1aa5d72f532dc4"
ADMIN="GDAFWOMNJCODYTZAYOPECGV53OZUECOJA2N6FYTNHJRHLWLTKRXWRLCI"
RPC_URL="https://soroban-testnet.stellar.org"
PASSPHRASE="Test SDF Network ; September 2015"
# The constructor extends the instance to max_ttl() = max_entry_ttl - 1 (3,110,399 on Testnet, 21 Dec 2026).
MIN_INSTANCE_TTL=3100000

usage() {
  echo "Usage: STELLAR_SOURCE=ALIAS USDC_CAUSE_SALAPI_FEE_RECEIVER=G… USDC_CAUSE_SECOND_FEE_RECEIVER=G… \\"
  echo "       USDC_CAUSE_ATTESTOR_HEX=HEX64 CAUSE_V5_ADMIN_PUBLIC=G… \\"
  echo "       $0 --wasm PATH --wasm-sha256 HEX [--execute --max-fee-xlm N]"
  echo "Without --execute nothing is uploaded or deployed."
}

EXECUTE=0 WASM="" WASM_SHA256="" MAX_FEE_XLM=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --execute) EXECUTE=1 ;;
    --wasm) WASM="${2:-}"; shift ;;
    --wasm-sha256) WASM_SHA256="${2:-}"; shift ;;
    --max-fee-xlm) MAX_FEE_XLM="${2:-}"; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done

: "${STELLAR_SOURCE:?Set STELLAR_SOURCE to a new funded Testnet Stellar CLI identity alias}"
: "${USDC_CAUSE_SALAPI_FEE_RECEIVER:?Set USDC_CAUSE_SALAPI_FEE_RECEIVER to the Salapi fee wallet (G…)}"
: "${USDC_CAUSE_SECOND_FEE_RECEIVER:?Set USDC_CAUSE_SECOND_FEE_RECEIVER to the second Salapi fee wallet (G…)}"
: "${USDC_CAUSE_ATTESTOR_HEX:?Set USDC_CAUSE_ATTESTOR_HEX to the attestor ed25519 public key (64 lowercase hex)}"
: "${CAUSE_V5_ADMIN_PUBLIC:?Set CAUSE_V5_ADMIN_PUBLIC to the admin public address (G…), never the secret}"

refuse() { echo "Refused: $1" >&2; exit 2; }
# The authority Ariq named, compared before anything else runs.
[[ "$STELLAR_SOURCE" =~ ^[a-z0-9][a-z0-9-]{0,62}$ ]] || refuse "STELLAR_SOURCE must be a Stellar CLI alias, never a key."
[[ "$USDC_CAUSE_SALAPI_FEE_RECEIVER" == "$SALAPI" ]] || refuse "USDC_CAUSE_SALAPI_FEE_RECEIVER is not the pinned $SALAPI."
[[ "$USDC_CAUSE_SECOND_FEE_RECEIVER" == "$SALAPI_SECOND" ]] || refuse "USDC_CAUSE_SECOND_FEE_RECEIVER is not the pinned $SALAPI_SECOND."
[[ "$USDC_CAUSE_ATTESTOR_HEX" == "$ATTESTOR" ]] || refuse "USDC_CAUSE_ATTESTOR_HEX is not the pinned attestor key $ATTESTOR."
[[ "$CAUSE_V5_ADMIN_PUBLIC" == "$ADMIN" ]] || refuse "CAUSE_V5_ADMIN_PUBLIC is not the pinned admin $ADMIN."
[[ -n "$WASM" ]] || refuse "--wasm PATH is required (CI's contract-wasm artifact)."
[[ "$WASM_SHA256" =~ ^[0-9a-f]{64}$ ]] || refuse "--wasm-sha256 must be 64 lowercase hex."
if [[ "$EXECUTE" == "1" ]]; then
  [[ "$MAX_FEE_XLM" =~ ^[0-9]+$ && "$MAX_FEE_XLM" -gt 0 ]] || refuse "--execute needs --max-fee-xlm N (a whole number of XLM)."
fi
[[ -f "$WASM" ]] || { echo "No WASM at $WASM." >&2; exit 1; }
WASM_HASH="$(sha256sum "$WASM" | cut -d' ' -f1)"
[[ "$WASM_HASH" == "$WASM_SHA256" ]] || { echo "WASM sha256 $WASM_HASH is not the expected $WASM_SHA256." >&2; exit 1; }
echo "WASM: $WASM"
echo "SHA-256: $WASM_HASH (matches --wasm-sha256)"

command -v stellar >/dev/null 2>&1 || { echo "The stellar CLI is not installed." >&2; exit 1; }
# The explicit --rpc-url and --network-passphrase below must not be overridden by the shell.
unset STELLAR_NETWORK STELLAR_RPC_URL STELLAR_NETWORK_PASSPHRASE STELLAR_RPC_HEADERS
NET=(--rpc-url "$RPC_URL" --network-passphrase "$PASSPHRASE")

cd "$ROOT/web"
# Offline validation (exit 2), then read-only checks (exit 1), once for each fee wallet: it holds an authorized USDC
# trustline (without one every take-out would fail), the token is Circle's USDC, the attestor is funded.
for receiver in "$SALAPI" "$SALAPI_SECOND"; do
  node --experimental-strip-types scripts/verify-usdc-deployments.mts --preflight \
    --fee-receiver "$receiver" --attestor "$USDC_CAUSE_ATTESTOR_HEX"
done

# v5 checks: the admin is its own key, it exists, and the deployer holds no role.
DEPLOYER="$(stellar keys address "$STELLAR_SOURCE")"
ATTESTOR_G="$(stellar strkey encode "{\"public_key_ed25519\":\"$ATTESTOR\"}")"
echo "Deployer: $DEPLOYER · attestor account: $ATTESTOR_G"
[[ "$ADMIN" != "$ATTESTOR_G" ]] || { echo "FAIL  the admin is the attestor's account." >&2; exit 1; }
for role in "$ADMIN" "$ATTESTOR_G" "$SALAPI" "$SALAPI_SECOND"; do
  [[ "$DEPLOYER" != "$role" ]] || { echo "FAIL  the deployer $DEPLOYER holds a role; use a new alias." >&2; exit 1; }
done
# A read error stops the script (set -e); only an empty answer means the entry does not exist.
admin_entry="$(stellar ledger entry fetch account --account "$ADMIN" "${NET[@]}")"
deployer_entry="$(stellar ledger entry fetch account --account "$DEPLOYER" "${NET[@]}")"
[[ "$admin_entry" != *'"entries":[]'* ]] || { echo "FAIL  the admin $ADMIN does not exist on Testnet." >&2; exit 1; }
[[ "$deployer_entry" != *'"entries":[]'* ]] || { echo "FAIL  the deployer $DEPLOYER is not funded on Testnet." >&2; exit 1; }
echo "PASS  admin is not the attestor, exists on Testnet; the deployer is funded and holds no role"

# Resource fee of a transaction built with --build-only, by simulation. Signs and sends nothing. Not the transaction's
# own "fee": above 429 XLM that field cannot hold it and reads 0 (the CLI then sends the deploy in a fee bump).
simulated_fee() {
  stellar tx simulate --source-account "$STELLAR_SOURCE" "${NET[@]}" \
    | stellar tx decode --output json | grep -m 1 -o '"resource_fee":"\?[0-9]*' | grep -o '[0-9]*$'
}
xlm() { awk -v s="$1" 'BEGIN { printf "%.7f XLM", s / 10000000 }'; }

ctor=(-- --token "$TOKEN" --vault "$SALAPI_SECOND" --salapi "$SALAPI" --attestor "$ATTESTOR" --admin "$ADMIN")
upload=(stellar contract upload --wasm "$WASM" --source-account "$STELLAR_SOURCE" "${NET[@]}")
deploy_base=(stellar contract deploy --wasm-hash "$WASM_HASH" --source-account "$STELLAR_SOURCE" "${NET[@]}")
deploy=("${deploy_base[@]}" "${ctor[@]}")
# From the file: CLI 26 and 27 refuse --wasm-hash together with --build-only. The file's hash is checked above.
deploy_fee() { stellar contract deploy --wasm "$WASM" --source-account "$STELLAR_SOURCE" "${NET[@]}" --build-only "${ctor[@]}" | simulated_fee; }

code_entry="$(stellar ledger entry fetch contract-code --wasm-hash "$WASM_HASH" "${NET[@]}")"
code_on_chain=1
[[ "$code_entry" != *'"entries":[]'* ]] || code_on_chain=0
if [[ "$code_on_chain" == "1" ]]; then
  echo "Upload: this WASM is already on Testnet; the upload is a no-op."
else
  fee="$("${upload[@]}" --build-only | simulated_fee)"
  echo "Upload fee (simulated): $fee stroops = $(xlm "$fee")"
fi

echo
echo "Commands:"
printf ' %q' "${upload[@]}"; echo
printf ' %q' "${deploy[@]}"; echo

if [[ "$EXECUTE" != "1" ]]; then
  if [[ "$code_on_chain" == "1" ]]; then
    fee="$(deploy_fee)"
    echo "Deploy fee (simulated, includes the max_ttl extension): $fee stroops = $(xlm "$fee")"
  else
    echo "Deploy fee: the CLI cannot simulate a constructor deploy before the WASM is on Testnet;"
    echo "--execute uploads it, simulates the deploy, prints the fee and stops if it is above --max-fee-xlm."
  fi
  echo "Dry run: nothing was uploaded or deployed. Re-run with --execute --max-fee-xlm N to deploy these exact commands."
  exit 0
fi

echo "Uploading the WASM…"
uploaded="$("${upload[@]}" | tail -n 1 | tr -d '[:space:]')"
[[ "$uploaded" == "$WASM_HASH" ]] || { echo "The upload returned $uploaded, not $WASM_HASH. Nothing deployed." >&2; exit 1; }
fee="$(deploy_fee)"
echo "Deploy fee (simulated, includes the max_ttl extension): $fee stroops = $(xlm "$fee")"
[[ "$fee" =~ ^[0-9]+$ ]] || { echo "Could not read the simulated deploy fee. Nothing deployed." >&2; exit 1; }
if [[ "$fee" -gt $(( MAX_FEE_XLM * 10000000 )) ]]; then
  echo "The deploy fee is above --max-fee-xlm $MAX_FEE_XLM. Nothing deployed; re-run with a higher cap if it is right." >&2
  exit 1
fi

echo "Deploying Cause Campaign v5 · USDC on Stellar Testnet…"
output="$("${deploy[@]}")"
printf '%s\n' "$output"
cause_id="$(printf '%s\n' "$output" | tail -n 1 | tr -d '[:space:]')"
if [[ ! "$cause_id" =~ ^C[A-Z2-7]{55}$ ]]; then
  echo "Could not read the new contract id from the CLI output above. Do not pin anything." >&2
  exit 1
fi
echo "USDC_CAUSE_V5_ID=$cause_id"

# Read-back by simulation only (--send=no): every check must PASS before the id is pinned.
read_only() { stellar contract invoke --id "$cause_id" --source-account "$STELLAR_SOURCE" "${NET[@]}" --send=no -- "$1" | tr -d '[:space:]'; }
failed=0
check() { if [[ "$2" == "$3" ]]; then echo "PASS  $1"; else echo "FAIL  $1: got $2, expected $3"; failed=1; fi; }
check "version() == 5" "$(read_only version)" "5"
check "config() == (token, second Salapi wallet, salapi, attestor)" "$(read_only config)" "[\"$TOKEN\",\"$SALAPI_SECOND\",\"$SALAPI\",\"$ATTESTOR\"]"
check "admin() == $ADMIN" "$(read_only admin)" "\"$ADMIN\""
instance="$(stellar ledger entry fetch contract-data --contract "$cause_id" --instance "${NET[@]}")"
live_until="$(grep -o '"liveUntilLedgerSeq":[0-9]*' <<<"$instance" | cut -d: -f2)"
latest="$(grep -o '"latestLedger":[0-9]*' <<<"$instance" | cut -d: -f2)"
echo "Instance live_until $live_until at ledger $latest: $((live_until - latest)) ledgers left"
ttl_ok=no; [[ "$(( live_until - latest ))" -ge "$MIN_INSTANCE_TTL" ]] && ttl_ok=yes
check "instance TTL near max_ttl (at least $MIN_INSTANCE_TTL)" "$ttl_ok" "yes"
check "instance runs this WASM" "$(grep -o "$WASM_HASH" <<<"$instance" | head -n 1)" "$WASM_HASH"
if [[ "$failed" != "0" ]]; then
  echo "Read-back did not pass. Do not pin $cause_id; if an argument is wrong, deploy a fresh instance." >&2
  exit 1
fi
echo "Contract id: $cause_id"
echo "Next: record the id, WASM hash, upload and deploy transactions, arguments and this read-back in"
echo "docs/operations/deployments.md, then pin it and add it to the daily TTL keeper (contractTtl.ts) in one PR."

#!/usr/bin/env bash
# Measures instructions and fees on Stellar testnet for submit (1, 6, 24 and 144
# real mainnet headers: 24 cross a retarget, 144 are about one day) and for
# exercise with a real payment. The Bitcoin data is
# contracts/headers/fixtures/mainnet.json, and review/poc/fixtures for the 144.
# Writes deployments/measurements.json. Needs stellar CLI 30, jq, curl, timeout.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="/opt/homebrew/opt/rustup/bin:/opt/homebrew/bin:$PATH"

NET=testnet
HORIZON=https://horizon-testnet.stellar.org
USDC=USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5
FIX=contracts/headers/fixtures/mainnet.json
OUT=deployments/measurements.json
U=10000000

CFG="$PWD/.stellar/measure-$(date +%s)"
mkdir -p "$CFG" deployments
chmod 700 .stellar "$CFG"
printf '[settings]\ndotenv_parent_resolution = false\n' >"$CFG/config.toml"
TMP=$(mktemp -d)
LOG="$TMP/log"
trap 'rm -rf "$TMP"' EXIT

bail() { echo "hardfloor: $*" >&2; [ -s "$LOG" ] && tail -20 "$LOG" >&2; exit 1; }
S() { timeout 120 stellar --config-dir "$CFG" "$@"; }
addr() { S keys address "$1" 2>/dev/null; }
data() { jq -cr "$1" "$FIX"; }
txhash() { grep -oE 'Signing transaction: [0-9a-f]{64}' "$LOG" | tail -1 | awk '{print $NF}'; }
send() { # source, contract, fn args... ; sets RESULT and HASH
  local src=$1 id=$2
  shift 2
  RESULT=$(S contract invoke --id "$id" --source "$src" --network $NET --send=yes -- "$@" 2>"$LOG" | tr -d '"') ||
    bail "invoke $1"
  HASH=$(txhash)
  [ -n "$HASH" ] || bail "no hash for $1"
}
measure() { # name ; records the resources and fee of $HASH
  curl -sf -m 30 --retry 5 --retry-delay 2 -o "$TMP/tx.json" "$HORIZON/transactions/$HASH" || bail "horizon $1"
  jq -r .envelope_xdr "$TMP/tx.json" | S xdr decode --type TransactionEnvelope --input single-base64 >"$TMP/env.json" 2>"$LOG" ||
    bail "decode $1"
  jq --arg n "$1" --arg h "$HASH" --slurpfile e "$TMP/env.json" --slurpfile t "$TMP/tx.json" '
    ($e[0].tx.tx.ext.v1) as $d |
    .[$n] = {hash: $h, successful: $t[0].successful,
      instructions: ($d.resources.instructions | tonumber),
      write_bytes: ($d.resources.write_bytes | tonumber),
      entries_read_only: ($d.resources.footprint.read_only | length),
      entries_read_write: ($d.resources.footprint.read_write | length),
      resource_fee_stroops: ($d.resource_fee | tonumber),
      fee_charged_stroops: ($t[0].fee_charged | tonumber)}' "$OUT" >"$TMP/out" || bail "record $1"
  cp "$TMP/out" "$OUT"
  jq -r --arg n "$1" '.[$n] | "  \($n)  instructions \(.instructions)  fee \(.fee_charged_stroops) stroops  \(.hash)"' --arg n "$1" "$OUT"
}

timeout 900 stellar contract build >"$LOG" 2>&1 || bail "build"
for n in deployer writer holder; do
  S keys generate $n --network $NET --fund >"$LOG" 2>&1 || bail "friendbot $n"
done
CASH=$(S contract id asset --asset "$USDC" --network $NET 2>"$LOG") || bail "asset id"
for n in writer holder; do
  S tx new change-trust --line "$USDC" --source $n --network $NET >"$LOG" 2>&1 || bail "trustline $n"
  S tx new path-payment-strict-receive --source $n --network $NET --send-asset native --send-max $((200 * U)) \
    --destination "$(addr $n)" --dest-asset "$USDC" --dest-amount $((5 * U)) >"$LOG" 2>&1 || bail "buy USDC $n"
done

HEADERS=$(S contract deploy --wasm target/wasm32v1-none/release/headers.wasm --source deployer --network $NET -- \
  --checkpoint "$(data .checkpoint.header)" --height "$(data .checkpoint.height)" \
  --epoch_start "$(data .checkpoint.epochStart)" --prev_times "$(data .checkpoint.prevTimes)" 2>"$LOG") || bail "deploy headers"
# the fixture blocks are old, so this instance accepts an old tip
PUTS=$(S contract deploy --wasm target/wasm32v1-none/release/puts.wasm --source deployer --network $NET -- \
  --cash "$CASH" --headers "$HEADERS" --min_conf 6 --max_tip_age_secs 4000000000 --min_expiry_blocks 1 \
  --max_open_strike $((100 * U)) --challenge_secs 86400 2>"$LOG") || bail "deploy puts"
jq -n --arg h "$HEADERS" --arg p "$PUTS" --arg at "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  '{measured_at: $at, headers: $h, puts: $p}' >"$OUT"

batch() { data ".headers[$1:$2] | join(\"\")"; }
send deployer "$HEADERS" submit --headers "$(batch 0 1)"
measure submit_1
send writer "$PUTS" write --writer "$(addr writer)" --sats "$(data .payment.value)" --strike $((2 * U)) \
  --premium $U --btc_script "$(data .payment.script)" --sell_by $(($(date +%s) + 3600)) \
  --expiry_height $(($(data .payment.height) + 5))
ID=$RESULT
send holder "$PUTS" buy --id "$ID" --holder "$(addr holder)"
send deployer "$HEADERS" submit --headers "$(batch 1 7)"
measure submit_6
send deployer "$HEADERS" submit --headers "$(batch 7 31)"
measure submit_24_across_retarget
send deployer "$PUTS" exercise --id "$ID" --tx "$(data .payment.tx)" --branch "$(data .payment.branch)" \
  --pos "$(data .payment.pos)" --height "$(data .payment.height)" --coinbase "$(data .payment.coinbase)" \
  --coinbase_branch "$(data .payment.coinbaseBranch)"
measure exercise
jq --arg d "$(data '.payment.branch | length')" --arg t "$(data '.payment.tx | length / 2')" \
  --arg c "$(data '.payment.coinbase | length / 2')" \
  '.exercise += {merkle_depth: ($d | tonumber), tx_bytes: ($t | tonumber), coinbase_bytes: ($c | tonumber)}' \
  "$OUT" >"$TMP/out" && cp "$TMP/out" "$OUT"

# one day of headers in one transaction, on a second instance: headers.bin starts
# 10 blocks before the checkpoint used here
BIN=review/poc/fixtures/headers.bin
BASE=$(jq .base review/poc/fixtures/meta.json)
slice() { xxd -p -s $(($1 * 80)) -l $(($2 * 80)) "$BIN" | tr -d '\n'; } # first, count
le32() { local h; h=$(slice "$1" 1); echo $((0x${h:142:2}${h:140:2}${h:138:2}${h:136:2})); }
TIMES=$(for i in 0 1 2 3 4 5 6 7 8 9; do le32 $i; done | jq -sc .)
DAY=$(S contract deploy --wasm target/wasm32v1-none/release/headers.wasm --source deployer --network $NET -- \
  --checkpoint "$(slice 10 1)" --height $((BASE + 10)) --epoch_start "$(jq .epoch_start review/poc/fixtures/meta.json)" \
  --prev_times "$TIMES" 2>"$LOG") || bail "deploy headers for one day"
send deployer "$DAY" submit --headers "$(slice 11 144)"
measure submit_144
echo "done: $OUT"

#!/usr/bin/env bash
# Hardfloor on Stellar testnet, end to end, from fresh friendbot accounts.
#
#   ops/demo.sh            deploy and play; the record goes to .stellar/demo.json
#   ops/demo.sh --record   the same, recorded in deployments/testnet.json
#   ops/demo.sh --replay   play again on the contracts in deployments/testnet.json
#                              without deploying, and record it there. It waits for
#                              7 new mainnet blocks, about 70 minutes.
#
# The Bitcoin payments the puts are settled with are real mainnet transactions
# made by strangers, not by the demo's holder. No BTC is needed to run this.
#
# Needs stellar CLI 30, jq, node 22 and timeout. Keys are written only under
# .stellar/ (gitignored). Testnet only.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="/opt/homebrew/opt/rustup/bin:/opt/homebrew/bin:$PATH"

REPLAY=
case ${1:-} in
  "") FINAL=.stellar/demo.json ;;
  --record) FINAL=deployments/testnet.json ;;
  --replay) FINAL=deployments/testnet.json; REPLAY=1 ;;
  *) echo "usage: $0 [--record|--replay]" >&2; exit 2 ;;
esac
# built up here and moved to $FINAL only after every step has passed
OUT=.stellar/record.partial.json

NET=testnet
USDC=USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5
U=10000000
MIN_CONF=6
MAX_TIP_AGE=14400
MIN_EXPIRY=36
CHALLENGE=86400
# One confirmation step: each 10,000 USDC of sold puts asks 6 more blocks. Forging
# 6 takes at least 4.6875 BTC of mining even across a retarget, more than this at
# any price above 2,134 USD.
CAP=$((10000 * U))

CFG="$PWD/.stellar/demo-$(date +%s)"
mkdir -p "$CFG" deployments
chmod 700 .stellar "$CFG"
# keeps the CLI from reading .env files above the repo, and from warning about it
printf '[settings]\ndotenv_parent_resolution = false\n' >"$CFG/config.toml"
TMP=$(mktemp -d)
LOG="$TMP/log"
DATA="$TMP/data.json"
trap 'rm -rf "$TMP"' EXIT

bail() { echo "hardfloor: $*" >&2; [ -s "$LOG" ] && tail -20 "$LOG" >&2; exit 1; }
S() { timeout 120 stellar --config-dir "$CFG" "$@"; }
addr() { S keys address "$1" 2>/dev/null; }
data() { jq -cr "$1" "$DATA"; }
txhash() { grep -oE 'Signing transaction: [0-9a-f]{64}' "$LOG" | tail -1 | awk '{print $NF}'; }
same() { [ "$1" = "$2" ] || bail "$3: got $1, want $2"; }

record() { # jq filter and its arguments
  jq "$@" "$OUT" >"$TMP/out" && cp "$TMP/out" "$OUT" || bail "record"
}
step() { # label, hash
  [ -n "$2" ] || bail "no transaction hash for: $1"
  record --arg s "$1" --arg h "$2" '.steps += [{step: $s, hash: $h}]'
  printf '  %-52s %s\n' "$1" "$2"
}
send() { # label, source, contract, fn args... ; sets RESULT
  local label=$1 src=$2 id=$3
  shift 3
  RESULT=$(S contract invoke --id "$id" --source "$src" --network $NET --send=yes -- "$@" 2>"$LOG" | tr -d '"') ||
    bail "$label"
  step "$label" "$(txhash)"
}
blocked() { # label, contract error code, source, contract, fn args...
  local label=$1 code=$2 src=$3 id=$4
  shift 4
  if S contract invoke --id "$id" --source "$src" --network $NET -- "$@" >"$LOG" 2>&1; then
    bail "$label: expected a refusal"
  fi
  grep -q "Error(Contract, #$code)" "$LOG" || bail "$label: wrong error"
  record --arg s "$label" --arg e "Error(Contract, #$code)" '.steps += [{step: $s, refused: $e}]'
  printf '  %-52s refused in simulation, Error(Contract, #%s)\n' "$label" "$code"
}
view() { # contract, fn args...
  local id=$1
  shift
  S contract invoke --id "$id" --source deployer --network $NET --send=no -- "$@" 2>"$LOG" || bail "view $*"
}
classic() { # label, source, tx new subcommand and args
  local label=$1 src=$2
  shift 2
  S tx new "$@" --source "$src" --network $NET >"$LOG" 2>&1 || bail "$label"
  step "$label" "$(txhash)"
}
cash_of() { view "$CASH" balance --id "$(addr "$1")" | tr -d '"'; }

echo "== build"
timeout 900 stellar contract build >"$LOG" 2>&1 || bail "build"
HEADERS_WASM=target/wasm32v1-none/release/headers.wasm
PUTS_WASM=target/wasm32v1-none/release/puts.wasm
sum() { shasum -a 256 "$1" | cut -d' ' -f1; }

echo "== fresh friendbot accounts"
for n in deployer writer holder relayer; do
  S keys generate $n --network $NET --fund >"$LOG" 2>&1 || bail "friendbot $n"
done
CASH=$(S contract id asset --asset "$USDC" --network $NET 2>"$LOG") || bail "asset id"

ACCOUNTS=$(jq -n --arg d "$(addr deployer)" --arg w "$(addr writer)" --arg h "$(addr holder)" \
  --arg r "$(addr relayer)" '{deployer: $d, writer: $w, holder: $h, relayer: $r}')
NOW=$(date -u +%Y-%m-%dT%H:%M:%SZ)
if [ -n "$REPLAY" ]; then
  # keeps the contracts and their deploy transactions, drops the earlier play
  jq --arg at "$NOW" --argjson acc "$ACCOUNTS" \
    'del(.demo) | .accounts = $acc | .played_at = $at | .steps |= map(select(.step | startswith("deploy ")))' \
    deployments/testnet.json >"$OUT"
else
  jq -n --arg at "$NOW" --arg sac "$CASH" --arg asset "$USDC" --argjson acc "$ACCOUNTS" \
    '{network: "Test SDF Network ; September 2015", rpc: "https://soroban-testnet.stellar.org", deployed_at: $at,
      cash: {sac: $sac, asset: $asset, decimals: 7}, accounts: $acc, steps: []}' >"$OUT"
fi

for n in writer holder; do
  classic "$n trusts testnet USDC" $n change-trust --line "$USDC"
done
classic "writer buys 100 USDC with XLM on the DEX" writer path-payment-strict-receive \
  --send-asset native --send-max $((3000 * U)) --destination "$(addr writer)" --dest-asset "$USDC" --dest-amount $((100 * U))
classic "holder buys 3 USDC with XLM on the DEX" holder path-payment-strict-receive \
  --send-asset native --send-max $((100 * U)) --destination "$(addr holder)" --dest-asset "$USDC" --dest-amount $((3 * U))

echo "== Bitcoin mainnet data and BTC price, two sources each"
if [ -n "$REPLAY" ]; then
  HEADERS=$(jq -r .headers.id "$OUT")
  PUTS=$(jq -r .puts.id "$OUT")
  DRILL=$(jq -r .drill_puts.id "$OUT")
  # the payment must be mined after the purchase, so wait for blocks the deployed chain lacks
  while :; do
    T=$(view "$HEADERS" tip | jq -r .height)
    rc=0
    timeout 600 node ops/demo-data.mjs "$T" >"$DATA" 2>"$LOG" || rc=$?
    [ $rc -eq 0 ] && break
    [ $rc -eq 3 ] || bail "bitcoin data"
    echo "  $(date -u +%H:%M:%SZ) $(tail -1 "$LOG")"
    sleep 120
  done
else
  timeout 600 node ops/demo-data.mjs >"$DATA" 2>"$LOG" || bail "bitcoin data"
fi
C=$(data .checkpoint.height)
TIP=$(data .tip)
BEFORE_BUY=$(data .relayFirst)
echo "  header chain at $C, tip $TIP, BTC $(data .price.btc_usd) USD, floor $(data .price.floor_usd) USD"
for i in 0 1; do
  echo "  payment $i (a stranger's): $(data ".payments[$i].txid") pays $(data ".payments[$i].value") sats to $(data ".payments[$i].address")"
done

if [ -z "$REPLAY" ]; then
echo "== deploy"
deploy() { # label, wasm, constructor args... ; sets ID
  local label=$1 wasm=$2
  shift 2
  ID=$(S contract deploy --wasm "$wasm" --source deployer --network $NET -- "$@" 2>"$LOG") || bail "$label"
  step "$label" "$(txhash)"
}
deploy "deploy headers, checkpoint at block $C" $HEADERS_WASM \
  --checkpoint "$(data .checkpoint.header)" --height "$C" --epoch_start "$(data .checkpoint.epochStart)" \
  --prev_times "$(data .checkpoint.prevTimes)"
HEADERS=$ID
record --arg id "$ID" --arg hash "$(sum $HEADERS_WASM)" --argjson c "$(data .checkpoint)" \
  '.headers = {id: $id, wasm_hash: $hash, checkpoint: {height: $c.height, hash: $c.hash, header: $c.header}}'
puts_args() { # min expiry blocks, challenge secs
  echo --cash "$CASH" --headers "$HEADERS" --min_conf $MIN_CONF --max_tip_age_secs $MAX_TIP_AGE \
    --min_expiry_blocks "$1" --max_open_strike $CAP --challenge_secs "$2"
}
# shellcheck disable=SC2046
deploy "deploy puts" $PUTS_WASM $(puts_args $MIN_EXPIRY $CHALLENGE)
PUTS=$ID
record --arg id "$ID" --arg hash "$(sum $PUTS_WASM)" --arg cap "$CAP" \
  '.puts = {id: $id, wasm_hash: $hash, min_conf: '$MIN_CONF', max_tip_age_secs: '$MAX_TIP_AGE',
    min_expiry_blocks: '$MIN_EXPIRY', max_open_strike: $cap, challenge_secs: '$CHALLENGE'}'
# A second copy with a one minute challenge, so a whole reclaim fits in this run.
# shellcheck disable=SC2046
deploy "deploy drill puts (1 block expiry, 60 s challenge)" $PUTS_WASM $(puts_args 1 60)
DRILL=$ID
record --arg id "$ID" '.drill_puts = {id: $id, min_expiry_blocks: 1, challenge_secs: 60}'
fi

header() { data ".headers[$1]"; } # 0 is checkpoint + 1
headers_hex() { data ".headers[$1:$2] | join(\"\")"; }
EXPIRY=$((C + BEFORE_BUY + $(data .term)))
SELL_BY=$(($(date +%s) + 3600))
term() { data ".puts.$1.$2"; } # put a, b, drill or sale
write() { # label, contract, script, terms name, expiry, sell by ; sets RESULT
  send "$1" writer "$2" write --writer "$(addr writer)" --sats "$(term "$4" sats)" --strike "$(term "$4" strike)" \
    --premium "$(term "$4" premium)" --btc_script "$3" --sell_by "${6:-$SELL_BY}" --expiry_height "$5"
}
proof() { # payment index ; sets PROOF
  PROOF=(--tx "$(data ".payments[$1].tx")" --branch "$(data ".payments[$1].branch")"
    --pos "$(data ".payments[$1].pos")" --height "$(data ".payments[$1].height")"
    --coinbase "$(data ".payments[$1].coinbase")" --coinbase_branch "$(data ".payments[$1].coinbaseBranch")")
}

echo "== writer locks the strike"
S0=$(data .payments[0].script)
S1=$(data .payments[1].script)
write "writer writes put A: $(term a sats) sats" "$PUTS" "$S0" a $EXPIRY
A=$RESULT
write "writer writes put B: 1 sat more than was paid" "$PUTS" "$S1" b $EXPIRY
B=$RESULT
UNPAID=0014$(openssl rand -hex 20)
write "writer writes a drill put nobody will pay" "$DRILL" "$UNPAID" drill $((C + BEFORE_BUY + 1))
D=$RESULT

echo "== a forged header is refused"
first=$(header 0)
forged=${first:0:152}$(printf '%08x' $((0x${first:152:8} ^ 1)))
blocked "forged header: one nonce bit changed" 5 relayer "$HEADERS" submit --headers "$forged"
if [ "$BEFORE_BUY" -gt 0 ]; then
  send "relay blocks $((C + 1)) to $((C + BEFORE_BUY))" relayer "$HEADERS" submit --headers "$(headers_hex 0 "$BEFORE_BUY")"
fi

echo "== holder buys"
for p in "A $PUTS $A" "B $PUTS $B" "drill $DRILL $D"; do
  read -r name id put <<<"$p"
  send "holder buys put $name" holder "$id" buy --id "$put" --holder "$(addr holder)"
done
# someone else may relay at any time; the payment only counts if its block came after the purchase
[ "$(view "$PUTS" put --id "$A" | jq -r .bought_height)" -lt "$(data .payments[0].height)" ] ||
  bail "the payment block was relayed before the purchase, run again"
blocked "early reclaim: the chain is not past expiry" 117 writer "$PUTS" start_reclaim --id "$A"

echo "== the payments are mined: relay up to the tip and prove"
send "relay blocks $((C + BEFORE_BUY + 1)) to $TIP" relayer "$HEADERS" submit --headers "$(headers_hex "$BEFORE_BUY" $((TIP - C)))"
BEFORE=$(cash_of holder)
proof 1
blocked "wrong amount: put B asks 1 sat more" 115 relayer "$PUTS" exercise --id "$B" "${PROOF[@]}"
blocked "wrong payment: put A given B's transaction" 115 relayer "$PUTS" exercise --id "$A" "${PROOF[@]}"
proof 0
send "a third party proves the payment for put A" relayer "$PUTS" exercise --id "$A" "${PROOF[@]}"
PAYOUT=$(txhash)
same "$(cash_of holder)" $((BEFORE + $(term a strike))) "holder received the strike"
echo "  holder's USDC rose by the strike; the submitter got nothing"
blocked "replay: put A again" 107 relayer "$PUTS" exercise --id "$A" "${PROOF[@]}"
blocked "replay: A's payment used on put B" 115 relayer "$PUTS" exercise --id "$B" "${PROOF[@]}"
blocked "replay: a new put on a used script" 103 writer "$PUTS" write --writer "$(addr writer)" --sats 1000 \
  --strike "$(term a strike)" --premium "$(term a premium)" --btc_script "$S0" --sell_by $SELL_BY --expiry_height $EXPIRY

echo "== drill: expiry passed with no payment"
send "start the reclaim challenge" relayer "$DRILL" start_reclaim --id "$D"
blocked "early reclaim: challenge still open" 120 writer "$DRILL" reclaim --id "$D"
echo "  waiting out the 60 s challenge"
sleep 70
BEFORE=$(cash_of writer)
send "writer reclaims the drill put" relayer "$DRILL" reclaim --id "$D"
same "$(cash_of writer)" $((BEFORE + $(term drill strike))) "writer got the strike back"

echo "== one put stays on sale, for a Bitcoin address whose key we hold"
KEY=$(node ops/btc-address.mjs "$CFG/btc.key" 2>"$LOG") || bail "bitcoin address"
SALE_EXPIRY=$((TIP + $(data .term)))
SALE_SELL_BY=$(($(date +%s) + 5 * 86400))
write "writer offers a put near the market" "$PUTS" "$(jq -r .script <<<"$KEY")" sale $SALE_EXPIRY $SALE_SELL_BY
SALE=$RESULT
same "$(view "$PUTS" put --id "$SALE" | jq -r .status)" 0 "the put is on sale"

record --arg payout "$PAYOUT" --argjson p "$(data '[.payments[] | {txid, height, value, script, address}]')" --argjson a "$A" --argjson b "$B" --argjson d "$D" \
  --argjson price "$(data .price)" --argjson sale "$(jq -c --argjson key "$KEY" --argjson id "$SALE" --argjson e $SALE_EXPIRY \
    --argjson s $SALE_SELL_BY '{id: $id, btc_address: $key.address, btc_script: $key.script} + .puts.sale + {expiry_height: $e, sell_by: $s}' "$DATA")" \
  '.demo = {payments: $p, payments_are: "real mainnet transactions by strangers, not by the demo holder",
    put_exercised: $a, payout_tx: $payout, put_left_sold: $b, drill_put_reclaimed: $d, price: $price, put_on_sale: $sale}'
mv "$OUT" "$FINAL"
# what the pages show before testnet answers
if [ "$FINAL" = deployments/testnet.json ]; then node ops/snapshot.mjs; fi
echo
echo "done. record: $FINAL"
echo "check it: node ops/verify.mjs $FINAL"

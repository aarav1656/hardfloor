#!/usr/bin/env bash
# Breaks one money guard at a time in a scratch copy and expects that contract's
# tests to go red, then runs the untouched copy and expects green. Exit 1 if any
# mutation survives. The output of a run is kept in contracts/MUTATIONS.md.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="/opt/homebrew/opt/rustup/bin:/opt/homebrew/bin:$PATH"
export CARGO_TARGET_DIR="$PWD/target/mutate" PROPTEST_MAX_SHRINK_ITERS=0
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp -R Cargo.toml Cargo.lock rust-toolchain.toml contracts "$work"/
survived=0
n=0

run() { (cd "$work" && cargo test -p "$1" 2>&1); }

mutate() { # crate, name, exact source text, replacement
  local src="$work/contracts/${6:-$1}/src/${5:-lib.rs}" out
  n=$((n + 1))
  cp "$src" "$work/orig"
  FROM="$3" TO="$4" perl -0pi -e 's/\Q$ENV{FROM}\E/$ENV{TO}/' "$src"
  if cmp -s "$src" "$work/orig"; then echo "STALE  $2: source text not found"; exit 1; fi
  if out=$(run "$1"); then
    echo "SURVIVED  M$n $1: $2"
    survived=1
  elif grep -q '^test result: FAILED' <<<"$out"; then
    echo "RED    M$n $1: $2"
    grep -E '^    test::' <<<"$out" | head -4 | sed 's/^ */         /'
    grep -E '^test result' <<<"$out" | head -1 | sed 's/^/         /'
  else
    tail -20 <<<"$out"
    echo "BROKEN BUILD  $2"
    exit 1
  fi
  cp "$work/orig" "$src"
}

# ---- headers: what decides that a payment happened
mutate headers "proof of work" 'if reversed > target {' 'if false {'
mutate headers "nBits follows the retarget rule" 'if expected != Some(bits) {' 'if false {'
mutate headers "each header links to the one before" 'if header[4..36] != parent.hash {' 'if false {'
mutate headers "median time past" 'if time <= median_of_11(times) {' 'if false {'
mutate headers "future time limit" 'if time as u64 > now + MAX_FUTURE_SECS {' 'if false {'
mutate headers "only more work moves the tip" 'if parent.work <= old.work {' 'if parent.work < old.work {'
mutate headers "reorg window" 'let floor = tip.height.saturating_sub(WINDOW).max(checkpoint(env));' 'let floor = checkpoint(env);'
mutate headers "confirmations" 'if confirmations < min_conf {' 'if false {'
mutate headers "proof depth equals the coinbase depth (CVE-2017-12842)" 'depth != coinbase_branch.len() || ' ''
mutate headers "64-byte transactions" 't.len() == 64 || ' ''
mutate headers "coinbase argument is a coinbase" 'is_some_and(|c| c.coinbase)' 'is_some()'
mutate headers "both branches reach the Merkle root" '|| root(txid, &branch, pos) != merkle_root' ''
mutate puts "a large payment transaction is provable" 'const MAX_TX_BYTES: u32 = 120 * 1024;' 'const MAX_TX_BYTES: u32 = 32 * 1024;' lib.rs headers
mutate puts "outputs are returned within the memory limit" 'parsed.outputs.chunks(64)' 'parsed.outputs.chunks(1 << 20)' lib.rs headers
mutate headers "retarget clamp" '.clamp(TARGET_TIMESPAN / 4, TARGET_TIMESPAN * 4)' '.max(1)' btc.rs

# ---- puts: who gets the money and when
mutate puts "one put per script" 'if env.storage().persistent().has(&script_key) {' 'if false {'
mutate puts "stale tip" 'if now.saturating_sub(tip.time as u64) > c.max_tip_age_secs {' 'if false {'
mutate puts "enough blocks left at purchase" 'if put.expiry_height < tip.height.saturating_add(c.min_expiry_blocks) {' 'if false {'
mutate puts "tenor inside header retention" 'if put.expiry_height > tip.height.saturating_add(MAX_TENOR) {' 'if false {'
mutate puts "open strikes past the cap need more confirmations" 'put.conf = c.min_conf.saturating_mul(steps);' 'put.conf = c.min_conf;'
mutate puts "confirmation ceiling" 'if put.conf > MAX_TENOR / 2 {' 'if false {'
mutate puts "exercise needs the confirmations of the put" '&put.conf,' '&config(&env).min_conf,'
mutate puts "script keyed by writer" 'Key::Script(writer.clone(), btc_script.clone())' 'Key::Script(env.current_contract_address(), btc_script.clone())'
mutate puts "outpoint keyed by writer" 'Key::Outpoint(put.writer.clone(),' 'Key::Outpoint(env.current_contract_address(),'
mutate puts "a block that joined the chain after the purchase counts" ' && headers.header(&height).first_seen <= put.bought_at' ''
mutate puts "payment after purchase" 'if height <= put.bought_height && headers.header(&height).first_seen <= put.bought_at {' 'if false {'
mutate puts "payment by expiry" 'if height > put.expiry_height {' 'if false {'
mutate puts "payment covers the sats" 'out.value < put.sats || ' ''
mutate puts "payment goes to the put script" ' || out.script != put.btc_script' ''
mutate puts "outpoint counts once" 'if env.storage().persistent().has(&key) {
                spent = true;' 'if false {
                spent = true;'
mutate puts "a put pays once" 'put.status = Status::Exercised;' ''
mutate puts "strike goes to the holder" 'pay(&env, &holder, put.strike);' 'pay(&env, &put.writer, put.strike);'
mutate puts "no reclaim before expiry" 'if tip.height < put.expiry_height.saturating_add(put.conf) {' 'if false {'
mutate puts "reclaim waits for the confirmations of the put" 'put.expiry_height.saturating_add(put.conf)' 'put.expiry_height.saturating_add(c.min_conf)'
mutate puts "reclaim waits out the challenge" 'if env.ledger().timestamp() < put.reclaim_at {' 'if false {'
mutate puts "reclaim needs a started challenge" 'if put.reclaim_at == 0 {
            panic_with_error!(&env, Error::ReclaimNotStarted);' 'if false {
            panic_with_error!(&env, Error::ReclaimNotStarted);'
mutate puts "writer signs write" 'writer.require_auth();
        if sats == 0' 'if sats == 0'
mutate puts "writer signs cancel" 'put.writer.require_auth();' ''
mutate puts "holder signs buy" 'holder.require_auth();' ''
mutate puts "cancel only while unsold" 'if put.status != Status::Open {
            panic_with_error!(&env, Error::NotOpen);
        }
        live(&env);
        put.status = Status::Cancelled;' 'live(&env);
        put.status = Status::Cancelled;'
mutate puts "failed payout becomes a credit" 'save(env, &Key::Credit(to.clone()), &(credit_of(env, to) + amount));' ''
mutate puts "a credit is paid once" 'env.storage().persistent().remove(&Key::Credit(who.clone()));' ''

if out=$(run headers) && out2=$(run puts); then
  echo "GREEN  all guards restored"
  { grep -E '^test result' <<<"$out" | head -1; grep -E '^test result' <<<"$out2" | head -1; } | sed 's/^/         /'
else
  tail -30 <<<"$out${out2:-}"
  exit 1
fi
exit $survived

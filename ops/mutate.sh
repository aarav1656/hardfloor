#!/usr/bin/env bash
# Breaks one money guard at a time in a scratch copy and expects that contract's
# tests to go red, then runs the untouched copy and expects green. Exit 1 if any
# mutation survives. The output of a run is kept in contracts/MUTATIONS.md.
#   ops/mutate.sh [crate | Mnn]   one contract or one mutation, for example: ops/mutate.sh writer
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="/opt/homebrew/opt/rustup/bin:/opt/homebrew/bin:$PATH"
export CARGO_TARGET_DIR="$PWD/target/floor-scratch" PROPTEST_MAX_SHRINK_ITERS=0
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp -R Cargo.toml Cargo.lock rust-toolchain.toml contracts "$work"/
survived=0
n=0
only=${1:-}

probe() { (cd "$work" && cargo test -p "$1" 2>&1); }

flip() { # crate, name, exact source text, replacement
  local src="$work/contracts/${6:-$1}/src/${5:-lib.rs}" out
  n=$((n + 1))
  [ -z "$only" ] || [ "$1" = "$only" ] || [ "M$n" = "$only" ] || return 0
  cp "$src" "$work/orig"
  FROM="$3" TO="$4" perl -0pi -e 's/\Q$ENV{FROM}\E/$ENV{TO}/' "$src"
  if cmp -s "$src" "$work/orig"; then echo "STALE  $2: source text not found"; exit 1; fi
  if out=$(probe "$1"); then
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
flip headers "proof of work" 'if reversed > target {' 'if false {'
flip headers "nBits follows the retarget rule" 'if expected != Some(bits) {' 'if false {'
flip headers "each header links to the one before" 'if header[4..36] != parent.hash {' 'if false {'
flip headers "median time past" 'if time <= median_of_11(times) {' 'if false {'
flip headers "future time limit" 'if time as u64 > now + MAX_FUTURE_SECS {' 'if false {'
flip headers "only more work moves the tip" 'if parent.work <= old.work {' 'if parent.work < old.work {'
flip headers "reorg window" 'let floor = tip.height.saturating_sub(WINDOW).max(checkpoint(env));' 'let floor = checkpoint(env);'
flip headers "confirmations" 'if confirmations < min_conf {' 'if false {'
flip headers "proof depth equals the coinbase depth (CVE-2017-12842)" 'depth != coinbase_branch.len() || ' ''
flip headers "64-byte transactions" 't.len() == 64 || ' ''
flip headers "coinbase argument is a coinbase" 'is_some_and(|c| c.coinbase)' 'is_some()'
flip headers "both branches reach the Merkle root" '|| root(txid, &branch, pos) != merkle_root' ''
flip puts "a large payment transaction is provable" 'const MAX_TX_BYTES: u32 = 120 * 1024;' 'const MAX_TX_BYTES: u32 = 32 * 1024;' lib.rs headers
flip puts "outputs are returned within the memory limit" 'parsed.outputs.chunks(64)' 'parsed.outputs.chunks(1 << 20)' lib.rs headers
flip headers "retarget clamp" '.clamp(TARGET_TIMESPAN / 4, TARGET_TIMESPAN * 4)' '.max(1)' btc.rs

# ---- puts: who gets the money and when
flip puts "one put per script" 'if env.storage().persistent().has(&script_key) {' 'if false {'
flip puts "stale tip" 'if now.saturating_sub(tip.time as u64) > c.max_tip_age_secs {' 'if false {'
flip puts "enough blocks left at purchase" 'if put.expiry_height < tip.height.saturating_add(c.min_expiry_blocks) {' 'if false {'
flip puts "tenor inside header retention" 'if put.expiry_height > tip.height.saturating_add(MAX_TENOR) {' 'if false {'
flip puts "open strikes past the cap need more confirmations" 'put.conf = c.min_conf.saturating_mul(steps);' 'put.conf = c.min_conf;'
flip puts "confirmation ceiling" 'if put.conf > MAX_TENOR / 2 {' 'if false {'
flip puts "exercise needs the confirmations of the put" '&put.conf,' '&config(&env).min_conf,'
flip puts "script keyed by writer" 'Key::Script(writer.clone(), btc_script.clone())' 'Key::Script(env.current_contract_address(), btc_script.clone())'
flip puts "outpoint keyed by writer" 'Key::Outpoint(put.writer.clone(),' 'Key::Outpoint(env.current_contract_address(),'
flip puts "a block that joined the chain after the purchase counts" ' && headers.header(&height).first_seen <= put.bought_at' ''
flip puts "payment after purchase" 'if height <= put.bought_height && headers.header(&height).first_seen <= put.bought_at {' 'if false {'
flip puts "payment by expiry" 'if height > put.expiry_height {' 'if false {'
flip puts "payment covers the sats" 'out.value < put.sats || ' ''
flip puts "payment goes to the put script" ' || out.script != put.btc_script' ''
flip puts "outpoint counts once" 'if env.storage().persistent().has(&key) {
                spent = true;' 'if false {
                spent = true;'
flip puts "a put pays once" 'put.status = Status::Exercised;' ''
flip puts "strike goes to the holder" 'pay(&env, &holder, put.strike);' 'pay(&env, &put.writer, put.strike);'
flip puts "no reclaim before expiry" 'if tip.height < put.expiry_height.saturating_add(put.conf) {' 'if false {'
flip puts "reclaim waits for the confirmations of the put" 'put.expiry_height.saturating_add(put.conf)' 'put.expiry_height.saturating_add(c.min_conf)'
flip puts "reclaim waits out the challenge" 'if env.ledger().timestamp() < put.reclaim_at {' 'if false {'
flip puts "reclaim needs a started challenge" 'if put.reclaim_at == 0 {
            panic_with_error!(&env, Error::ReclaimNotStarted);' 'if false {
            panic_with_error!(&env, Error::ReclaimNotStarted);'
flip puts "writer signs write" 'writer.require_auth();
        if sats == 0' 'if sats == 0'
flip puts "writer signs cancel" 'put.writer.require_auth();' ''
flip puts "holder signs buy" 'holder.require_auth();' ''
flip puts "cancel only while unsold" 'if put.status != Status::Open {
            panic_with_error!(&env, Error::NotOpen);
        }
        live(&env);
        put.status = Status::Cancelled;' 'live(&env);
        put.status = Status::Cancelled;'
flip puts "failed payout becomes a credit" 'save(env, &Key::Credit(to.clone()), &(credit_of(env, to) + amount));' ''
flip puts "no question to any other contract function" 'put.status = Status::Exercised;' 'put.status = Status::Exercised;
        let _ = TokenClient::new(&env, &config(&env).cash).decimals();'
flip puts "a credit is paid once" 'env.storage().persistent().remove(&Key::Credit(who.clone()));' ''

# ---- writer: what a delegate key can and cannot do
flip writer "the owner's signature is checked" 'verify(&env, &Self::owner(env.clone()), &signature_payload.into(), &sig, AUTH);' ''
flip writer "one purpose per signature" 'const KEY: &[u8] = b"hardfloor writer key v1";' 'const KEY: &[u8] = AUTH;'
flip writer "a new owner key is proved" 'verify(env, owner, &message, proof, KEY);' ''
flip writer "the owner key proof covers the puts contract" 'message.append(&puts.clone().to_xdr(env));' ''
flip writer "exactly the named delegate" 'if env.custom_account().get_delegated_signers() != Vec::from_array(&env, [m.delegate.clone()]) {' 'if false {'
flip writer "the delegate signs" 'env.custom_account().delegate_auth(&m.delegate);' ''
flip writer "a cancel only on the account's puts contract" 'if call.contract == Self::puts(env.clone()) && home {' 'if home {'
flip writer "nothing but offer, cancel and withdraw" '        Err(Error::NotAllowed)
    }
}' '        Ok(())
    }
}'
flip writer "one call and nothing under it" '(1, Some(Context::Contract(c))) => c,' '(_, Some(Context::Contract(c))) => c,'
flip writer "an offer of this account" 'if call.contract == me && call.fn_name == symbol_short!("offer") {' 'if call.fn_name == symbol_short!("offer") {'
flip writer "a ladder is not empty" 'if offers.is_empty() {' 'if false {'
flip writer "every put of a ladder is checked" 'for o in offers.iter() {
                spend(' 'for o in offers.iter().take(1) {
                spend('
flip writer "somebody signs an offer" 'me.require_auth();
        let (puts, cash)' 'let (puts, cash)'
flip writer "a withdrawal is for this account" ' && arg::<Address>(&env, &call, 0)? == me' ''
flip writer "no offer after the mandate" 'if env.ledger().timestamp() > m.valid_until || o.sell_by > m.valid_until {' 'if o.sell_by > m.valid_until {'
flip writer "no sale after the mandate" 'env.ledger().timestamp() > m.valid_until || o.sell_by > m.valid_until' 'env.ledger().timestamp() > m.valid_until'
flip writer "last expiry block" 'if o.expiry_height > m.last_expiry_height {' 'if false {'
flip writer "budget" 'o.strike > m.budget' 'false'
flip writer "budget is used up" 'm.budget -= o.strike;' ''
flip writer "price ceiling" 'if o.strike * SATS_PER_BTC > m.max_price.saturating_mul(o.sats as i128) {' 'if false {'
flip writer "premium floor" 'if o.premium.saturating_mul(10_000) < o.strike * m.min_premium_bps as i128 {' 'if false {'
flip writer "the owner's Bitcoin addresses only" 'let at = m.scripts.first_index_of(&o.btc_script).ok_or(Error::ScriptNotListed)?;
    m.scripts.remove(at);' ''
flip writer "an address is used once" 'm.scripts.remove(at);' 'let _ = at;'
flip writer "the owner signs a mandate" 'me.require_auth();
        if mandate.seq' 'if mandate.seq'
flip writer "the owner signs a revoke" 'env.current_contract_address().require_auth();
        drop_mandate' 'drop_mandate'
flip writer "the owner signs a new owner" 'env.current_contract_address().require_auth();
        install' 'install'
flip writer "a new owner ends the mandate" 'install(&env, &owner, &proof, &Self::puts(env.clone()));
        drop_mandate(&env);' 'install(&env, &owner, &proof, &Self::puts(env.clone()));'
flip writer "a delegate is not the account, puts or cash" '[me, Self::puts(env.clone()), cash(&env)].contains(&mandate.delegate)
            || ' ''
flip writer "budget bound" '|| mandate.budget > i128::MAX / SATS_PER_BTC' ''
flip writer "an offer voids a mandate signed before it" 'move_on(&env);
            env.storage()' 'env.storage()'
flip writer "a revoke voids a mandate signed before it" 'env.storage().instance().remove(&Key::Mandate);
    move_on(env);' 'env.storage().instance().remove(&Key::Mandate);'
flip writer "a mandate voids another signed beside it" 'move_on(&env);
        env.storage()' 'env.storage()'

case $only in M*) exit $survived ;; esac
for crate in ${only:-headers puts writer}; do
  out=$(probe "$crate") || { tail -30 <<<"$out"; exit 1; }
  echo "GREEN  $crate: all guards restored"
  grep -E '^test result' <<<"$out" | head -1 | sed 's/^/         /'
done
exit $survived

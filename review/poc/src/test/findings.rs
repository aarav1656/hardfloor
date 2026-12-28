//! Each test states a property that should hold. Red means the finding is open.

use super::std::{vec, vec::Vec as List};
use super::world::*;
use headers::sim;

/// F-01. Mallory sends no bitcoin. A stranger's payment to the writer's address
/// is already mined when Mallory buys, the contract just has not seen it yet.
#[test]
fn f01_a_buyer_who_sends_no_bitcoin_must_not_get_the_strike() {
    let mut w = World::new();
    let id = w.write(&w.writer, &script(1), STRIKE, 100);
    w.mine(&[sim::tx(false, 1, &[(SATS + 23_456, &script(1))])], MIN_CONF);
    // everything below fits in one ledger, with the outcome known beforehand
    w.c().buy(&id, &w.mallory);
    w.relay_all();
    let _ = w.exercise(id, &w.proof(&w.chain[1], 1));
    let gain = w.balance(&w.mallory) - FUNDS;
    assert!(gain <= 0, "Mallory gained {gain} without sending bitcoin");
}

fn pays_through(tx: List<u8>) -> Result<(), u32> {
    let mut w = World::new();
    let id = w.write(&w.writer, &script(1), STRIKE, 100);
    w.c().buy(&id, &w.holder);
    w.mine(&[tx], MIN_CONF);
    w.relay_all();
    w.exercise(id, &w.proof(&w.chain[1], 1))
}

/// F-02. The holder withdraws from an exchange that pays 1,100 people at once.
#[test]
fn f02_a_payment_inside_a_large_batch_must_count() {
    let other = script(9);
    let mut outs: List<(u64, &[u8])> = vec![(5_000, &other[..]); 1_100];
    let mine = script(1);
    outs[700] = (SATS, &mine);
    assert_eq!(pays_through(big_tx(1, 0, &outs)), Ok(()));
}

/// F-02. A miner pays from 230 small P2PKH payouts.
#[test]
fn f02_a_payment_from_many_small_coins_must_count() {
    assert_eq!(pays_through(big_tx(230, 107, &[(SATS, &script(1))])), Ok(()));
}

/// F-03. The holder buys and pays at once. The newest block is then replaced and
/// the payment is mined in the replacement, at the height of the purchase.
#[test]
fn f03_a_payment_after_purchase_must_survive_a_one_block_reorg() {
    let mut w = World::new();
    w.mine(&[], 1);
    w.relay_all();
    let id = w.write(&w.writer, &script(1), STRIKE, 100);
    w.c().buy(&id, &w.holder);
    let paid = sim::mine(&w.chain[0], 2, &[sim::tx(false, 1, &[(SATS, &script(1))])]);
    let mut fork = vec![paid.clone()];
    fork.extend(sim::extend(&paid, 2, MIN_CONF));
    w.wait(600);
    w.relay(&fork);
    assert_eq!(w.h().header(&paid.height).hash.to_array(), paid.hash);
    assert_eq!(w.exercise(id, &w.proof(&paid, 1)), Ok(()));
}

/// F-04. Mallory sees the writer's transaction and puts the same script in first.
#[test]
fn f04_a_stranger_must_not_block_a_writers_address() {
    let w = World::new();
    let squat = w.write(&w.mallory, &script(1), 1, 100);
    w.c().cancel(&squat);
    assert_eq!(w.balance(&w.mallory), FUNDS, "the attack is free");
    let got = w.c().try_write(
        &w.writer,
        &SATS,
        &STRIKE,
        &PREMIUM,
        &w.bytes(&script(1)),
        &(w.now() + 1000),
        &(w.h().tip().height + 100),
    );
    assert!(got.is_ok(), "the writer's address is burned for good");
}

/// F-05. Mallory writes a put as large as the cap and buys it from herself.
#[test]
fn f05_one_account_must_not_close_the_market_for_free() {
    let w = World::new();
    let honest = w.write(&w.writer, &script(1), STRIKE, 100);
    let own = w.write(&w.mallory, &script(2), CAP, 4320);
    w.c().buy(&own, &w.mallory);
    assert_eq!(w.balance(&w.mallory), FUNDS - CAP, "the premium went back to Mallory");
    assert!(w.c().try_buy(&honest, &w.holder).is_ok(), "nobody else can buy");
}

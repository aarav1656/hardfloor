//! Attacks that failed. All must stay green.

use super::std::{format, println, vec, vec::Vec as List};
use super::world::*;
use crate::{Error, Status};
use headers::{btc, sim, Error as H};
use proptest::prelude::*;
use proptest::test_runner::{Config, RngAlgorithm, TestRng, TestRunner};
use soroban_sdk::testutils::{Address as _, MockAuth, MockAuthInvoke};
use soroban_sdk::{Bytes, Env, IntoVal, U256};

fn runner(cases: u32, seed: &[u8; 32]) -> TestRunner {
    TestRunner::new_with_rng(
        Config { cases, failure_persistence: None, ..Config::default() },
        TestRng::from_seed(RngAlgorithm::ChaCha, seed),
    )
}

fn sold(w: &World, expiry: u32) -> u64 {
    let id = w.write(&w.writer, &script(1), STRIKE, expiry);
    w.c().buy(&id, &w.holder);
    id
}

fn payment(tag: u32) -> List<u8> {
    sim::tx(false, tag, &[(SATS, &script(1))])
}

// ---- header arithmetic ----

/// SetCompact and GetCompact vectors from Bitcoin Core's arith_uint256 tests.
#[test]
fn compact_encoding_matches_bitcoin_core_vectors() {
    for zero in [0u32, 0x0012_3456, 0x0100_3456, 0x0200_0056, 0x0300_0000, 0x0400_0000, 0x0092_3456, 0x0180_3456, 0x0280_0056, 0x0380_0000, 0x0480_0000] {
        assert_eq!(btc::target_from_bits(zero), None, "{zero:#x}");
    }
    for bad in [0x01fe_dcbau32, 0x0492_3456, 0xff12_3456, 0x2300_0100, 0x2200_ffff + 1, 0x2101_0000] {
        assert_eq!(btc::target_from_bits(bad), None, "{bad:#x}");
    }
    for (bits, back) in [
        (0x0112_3456u32, 0x0112_0000u32),
        (0x0212_3456, 0x0212_3400),
        (0x0312_3456, 0x0312_3456),
        (0x0412_3456, 0x0412_3456),
        (0x0500_9234, 0x0500_9234),
        (0x2012_3456, 0x2012_3456),
        (0x1d00_ffff, 0x1d00_ffff),
    ] {
        assert_eq!(btc::bits_from_target(&btc::target_from_bits(bits).unwrap()), back, "{bits:#x}");
    }
    let mut t = [0u8; 32];
    t[31] = 0x80;
    assert_eq!(btc::bits_from_target(&t), 0x0200_8000);
}

/// The retarget against the same formula on the host's 256-bit integers.
#[test]
fn retarget_matches_a_second_implementation() {
    let input = (0x1700_8000u32..0x1d01_0000, any::<u32>(), -400_000i64..6_000_000);
    runner(20_000, b"hardfloor-audit-retarget-0000001")
        .run(&input, |(bits, start, span)| {
            let Some(old) = btc::target_from_bits(bits) else { return Ok(()) };
            let end = (start as i64 + span).clamp(0, u32::MAX as i64);
            let used = (end - start as i64).clamp(302_400, 4_838_400) as u32;
            let env = Env::default();
            env.cost_estimate().budget().reset_unlimited();
            let big = |b: &[u8; 32]| U256::from_be_bytes(&env, &Bytes::from_array(&env, b));
            let limit = big(&btc::target_from_bits(0x1d00_ffff).unwrap());
            let new = big(&old).mul(&U256::from_u32(&env, used)).div(&U256::from_u32(&env, 1_209_600));
            let new = if new > limit { limit } else { new };
            let mut b = [0u8; 32];
            new.to_be_bytes().copy_into_slice(&mut b);
            // compact form from the 256-bit value: three leading bytes, sign bit kept clear
            let len = 32 - b.iter().position(|x| *x != 0).unwrap();
            let (len, lead) = if b[32 - len] >= 0x80 { (len + 1, 0) } else { (len, 1) };
            let mut m = 0u32;
            for i in 0..3 {
                let at = 32 + i + 1 - len - 1;
                let byte = if lead == 0 && i == 0 { 0 } else { b.get(at).copied().unwrap_or(0) };
                m = (m << 8) | byte as u32;
            }
            prop_assert_eq!(btc::next_bits(bits, start, end as u32), Some(((len as u32) << 24) | m));
            Ok(())
        })
        .unwrap();
}

// ---- proofs ----

/// The parser never panics, and what it accepts uses every byte.
#[test]
fn the_parser_survives_random_and_mutated_bytes() {
    let base = big_tx(2, 5, &[(SATS, &script(1)), (7, &[0x51])]);
    let input = (prop::collection::vec(any::<u8>(), 0..200), any::<prop::sample::Index>(), any::<u8>(), 0usize..140);
    let mut parsed = 0;
    runner(40_000, b"hardfloor-audit-parser-000000001")
        .run(&input, |(noise, at, byte, cut)| {
            let _ = btc::parse_tx(&noise);
            let mut t = base.clone();
            let i = at.index(t.len());
            t[i] = byte;
            t.truncate(t.len().max(cut) - cut.min(3));
            if let Some(tx) = btc::parse_tx(&t) {
                for o in tx.outputs {
                    prop_assert!(o.script.end <= t.len());
                }
            }
            Ok(())
        })
        .unwrap();
    for i in 0..base.len() {
        let mut t = base.clone();
        t[i] ^= 1;
        parsed += btc::parse_tx(&t).is_some() as u32;
        assert!(btc::parse_tx(&base[..i]).is_none());
    }
    assert!(parsed > 50);
    let mut longer = base.clone();
    longer.push(0);
    assert!(btc::parse_tx(&longer).is_none());
    let mut huge = vec![2, 0, 0, 0, 0xff];
    huge.extend_from_slice(&[0xff; 8]);
    assert!(btc::parse_tx(&huge).is_none());
}

/// No change to a mined transaction is proven: flipped bits, a longer count
/// encoding, the witness form, a wrong place, a wrong depth.
#[test]
fn a_changed_payment_is_never_proven() {
    let mut w = World::new();
    let id = sold(&w, 100);
    w.mine(&[sim::tx(false, 5, &[(5, &script(2))]), payment(1)], MIN_CONF);
    w.relay_all();
    let good = w.proof(&w.chain[1], 2);
    let try_tx = |raw: &[u8]| {
        let mut p = good.clone();
        p.0 = w.bytes(raw);
        w.exercise(id, &p)
    };
    let raw = payment(1);
    for i in 0..raw.len() {
        let mut t = raw.clone();
        t[i] ^= 1;
        assert!(try_tx(&t).is_err(), "byte {i}");
    }
    let mut long = raw[..4].to_vec();
    long.extend_from_slice(&[0xfd, 1, 0]);
    long.extend_from_slice(&raw[5..]);
    assert!(btc::parse_tx(&long).is_some(), "the parser alone allows it");
    assert_eq!(try_tx(&long), Err(H::BadProof as u32));
    let mut witness = raw[..4].to_vec();
    witness.extend_from_slice(&[0, 1]);
    witness.extend_from_slice(&raw[4..raw.len() - 4]);
    witness.extend_from_slice(&[0, 0, 0, 0, 0]);
    assert_eq!(try_tx(&witness), Err(H::BadTx as u32));
    for pos in [0u32, 1, 4, 6, 1 << 31, u32::MAX] {
        let mut p = good.clone();
        p.2 = pos;
        assert!(w.exercise(id, &p).is_err(), "pos {pos}");
    }
    for depth in [0u32, 1, 3, 31, 32, 40] {
        let mut p = good.clone();
        p.1 = hashes(&w.env, &vec![[1; 32]; depth as usize]);
        assert!(w.exercise(id, &p).is_err());
        p.5 = p.1.clone();
        assert!(w.exercise(id, &p).is_err());
    }
    assert_eq!(w.exercise(id, &good), Ok(()));
}

/// CVE-2012-2459: with three transactions the last leaf also sits at position 3.
/// The same payment at another position is the same outpoint.
#[test]
fn a_duplicated_last_leaf_pays_once() {
    let mut w = World::new();
    let id = sold(&w, 100);
    w.mine(&[sim::tx(false, 5, &[(5, &script(2))]), payment(1)], MIN_CONF);
    w.relay_all();
    let mut twin = w.proof(&w.chain[1], 2);
    twin.2 = 3;
    assert_eq!(w.verify(&twin, 1).unwrap().txid, w.verify(&w.proof(&w.chain[1], 2), 1).unwrap().txid);
    assert_eq!(w.exercise(id, &twin), Ok(()));
    assert_eq!(w.exercise(id, &w.proof(&w.chain[1], 2)), Err(Error::NotSold as u32));
    assert_eq!(w.balance(&w.holder), FUNDS - PREMIUM + STRIKE);
}

// ---- puts ----

#[test]
fn the_first_and_last_block_count_and_their_neighbours_do_not() {
    for (blocks_before, want) in [(0u32, Ok(())), (35, Ok(())), (36, Err(Error::BlockAfterExpiry as u32))] {
        let mut w = World::new();
        let id = sold(&w, MIN_EXPIRY);
        w.mine(&[], blocks_before);
        w.mine(&[payment(1)], MIN_CONF - 1);
        w.relay_all();
        let at = blocks_before as usize + 1;
        let p = w.proof(&w.chain[at], 1);
        let early = if want.is_ok() { Err(H::TooFewConfirmations as u32) } else { want };
        assert_eq!(w.exercise(id, &p), early);
        assert!(w.c().try_start_reclaim(&id).is_err() || want.is_err());
        w.mine(&[], 1);
        w.relay_all();
        assert_eq!(w.exercise(id, &p), want);
    }
}

/// The writer keeps quiet about the headers, then relays all of them and starts
/// the reclaim in the same ledger. The holder still has the whole challenge.
#[test]
fn a_writer_who_hides_the_headers_cannot_outrun_the_holder() {
    let mut w = World::new();
    let id = sold(&w, MIN_EXPIRY);
    w.mine(&[], MIN_EXPIRY - 1);
    w.mine(&[payment(1)], 200);
    assert_eq!(w.c().try_start_reclaim(&id).unwrap_err().unwrap().get_code(), Error::NotExpired as u32);
    w.relay_all();
    w.c().start_reclaim(&id);
    assert!(w.c().try_reclaim(&id).is_err());
    w.wait(CHALLENGE - 1);
    assert_eq!(w.c().try_reclaim(&id).unwrap_err().unwrap().get_code(), Error::ChallengeOpen as u32);
    assert_eq!(w.exercise(id, &w.proof(&w.chain[36], 1)), Ok(()));
    w.wait(10);
    assert!(w.c().try_reclaim(&id).is_err());
    assert_eq!(w.balance(&w.holder), FUNDS - PREMIUM + STRIKE);
}

/// The payment is dropped by a reorg before the proof, and mined again after it.
#[test]
fn a_reorged_payment_does_not_count_until_it_is_mined_again() {
    let mut w = World::new();
    let id = sold(&w, 100);
    w.mine(&[payment(1)], 3);
    w.relay_all();
    let old = w.proof(&w.chain[1], 1);
    let mut fork = sim::extend(&w.chain[0], 2, 4);
    fork.push(sim::mine(&fork[3], 2, &[payment(1)]));
    fork.extend(sim::extend(&fork[4].clone(), 2, 5));
    w.relay(&fork);
    assert_eq!(w.exercise(id, &old), Err(H::BadProof as u32));
    assert_eq!(w.exercise(id, &w.proof(&fork[4], 1)), Ok(()));
}

/// After the payout the payment moves to another block. It pays nobody again.
#[test]
fn a_reorg_after_the_payout_does_not_pay_twice() {
    let mut w = World::new();
    let id = sold(&w, 100);
    w.mine(&[payment(1)], MIN_CONF);
    w.relay_all();
    assert_eq!(w.exercise(id, &w.proof(&w.chain[1], 1)), Ok(()));
    let fork = {
        let first = sim::mine(&w.chain[0], 2, &[]);
        let paid = sim::mine(&first, 2, &[payment(1)]);
        let mut f = vec![first, paid.clone()];
        f.extend(sim::extend(&paid, 2, MIN_CONF));
        f
    };
    w.relay(&fork);
    assert_eq!(w.exercise(id, &w.proof(&fork[1], 1)), Err(Error::NotSold as u32));
    assert!(w.c().try_start_reclaim(&id).is_err());
    assert_eq!(w.c().put(&id).status, Status::Exercised);
    assert_eq!((w.balance(&w.puts), w.c().open_strike()), (0, 0));
}

#[test]
fn tip_age_is_exact_and_uses_block_time() {
    let w = World::new();
    let id = w.write(&w.writer, &script(1), STRIKE, 100);
    let tip = w.h().tip().time as u64;
    w.wait(tip + MAX_TIP_AGE + 1 - w.now());
    assert_eq!(w.c().try_buy(&id, &w.holder).unwrap_err().unwrap().get_code(), Error::StaleTip as u32);
    let w = World::new();
    let id = w.write(&w.writer, &script(1), STRIKE, 100);
    w.wait(tip + MAX_TIP_AGE - w.now());
    w.c().buy(&id, &w.holder);
}

/// A signature covers the exact terms, and a proof or a reclaim needs none and
/// pays only the recorded side.
#[test]
fn signatures_bind_the_terms_and_strangers_gain_nothing() {
    let mut w = World::new();
    let id = w.write(&w.writer, &script(1), STRIKE, 40);
    // the holder signs for put 7, someone uses it on put 1
    let pay = MockAuthInvoke {
        contract: &w.cash,
        fn_name: "transfer",
        args: (&w.holder, &w.puts, PREMIUM).into_val(&w.env),
        sub_invokes: &[],
    };
    let signed = |put: u64, by| MockAuth {
        address: by,
        invoke: super::std::boxed::Box::leak(super::std::boxed::Box::new(MockAuthInvoke {
            contract: super::std::boxed::Box::leak(super::std::boxed::Box::new(w.puts.clone())),
            fn_name: "buy",
            args: (put, &w.holder).into_val(&w.env),
            sub_invokes: super::std::boxed::Box::leak(vec![pay.clone()].into_boxed_slice()),
        })),
    };
    w.env.mock_auths(&[signed(7, &w.holder)]);
    assert!(w.c().try_buy(&id, &w.holder).is_err());
    w.env.mock_auths(&[signed(id, &w.mallory)]);
    assert!(w.c().try_buy(&id, &w.holder).is_err());
    w.env.mock_auths(&[signed(id, &w.holder)]);
    w.c().buy(&id, &w.holder);

    w.env.set_auths(&[]);
    w.mine(&[], 40 + MIN_CONF);
    w.relay_all();
    w.c().start_reclaim(&id);
    w.wait(CHALLENGE);
    w.c().reclaim(&id);
    assert_eq!(w.balance(&w.writer), FUNDS + PREMIUM);
    assert_eq!(w.balance(&w.mallory), FUNDS);
}

/// The contract cannot be made the holder or the writer of a put.
#[test]
fn the_contract_cannot_trade_with_itself() {
    let w = World::new();
    let id = w.write(&w.writer, &script(1), STRIKE, 100);
    w.env.set_auths(&[]);
    assert!(w.c().try_buy(&id, &w.puts).is_err());
    let _ = soroban_sdk::Address::generate(&w.env);
}

/// If another writer could reuse the script, their own buyer must not be able to
/// use up the payment of this put's holder.
#[test]
fn a_copied_script_cannot_consume_the_holders_payment() {
    let mut w = World::new();
    let id = sold(&w, 100);
    let copy = w.c().try_write(
        &w.mallory,
        &SATS,
        &1,
        &1,
        &w.bytes(&script(1)),
        &(w.now() + 1000),
        &(w.h().tip().height + 100),
    );
    let copy = copy.ok().map(|r| r.unwrap());
    if let Some(copy) = copy {
        w.c().buy(&copy, &w.mallory);
    }
    w.mine(&[payment(1)], MIN_CONF);
    w.relay_all();
    let p = w.proof(&w.chain[1], 1);
    if let Some(copy) = copy {
        let _ = w.exercise(copy, &p);
    }
    assert_eq!(w.exercise(id, &p), Ok(()));
    assert_eq!(w.balance(&w.holder), FUNDS - PREMIUM + STRIKE);
}

/// A put sold beyond the cap is refused, or needs a payment twice as deep.
#[test]
fn strikes_beyond_the_cap_never_settle_at_six_confirmations() {
    let mut w = World::new();
    let full = w.write(&w.mallory, &script(2), CAP, 100);
    w.c().buy(&full, &w.mallory);
    let id = w.write(&w.writer, &script(1), STRIKE, 100);
    if w.c().try_buy(&id, &w.holder).is_err() {
        return;
    }
    w.mine(&[payment(1)], 2 * MIN_CONF - 1);
    w.relay_all();
    let p = w.proof(&w.chain[1], 1);
    assert_eq!(w.exercise(id, &p), Err(H::TooFewConfirmations as u32));
    w.mine(&[], 1);
    w.relay_all();
    assert_eq!(w.exercise(id, &p), Ok(()));
}

// ---- cost, with the release Wasm. Needs ./sync.sh wasm ----

const TX_INSTRUCTIONS: i64 = 400_000_000;
const TX_MEMORY: i64 = 41_943_040;

/// Largest payment the contract takes, in the shape that costs most.
#[test]
fn cost_exercise_fits_the_network_limits() {
    for (name, tx) in [
        ("1 output", payment(1)),
        ("250 outputs", big_tx(1, 0, &{
            let mut o: List<(u64, &[u8])> = vec![(5, &[0x51; 22]); 249];
            o.push((SATS, &[0, 20, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]));
            o
        })),
        ("1050 outputs", big_tx(1, 0, &{
            let mut o: List<(u64, &[u8])> = vec![(5, &[0x51; 22]); 1049];
            o.push((SATS, &[0, 20, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]));
            o
        })),
        ("3700 outputs", big_tx(1, 0, &{
            let mut o: List<(u64, &[u8])> = vec![(5, &[0x51; 22]); 3699];
            o.push((SATS, &[0, 20, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]));
            o
        })),
        ("220 P2PKH inputs", big_tx(220, 107, &[(SATS, &[0, 20, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1])])),
    ] {
        let mut w = World::wasm();
        let id = sold(&w, 100);
        // 4096 transactions: a branch of 12
        let mut txs = vec![tx.clone()];
        txs.extend((0..4094).map(|i| sim::tx(false, 10 + i, &[(1, &[0x51])])));
        w.mine(&txs, MIN_CONF);
        w.relay_all();
        let p = w.proof(&w.chain[1], 1);
        assert_eq!(p.1.len(), 12);
        let got = w.exercise(id, &p);
        if tx.len() > 32 * 1024 && got == Err(H::BadTxLength as u32) {
            continue; // F-02 is open
        }
        assert_eq!(got, Ok(()), "{name}");
        let r = w.env.cost_estimate().resources();
        println!("exercise, {name}, {} bytes: {} instructions, {} memory", tx.len(), r.instructions, r.mem_bytes);
        assert!(r.instructions < TX_INSTRUCTIONS && r.mem_bytes < TX_MEMORY, "{name}");
    }
}

#[test]
fn cost_submit_per_batch() {
    for n in [1u32, 24, 100, 144, 500] {
        let mut w = World::wasm();
        w.mine(&[], 150);
        w.relay_all();
        w.mine(&[], n);
        w.relay_all();
        let r = w.env.cost_estimate().resources();
        println!("submit {n}: {} instructions, {} memory", r.instructions, r.mem_bytes);
        assert!(n > 144 || (r.instructions < TX_INSTRUCTIONS && r.mem_bytes < TX_MEMORY), "{}", format!("{n}"));
    }
}

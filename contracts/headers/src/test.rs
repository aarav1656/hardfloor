extern crate std;

use crate::sim::{self, Block};
use crate::{btc, Error, Headers, HeadersClient, TipMoved, WINDOW};
use proptest::prelude::*;
use proptest::test_runner::{Config, RngAlgorithm, TestRng, TestRunner};
use soroban_sdk::testutils::{EnvTestConfig, Events as _, Ledger as _};
use soroban_sdk::{Bytes, BytesN, Env, Event as _, Vec};
use std::string::String;
use std::vec::Vec as List;

/// A call that must fail with this contract error.
macro_rules! fails {
    ($call:expr, $err:expr) => {
        match $call {
            Err(Ok(e)) => assert_eq!(e, soroban_sdk::Error::from_contract_error($err as u32)),
            other => panic!("expected {:?}, got {:?}", $err, other.map(|_| ())),
        }
    };
}

fn env() -> Env {
    let env = Env::new_with_config(EnvTestConfig { capture_snapshot_at_drop: false });
    env.cost_estimate().disable_resource_limits();
    env.cost_estimate().budget().reset_unlimited();
    env
}

fn bytes(env: &Env, b: &[u8]) -> Bytes {
    Bytes::from_slice(env, b)
}

fn hash(env: &Env, h: &[u8; 32]) -> BytesN<32> {
    BytesN::from_array(env, h)
}

fn branch(env: &Env, b: &[[u8; 32]]) -> Vec<BytesN<32>> {
    let mut v = Vec::new(env);
    for h in b {
        v.push_back(hash(env, h));
    }
    v
}

/// A headers contract on the constructed chain.
fn constructed(env: &Env) -> (HeadersClient<'_>, Block) {
    let (cp, prev_times) = sim::checkpoint();
    env.ledger().set_timestamp(cp.time as u64 + 3_000_000);
    let id = env.register(
        Headers,
        (bytes(env, &cp.header), cp.height, cp.time, Vec::from_array(env, prev_times)),
    );
    (HeadersClient::new(env, &id), cp)
}

fn submit(env: &Env, c: &HeadersClient, blocks: &[Block]) {
    c.submit(&bytes(env, &sim::concat(blocks)));
}

// ---- real mainnet data ----

fn fixture() -> serde_json::Value {
    serde_json::from_str(include_str!("../fixtures/mainnet.json")).unwrap()
}

fn unhex(s: &str) -> List<u8> {
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
}

fn hex32(s: &str) -> [u8; 32] {
    unhex(s).try_into().unwrap()
}

/// Explorer order to internal order.
fn flipped(s: &str) -> [u8; 32] {
    let mut h = hex32(s);
    h.reverse();
    h
}

fn num(v: &serde_json::Value) -> u32 {
    v.as_u64().unwrap() as u32
}

fn text(v: &serde_json::Value) -> String {
    v.as_str().unwrap().into()
}

fn mainnet_headers() -> List<List<u8>> {
    fixture()["headers"].as_array().unwrap().iter().map(|h| unhex(h.as_str().unwrap())).collect()
}

fn mainnet(env: &Env) -> (HeadersClient<'_>, u32) {
    let f = fixture();
    let cp = &f["checkpoint"];
    let mut prev_times = Vec::new(env);
    for t in cp["prevTimes"].as_array().unwrap() {
        prev_times.push_back(num(t));
    }
    let last = mainnet_headers().pop().unwrap();
    env.ledger().set_timestamp(btc::le32(&last[68..]) as u64 + 600);
    let id = env.register(
        Headers,
        (bytes(env, &unhex(&text(&cp["header"]))), num(&cp["height"]), num(&cp["epochStart"]), prev_times),
    );
    (HeadersClient::new(env, &id), num(&cp["height"]))
}

#[test]
fn next_bits_matches_every_sampled_mainnet_retarget() {
    let f = fixture();
    let all = f["retargets"].as_array().unwrap();
    assert!(all.len() >= 30);
    let mut changed = 0;
    for r in all {
        let got = btc::next_bits(num(&r["prevBits"]), num(&r["epochStart"]), num(&r["prevTime"]));
        assert_eq!(got, Some(num(&r["bits"])), "retarget at {}", r["height"]);
        changed += (num(&r["bits"]) != num(&r["prevBits"])) as u32;
    }
    assert!(changed >= 10);
}

#[test]
fn mainnet_headers_cross_a_real_retarget() {
    let env = env();
    let (c, start) = mainnet(&env);
    let all = mainnet_headers();
    for batch in all.chunks(7) {
        c.submit(&bytes(&env, &batch.concat()));
    }
    let tip = c.tip();
    assert_eq!(tip.height, start + all.len() as u32);
    assert_eq!(tip.hash.to_array(), sim::dsha(all.last().unwrap()));
    let boundary = 487 * 2016;
    assert_ne!(c.header(&boundary).bits, c.header(&(boundary - 1)).bits);
}

#[test]
fn a_boundary_header_that_keeps_the_old_bits_is_refused() {
    let env = env();
    let (c, start) = mainnet(&env);
    let all = mainnet_headers();
    let before = (487 * 2016 - start - 1) as usize;
    c.submit(&bytes(&env, &all[..before].concat()));
    let mut forged = all[before].clone();
    forged[72..76].copy_from_slice(&all[before - 1][72..76]);
    fails!(c.try_submit(&bytes(&env, &forged)), Error::BadBits);
    c.submit(&bytes(&env, &all[before]));
}

#[test]
fn forged_or_unlinked_mainnet_headers_are_refused() {
    let env = env();
    let (c, _) = mainnet(&env);
    let all = mainnet_headers();
    let mut forged = all[0].clone();
    forged[76] ^= 1;
    fails!(c.try_submit(&bytes(&env, &forged)), Error::BadPow);
    fails!(c.try_submit(&bytes(&env, &all[1])), Error::UnknownParent);
    fails!(c.try_submit(&bytes(&env, &[all[0].clone(), all[2].clone()].concat())), Error::UnknownParent);
    fails!(c.try_submit(&bytes(&env, &all[0][..79])), Error::BadLength);
    fails!(c.try_submit(&bytes(&env, &[])), Error::BadLength);
}

#[test]
fn a_real_mainnet_payment_is_proven() {
    let env = env();
    let (c, _) = mainnet(&env);
    let f = fixture();
    let p = &f["payment"];
    let (tx, coinbase) = (bytes(&env, &unhex(&text(&p["tx"]))), bytes(&env, &unhex(&text(&p["coinbase"]))));
    let path = |k: &str| {
        let mut v = Vec::new(&env);
        for h in p[k].as_array().unwrap() {
            v.push_back(hash(&env, &hex32(h.as_str().unwrap())));
        }
        v
    };
    let (b, cb) = (path("branch"), path("coinbaseBranch"));
    let (pos, height) = (num(&p["pos"]), num(&p["height"]));
    let all = mainnet_headers();
    let first = c.tip().height + 1;
    let upto = (height - first + 6) as usize; // six confirmations exactly
    c.submit(&bytes(&env, &all[..upto - 1].concat()));
    fails!(c.try_verify(&tx, &b, &pos, &height, &coinbase, &cb, &6), Error::TooFewConfirmations);
    c.submit(&bytes(&env, &all[upto - 1]));

    let info = c.verify(&tx, &b, &pos, &height, &coinbase, &cb, &6);
    assert_eq!(info.confirmations, 6);
    assert_eq!(info.txid.to_array(), flipped(&text(&p["txid"])));
    let out = info.outputs.get(num(&p["vout"])).unwrap();
    assert_eq!(out.value, p["value"].as_u64().unwrap());
    assert_eq!(out.script, bytes(&env, &unhex(&text(&p["script"]))));

    // one satoshi more than was paid
    let mut raw = unhex(&text(&p["tx"]));
    let at = raw.windows(8).position(|w| w == out.value.to_le_bytes()).unwrap();
    raw[at] = raw[at].wrapping_add(1);
    fails!(c.try_verify(&bytes(&env, &raw), &b, &pos, &height, &coinbase, &cb, &6), Error::BadProof);
    fails!(c.try_verify(&tx, &b, &(pos ^ 1), &height, &coinbase, &cb, &6), Error::BadProof);
    fails!(c.try_verify(&tx, &b, &(pos | 1 << b.len()), &height, &coinbase, &cb, &6), Error::BadProofDepth);
    fails!(c.try_verify(&tx, &b, &pos, &(height + 1), &coinbase, &cb, &1), Error::BadProof);
    fails!(c.try_verify(&tx, &b, &pos, &height, &tx, &b, &6), Error::BadCoinbase);
    fails!(c.try_verify(&tx, &b, &pos, &1, &coinbase, &cb, &6), Error::UnknownHeight);
}

// ---- constructed chain: reorgs, timestamps, hostile proofs ----

#[test]
fn a_heavier_branch_replaces_blocks_and_equal_work_does_not() {
    let env = env();
    let (c, cp) = constructed(&env);
    let main = sim::extend(&cp, 1, 10);
    submit(&env, &c, &main);
    let fork = sim::extend(&main[4], 2, 6);
    // as long as the best chain: stored, tip unchanged
    submit(&env, &c, &fork[..5]);
    assert_eq!(c.tip().hash.to_array(), main[9].hash);
    assert_eq!(c.header(&(cp.height + 6)).hash.to_array(), main[5].hash);
    // one more block, in a later call, takes over
    submit(&env, &c, &fork[5..]);
    let events = env.events().all().filter_by_contract(&c.address);
    assert_eq!(events.events().len(), 2); // reorg and tip
    assert_eq!(c.tip().height, cp.height + 11);
    assert_eq!(c.tip().hash.to_array(), fork[5].hash);
    for (i, b) in main[..5].iter().chain(&fork).enumerate() {
        assert_eq!(c.header(&(cp.height + 1 + i as u32)).hash.to_array(), b.hash);
    }
    assert_eq!(c.work(), 22); // 11 blocks of work 2
    // and the old branch can win it back
    let back = sim::extend(&main[9], 1, 2);
    fails!(c.try_submit(&bytes(&env, &sim::concat(&back))), Error::UnknownParent);
    submit(&env, &c, &[&main[5..], &back[..]].concat());
    assert_eq!(c.tip().hash.to_array(), back[1].hash);
    assert_eq!(c.header(&(cp.height + 6)).hash.to_array(), main[5].hash);
}

#[test]
fn resubmitting_known_headers_is_harmless() {
    let env = env();
    let (c, cp) = constructed(&env);
    let main = sim::extend(&cp, 1, 20);
    submit(&env, &c, &main[..12]);
    let seen = c.header(&(cp.height + 3)).first_seen;
    env.ledger().set_timestamp(env.ledger().timestamp() + 50);
    submit(&env, &c, &main[..12]);
    assert_eq!(env.events().all().filter_by_contract(&c.address).events().len(), 0);
    submit(&env, &c, &main[2..]);
    let tip = c.tip();
    assert_eq!(tip.height, cp.height + 20);
    assert_eq!(c.header(&(cp.height + 3)).first_seen, seen);
    let moved = TipMoved { height: tip.height, hash: tip.hash.clone(), work: tip.work };
    submit(&env, &c, &sim::extend(&main[19], 1, 1));
    assert_ne!(env.events().all().filter_by_contract(&c.address), [moved.to_xdr(&env, &c.address)]);
    assert_eq!(env.events().all().filter_by_contract(&c.address).events().len(), 1); // no reorg
}

#[test]
fn a_branch_deeper_than_the_window_is_refused() {
    let env = env();
    let (c, cp) = constructed(&env);
    let main = sim::extend(&cp, 1, 200);
    submit(&env, &c, &main);
    let deep = sim::extend(&main[199 - WINDOW as usize - 1], 2, WINDOW + 2);
    fails!(c.try_submit(&bytes(&env, &sim::concat(&deep))), Error::UnknownParent);
    // a stored branch falls out of the window when the best chain moves on
    let side = sim::extend(&main[99], 4, 2);
    submit(&env, &c, &side);
    let more = sim::extend(&main[199], 1, 50);
    submit(&env, &c, &more);
    fails!(c.try_submit(&bytes(&env, &sim::concat(&sim::extend(&side[1], 4, 1)))), Error::ForkTooDeep);
    let main: List<Block> = main.iter().chain(&more).cloned().collect();
    let edge = sim::extend(&main[249 - WINDOW as usize], 3, WINDOW + 1);
    submit(&env, &c, &edge);
    assert_eq!(c.tip().hash.to_array(), edge.last().unwrap().hash);
}

#[test]
fn timestamps_bits_and_work_are_enforced() {
    let env = env();
    let (c, cp) = constructed(&env);
    let main = sim::extend(&cp, 1, 11);
    submit(&env, &c, &main);
    let tip = &main[10];
    let now = env.ledger().timestamp() as u32;
    let with = |time: u32, bits: u32, valid: bool| {
        bytes(&env, &sim::grind(sim::header(&tip.hash, &[0; 32], time, bits, 9), valid))
    };
    let median = main[5].time;
    fails!(c.try_submit(&with(median, sim::BITS, true)), Error::TimeTooOld);
    fails!(c.try_submit(&with(now + 7201, sim::BITS, true)), Error::TimeTooNew);
    fails!(c.try_submit(&with(tip.time + 600, 0x207f_fffe, true)), Error::BadBits);
    fails!(c.try_submit(&with(tip.time + 600, sim::BITS, false)), Error::BadPow);
    c.submit(&with(median + 1, sim::BITS, true));
    assert_eq!(c.tip().height, cp.height + 12);
}

#[test]
fn old_headers_are_removed_behind_the_tip() {
    let env = env();
    let (c, cp) = constructed(&env);
    let main = sim::extend(&cp, 1, 300);
    submit(&env, &c, &main);
    let keep = c.tip().height - (16 - 1) * crate::CHUNK;
    assert_eq!(c.header(&keep).hash.to_array(), main[(keep - cp.height - 1) as usize].hash);
    fails!(c.try_header(&cp.height), Error::UnknownHeight);
}

#[test]
fn constructor_refuses_an_inconsistent_checkpoint() {
    let (cp, prev) = sim::checkpoint();
    let broken = |header: &[u8], height: u32, epoch: u32, times: usize| {
        std::panic::catch_unwind(|| {
            let env = env();
            let mut t = Vec::from_array(&env, prev);
            while t.len() > times as u32 {
                t.pop_back();
            }
            env.register(Headers, (bytes(&env, header), height, epoch, t));
        })
        .is_err()
    };
    assert!(!broken(&cp.header, cp.height, cp.time, 10));
    assert!(broken(&cp.header[..79], cp.height, cp.time, 10));
    assert!(broken(&cp.header, cp.height, cp.time, 9));
    assert!(broken(&cp.header, 2016 * 100, cp.time + 1, 10));
    let mut no_work = cp.header;
    no_work[72..76].copy_from_slice(&0x1d00_ffffu32.to_le_bytes());
    assert!(broken(&no_work, cp.height, cp.time, 10));
}

/// A block whose second transaction is 64 bytes, its right half being the txid
/// of a payment that was never in the block.
fn hostile(env: &Env, c: &HeadersClient, cp: &Block) -> (Block, List<u8>, List<u8>) {
    let script = [0x00, 0x14, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1];
    let fake = sim::tx(false, 77, &[(100_000, &script)]);
    let mut crafted = std::vec![0xab; 32];
    crafted.extend_from_slice(&sim::dsha(&fake));
    let block = sim::mine(cp, 1, &[crafted.clone()]);
    submit(env, c, std::slice::from_ref(&block));
    (block, crafted, fake)
}

#[test]
fn a_payment_hidden_under_a_64_byte_transaction_is_refused() {
    let env = env();
    let (c, cp) = constructed(&env);
    let (block, crafted, fake) = hostile(&env, &c, &cp);
    let coinbase = bytes(&env, &block.txs[0]);
    let cb = branch(&env, &block.branch(0));
    // the fake payment does reach the root, one level too deep
    let deeper = branch(&env, &[crafted[..32].try_into().unwrap(), block.txid(0)]);
    fails!(
        c.try_verify(&bytes(&env, &fake), &deeper, &3, &block.height, &coinbase, &cb, &1),
        Error::BadProofDepth
    );
    // lengthening the coinbase branch to match does not reach the root
    let longer = branch(&env, &[block.txid(1), block.txid(0)]);
    fails!(
        c.try_verify(&bytes(&env, &fake), &deeper, &3, &block.height, &coinbase, &longer, &1),
        Error::BadProof
    );
    // and the 64-byte transaction itself is not a transaction here
    let b = branch(&env, &block.branch(1));
    fails!(
        c.try_verify(&bytes(&env, &crafted), &b, &1, &block.height, &coinbase, &cb, &1),
        Error::BadTxLength
    );
}

#[test]
fn witness_serialization_and_trailing_bytes_are_refused() {
    let env = env();
    let (c, cp) = constructed(&env);
    let mut padded = sim::tx(false, 5, &[(1, &[0x51])]);
    padded.push(0);
    let block = sim::mine(&cp, 1, &[padded.clone()]);
    submit(&env, &c, std::slice::from_ref(&block));
    let cb = branch(&env, &block.branch(0));
    fails!(
        c.try_verify(
            &bytes(&env, &padded),
            &branch(&env, &block.branch(1)),
            &1,
            &block.height,
            &bytes(&env, &block.txs[0]),
            &cb,
            &1
        ),
        Error::BadTx
    );
    let witness = [2, 0, 0, 0, 0, 1, 1];
    assert!(btc::parse_tx(&witness).is_none());
}

/// Random branches in random order: the tip always has the most work seen, and
/// the stored chain is the one that leads to it.
#[test]
fn any_order_of_branches_ends_on_the_heaviest_chain() {
    let seed = *b"hardfloor-headers-fork-order-001";
    let mut runner = TestRunner::new_with_rng(
        Config { cases: 24, failure_persistence: None, ..Config::default() },
        TestRng::from_seed(RngAlgorithm::ChaCha, &seed),
    );
    let steps = prop::collection::vec((any::<prop::sample::Index>(), 1u32..8), 1..25);
    runner
        .run(&steps, |steps| {
            let env = env();
            let (c, cp) = constructed(&env);
            let mut known: List<Block> = std::vec![cp.clone()];
            let mut parents: std::collections::HashMap<[u8; 32], [u8; 32]> = Default::default();
            let mut best = cp.clone();
            for (tag, (from, count)) in steps.into_iter().enumerate() {
                let parent = known[from.index(known.len())].clone();
                let blocks = sim::extend(&parent, tag as u32 + 1, count);
                // a relayer sends its branch from the last block the contract has
                // on its best chain, so blocks dropped by a reorg are sent again
                let mut path: List<Block> = std::vec![];
                let mut at = parent.clone();
                while at.height > cp.height && c.header(&at.height.min(c.tip().height)).hash.to_array() != at.hash {
                    let below = parents[&at.hash];
                    path.insert(0, at.clone());
                    at = known.iter().find(|b| b.hash == below).unwrap().clone();
                }
                if c.tip().height - at.height > WINDOW {
                    continue;
                }
                path.extend(blocks.iter().cloned());
                submit(&env, &c, &path);
                let mut prev = parent.hash;
                for b in &blocks {
                    parents.insert(b.hash, prev);
                    prev = b.hash;
                }
                let last = blocks.last().unwrap().clone();
                if last.height > best.height {
                    best = last;
                }
                known.extend(blocks);
                prop_assert_eq!(c.tip().hash.to_array(), best.hash);
                prop_assert_eq!(c.tip().height, best.height);
                prop_assert_eq!(c.work(), 2 * (best.height - cp.height) as u128);
                let mut at = best.hash;
                for h in (cp.height + 1..=best.height).rev() {
                    prop_assert_eq!(c.header(&h).hash.to_array(), at);
                    at = parents[&at];
                }
                prop_assert_eq!(at, cp.hash);
            }
            Ok(())
        })
        .unwrap();
}

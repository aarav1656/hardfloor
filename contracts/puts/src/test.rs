extern crate std;

use crate::{Error, Key, Puts, PutsClient, Status, MAX_TENOR};
use headers::sim::{self, Block};
use headers::{Error as HeaderError, Headers, HeadersClient};
use proptest::prelude::*;
use proptest::test_runner::{Config, RngAlgorithm, TestRng, TestRunner};
use soroban_sdk::testutils::{Address as _, EnvTestConfig, IssuerFlags, Ledger as _};
use soroban_sdk::token::{StellarAssetClient, TokenClient};
use soroban_sdk::{Address, Bytes, BytesN, Env, Vec};
use std::cell::Cell;
use std::vec;
use std::vec::Vec as List;

const MIN_CONF: u32 = 6;
const MAX_TIP_AGE: u64 = 7200;
const MIN_EXPIRY: u32 = 6;
const CHALLENGE: u64 = 86_400;
const CAP: i128 = 10_000;
const FUNDS: i128 = 1_000_000;

macro_rules! fails {
    ($call:expr, $err:expr) => {
        match $call {
            Err(Ok(e)) => assert_eq!(e, soroban_sdk::Error::from_contract_error($err as u32)),
            other => panic!("expected {:?}, got {:?}", $err, other.map(|_| ())),
        }
    };
}

struct World {
    env: Env,
    puts: Address,
    headers: Address,
    cash: Address,
    chain: List<Block>,
    pending: List<List<u8>>,
    actors: List<Address>,
}

/// Where a payment was mined: chain index and position in the block.
#[derive(Clone, Copy)]
struct At(usize, usize);

fn script(n: u8) -> [u8; 22] {
    let mut s = [n; 22];
    s[0] = 0x00;
    s[1] = 0x14;
    s
}

impl World {
    fn new() -> World {
        let env = Env::new_with_config(EnvTestConfig { capture_snapshot_at_drop: false });
        env.cost_estimate().disable_resource_limits();
        env.cost_estimate().budget().reset_unlimited();
        env.mock_all_auths();
        let (cp, prev_times) = sim::checkpoint();
        env.ledger().set_timestamp(cp.time as u64 + 60);
        let headers = env.register(
            Headers,
            (
                Bytes::from_slice(&env, &cp.header),
                cp.height,
                cp.time,
                Vec::from_array(&env, prev_times),
            ),
        );
        let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
        sac.issuer().set_flag(IssuerFlags::RevocableFlag);
        let cash = sac.address();
        let puts = env.register(
            Puts,
            (cash.clone(), headers.clone(), MIN_CONF, MAX_TIP_AGE, MIN_EXPIRY, CAP, CHALLENGE),
        );
        let actors: List<Address> = (0..3).map(|_| Address::generate(&env)).collect();
        for a in &actors {
            StellarAssetClient::new(&env, &cash).mint(a, &FUNDS);
        }
        World { env, puts, headers, cash, chain: std::vec![cp], pending: List::new(), actors }
    }

    fn c(&self) -> PutsClient<'_> {
        PutsClient::new(&self.env, &self.puts)
    }

    fn balance(&self, who: &Address) -> i128 {
        TokenClient::new(&self.env, &self.cash).balance(who)
    }

    fn freeze(&self, who: &Address, frozen: bool) {
        StellarAssetClient::new(&self.env, &self.cash).set_authorized(who, &!frozen);
    }

    fn now(&self) -> u64 {
        self.env.ledger().timestamp()
    }

    fn wait(&self, secs: u64) {
        self.env.ledger().set_timestamp(self.now() + secs);
    }

    fn height(&self) -> u32 {
        self.chain.last().unwrap().height
    }

    /// Queues a transaction for the next block and says where it will be.
    fn pay(&mut self, outputs: &[(u64, &[u8])]) -> At {
        let tag = (self.chain.len() * 100 + self.pending.len()) as u32;
        self.pending.push(sim::tx(false, tag, outputs));
        At(self.chain.len(), self.pending.len())
    }

    fn mine(&mut self, count: u32) {
        let mut new = List::new();
        for _ in 0..count {
            let txs = std::mem::take(&mut self.pending);
            let b = sim::mine(self.chain.last().unwrap(), 1, &txs);
            self.chain.push(b.clone());
            new.push(b);
        }
        let tip = new.last().unwrap().time as u64;
        self.env.ledger().set_timestamp(self.now().max(tip + 60));
        HeadersClient::new(&self.env, &self.headers)
            .submit(&Bytes::from_slice(&self.env, &sim::concat(&new)));
    }

    fn write(&self, writer: usize, script_id: u8, expiry: u32) -> u64 {
        self.c().write(
            &self.actors[writer],
            &1000,
            &500,
            &20,
            &Bytes::from_slice(&self.env, &script(script_id)),
            &(self.now() + 100_000),
            &expiry,
        )
    }

    fn proof(&self, at: At) -> (Bytes, Vec<BytesN<32>>, u32, u32, Bytes, Vec<BytesN<32>>) {
        let block = &self.chain[at.0];
        let path = |pos: usize| {
            let mut v = Vec::new(&self.env);
            for h in block.branch(pos) {
                v.push_back(BytesN::from_array(&self.env, &h));
            }
            v
        };
        (
            Bytes::from_slice(&self.env, &block.txs[at.1]),
            path(at.1),
            at.1 as u32,
            block.height,
            Bytes::from_slice(&self.env, &block.txs[0]),
            path(0),
        )
    }

    fn try_exercise(&self, id: u64, at: At) -> Result<(), soroban_sdk::Error> {
        let (tx, b, pos, height, cb, cbb) = self.proof(at);
        match self.c().try_exercise(&id, &tx, &b, &pos, &height, &cb, &cbb) {
            Ok(_) => Ok(()),
            Err(e) => Err(e.expect("a contract error, not a host failure")),
        }
    }
}

fn code<E: Into<u32>>(e: E) -> Result<(), soroban_sdk::Error> {
    Err(soroban_sdk::Error::from_contract_error(e.into()))
}

fn err(e: Error) -> Result<(), soroban_sdk::Error> {
    code(e as u32)
}

/// Writer 0 writes, actor 1 buys, and the holder's payment is mined and buried.
fn sold(w: &mut World) -> (u64, At) {
    let id = w.write(0, 1, w.height() + 30);
    w.c().buy(&id, &w.actors[1]);
    let at = w.pay(&[(1000, &script(1))]);
    w.mine(MIN_CONF);
    (id, at)
}

#[test]
fn a_proven_payment_pays_the_holder_once() {
    let mut w = World::new();
    let (writer, holder) = (w.actors[0].clone(), w.actors[1].clone());
    let (id, at) = sold(&mut w);
    assert_eq!(w.balance(&writer), FUNDS - 500 + 20);
    assert_eq!(w.balance(&holder), FUNDS - 20);
    assert_eq!(w.c().open_strike(), 500);
    assert_eq!(w.try_exercise(id, at), Ok(()));
    assert!(w.env.auths().is_empty(), "exercise needs no signature");
    assert_eq!(w.balance(&holder), FUNDS - 20 + 500);
    assert_eq!(w.balance(&w.puts.clone()), 0);
    assert_eq!(w.c().open_strike(), 0);
    assert_eq!(w.c().put(&id).status, Status::Exercised);
    assert_eq!(w.try_exercise(id, at), err(Error::NotSold));
}

#[test]
fn only_a_payment_of_the_right_size_time_and_script_counts() {
    let mut w = World::new();
    let id = w.write(0, 1, w.height() + 12);
    let before = w.pay(&[(1000, &script(1))]);
    w.mine(1);
    w.c().buy(&id, &w.actors[1]);
    let short = w.pay(&[(999, &script(1)), (1000, &script(2))]);
    w.mine(1);
    let good = w.pay(&[(5, &script(9)), (600, &script(1)), (1000, &script(1))]);
    w.mine(MIN_CONF - 1);
    assert_eq!(w.try_exercise(id, before), err(Error::BlockBeforePurchase));
    assert_eq!(w.try_exercise(id, short), err(Error::NoPayment));
    assert_eq!(w.try_exercise(id, good), code(HeaderError::TooFewConfirmations as u32));
    w.mine(1);
    // a transaction that is not in that block
    let (_, b, pos, height, cb, cbb) = w.proof(good);
    let forged = Bytes::from_slice(&w.env, &sim::tx(false, 999_999, &[(1000, &script(1))]));
    fails!(
        w.c().try_exercise(&id, &forged, &b, &pos, &height, &cb, &cbb),
        HeaderError::BadProof
    );
    // mined after expiry: lost to the holder
    w.mine(12);
    let late = w.pay(&[(1000, &script(1))]);
    w.mine(MIN_CONF);
    assert_eq!(w.try_exercise(id, late), err(Error::BlockAfterExpiry));
    assert_eq!(w.try_exercise(id, good), Ok(()));
}

#[test]
fn an_outpoint_counts_once_even_if_two_puts_shared_a_script() {
    let mut w = World::new();
    let first = w.write(0, 1, w.height() + 30);
    // the script rule already forbids this; lift it to test the outpoint rule alone
    w.env.as_contract(&w.puts, || {
        w.env.storage().persistent().remove(&Key::Script(w.actors[0].clone(), Bytes::from_slice(&w.env, &script(1))));
    });
    let second = w.write(0, 1, w.height() + 30);
    w.c().buy(&first, &w.actors[1]);
    w.c().buy(&second, &w.actors[2]);
    let at = w.pay(&[(1000, &script(1))]);
    w.mine(MIN_CONF);
    assert_eq!(w.try_exercise(first, at), Ok(()));
    assert_eq!(w.try_exercise(second, at), err(Error::OutpointUsed));
}

#[test]
fn the_writer_reclaims_only_after_expiry_and_the_challenge() {
    let mut w = World::new();
    let writer = w.actors[0].clone();
    let id = w.write(0, 1, w.height() + 10);
    w.c().buy(&id, &w.actors[1]);
    w.mine(10 + MIN_CONF - 1);
    fails!(w.c().try_start_reclaim(&id), Error::NotExpired);
    fails!(w.c().try_reclaim(&id), Error::ReclaimNotStarted);
    w.mine(1);
    w.c().start_reclaim(&id);
    fails!(w.c().try_start_reclaim(&id), Error::ReclaimStarted);
    w.wait(CHALLENGE - 1);
    fails!(w.c().try_reclaim(&id), Error::ChallengeOpen);
    w.wait(1);
    w.c().reclaim(&id);
    assert_eq!(w.balance(&writer), FUNDS + 20);
    assert_eq!(w.c().put(&id).status, Status::Reclaimed);
    fails!(w.c().try_reclaim(&id), Error::NotSold);
}

#[test]
fn a_proof_inside_the_challenge_still_wins() {
    let mut w = World::new();
    let id = w.write(0, 1, w.height() + 10);
    w.c().buy(&id, &w.actors[1]);
    let at = w.pay(&[(1000, &script(1))]);
    w.mine(20);
    w.c().start_reclaim(&id);
    w.wait(CHALLENGE + 500);
    // even after the challenge, until reclaim succeeds
    assert_eq!(w.try_exercise(id, at), Ok(()));
    fails!(w.c().try_reclaim(&id), Error::NotSold);
}

#[test]
fn buy_refuses_stale_near_expiry_far_expiry_and_over_cap() {
    let mut w = World::new();
    let holder = w.actors[1].clone();
    let near = w.write(0, 1, w.height() + MIN_EXPIRY - 1);
    fails!(w.c().try_buy(&near, &holder), Error::ExpiryTooSoon);
    let far = w.write(0, 2, w.height() + MAX_TENOR + 1);
    fails!(w.c().try_buy(&far, &holder), Error::ExpiryTooFar);
    let ok = w.write(0, 3, w.height() + MIN_EXPIRY);
    w.wait(MAX_TIP_AGE);
    fails!(w.c().try_buy(&ok, &holder), Error::StaleTip);
    w.mine(1);
    fails!(w.c().try_buy(&ok, &holder), Error::ExpiryTooSoon);
    let big = |id: u8, strike: i128| {
        w.c().write(
            &w.actors[0],
            &1000,
            &strike,
            &1,
            &Bytes::from_slice(&w.env, &script(id)),
            &(w.now() + 1000),
            &(w.height() + 20),
        )
    };
    let (full, one, later) = (big(4, CAP), big(5, 1), big(6, 1));
    w.c().buy(&full, &holder);
    w.c().buy(&one, &holder);
    assert_eq!((w.c().put(&full).conf, w.c().put(&one).conf), (MIN_CONF, 2 * MIN_CONF));
    fails!(w.c().try_buy(&full, &holder), Error::NotOpen);
    w.wait(1001);
    fails!(w.c().try_buy(&later, &holder), Error::SaleClosed);
}

#[test]
fn write_refuses_bad_terms_and_reused_scripts() {
    let w = World::new();
    let expiry = w.height() + 20;
    let call = |sats: u64, strike: i128, premium: i128, s: &[u8], sell_by: u64, expiry: u32| {
        w.c().try_write(
            &w.actors[0],
            &sats,
            &strike,
            &premium,
            &Bytes::from_slice(&w.env, s),
            &sell_by,
            &expiry,
        )
    };
    let s = script(1);
    let later = w.now() + 10;
    fails!(call(0, 5, 1, &s, later, expiry), Error::BadAmount);
    fails!(call(1, 0, 1, &s, later, expiry), Error::BadAmount);
    fails!(call(1, 5, 0, &s, later, expiry), Error::BadAmount);
    fails!(call(1, 5, 1, &[0x6a, 0x01, 0x00], later, expiry), Error::BadScript);
    fails!(call(1, 5, 1, &s[..21], later, expiry), Error::BadScript);
    fails!(call(1, 5, 1, &s, w.now(), expiry), Error::BadExpiry);
    fails!(call(1, 5, 1, &s, later, w.height()), Error::BadExpiry);
    let id = call(1, 5, 1, &s, later, expiry).unwrap().unwrap();
    fails!(call(1, 5, 1, &s, later, expiry), Error::ScriptUsed);
    w.c().cancel(&id);
    fails!(call(1, 5, 1, &s, later, expiry), Error::ScriptUsed);

    let mut p2tr = [7u8; 34];
    (p2tr[0], p2tr[1]) = (0x51, 0x20);
    let mut p2sh = [7u8; 23];
    (p2sh[0], p2sh[1], p2sh[22]) = (0xa9, 0x14, 0x87);
    let mut p2pkh = [7u8; 25];
    (p2pkh[0], p2pkh[1], p2pkh[2], p2pkh[23], p2pkh[24]) = (0x76, 0xa9, 0x14, 0x88, 0xac);
    for s in [&p2tr[..], &p2sh, &p2pkh] {
        assert!(call(1, 5, 1, s, later, expiry).is_ok());
    }
    assert_eq!(w.c().puts(&0, &50).len(), 4);
    assert_eq!(w.c().puts(&3, &1).get(0).unwrap().id, 3);
}

#[test]
fn a_recipient_that_cannot_take_cash_gets_a_credit() {
    let mut w = World::new();
    let (writer, holder) = (w.actors[0].clone(), w.actors[1].clone());
    let id = w.write(0, 1, w.height() + 30);
    w.freeze(&writer, true);
    w.c().buy(&id, &holder);
    assert_eq!(w.c().credit(&writer), 20);
    let at = w.pay(&[(1000, &script(1))]);
    w.mine(MIN_CONF);
    w.freeze(&holder, true);
    assert_eq!(w.try_exercise(id, at), Ok(()));
    assert_eq!(w.c().credit(&holder), 500);
    assert_eq!(w.balance(&w.puts.clone()), 520);
    assert!(w.c().try_withdraw(&holder).is_err());
    assert_eq!(w.c().credit(&holder), 500);
    w.freeze(&holder, false);
    assert_eq!(w.c().withdraw(&holder), 500);
    assert_eq!(w.balance(&holder), FUNDS - 20 + 500);
    fails!(w.c().try_withdraw(&holder), Error::NothingToWithdraw);
}

#[test]
fn signatures_are_required_where_money_leaves_someone() {
    let w = World::new();
    let id = w.write(0, 1, w.height() + 30);
    w.env.set_auths(&[]);
    assert!(w.c().try_buy(&id, &w.actors[1]).is_err());
    assert!(w.c().try_cancel(&id).is_err());
    assert!(w
        .c()
        .try_write(
            &w.actors[0],
            &1,
            &5,
            &1,
            &Bytes::from_slice(&w.env, &script(2)),
            &(w.now() + 10),
            &(w.height() + 20),
        )
        .is_err());
    assert!(w.c().try_withdraw(&w.actors[0]).is_err());
    assert_eq!(w.c().put(&id).status, Status::Open);
}

// ---- audit findings F-02 to F-05 ----

/// A payment to script 1 among many other outputs, as an exchange batch pays.
fn batch(outputs: u16) -> List<u8> {
    let mut t = vec![2, 0, 0, 0, 1];
    t.extend_from_slice(&[9; 36]);
    t.extend_from_slice(&[0, 0xff, 0xff, 0xff, 0xff, 0xfd]);
    t.extend_from_slice(&outputs.to_le_bytes());
    for i in 0..outputs {
        let s = script(if i + 1 == outputs { 1 } else { 2 });
        t.extend_from_slice(&1000u64.to_le_bytes());
        t.push(s.len() as u8);
        t.extend_from_slice(&s);
    }
    t.extend_from_slice(&[0; 4]);
    t
}

#[test]
fn a_payment_inside_a_large_batch_counts_within_the_memory_limit() {
    let mut w = World::new();
    let id = w.write(0, 1, w.height() + 30);
    w.c().buy(&id, &w.actors[1]);
    let tx = batch(3700);
    assert!(tx.len() > 100 * 1024);
    w.pending.push(tx);
    let at = At(w.chain.len(), 1);
    w.mine(MIN_CONF);
    w.env.cost_estimate().budget().reset_unlimited();
    assert_eq!(w.try_exercise(id, at), Ok(()));
    // the network's limit for one transaction
    assert!(w.env.cost_estimate().budget().memory_bytes_cost() < 41_943_040);
}

#[test]
fn a_block_that_replaced_the_tip_after_the_purchase_counts() {
    let mut w = World::new();
    w.mine(1);
    let id = w.write(0, 1, w.height() + 30);
    w.c().buy(&id, &w.actors[1]);
    w.wait(30);
    // the block at bought_height is replaced, and the payment is in the new one
    w.chain.pop();
    let at = w.pay(&[(1000, &script(1))]);
    w.mine(MIN_CONF);
    assert_eq!(w.chain[at.0].height, w.c().put(&id).bought_height);
    assert_eq!(w.try_exercise(id, at), Ok(()));
}

#[test]
fn a_block_that_was_replaced_before_the_purchase_does_not_count() {
    let mut w = World::new();
    w.mine(1);
    w.chain.pop();
    let at = w.pay(&[(1000, &script(1))]);
    w.mine(MIN_CONF);
    let id = w.write(0, 1, w.height() + 30);
    w.c().buy(&id, &w.actors[1]);
    assert_eq!(w.try_exercise(id, at), err(Error::BlockBeforePurchase));
}

#[test]
fn a_copied_script_neither_blocks_the_writer_nor_takes_the_holders_payment() {
    let mut w = World::new();
    // a stranger copies the script first
    let copy = w.write(2, 1, w.height() + 30);
    let real = w.write(0, 1, w.height() + 30);
    w.c().buy(&copy, &w.actors[2]);
    w.c().buy(&real, &w.actors[1]);
    let at = w.pay(&[(1000, &script(1))]);
    w.mine(MIN_CONF);
    // the copy settles the stranger's own money, and the real put still pays
    assert_eq!(w.try_exercise(copy, at), Ok(()));
    assert_eq!(w.try_exercise(real, at), Ok(()));
    assert_eq!(w.balance(&w.actors[1]), FUNDS - 20 + 500);
}

#[test]
fn open_strikes_past_the_cap_need_more_confirmations_up_to_a_limit() {
    let mut w = World::new();
    let (writer, holder) = (w.actors[0].clone(), w.actors[1].clone());
    StellarAssetClient::new(&w.env, &w.cash).mint(&writer, &(CAP * 400));
    let put = |w: &World, n: u8, strike: i128| {
        w.c().write(
            &writer,
            &1000,
            &strike,
            &1,
            &Bytes::from_slice(&w.env, &script(n)),
            &(w.now() + 100_000),
            &(w.height() + 20),
        )
    };
    let first = put(&w, 2, CAP);
    let second = put(&w, 1, 500);
    let too_big = put(&w, 3, CAP * i128::from(MAX_TENOR / 2 / MIN_CONF));
    w.c().buy(&first, &holder);
    w.c().buy(&second, &holder);
    fails!(w.c().try_buy(&too_big, &holder), Error::CapExceeded);
    let at = w.pay(&[(1000, &script(1))]);
    w.mine(MIN_CONF);
    assert_eq!(w.try_exercise(second, at), code(HeaderError::TooFewConfirmations as u32));
    w.mine(MIN_CONF);
    // past expiry by min_conf, but this put waits for twice that
    w.mine(20 + MIN_CONF - 2 * MIN_CONF);
    fails!(w.c().try_start_reclaim(&second), Error::NotExpired);
    assert_eq!(w.try_exercise(second, at), Ok(()));
}

// ---- random operation sequences against a model of the money ----

#[derive(Debug, Clone)]
enum Op {
    Write { writer: usize, script: u8, strike: i128, premium: i128, sell_in: u64, expiry: u32 },
    Cancel(usize),
    Buy(usize, usize),
    Pay(usize, bool),
    Mine(u32),
    /// mine until this put can be reclaimed
    Expire(usize),
    Wait(u64),
    Exercise(usize, usize),
    StartReclaim(usize),
    Reclaim(usize),
    Freeze(usize, bool),
    Withdraw(usize),
}

fn ops() -> impl Strategy<Value = List<Op>> {
    let id = 0usize..6;
    let actor = 0usize..3;
    let op = prop_oneof![
        4 => (actor.clone(), 0u8..12, 100i128..6000, 1i128..50, 100u64..200_000, 0u32..36).prop_map(
            |(writer, script, strike, premium, sell_in, expiry)| {
                Op::Write { writer, script, strike, premium, sell_in, expiry }
            }
        ),
        1 => id.clone().prop_map(Op::Cancel),
        5 => (id.clone(), actor.clone()).prop_map(|(p, a)| Op::Buy(p, a)),
        4 => (id.clone(), prop::bool::weighted(0.8)).prop_map(|(p, full)| Op::Pay(p, full)),
        4 => (1u32..28).prop_map(Op::Mine),
        3 => id.clone().prop_map(Op::Expire),
        3 => prop_oneof![1 => Just(100u64), 1 => Just(8000), 3 => Just(CHALLENGE)].prop_map(Op::Wait),
        5 => (id.clone(), 0usize..4).prop_map(|(p, k)| Op::Exercise(p, k)),
        5 => id.clone().prop_map(Op::StartReclaim),
        5 => id.clone().prop_map(Op::Reclaim),
        1 => (actor.clone(), any::<bool>()).prop_map(|(a, f)| Op::Freeze(a, f)),
        1 => actor.clone().prop_map(Op::Withdraw),
    ];
    prop::collection::vec(op, 20..90)
}

#[derive(Clone)]
struct Model {
    writer: usize,
    holder: usize,
    script: u8,
    strike: i128,
    premium: i128,
    sell_by: u64,
    expiry: u32,
    bought: u32,
    reclaim_at: u64,
    conf: u32,
    status: Status,
    /// every mined transaction that pays this put's script, and whether in full
    payments: List<(At, bool)>,
}

#[derive(Default)]
struct Seen {
    exercised: Cell<u32>,
    late_exercise: Cell<u32>,
    reclaimed: Cell<u32>,
    refused_reclaim: Cell<u32>,
    credited: Cell<u32>,
}

fn bump(c: &Cell<u32>) {
    c.set(c.get() + 1);
}

fn run(ops: List<Op>, seen: &Seen) -> Result<(), TestCaseError> {
    let mut w = World::new();
    let mut puts: List<Model> = List::new();
    let mut money = [FUNDS; 3];
    let mut credit = [0i128; 3];
    let mut frozen = [false; 3];

    // money paid out goes to the wallet, or to a credit when frozen
    macro_rules! pay {
        ($who:expr, $amount:expr) => {{
            if frozen[$who] {
                credit[$who] += $amount;
                bump(&seen.credited);
            } else {
                money[$who] += $amount;
            }
        }};
    }

    for op in ops {
        // an index past the newest put means the newest one
        let last = puts.len().saturating_sub(1);
        let op = match op {
            Op::Cancel(i) => Op::Cancel(i.min(last)),
            Op::Buy(i, a) => Op::Buy(i.min(last), a),
            Op::Pay(i, f) => Op::Pay(i.min(last), f),
            Op::Exercise(i, k) => Op::Exercise(i.min(last), k),
            Op::StartReclaim(i) => Op::StartReclaim(i.min(last)),
            Op::Reclaim(i) => Op::Reclaim(i.min(last)),
            Op::Expire(i) => Op::Expire(i.min(last)),
            other => other,
        };
        match op {
            Op::Write { writer, script: s, strike, premium, sell_in, expiry } => {
                let used = puts.iter().any(|p| p.script == s && p.writer == writer);
                let sell_by = w.now() + sell_in;
                let expiry = w.height() + expiry;
                let got = w.c().try_write(
                    &w.actors[writer],
                    &1000,
                    &strike,
                    &premium,
                    &Bytes::from_slice(&w.env, &script(s)),
                    &sell_by,
                    &expiry,
                );
                let ok = !used && expiry > w.height() && !frozen[writer] && money[writer] >= strike;
                prop_assert_eq!(got.is_ok(), ok, "write");
                if ok {
                    money[writer] -= strike;
                    puts.push(Model {
                        writer,
                        holder: 0,
                        script: s,
                        strike,
                        premium,
                        sell_by,
                        expiry,
                        bought: 0,
                        reclaim_at: 0,
                        conf: 0,
                        status: Status::Open,
                        payments: List::new(),
                    });
                }
            }
            Op::Cancel(i) if i < puts.len() => {
                let ok = puts[i].status == Status::Open;
                prop_assert_eq!(w.c().try_cancel(&(i as u64 + 1)).is_ok(), ok, "cancel");
                if ok {
                    puts[i].status = Status::Cancelled;
                    pay!(puts[i].writer, puts[i].strike);
                }
            }
            Op::Buy(i, a) if i < puts.len() => {
                let p = puts[i].clone();
                let open: i128 =
                    puts.iter().filter(|x| x.status == Status::Sold).map(|x| x.strike).sum();
                let tip = w.chain.last().unwrap();
                let ok = p.status == Status::Open
                    && w.now() <= p.sell_by
                    && w.now().saturating_sub(tip.time as u64) <= MAX_TIP_AGE
                    && p.expiry >= tip.height + MIN_EXPIRY
                    && !frozen[a]
                    && money[a] >= p.premium;
                let got = w.c().try_buy(&(i as u64 + 1), &w.actors[a]);
                prop_assert_eq!(got.is_ok(), ok, "buy");
                if ok {
                    money[a] -= p.premium;
                    pay!(p.writer, p.premium);
                    puts[i].holder = a;
                    puts[i].bought = w.height();
                    puts[i].conf = MIN_CONF * ((open + p.strike - 1) / CAP + 1) as u32;
                    puts[i].status = Status::Sold;
                }
            }
            Op::Pay(i, full) if i < puts.len() => {
                let amount = if full { 1000 } else { 999 };
                let at = w.pay(&[(amount, &script(puts[i].script))]);
                puts[i].payments.push((at, full));
            }
            Op::Mine(n) => w.mine(n),
            Op::Expire(i) if i < puts.len() => {
                let short = (puts[i].expiry + puts[i].conf.max(MIN_CONF)).saturating_sub(w.height());
                if short > 0 {
                    w.mine(short);
                }
            }
            Op::Wait(s) => w.wait(s),
            Op::Exercise(i, k) if i < puts.len() => {
                let p = puts[i].clone();
                let mined: List<(At, bool)> =
                    p.payments.iter().copied().filter(|(at, _)| at.0 < w.chain.len()).collect();
                if mined.is_empty() {
                    continue;
                }
                let (at, full) = mined[k % mined.len()];
                let height = w.chain[at.0].height;
                let expect = if p.status != Status::Sold {
                    err(Error::NotSold)
                } else if height <= p.bought {
                    err(Error::BlockBeforePurchase)
                } else if height > p.expiry {
                    err(Error::BlockAfterExpiry)
                } else if w.height() - height + 1 < p.conf {
                    code(HeaderError::TooFewConfirmations as u32)
                } else if !full {
                    err(Error::NoPayment)
                } else {
                    Ok(())
                };
                prop_assert_eq!(w.try_exercise(i as u64 + 1, at), expect, "exercise");
                if expect.is_ok() {
                    bump(&seen.exercised);
                    if p.reclaim_at != 0 {
                        bump(&seen.late_exercise);
                    }
                    puts[i].status = Status::Exercised;
                    pay!(p.holder, p.strike);
                }
            }
            Op::StartReclaim(i) if i < puts.len() => {
                let ok = puts[i].status == Status::Sold
                    && puts[i].reclaim_at == 0
                    && w.height() >= puts[i].expiry + puts[i].conf;
                let got = w.c().try_start_reclaim(&(i as u64 + 1));
                prop_assert_eq!(got.is_ok(), ok, "start_reclaim");
                if ok {
                    puts[i].reclaim_at = w.now() + CHALLENGE;
                }
            }
            Op::Reclaim(i) if i < puts.len() => {
                let p = &puts[i];
                let ok = p.status == Status::Sold && p.reclaim_at != 0 && w.now() >= p.reclaim_at;
                let got = w.c().try_reclaim(&(i as u64 + 1));
                prop_assert_eq!(got.is_ok(), ok, "reclaim");
                if ok {
                    bump(&seen.reclaimed);
                    puts[i].status = Status::Reclaimed;
                    pay!(puts[i].writer, puts[i].strike);
                } else if p.reclaim_at != 0 && p.status == Status::Sold {
                    bump(&seen.refused_reclaim);
                }
            }
            Op::Freeze(a, f) => {
                w.freeze(&w.actors[a], f);
                frozen[a] = f;
            }
            Op::Withdraw(a) => {
                let ok = credit[a] > 0 && !frozen[a];
                prop_assert_eq!(w.c().try_withdraw(&w.actors[a]).is_ok(), ok, "withdraw");
                if ok {
                    money[a] += credit[a];
                    credit[a] = 0;
                }
            }
            _ => {}
        }

        // every actor holds exactly what the model says: only a holder ever
        // receives a strike, and each put pays out once
        for a in 0..3 {
            prop_assert_eq!(w.balance(&w.actors[a]), money[a]);
            prop_assert_eq!(w.c().credit(&w.actors[a]), credit[a]);
        }
        let locked: i128 = puts
            .iter()
            .filter(|p| matches!(p.status, Status::Open | Status::Sold))
            .map(|p| p.strike)
            .sum();
        prop_assert_eq!(w.balance(&w.puts), locked + credit.iter().sum::<i128>());
        let open: i128 = puts.iter().filter(|p| p.status == Status::Sold).map(|p| p.strike).sum();
        prop_assert_eq!(w.c().open_strike(), open);
        // a forged branch of k * MIN_CONF blocks can never settle more than k caps
        for k in 1..=6 {
            let within: i128 = puts
                .iter()
                .filter(|p| p.status == Status::Sold && p.conf <= k * MIN_CONF)
                .map(|p| p.strike)
                .sum();
            prop_assert!(within <= k as i128 * CAP);
        }
    }
    Ok(())
}

#[test]
fn random_operation_sequences_hold_the_invariants() {
    let seed = *b"hardfloor-puts-money-model-00001";
    let mut runner = TestRunner::new_with_rng(
        Config { cases: 300, failure_persistence: None, ..Config::default() },
        TestRng::from_seed(RngAlgorithm::ChaCha, &seed),
    );
    let seen = Seen::default();
    runner.run(&ops(), |ops| run(ops, &seen)).unwrap();
    // the run is only worth something if the money paths were reached
    let counts = [
        ("exercised", seen.exercised.get()),
        ("exercised after start_reclaim", seen.late_exercise.get()),
        ("reclaimed", seen.reclaimed.get()),
        ("reclaim refused in challenge", seen.refused_reclaim.get()),
        ("paid as credit", seen.credited.get()),
    ];
    std::println!("{counts:?}");
    for (name, n) in counts {
        assert!(n >= 3, "{name} reached only {n} times");
    }
}

/// No price feed: over a whole life, a put asks only the header chain about
/// blocks and only the cash token to move money. There is no third contract and
/// no other question a price could come through.
#[test]
fn a_put_calls_nothing_but_the_headers_and_the_cash() {
    use soroban_sdk::xdr::{ContractEventBody, ScVal};
    use std::collections::BTreeSet;
    use std::string::{String, ToString};

    let mut w = World::new();
    let mut seen: BTreeSet<(String, String)> = BTreeSet::new();
    let named = |w: &World, id: &[u8]| {
        for (name, a) in [("headers", &w.headers), ("cash", &w.cash), ("puts", &w.puts)] {
            let Ok(soroban_sdk::xdr::ScAddress::Contract(c)) = a.clone().try_into() else { continue };
            if c.0 .0 == *id {
                return name.to_string();
            }
        }
        "another contract".to_string()
    };
    let mut note = |w: &World| {
        for e in w.env.host().get_diagnostic_events().unwrap().0 {
            let ContractEventBody::V0(body) = e.event.body;
            let [ScVal::Symbol(kind), ScVal::Bytes(callee), ScVal::Symbol(name)] = body.topics.as_slice() else { continue };
            if kind.0.to_string() == "fn_call" {
                seen.insert((named(w, callee.as_slice()), name.0.to_string()));
            }
        }
    };

    let cancelled = w.write(0, 1, w.height() + 30);
    note(&w);
    w.c().cancel(&cancelled);
    note(&w);
    let (id, at) = {
        let id = w.write(0, 2, w.height() + 10);
        w.c().buy(&id, &w.actors[1]);
        note(&w);
        let at = w.pay(&[(1000, &script(2))]);
        w.mine(MIN_CONF);
        (id, at)
    };
    w.try_exercise(id, at).unwrap();
    note(&w);
    let unpaid = w.write(0, 3, w.height() + 10);
    w.c().buy(&unpaid, &w.actors[1]);
    w.mine(10 + MIN_CONF);
    w.c().start_reclaim(&unpaid);
    note(&w);
    w.wait(CHALLENGE);
    w.c().reclaim(&unpaid);
    note(&w);

    let entry = ["buy", "cancel", "exercise", "reclaim", "start_reclaim", "write"].map(|f| ("puts", f));
    let asked = [("cash", "transfer"), ("headers", "tip"), ("headers", "verify")];
    let want: BTreeSet<_> = entry.iter().chain(&asked).map(|(c, f)| (c.to_string(), f.to_string())).collect();
    assert_eq!(seen, want);
}

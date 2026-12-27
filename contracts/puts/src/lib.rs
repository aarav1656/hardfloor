#![no_std]
//! Cash-secured puts on native BTC, settled by proof of a real Bitcoin payment.
//! No price feed, no custody of BTC, no admin and no upgrade.
//!
//! The writer locks the strike. The holder pays a premium, and to exercise
//! sends the coins to the writer's own Bitcoin script. A proof of that payment,
//! checked by the `headers` contract, pays the strike to the holder.
//!
//! What `max_open_strike` has to stay under: taking a strike with a payment
//! that never happened needs `min_conf` blocks of mainnet proof of work on a
//! branch this chain adopts, which the real chain overtakes once it is relayed.
//! At 6 confirmations and a 3.125 BTC subsidy that forgoes 18.75 BTC. If nobody
//! has relayed for so long that the branch can cross a retarget, its difficulty
//! can be at most 4 times lower, so never less than 4.6875 BTC. A cap of 10,000
//! USDC is under that at any price above 2,134 USD per BTC, and above 4,267 USD
//! after the subsidy halves at block 1,050,000.
//!
//! The cap is the price of one step, not a ceiling on the market: each further
//! cap's worth of open strikes needs `min_conf` more blocks, so a forged branch
//! of k * `min_conf` blocks settles at most k caps.

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    panic_with_error, token::TokenClient, Address, Bytes, BytesN, Env, Vec,
};

/// Longest time from purchase to expiry, in blocks. It keeps every block a
/// holder can prove inside the headers that `headers` retains.
pub const MAX_TENOR: u32 = 4320;
const PAGE: u32 = 20;
const DAY: u32 = 17_280;
const LIVE_EXTEND: u32 = 120 * DAY;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    BadAmount = 101,
    BadScript = 102,
    ScriptUsed = 103,
    BadExpiry = 104,
    NotFound = 105,
    NotOpen = 106,
    NotSold = 107,
    SaleClosed = 108,
    StaleTip = 109,
    ExpiryTooSoon = 110,
    ExpiryTooFar = 111,
    CapExceeded = 112,
    BlockBeforePurchase = 113,
    BlockAfterExpiry = 114,
    NoPayment = 115,
    OutpointUsed = 116,
    NotExpired = 117,
    ReclaimStarted = 118,
    ReclaimNotStarted = 119,
    ChallengeOpen = 120,
    NothingToWithdraw = 121,
    /// constructor only
    BadConfig = 122,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Status {
    Open = 0,
    Sold = 1,
    Exercised = 2,
    Reclaimed = 3,
    Cancelled = 4,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Put {
    pub id: u64,
    pub writer: Address,
    pub holder: Option<Address>,
    pub sats: u64,
    pub strike: i128,
    pub premium: i128,
    pub btc_script: Bytes,
    pub sell_by: u64,
    pub expiry_height: u32,
    pub bought_height: u32,
    pub bought_at: u64,
    /// confirmations a payment needs, set by buy
    pub conf: u32,
    pub reclaim_at: u64,
    pub status: Status,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub cash: Address,
    pub headers: Address,
    pub min_conf: u32,
    pub max_tip_age_secs: u64,
    pub min_expiry_blocks: u32,
    pub max_open_strike: i128,
    pub challenge_secs: u64,
}

// The parts of the `headers` contract this one calls.
#[contracttype]
#[derive(Clone)]
pub struct Tip {
    pub height: u32,
    pub hash: BytesN<32>,
    pub time: u32,
    pub work: u128,
}

#[contracttype]
#[derive(Clone)]
pub struct TxOut {
    pub value: u64,
    pub script: Bytes,
}

#[contracttype]
#[derive(Clone)]
pub struct TxInfo {
    pub txid: BytesN<32>,
    pub height: u32,
    pub confirmations: u32,
    pub outputs: Vec<TxOut>,
}

#[contracttype]
#[derive(Clone)]
pub struct HeaderInfo {
    pub height: u32,
    pub hash: BytesN<32>,
    pub merkle_root: BytesN<32>,
    pub time: u32,
    pub bits: u32,
    pub work: u128,
    pub first_seen: u64,
}

#[contractclient(name = "HeadersClient")]
pub trait HeadersInterface {
    fn tip(env: Env) -> Tip;
    fn header(env: Env, height: u32) -> HeaderInfo;
    fn verify(
        env: Env,
        tx: Bytes,
        branch: Vec<BytesN<32>>,
        pos: u32,
        height: u32,
        coinbase: Bytes,
        coinbase_branch: Vec<BytesN<32>>,
        min_conf: u32,
    ) -> TxInfo;
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Config,
    Count,
    OpenStrike,
    Put(u64),
    Script(Address, Bytes),
    Outpoint(Address, BytesN<32>, u32),
    Credit(Address),
}

#[contractevent(topics = ["written"])]
pub struct Written {
    #[topic]
    pub id: u64,
    pub writer: Address,
    pub strike: i128,
    pub sats: u64,
}

#[contractevent(topics = ["cancelled"])]
pub struct Cancelled {
    #[topic]
    pub id: u64,
}

#[contractevent(topics = ["bought"])]
pub struct Bought {
    #[topic]
    pub id: u64,
    pub holder: Address,
    pub height: u32,
}

#[contractevent(topics = ["exercised"])]
pub struct Exercised {
    #[topic]
    pub id: u64,
    pub holder: Address,
    pub txid: BytesN<32>,
    pub vout: u32,
    pub height: u32,
}

#[contractevent(topics = ["reclaim_started"])]
pub struct ReclaimStarted {
    #[topic]
    pub id: u64,
    pub reclaim_at: u64,
}

#[contractevent(topics = ["reclaimed"])]
pub struct Reclaimed {
    #[topic]
    pub id: u64,
    pub writer: Address,
}

#[contractevent(topics = ["credited"])]
pub struct Credited {
    #[topic]
    pub who: Address,
    pub amount: i128,
}

#[contractevent(topics = ["withdrawn"])]
pub struct Withdrawn {
    #[topic]
    pub who: Address,
    pub amount: i128,
}

fn config(env: &Env) -> Config {
    env.storage().instance().get(&Key::Config).unwrap()
}

fn live(env: &Env) {
    env.storage().instance().extend_ttl(LIVE_EXTEND - 30 * DAY, LIVE_EXTEND);
}

fn save<V: soroban_sdk::IntoVal<Env, soroban_sdk::Val>>(env: &Env, key: &Key, value: &V) {
    let store = env.storage().persistent();
    store.set(key, value);
    store.extend_ttl(key, LIVE_EXTEND - 30 * DAY, LIVE_EXTEND);
}

fn load(env: &Env, id: u64) -> Put {
    match env.storage().persistent().get(&Key::Put(id)) {
        Some(p) => p,
        None => panic_with_error!(env, Error::NotFound),
    }
}

fn open_strike(env: &Env) -> i128 {
    env.storage().instance().get(&Key::OpenStrike).unwrap_or(0)
}

fn credit_of(env: &Env, who: &Address) -> i128 {
    env.storage().persistent().get(&Key::Credit(who.clone())).unwrap_or(0)
}

/// Sends cash. If the recipient cannot take it (no trustline, frozen), it is
/// recorded as theirs so the other side is never blocked.
fn pay(env: &Env, to: &Address, amount: i128) {
    let cash = TokenClient::new(env, &config(env).cash);
    let sent = cash.try_transfer(&env.current_contract_address(), to, &amount);
    if !matches!(sent, Ok(Ok(()))) {
        save(env, &Key::Credit(to.clone()), &(credit_of(env, to) + amount));
        Credited { who: to.clone(), amount }.publish(env);
    }
}

fn pull(env: &Env, from: &Address, amount: i128) {
    TokenClient::new(env, &config(env).cash).transfer(from, &env.current_contract_address(), &amount);
}

/// P2WPKH, P2TR, P2SH or P2PKH, byte for byte.
fn standard(script: &Bytes) -> bool {
    let n = script.len();
    let at = |i: u32| script.get(i).unwrap_or(0);
    match n {
        22 => at(0) == 0x00 && at(1) == 0x14,
        34 => at(0) == 0x51 && at(1) == 0x20,
        23 => at(0) == 0xa9 && at(1) == 0x14 && at(22) == 0x87,
        25 => at(0) == 0x76 && at(1) == 0xa9 && at(2) == 0x14 && at(23) == 0x88 && at(24) == 0xac,
        _ => false,
    }
}

#[contract]
pub struct Puts;

#[contractimpl]
impl Puts {
    pub fn __constructor(
        env: Env,
        cash: Address,
        headers: Address,
        min_conf: u32,
        max_tip_age_secs: u64,
        min_expiry_blocks: u32,
        max_open_strike: i128,
        challenge_secs: u64,
    ) {
        if min_conf == 0 || min_expiry_blocks == 0 || min_expiry_blocks > MAX_TENOR || max_open_strike <= 0 || challenge_secs == 0 {
            panic_with_error!(&env, Error::BadConfig);
        }
        let config = Config {
            cash,
            headers,
            min_conf,
            max_tip_age_secs,
            min_expiry_blocks,
            max_open_strike,
            challenge_secs,
        };
        env.storage().instance().set(&Key::Config, &config);
        live(&env);
    }

    /// The writer offers to buy `sats` for `strike` and locks it now.
    pub fn write(
        env: Env,
        writer: Address,
        sats: u64,
        strike: i128,
        premium: i128,
        btc_script: Bytes,
        sell_by: u64,
        expiry_height: u32,
    ) -> u64 {
        writer.require_auth();
        if sats == 0 || strike <= 0 || premium <= 0 {
            panic_with_error!(&env, Error::BadAmount);
        }
        if !standard(&btc_script) {
            panic_with_error!(&env, Error::BadScript);
        }
        let script_key = Key::Script(writer.clone(), btc_script.clone());
        if env.storage().persistent().has(&script_key) {
            panic_with_error!(&env, Error::ScriptUsed);
        }
        let tip = HeadersClient::new(&env, &config(&env).headers).tip();
        if sell_by <= env.ledger().timestamp() || expiry_height <= tip.height {
            panic_with_error!(&env, Error::BadExpiry);
        }
        live(&env);
        let id = Self::count(env.clone()) + 1;
        env.storage().instance().set(&Key::Count, &id);
        save(&env, &script_key, &id);
        let put = Put {
            id,
            writer: writer.clone(),
            holder: None,
            sats,
            strike,
            premium,
            btc_script,
            sell_by,
            expiry_height,
            bought_height: 0,
            bought_at: 0,
            conf: 0,
            reclaim_at: 0,
            status: Status::Open,
        };
        save(&env, &Key::Put(id), &put);
        pull(&env, &writer, strike);
        Written { id, writer, strike, sats }.publish(&env);
        id
    }

    /// The writer takes back an unsold offer.
    pub fn cancel(env: Env, id: u64) {
        let mut put = load(&env, id);
        put.writer.require_auth();
        if put.status != Status::Open {
            panic_with_error!(&env, Error::NotOpen);
        }
        live(&env);
        put.status = Status::Cancelled;
        save(&env, &Key::Put(id), &put);
        pay(&env, &put.writer, put.strike);
        Cancelled { id }.publish(&env);
    }

    pub fn buy(env: Env, id: u64, holder: Address) {
        holder.require_auth();
        let mut put = load(&env, id);
        if put.status != Status::Open {
            panic_with_error!(&env, Error::NotOpen);
        }
        let c = config(&env);
        let now = env.ledger().timestamp();
        if now > put.sell_by {
            panic_with_error!(&env, Error::SaleClosed);
        }
        // block time, not relay time: an old chain relayed just now is still old
        let tip = HeadersClient::new(&env, &c.headers).tip();
        if now.saturating_sub(tip.time as u64) > c.max_tip_age_secs {
            panic_with_error!(&env, Error::StaleTip);
        }
        if put.expiry_height < tip.height.saturating_add(c.min_expiry_blocks) {
            panic_with_error!(&env, Error::ExpiryTooSoon);
        }
        if put.expiry_height > tip.height.saturating_add(MAX_TENOR) {
            panic_with_error!(&env, Error::ExpiryTooFar);
        }
        let open = open_strike(&env).saturating_add(put.strike);
        // each further cap's worth of open strikes needs min_conf more blocks, so
        // a forged branch never pays more than one cap per min_conf blocks
        let steps = u32::try_from((open - 1) / c.max_open_strike + 1).unwrap_or(u32::MAX);
        put.conf = c.min_conf.saturating_mul(steps);
        if put.conf > MAX_TENOR / 2 {
            panic_with_error!(&env, Error::CapExceeded);
        }
        live(&env);
        env.storage().instance().set(&Key::OpenStrike, &open);
        put.holder = Some(holder.clone());
        put.bought_height = tip.height;
        put.bought_at = now;
        put.status = Status::Sold;
        save(&env, &Key::Put(id), &put);
        pull(&env, &holder, put.premium);
        pay(&env, &put.writer, put.premium);
        Bought { id, holder, height: tip.height }.publish(&env);
    }

    /// Anyone may submit the proof. The strike goes to the recorded holder.
    pub fn exercise(
        env: Env,
        id: u64,
        tx: Bytes,
        branch: Vec<BytesN<32>>,
        pos: u32,
        height: u32,
        coinbase: Bytes,
        coinbase_branch: Vec<BytesN<32>>,
    ) {
        let mut put = load(&env, id);
        let Some(holder) = put.holder.clone().filter(|_| put.status == Status::Sold) else {
            panic_with_error!(&env, Error::NotSold)
        };
        if height > put.expiry_height {
            panic_with_error!(&env, Error::BlockAfterExpiry);
        }
        let headers = HeadersClient::new(&env, &config(&env).headers);
        // a block that joined the best chain after the purchase replaced an older one
        if height <= put.bought_height && headers.header(&height).first_seen <= put.bought_at {
            panic_with_error!(&env, Error::BlockBeforePurchase);
        }
        let info = headers.verify(
            &tx,
            &branch,
            &pos,
            &height,
            &coinbase,
            &coinbase_branch,
            &put.conf,
        );
        let mut spent = false;
        let mut found = None;
        for (vout, out) in info.outputs.iter().enumerate() {
            if out.value < put.sats || out.script != put.btc_script {
                continue;
            }
            let key = Key::Outpoint(put.writer.clone(), info.txid.clone(), vout as u32);
            if env.storage().persistent().has(&key) {
                spent = true;
                continue;
            }
            found = Some((vout as u32, key));
            break;
        }
        let Some((vout, key)) = found else {
            panic_with_error!(&env, if spent { Error::OutpointUsed } else { Error::NoPayment })
        };
        live(&env);
        save(&env, &key, &id);
        env.storage().instance().set(&Key::OpenStrike, &(open_strike(&env) - put.strike));
        put.status = Status::Exercised;
        save(&env, &Key::Put(id), &put);
        pay(&env, &holder, put.strike);
        Exercised { id, holder, txid: info.txid, vout, height }.publish(&env);
    }

    /// Once the chain is past expiry, starts the challenge. A writer may have
    /// just relayed those headers, so the holder gets time to prove a payment.
    pub fn start_reclaim(env: Env, id: u64) {
        let mut put = load(&env, id);
        if put.status != Status::Sold {
            panic_with_error!(&env, Error::NotSold);
        }
        if put.reclaim_at != 0 {
            panic_with_error!(&env, Error::ReclaimStarted);
        }
        let c = config(&env);
        Self::require_expired(&env, &c, &put);
        live(&env);
        put.reclaim_at = env.ledger().timestamp() + c.challenge_secs;
        save(&env, &Key::Put(id), &put);
        ReclaimStarted { id, reclaim_at: put.reclaim_at }.publish(&env);
    }

    /// Returns the strike to the writer after the challenge.
    pub fn reclaim(env: Env, id: u64) {
        let mut put = load(&env, id);
        if put.status != Status::Sold {
            panic_with_error!(&env, Error::NotSold);
        }
        if put.reclaim_at == 0 {
            panic_with_error!(&env, Error::ReclaimNotStarted);
        }
        if env.ledger().timestamp() < put.reclaim_at {
            panic_with_error!(&env, Error::ChallengeOpen);
        }
        Self::require_expired(&env, &config(&env), &put);
        live(&env);
        env.storage().instance().set(&Key::OpenStrike, &(open_strike(&env) - put.strike));
        put.status = Status::Reclaimed;
        save(&env, &Key::Put(id), &put);
        pay(&env, &put.writer, put.strike);
        Reclaimed { id, writer: put.writer }.publish(&env);
    }

    pub fn withdraw(env: Env, who: Address) -> i128 {
        who.require_auth();
        let amount = credit_of(&env, &who);
        if amount == 0 {
            panic_with_error!(&env, Error::NothingToWithdraw);
        }
        live(&env);
        env.storage().persistent().remove(&Key::Credit(who.clone()));
        TokenClient::new(&env, &config(&env).cash).transfer(&env.current_contract_address(), &who, &amount);
        Withdrawn { who, amount }.publish(&env);
        amount
    }

    pub fn config(env: Env) -> Config {
        config(&env)
    }

    pub fn put(env: Env, id: u64) -> Put {
        load(&env, id)
    }

    pub fn count(env: Env) -> u64 {
        env.storage().instance().get(&Key::Count).unwrap_or(0)
    }

    pub fn puts(env: Env, start: u64, limit: u32) -> Vec<Put> {
        let mut out = Vec::new(&env);
        let from = start.max(1);
        let end = from.saturating_add(limit.min(PAGE) as u64);
        for id in from..end.min(Self::count(env.clone()) + 1) {
            out.push_back(load(&env, id));
        }
        out
    }

    pub fn open_strike(env: Env) -> i128 {
        open_strike(&env)
    }

    pub fn credit(env: Env, who: Address) -> i128 {
        credit_of(&env, &who)
    }

    pub fn script_used(env: Env, writer: Address, btc_script: Bytes) -> bool {
        env.storage().persistent().has(&Key::Script(writer, btc_script))
    }

    fn require_expired(env: &Env, c: &Config, put: &Put) {
        let tip = HeadersClient::new(env, &c.headers).tip();
        if tip.height < put.expiry_height.saturating_add(put.conf) {
            panic_with_error!(env, Error::NotExpired);
        }
    }
}

#[cfg(test)]
mod test;

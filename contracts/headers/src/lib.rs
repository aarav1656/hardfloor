#![no_std]
//! Bitcoin mainnet light client. No admin and no upgrade.
//!
//! The best chain is stored by height, 16 headers to an entry. Side branches
//! are kept by hash in temporary storage until they carry more work.

extern crate alloc;

pub mod btc;
#[cfg(any(test, feature = "testutils"))]
pub mod sim;

use alloc::collections::BTreeMap;
use alloc::vec::Vec as List;
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, Bytes,
    BytesN, Env, Vec, U256,
};

/// A branch may replace at most this many blocks.
pub const WINDOW: u32 = 144;
/// Best-chain headers stay at least this far behind the tip, in entries of 16.
/// The unit tests shrink it: a constructed chain cannot cross a retarget.
pub const RETAIN_CHUNKS: u32 = if cfg!(test) { 16 } else { 513 };
pub const CHUNK: u32 = 16;
const REC: usize = 100;
const CHUNK_BYTES: usize = REC * CHUNK as usize;
const MAX_FUTURE_SECS: u64 = 2 * 60 * 60;
const MAX_TX_BYTES: u32 = 120 * 1024;

const DAY: u32 = 17_280;
const LIVE_EXTEND: u32 = 120 * DAY;
const CHUNK_EXTEND: u32 = 90 * DAY;
const FORK_EXTEND: u32 = 30 * DAY;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    BadCheckpoint = 1,
    BadLength = 2,
    UnknownParent = 3,
    ForkTooDeep = 4,
    BadPow = 5,
    BadBits = 6,
    TimeTooOld = 7,
    TimeTooNew = 8,
    UnknownHeight = 9,
    TooFewConfirmations = 10,
    BadTxLength = 11,
    BadTx = 12,
    BadCoinbase = 13,
    BadProofDepth = 14,
    BadProof = 15,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Tip {
    pub height: u32,
    pub hash: BytesN<32>,
    pub time: u32,
    pub work: u128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct HeaderInfo {
    pub height: u32,
    pub hash: BytesN<32>,
    pub merkle_root: BytesN<32>,
    pub time: u32,
    pub bits: u32,
    pub work: u128,
    pub first_seen: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TxOut {
    pub value: u64,
    pub script: Bytes,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TxInfo {
    pub txid: BytesN<32>,
    pub height: u32,
    pub confirmations: u32,
    pub outputs: Vec<TxOut>,
}

#[contracttype]
#[derive(Clone)]
struct Fork {
    height: u32,
    prev: BytesN<32>,
    rec: BytesN<100>,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Tip,
    Checkpoint,
    Chunk(u32),
    Fork(BytesN<32>),
}

#[contractevent(topics = ["tip"])]
pub struct TipMoved {
    pub height: u32,
    pub hash: BytesN<32>,
    pub work: u128,
}

#[contractevent(topics = ["reorg"])]
pub struct Reorged {
    pub fork_height: u32,
    pub old_hash: BytesN<32>,
    pub new_hash: BytesN<32>,
}

#[derive(Clone, Copy, Default)]
struct Rec {
    hash: [u8; 32],
    root: [u8; 32],
    time: u32,
    bits: u32,
    epoch_start: u32,
    first_seen: u64,
    work: u128,
}

impl Rec {
    fn pack(&self) -> [u8; REC] {
        let mut b = [0u8; REC];
        b[..32].copy_from_slice(&self.hash);
        b[32..64].copy_from_slice(&self.root);
        b[64..68].copy_from_slice(&self.time.to_be_bytes());
        b[68..72].copy_from_slice(&self.bits.to_be_bytes());
        b[72..76].copy_from_slice(&self.epoch_start.to_be_bytes());
        b[76..84].copy_from_slice(&self.first_seen.to_be_bytes());
        b[84..].copy_from_slice(&self.work.to_be_bytes());
        b
    }

    fn unpack(b: &[u8]) -> Rec {
        let mut r = Rec::default();
        r.hash.copy_from_slice(&b[..32]);
        r.root.copy_from_slice(&b[32..64]);
        r.time = u32::from_be_bytes(b[64..68].try_into().unwrap());
        r.bits = u32::from_be_bytes(b[68..72].try_into().unwrap());
        r.epoch_start = u32::from_be_bytes(b[72..76].try_into().unwrap());
        r.first_seen = u64::from_be_bytes(b[76..84].try_into().unwrap());
        r.work = u128::from_be_bytes(b[84..100].try_into().unwrap());
        r
    }
}

/// Best-chain entries loaded during one call.
struct Chain<'a> {
    env: &'a Env,
    chunks: BTreeMap<u32, Option<([u8; CHUNK_BYTES], bool)>>,
}

impl<'a> Chain<'a> {
    fn new(env: &'a Env) -> Self {
        Chain { env, chunks: BTreeMap::new() }
    }

    fn load(&mut self, idx: u32) -> &mut Option<([u8; CHUNK_BYTES], bool)> {
        let env = self.env;
        self.chunks.entry(idx).or_insert_with(|| {
            env.storage().persistent().get::<Key, Bytes>(&Key::Chunk(idx)).map(|b| {
                let mut a = [0u8; CHUNK_BYTES];
                b.copy_into_slice(&mut a);
                (a, false)
            })
        })
    }

    fn get(&mut self, height: u32) -> Option<Rec> {
        let at = (height % CHUNK) as usize * REC;
        self.load(height / CHUNK).as_ref().map(|(a, _)| Rec::unpack(&a[at..at + REC]))
    }

    /// An entry that must exist: the chain between the retention floor and the tip.
    fn at(&mut self, height: u32) -> Rec {
        match self.get(height) {
            Some(r) => r,
            None => panic_with_error!(self.env, Error::UnknownHeight),
        }
    }

    fn set(&mut self, height: u32, rec: &Rec) {
        let at = (height % CHUNK) as usize * REC;
        let slot = self.load(height / CHUNK).get_or_insert(([0u8; CHUNK_BYTES], false));
        slot.0[at..at + REC].copy_from_slice(&rec.pack());
        slot.1 = true;
    }

    fn flush(&self) {
        let store = self.env.storage().persistent();
        for (idx, slot) in self.chunks.iter() {
            if let Some((a, true)) = slot {
                let key = Key::Chunk(*idx);
                store.set(&key, &Bytes::from_slice(self.env, a));
                store.extend_ttl(&key, CHUNK_EXTEND - DAY, CHUNK_EXTEND);
            }
        }
    }
}

fn sha256d(env: &Env, data: &Bytes) -> [u8; 32] {
    let first: Bytes = env.crypto().sha256(data).to_bytes().into();
    env.crypto().sha256(&first).to_bytes().to_array()
}

fn block_work(env: &Env, target: &[u8; 32]) -> u128 {
    let t = U256::from_be_bytes(env, &Bytes::from_array(env, target));
    let max = U256::from_be_bytes(env, &Bytes::from_array(env, &[0xff; 32]));
    let one = U256::from_u32(env, 1);
    // 2^256 / (target + 1), as Bitcoin Core computes it
    let work = max.sub(&t).div(&t.add(&one)).add(&one);
    work.to_u128().unwrap_or(u128::MAX)
}

fn median_of_11(mut times: [u32; 11]) -> u32 {
    times.sort_unstable();
    times[5]
}

fn tip(env: &Env) -> Tip {
    env.storage().instance().get(&Key::Tip).unwrap()
}

fn checkpoint(env: &Env) -> u32 {
    env.storage().instance().get(&Key::Checkpoint).unwrap()
}

fn live(env: &Env) {
    env.storage().instance().extend_ttl(LIVE_EXTEND - 30 * DAY, LIVE_EXTEND);
}

/// Where the first submitted header attaches: a best-chain height, followed by
/// stored side-branch blocks above it. The best chain is searched first, so a
/// block that was once on a side branch is never treated as one again.
fn attach(env: &Env, chain: &mut Chain, tip: &Tip, prev: &[u8; 32]) -> (u32, List<Rec>) {
    if *prev == tip.hash.to_array() {
        return (tip.height, List::new());
    }
    let floor = tip.height.saturating_sub(WINDOW).max(checkpoint(env));
    for h in (floor..tip.height).rev() {
        if chain.at(h).hash == *prev {
            return (h, List::new());
        }
    }
    let forks = env.storage().temporary();
    let mut side: List<Rec> = List::new();
    let mut want = *prev;
    while let Some(f) = forks.get::<Key, Fork>(&Key::Fork(BytesN::from_array(env, &want))) {
        side.push(Rec::unpack(&f.rec.to_array()));
        want = f.prev.to_array();
        let below = f.height - 1;
        if below < floor {
            panic_with_error!(env, Error::ForkTooDeep);
        }
        if below <= tip.height && chain.at(below).hash == want {
            side.reverse();
            return (below, side);
        }
    }
    panic_with_error!(env, Error::UnknownParent)
}

#[contract]
pub struct Headers;

#[contractimpl]
impl Headers {
    /// `checkpoint` is a block header anyone can compare with a Bitcoin node.
    /// `prev_times` are the timestamps of the 10 blocks before it, oldest first.
    pub fn __constructor(env: Env, checkpoint: Bytes, height: u32, epoch_start: u32, prev_times: Vec<u32>) {
        if checkpoint.len() != 80 || prev_times.len() != 10 || height < 10 {
            panic_with_error!(&env, Error::BadCheckpoint);
        }
        let mut h = [0u8; 80];
        checkpoint.copy_into_slice(&mut h);
        let time = btc::le32(&h[68..]);
        let bits = btc::le32(&h[72..]);
        let hash = sha256d(&env, &checkpoint);
        let mut reversed = hash;
        reversed.reverse();
        let pow = btc::target_from_bits(bits).is_some_and(|t| reversed <= t);
        let first_of_epoch = height % btc::RETARGET_BLOCKS == 0;
        if !pow || (first_of_epoch && epoch_start != time) {
            panic_with_error!(&env, Error::BadCheckpoint);
        }
        let mut chain = Chain::new(&env);
        for (i, t) in prev_times.iter().enumerate() {
            chain.set(height - 10 + i as u32, &Rec { time: t, ..Rec::default() });
        }
        let mut root = [0u8; 32];
        root.copy_from_slice(&h[36..68]);
        let rec = Rec { hash, root, time, bits, epoch_start, first_seen: env.ledger().timestamp(), work: 0 };
        chain.set(height, &rec);
        chain.flush();
        let store = env.storage().instance();
        store.set(&Key::Checkpoint, &height);
        store.set(&Key::Tip, &Tip { height, hash: BytesN::from_array(&env, &hash), time, work: 0 });
        live(&env);
    }

    /// Accepts 80-byte headers, each linked to the one before. Anyone may call.
    pub fn submit(env: Env, headers: Bytes) -> Tip {
        let len = headers.len();
        if len == 0 || len % 80 != 0 {
            panic_with_error!(&env, Error::BadLength);
        }
        let old = tip(&env);
        live(&env);
        let mut chain = Chain::new(&env);
        let mut header = [0u8; 80];
        headers.slice(0..80).copy_into_slice(&mut header);
        let mut prev = [0u8; 32];
        prev.copy_from_slice(&header[4..36]);
        let (mut base, mut side) = attach(&env, &mut chain, &old, &prev);
        let stored = side.len();
        let mut parent = match side.last() {
            Some(r) => *r,
            None => chain.at(base),
        };
        let now = env.ledger().timestamp();
        // bits, target and work change once per epoch
        let mut cache: Option<(u32, [u8; 32], u128)> = None;

        for i in 0..len / 80 {
            let raw = headers.slice(i * 80..i * 80 + 80);
            raw.copy_into_slice(&mut header);
            if header[4..36] != parent.hash {
                panic_with_error!(&env, Error::UnknownParent);
            }
            let hash = sha256d(&env, &raw);
            let height = base + side.len() as u32 + 1;
            if side.is_empty() && height <= old.height {
                let known = chain.at(height);
                if known.hash == hash {
                    base = height;
                    parent = known;
                    continue;
                }
            }
            let bits = btc::le32(&header[72..]);
            let first_of_epoch = height % btc::RETARGET_BLOCKS == 0;
            let expected = if first_of_epoch {
                btc::next_bits(parent.bits, parent.epoch_start, parent.time)
            } else {
                Some(parent.bits)
            };
            if expected != Some(bits) {
                panic_with_error!(&env, Error::BadBits);
            }
            let (target, work) = match cache {
                Some((b, t, w)) if b == bits => (t, w),
                _ => {
                    let Some(t) = btc::target_from_bits(bits) else {
                        panic_with_error!(&env, Error::BadBits)
                    };
                    let w = block_work(&env, &t);
                    cache = Some((bits, t, w));
                    (t, w)
                }
            };
            let mut reversed = hash;
            reversed.reverse();
            if reversed > target {
                panic_with_error!(&env, Error::BadPow);
            }

            let time = btc::le32(&header[68..]);
            let mut times = [0u32; 11];
            for (back, slot) in times.iter_mut().enumerate() {
                let h = height - 1 - back as u32;
                *slot = if h > base { side[(h - base - 1) as usize].time } else { chain.at(h).time };
            }
            if time <= median_of_11(times) {
                panic_with_error!(&env, Error::TimeTooOld);
            }
            if time as u64 > now + MAX_FUTURE_SECS {
                panic_with_error!(&env, Error::TimeTooNew);
            }

            let mut root = [0u8; 32];
            root.copy_from_slice(&header[36..68]);
            parent = Rec {
                hash,
                root,
                time,
                bits,
                epoch_start: if first_of_epoch { time } else { parent.epoch_start },
                first_seen: now,
                work: parent.work.saturating_add(work),
            };
            side.push(parent);
        }

        if side.len() == stored {
            return old;
        }
        if parent.work <= old.work {
            // not the best chain yet: keep the new blocks for a later call
            let forks = env.storage().temporary();
            for i in stored..side.len() {
                let height = base + i as u32 + 1;
                let prev = if i == 0 { chain.at(base).hash } else { side[i - 1].hash };
                let key = Key::Fork(BytesN::from_array(&env, &side[i].hash));
                let fork = Fork {
                    height,
                    prev: BytesN::from_array(&env, &prev),
                    rec: BytesN::from_array(&env, &side[i].pack()),
                };
                forks.set(&key, &fork);
                forks.extend_ttl(&key, FORK_EXTEND, FORK_EXTEND);
            }
            return old;
        }

        let new = Tip {
            height: base + side.len() as u32,
            hash: BytesN::from_array(&env, &parent.hash),
            time: parent.time,
            work: parent.work,
        };
        for (i, rec) in side.iter().enumerate() {
            chain.set(base + i as u32 + 1, &Rec { first_seen: now, ..*rec });
        }
        chain.flush();
        let store = env.storage().persistent();
        for c in old.height / CHUNK + 1..=new.height / CHUNK {
            if c >= RETAIN_CHUNKS {
                store.remove(&Key::Chunk(c - RETAIN_CHUNKS));
            }
        }
        env.storage().instance().set(&Key::Tip, &new);
        if base < old.height {
            Reorged { fork_height: base, old_hash: old.hash, new_hash: new.hash.clone() }.publish(&env);
        }
        TipMoved { height: new.height, hash: new.hash.clone(), work: new.work }.publish(&env);
        new
    }

    /// Proves that `tx` is in the best-chain block at `height`.
    ///
    /// An inner Merkle node can be passed off as a transaction, or a 64-byte
    /// transaction as an inner node (CVE-2017-12842). Both need a branch of the
    /// wrong length, so the branch must be as long as the coinbase's, and the
    /// coinbase is checked to be one. 64-byte serializations are refused too.
    pub fn verify(
        env: Env,
        tx: Bytes,
        branch: Vec<BytesN<32>>,
        pos: u32,
        height: u32,
        coinbase: Bytes,
        coinbase_branch: Vec<BytesN<32>>,
        min_conf: u32,
    ) -> TxInfo {
        for t in [&tx, &coinbase] {
            if t.len() == 64 || t.len() > MAX_TX_BYTES {
                panic_with_error!(&env, Error::BadTxLength);
            }
        }
        live(&env);
        let rec = Self::header(env.clone(), height);
        let confirmations = tip(&env).height - height + 1;
        if confirmations < min_conf {
            panic_with_error!(&env, Error::TooFewConfirmations);
        }
        let depth = branch.len();
        if depth != coinbase_branch.len() || depth > 31 || pos >> depth != 0 {
            panic_with_error!(&env, Error::BadProofDepth);
        }

        let mut bytes = alloc::vec![0u8; coinbase.len() as usize];
        coinbase.copy_into_slice(&mut bytes);
        if !btc::parse_tx(&bytes).is_some_and(|c| c.coinbase) {
            panic_with_error!(&env, Error::BadCoinbase);
        }
        let mut bytes = alloc::vec![0u8; tx.len() as usize];
        tx.copy_into_slice(&mut bytes);
        let Some(parsed) = btc::parse_tx(&bytes) else {
            panic_with_error!(&env, Error::BadTx)
        };

        let txid = sha256d(&env, &tx);
        let root = |mut node: [u8; 32], branch: &Vec<BytesN<32>>, mut pos: u32| {
            for sibling in branch.iter() {
                let mut pair = [0u8; 64];
                let (l, r) = pair.split_at_mut(32);
                let (own, other) = if pos & 1 == 0 { (l, r) } else { (r, l) };
                own.copy_from_slice(&node);
                other.copy_from_slice(&sibling.to_array());
                node = sha256d(&env, &Bytes::from_array(&env, &pair));
                pos >>= 1;
            }
            node
        };
        let merkle_root = rec.merkle_root.to_array();
        if root(sha256d(&env, &coinbase), &coinbase_branch, 0) != merkle_root
            || root(txid, &branch, pos) != merkle_root
        {
            panic_with_error!(&env, Error::BadProof);
        }

        let mut outputs = Vec::new(&env);
        // a push copies the whole vector, so thousands of outputs go in by groups
        for group in parsed.outputs.chunks(64) {
            let mut part = Vec::new(&env);
            for o in group {
                part.push_back(TxOut { value: o.value, script: tx.slice(o.script.start as u32..o.script.end as u32) });
            }
            outputs.append(&part);
        }
        TxInfo { txid: BytesN::from_array(&env, &txid), height, confirmations, outputs }
    }

    pub fn tip(env: Env) -> Tip {
        tip(&env)
    }

    pub fn header(env: Env, height: u32) -> HeaderInfo {
        if height < checkpoint(&env) || height > tip(&env).height {
            panic_with_error!(&env, Error::UnknownHeight);
        }
        let r = Chain::new(&env).at(height);
        HeaderInfo {
            height,
            hash: BytesN::from_array(&env, &r.hash),
            merkle_root: BytesN::from_array(&env, &r.root),
            time: r.time,
            bits: r.bits,
            work: r.work,
            first_seen: r.first_seen,
        }
    }

    pub fn work(env: Env) -> u128 {
        tip(&env).work
    }

    pub fn checkpoint_height(env: Env) -> u32 {
        checkpoint(&env)
    }
}

#[cfg(test)]
mod test;

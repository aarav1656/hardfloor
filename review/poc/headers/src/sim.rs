//! Builds Bitcoin blocks at regtest difficulty, so reorgs and hostile proofs can
//! be constructed. Real mainnet headers are tested from fixtures.

extern crate std;

use sha2::{Digest, Sha256};
use std::vec;
use std::vec::Vec;

/// Regtest difficulty: about two hashes per block.
pub const BITS: u32 = 0x207f_ffff;
/// Far enough from a retarget that 1900 blocks fit before the next one.
pub const HEIGHT: u32 = 2016 * 100 + 40;
pub const TIME: u32 = 1_700_000_000;

pub fn dsha(data: &[u8]) -> [u8; 32] {
    Sha256::digest(Sha256::digest(data)).into()
}

#[derive(Clone, Debug)]
pub struct Block {
    pub height: u32,
    pub time: u32,
    pub header: [u8; 80],
    pub hash: [u8; 32],
    /// non-witness serializations, coinbase first
    pub txs: Vec<Vec<u8>>,
}

fn meets(hash: &[u8; 32]) -> bool {
    hash[31] < 0x7f
}

pub fn header(prev: &[u8; 32], root: &[u8; 32], time: u32, bits: u32, tag: u32) -> [u8; 80] {
    let mut h = [0u8; 80];
    h[..4].copy_from_slice(&tag.to_le_bytes());
    h[4..36].copy_from_slice(prev);
    h[36..68].copy_from_slice(root);
    h[68..72].copy_from_slice(&time.to_le_bytes());
    h[72..76].copy_from_slice(&bits.to_le_bytes());
    h
}

/// Grinds the nonce until the hash meets the regtest target, or misses it.
pub fn grind(mut h: [u8; 80], want_valid: bool) -> [u8; 80] {
    for nonce in 0u32.. {
        h[76..80].copy_from_slice(&nonce.to_le_bytes());
        if meets(&dsha(&h)) == want_valid {
            break;
        }
    }
    h
}

fn levels(mut row: Vec<[u8; 32]>) -> Vec<Vec<[u8; 32]>> {
    let mut all = vec![row.clone()];
    while row.len() > 1 {
        row = row
            .chunks(2)
            .map(|p| {
                let mut pair = p[0].to_vec();
                pair.extend_from_slice(p.last().unwrap());
                dsha(&pair)
            })
            .collect();
        all.push(row.clone());
    }
    all
}

impl Block {
    pub fn txid(&self, pos: usize) -> [u8; 32] {
        dsha(&self.txs[pos])
    }

    pub fn branch(&self, pos: usize) -> Vec<[u8; 32]> {
        let all = levels(self.txs.iter().map(|t| dsha(t)).collect());
        let mut at = pos;
        let mut out = Vec::new();
        for row in &all[..all.len() - 1] {
            out.push(*row.get(at ^ 1).unwrap_or(&row[at]));
            at >>= 1;
        }
        out
    }
}

/// One input and the given outputs. The input is the null outpoint for a coinbase.
pub fn tx(coinbase: bool, tag: u32, outputs: &[(u64, &[u8])]) -> Vec<u8> {
    let mut t = vec![2, 0, 0, 0, 1];
    if coinbase {
        t.extend_from_slice(&[0; 32]);
        t.extend_from_slice(&[0xff; 4]);
    } else {
        t.extend_from_slice(&dsha(&tag.to_le_bytes()));
        t.extend_from_slice(&[0; 4]);
    }
    t.push(4);
    t.extend_from_slice(&tag.to_le_bytes());
    t.extend_from_slice(&[0xff; 4]);
    t.push(outputs.len() as u8);
    for (value, script) in outputs {
        t.extend_from_slice(&value.to_le_bytes());
        t.push(script.len() as u8);
        t.extend_from_slice(script);
    }
    t.extend_from_slice(&[0; 4]);
    t
}

/// A block on `prev` holding a fresh coinbase and `txs`. `tag` keeps blocks of
/// competing branches different.
pub fn mine(prev: &Block, tag: u32, txs: &[Vec<u8>]) -> Block {
    let height = prev.height + 1;
    let time = prev.time + 600;
    let mut all = vec![tx(true, height ^ (tag << 20), &[(312_500_000, &[0x51])])];
    all.extend_from_slice(txs);
    let root = *levels(all.iter().map(|t| dsha(t)).collect()).last().unwrap().first().unwrap();
    let header = grind(header(&prev.hash, &root, time, BITS, tag), true);
    Block { height, time, header, hash: dsha(&header), txs: all }
}

/// `count` empty blocks on `prev`.
pub fn extend(prev: &Block, tag: u32, count: u32) -> Vec<Block> {
    let mut out: Vec<Block> = Vec::new();
    for _ in 0..count {
        let next = mine(out.last().unwrap_or(prev), tag, &[]);
        out.push(next);
    }
    out
}

pub fn concat(blocks: &[Block]) -> Vec<u8> {
    blocks.iter().flat_map(|b| b.header).collect()
}

/// The block the constructed chain is checkpointed at, and the constructor's
/// `(header, height, epoch_start, prev_times)`.
pub fn checkpoint() -> (Block, [u32; 10]) {
    let header = grind(header(&[7; 32], &[0; 32], TIME, BITS, 0), true);
    let block = Block { height: HEIGHT, time: TIME, header, hash: dsha(&header), txs: Vec::new() };
    let prev_times = core::array::from_fn(|i| TIME - 600 * (10 - i as u32));
    (block, prev_times)
}

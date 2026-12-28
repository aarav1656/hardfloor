//! A fork across a retarget with real proof of work at difficulty 1 and 4. The
//! constructed chain cannot get there: its next epoch would need difficulty 1.
//!
//! `cargo test --release -- --ignored mine_the_retarget_fork` makes the fixture
//! (minutes, all of it on this machine). The test below only reads it.

use super::std::{format, fs, string::String, thread, vec, vec::Vec as List};
use super::world::env;
use core::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use headers::{btc, sim, Error, Headers, HeadersClient};
use soroban_sdk::testutils::Ledger as _;
use soroban_sdk::{Bytes, Vec};

const PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/fixtures/retarget_fork.json");
const BOUNDARY: u32 = 2016 * 50;
const EPOCH_START: u32 = 1_700_000_000;
const CP_TIME: u32 = EPOCH_START + 300_000;
/// Difficulty 1. A slow epoch keeps it, a fast one makes it 4.
const BITS: u32 = 0x1d00_ffff;

#[cfg(target_arch = "aarch64")]
mod fast {
    use core::arch::aarch64::*;
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
        0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
        0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];
    pub const IV: [u32; 8] =
        [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];

    #[target_feature(enable = "sha2")]
    pub unsafe fn compress(state: &[u32; 8], block: &[u32; 16]) -> [u32; 8] {
        let (a0, e0) = (vld1q_u32(state.as_ptr()), vld1q_u32(state.as_ptr().add(4)));
        let (mut a, mut e) = (a0, e0);
        let mut m = [
            vld1q_u32(block.as_ptr()),
            vld1q_u32(block.as_ptr().add(4)),
            vld1q_u32(block.as_ptr().add(8)),
            vld1q_u32(block.as_ptr().add(12)),
        ];
        for i in 0..16 {
            let t = vaddq_u32(m[i % 4], vld1q_u32(K.as_ptr().add(4 * i)));
            let save = a;
            a = vsha256hq_u32(a, e, t);
            e = vsha256h2q_u32(e, save, t);
            if i < 12 {
                m[i % 4] = vsha256su1q_u32(
                    vsha256su0q_u32(m[i % 4], m[(i + 1) % 4]),
                    m[(i + 2) % 4],
                    m[(i + 3) % 4],
                );
            }
        }
        let mut out = [0u32; 8];
        vst1q_u32(out.as_mut_ptr(), vaddq_u32(a, a0));
        vst1q_u32(out.as_mut_ptr().add(4), vaddq_u32(e, e0));
        out
    }
}

fn below(hash: &[u8; 32], target: &[u8; 32]) -> bool {
    let mut h = *hash;
    h.reverse();
    h <= *target
}

/// Header on `prev` that meets its own bits. Rolls the version when nonces run out.
#[cfg(target_arch = "aarch64")]
fn mine(prev: &[u8; 32], time: u32, bits: u32) -> [u8; 80] {
    let target = btc::target_from_bits(bits).unwrap();
    for version in 4u32.. {
        let base = sim::header(prev, &[9; 32], time, bits, version);
        let word = |i: usize| u32::from_be_bytes(base[i * 4..i * 4 + 4].try_into().unwrap());
        let mid = unsafe { fast::compress(&fast::IV, &core::array::from_fn(word)) };
        let (stop, found) = (AtomicBool::new(false), AtomicU64::new(u64::MAX));
        thread::scope(|s| {
            for t in 0..6u64 {
                let (stop, found, word, target) = (&stop, &found, &word, &target);
                s.spawn(move || {
                    let mut one = [0u32; 16];
                    (one[0], one[1], one[2]) = (word(16), word(17), word(18));
                    (one[4], one[15]) = (0x8000_0000, 640);
                    let mut two = [0u32; 16];
                    (two[8], two[15]) = (0x8000_0000, 256);
                    for n in (t..1 << 32).step_by(6) {
                        one[3] = (n as u32).swap_bytes();
                        let h = unsafe {
                            two[..8].copy_from_slice(&fast::compress(&mid, &one));
                            fast::compress(&fast::IV, &two)
                        };
                        if h[7] == 0 {
                            let mut b = [0u8; 32];
                            for (i, w) in h.iter().enumerate() {
                                b[i * 4..i * 4 + 4].copy_from_slice(&w.to_be_bytes());
                            }
                            if below(&b, target) {
                                found.store(n, Ordering::Relaxed);
                                stop.store(true, Ordering::Relaxed);
                            }
                        }
                        if n & 0xffff < 6 && stop.load(Ordering::Relaxed) {
                            break;
                        }
                    }
                });
            }
        });
        let n = found.load(Ordering::Relaxed);
        if n != u64::MAX {
            let mut h = base;
            h[76..].copy_from_slice(&(n as u32).to_le_bytes());
            assert!(below(&sim::dsha(&h), &target));
            super::std::eprintln!("mined at {time} bits {bits:#x}");
            return h;
        }
    }
    unreachable!()
}

#[cfg(target_arch = "aarch64")]
#[test]
#[ignore = "mines for minutes; only needed to make the fixture again"]
fn mine_the_retarget_fork() {
    let cp = mine(&[7; 32], CP_TIME, BITS);
    let chain = |last_time: u32, blocks: u32| {
        let mut out = vec![mine(&sim::dsha(&cp), last_time, BITS)];
        let bits = btc::next_bits(BITS, EPOCH_START, last_time).unwrap();
        for i in 0..blocks {
            let prev = sim::dsha(out.last().unwrap());
            out.push(mine(&prev, last_time + 600 * (i + 1), bits));
        }
        out
    };
    // slow epoch: difficulty stays 1. Fast epoch: difficulty 4.
    let slow = chain(EPOCH_START + 1_300_000, 3);
    let fast = chain(CP_TIME + 600, 1);
    let hex = |h: &[u8; 80]| h.iter().map(|b| format!("{b:02x}")).collect::<String>();
    let list = |c: &[[u8; 80]]| c.iter().map(hex).collect::<List<_>>();
    let out = serde_json::json!({ "checkpoint": hex(&cp), "slow": list(&slow), "fast": list(&fast) });
    fs::write(PATH, format!("{out}\n")).unwrap();
}

/// The heavier fork is one block shorter. The tip moves down, heights above it
/// are gone, and the chain continues from there.
#[test]
fn a_shorter_but_heavier_fork_across_a_retarget_wins_cleanly() {
    let v: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(PATH).expect("mine the fixture first")).unwrap();
    let unhex = |v: &serde_json::Value| -> List<u8> {
        let s = v.as_str().unwrap();
        (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
    };
    let part = |k: &str| v[k].as_array().unwrap().iter().map(unhex).collect::<List<_>>();
    let (slow, fast) = (part("slow"), part("fast"));
    let env = env();
    env.ledger().set_timestamp(EPOCH_START as u64 + 2_000_000);
    let prev: [u32; 10] = core::array::from_fn(|i| EPOCH_START + 1000 * i as u32);
    let id = env.register(
        Headers,
        (Bytes::from_slice(&env, &unhex(&v["checkpoint"])), BOUNDARY - 2, EPOCH_START, Vec::from_array(&env, prev)),
    );
    let c = HeadersClient::new(&env, &id);
    c.submit(&Bytes::from_slice(&env, &slow.concat()));
    assert_eq!(c.tip().height, BOUNDARY + 2);
    assert_eq!(c.header(&BOUNDARY).bits, BITS);
    let light = c.work();
    // the block before the boundary alone is not heavier; the next one is
    c.submit(&Bytes::from_slice(&env, &fast[0]));
    assert_eq!(c.tip().height, BOUNDARY + 2);
    c.submit(&Bytes::from_slice(&env, &fast[1]));
    let tip = c.tip();
    assert_eq!(tip.height, BOUNDARY);
    assert!(tip.work > light);
    assert_eq!(btc::next_bits(BITS, EPOCH_START, CP_TIME + 600), Some(c.header(&BOUNDARY).bits));
    for gone in [BOUNDARY + 1, BOUNDARY + 2] {
        assert_eq!(c.try_header(&gone).unwrap_err().unwrap().get_code(), Error::UnknownHeight as u32);
    }
    // equal or less work does not bring the old branch back
    c.submit(&Bytes::from_slice(&env, &slow.concat()));
    assert_eq!(c.tip().hash, tip.hash);
}

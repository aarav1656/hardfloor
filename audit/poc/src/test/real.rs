//! Real mainnet headers from fetch.py. "f" tests are findings, "s" tests are attacks that failed.

use super::std::{string::String, vec::Vec as List};
use super::world::*;
use crate::{Puts, PutsClient};
use headers::{btc, sim, Error, Headers, HeadersClient};
use soroban_sdk::testutils::{Address as _, Ledger as _};
use soroban_sdk::token::StellarAssetClient;
use soroban_sdk::{Address, Bytes, Env, Vec};

const RAW: &[u8] = include_bytes!("../../fixtures/headers.bin");

fn meta() -> serde_json::Value {
    serde_json::from_str(include_str!("../../fixtures/meta.json")).unwrap()
}

fn unhex(v: &serde_json::Value) -> List<u8> {
    let s: String = v.as_str().unwrap().into();
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
}

fn head(i: usize) -> &'static [u8] {
    &RAW[i * 80..i * 80 + 80]
}

/// Index 10 of the file is the checkpoint, at height `base`.
fn start(env: &Env) -> (HeadersClient<'_>, u32) {
    let m = meta();
    let base = m["base"].as_u64().unwrap() as u32;
    let mut prev = Vec::new(env);
    for i in 0..10 {
        prev.push_back(btc::le32(&head(i)[68..]));
    }
    env.ledger().set_timestamp(btc::le32(&head(10)[68..]) as u64 + 600);
    let id = env.register(
        Headers,
        (Bytes::from_slice(env, head(10)), base, m["epoch_start"].as_u64().unwrap() as u32, prev),
    );
    (HeadersClient::new(env, &id), base)
}

/// Relays file entries from..to at the time the last of them was mined.
fn relay(env: &Env, c: &HeadersClient, from: usize, to: usize) {
    let mut at = from;
    while at < to {
        let end = (at + 97).min(to);
        let time = btc::le32(&head(end - 1)[68..]) as u64 + 60;
        env.ledger().set_timestamp(time.max(env.ledger().timestamp()));
        c.submit(&Bytes::from_slice(env, &RAW[at * 80..end * 80]));
        at = end;
    }
}

fn count() -> usize {
    RAW.len() / 80
}

#[test]
fn s_every_mainnet_retarget_is_reproduced() {
    let rows: List<[u32; 5]> = serde_json::from_str(include_str!("../../fixtures/retargets.json")).unwrap();
    assert!(rows.len() > 460);
    let (mut up, mut down, mut clamped) = (0, 0, 0);
    for [height, old, first, last, new] in rows {
        assert_eq!(btc::next_bits(old, first, last), Some(new), "retarget at {height}");
        let (a, b) = (btc::target_from_bits(old).unwrap(), btc::target_from_bits(new).unwrap());
        up += (b < a) as u32;
        down += (b > a) as u32;
        clamped += (last - first < 302_400) as u32;
    }
    super::std::println!("harder {up}, easier {down}, clamped {clamped}");
    assert!(up > 100 && down > 20);
}

#[test]
fn s_eight_thousand_real_headers_cross_four_retargets() {
    let env = env();
    let (c, base) = start(&env);
    relay(&env, &c, 11, count());
    let tip = c.tip();
    assert_eq!(tip.height, base + count() as u32 - 11);
    assert_eq!(tip.hash.to_array(), sim::dsha(head(count() - 1)));
    assert_eq!(super::std::format!("{}", c.work()), meta()["work"].as_str().unwrap());
    let boundaries = (base + 1..=tip.height).filter(|h| h % 2016 == 0).count();
    assert!(boundaries >= 4);
    for h in (tip.height - 8192..=tip.height).step_by(41) {
        assert_eq!(c.header(&h).hash.to_array(), sim::dsha(head((h - base) as usize + 10)));
    }
}

#[test]
fn s_easier_bits_are_refused_after_the_checkpoint_and_at_a_boundary() {
    let env = env();
    let (c, base) = start(&env);
    let forge = |i: usize, bits: u32| {
        let mut h = head(i).to_vec();
        h[72..76].copy_from_slice(&bits.to_le_bytes());
        Bytes::from_slice(&env, &h)
    };
    let refused = |b: Bytes| match c.try_submit(&b) {
        Err(Ok(e)) => assert_eq!(e.get_code(), Error::BadBits as u32),
        _ => panic!("accepted"),
    };
    for bits in [0x207f_ffff, 0x1d00_ffff, btc::le32(&head(11)[72..]) + 1] {
        refused(forge(11, bits));
    }
    let boundary = (base / 2016 + 1) * 2016;
    let at = (boundary - base) as usize + 10;
    relay(&env, &c, 11, at);
    let real = btc::le32(&head(at)[72..]);
    for bits in [real + 1, real - 1, 0x1d00_ffff, btc::le32(&head(at - 1)[72..])] {
        if bits != real {
            refused(forge(at, bits));
        }
    }
    relay(&env, &c, at, at + 1);
    assert_eq!(c.tip().height, boundary);
}

/// F-06. Real headers and a real payment: the holder of an unsettled put is late,
/// nobody has started a reclaim, and the header of the payment is gone.
#[test]
fn f06_a_sold_put_must_stay_provable_until_reclaim() {
    let env = env();
    let (c, base) = start(&env);
    let m = meta();
    let tx = unhex(&m["coinbase"]);
    let parsed = btc::parse_tx(&tx).unwrap();
    let out = parsed.outputs.iter().find(|o| o.value > 100_000 && [22, 23, 25, 34].contains(&o.script.len())).unwrap();
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env)).address();
    let (writer, holder) = (Address::generate(&env), Address::generate(&env));
    for a in [&writer, &holder] {
        StellarAssetClient::new(&env, &sac).mint(a, &FUNDS);
    }
    let id = env.register(Puts, (sac, c.address.clone(), MIN_CONF, MAX_TIP_AGE, MIN_EXPIRY, CAP, CHALLENGE));
    let p = PutsClient::new(&env, &id);
    let script = Bytes::from_slice(&env, &tx[out.script.clone()]);
    let sell_by = env.ledger().timestamp() + 1000;
    let put = p.write(&writer, &out.value, &STRIKE, &PREMIUM, &script, &sell_by, &(base + 4320));
    p.buy(&put, &holder);

    let height = m["coinbase_height"].as_u64().unwrap() as u32;
    let list: List<[u8; 32]> =
        m["branch"].as_array().unwrap().iter().map(|h| unhex(h).try_into().unwrap()).collect();
    let (raw, branch) = (Bytes::from_slice(&env, &tx), hashes(&env, &list));
    relay(&env, &c, 11, 8000);
    c.verify(&raw, &branch, &0, &height, &raw, &branch, &MIN_CONF); // the proof is good
    relay(&env, &c, 8000, count());
    let got = p.try_exercise(&put, &raw, &branch, &0, &height, &raw, &branch);
    assert!(got.is_ok(), "{:?}, status {:?}", got.err(), p.put(&put).status);
}

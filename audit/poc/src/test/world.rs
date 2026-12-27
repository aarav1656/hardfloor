//! A chain at regtest difficulty, both contracts, and test cash.

use super::std::{boxed::Box, fs, vec, vec::Vec as List};
use crate::{Puts, PutsClient};
use headers::sim::{self, Block};
use headers::{Headers, HeadersClient};
use soroban_sdk::testutils::{Address as _, EnvTestConfig, IssuerFlags, Ledger as _};
use soroban_sdk::token::{StellarAssetClient, TokenClient};
use soroban_sdk::{Address, Bytes, BytesN, Env, Vec};

pub const MIN_CONF: u32 = 6;
pub const MAX_TIP_AGE: u64 = 14_400;
pub const MIN_EXPIRY: u32 = 36;
pub const CHALLENGE: u64 = 86_400;
pub const CAP: i128 = 10_000;
pub const FUNDS: i128 = 1_000_000;
pub const SATS: u64 = 100_000;
pub const STRIKE: i128 = 500;
pub const PREMIUM: i128 = 20;

pub type Proof = (Bytes, Vec<BytesN<32>>, u32, u32, Bytes, Vec<BytesN<32>>);

pub fn env() -> Env {
    let env = Env::new_with_config(EnvTestConfig { capture_snapshot_at_drop: false });
    env.cost_estimate().disable_resource_limits();
    env.cost_estimate().budget().reset_unlimited();
    env.mock_all_auths();
    env
}

pub fn script(n: u8) -> [u8; 22] {
    let mut s = [n; 22];
    s[0] = 0x00;
    s[1] = 0x14;
    s
}

pub fn hashes(env: &Env, list: &[[u8; 32]]) -> Vec<BytesN<32>> {
    let mut v = Vec::new(env);
    for h in list {
        v.push_back(BytesN::from_array(env, h));
    }
    v
}

fn varint(n: usize) -> List<u8> {
    if n < 0xfd {
        vec![n as u8]
    } else {
        let mut v = vec![0xfd];
        v.extend_from_slice(&(n as u16).to_le_bytes());
        v
    }
}

/// A payment with many inputs or outputs, as an exchange or a miner makes one.
/// `sig` is the signature script length: 0 for segwit inputs, 107 for P2PKH.
pub fn big_tx(inputs: usize, sig: usize, outputs: &[(u64, &[u8])]) -> List<u8> {
    let mut t = vec![2, 0, 0, 0];
    t.extend(varint(inputs));
    for i in 0..inputs {
        t.extend_from_slice(&sim::dsha(&(i as u32).to_le_bytes()));
        t.extend_from_slice(&[0; 4]);
        t.extend(varint(sig));
        t.extend(vec![1; sig]);
        t.extend_from_slice(&[0xff; 4]);
    }
    t.extend(varint(outputs.len()));
    for (value, script) in outputs {
        t.extend_from_slice(&value.to_le_bytes());
        t.extend(varint(script.len()));
        t.extend_from_slice(script);
    }
    t.extend_from_slice(&[0; 4]);
    t
}

pub struct World {
    pub env: Env,
    pub puts: Address,
    pub headers: Address,
    pub cash: Address,
    pub chain: List<Block>,
    pub writer: Address,
    pub holder: Address,
    pub mallory: Address,
}

impl World {
    pub fn new() -> World {
        Self::build(false)
    }

    /// With the Wasm that `./sync.sh wasm` builds, to measure cost.
    pub fn wasm() -> World {
        Self::build(true)
    }

    fn build(wasm: bool) -> World {
        let env = env();
        let (cp, prev) = sim::checkpoint();
        env.ledger().set_timestamp(cp.time as u64 + 60);
        let load = |name: &str| -> &'static [u8] {
            let dir = concat!(env!("CARGO_MANIFEST_DIR"), "/target/wasm32v1-none/release/");
            Box::leak(fs::read(super::std::format!("{dir}{name}.wasm")).expect("run ./sync.sh wasm first").into_boxed_slice())
        };
        let args = (Bytes::from_slice(&env, &cp.header), cp.height, cp.time, Vec::from_array(&env, prev));
        let headers = if wasm { env.register(load("headers"), args) } else { env.register(Headers, args) };
        let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
        sac.issuer().set_flag(IssuerFlags::RevocableFlag);
        let cash = sac.address();
        let args = (cash.clone(), headers.clone(), MIN_CONF, MAX_TIP_AGE, MIN_EXPIRY, CAP, CHALLENGE);
        let puts = if wasm { env.register(load("puts_audit_poc"), args) } else { env.register(Puts, args) };
        let who: List<Address> = (0..3).map(|_| Address::generate(&env)).collect();
        for a in &who {
            StellarAssetClient::new(&env, &cash).mint(a, &FUNDS);
        }
        World {
            env,
            puts,
            headers,
            cash,
            chain: vec![cp],
            writer: who[0].clone(),
            holder: who[1].clone(),
            mallory: who[2].clone(),
        }
    }

    pub fn c(&self) -> PutsClient<'_> {
        PutsClient::new(&self.env, &self.puts)
    }

    pub fn h(&self) -> HeadersClient<'_> {
        HeadersClient::new(&self.env, &self.headers)
    }

    pub fn balance(&self, who: &Address) -> i128 {
        TokenClient::new(&self.env, &self.cash).balance(who)
    }

    pub fn now(&self) -> u64 {
        self.env.ledger().timestamp()
    }

    pub fn wait(&self, secs: u64) {
        self.env.ledger().set_timestamp(self.now() + secs);
    }

    pub fn tip(&self) -> Block {
        self.chain.last().unwrap().clone()
    }

    pub fn bytes(&self, b: &[u8]) -> Bytes {
        Bytes::from_slice(&self.env, b)
    }

    /// Mines blocks on the known chain without telling the contract.
    pub fn mine(&mut self, txs: &[List<u8>], count: u32) {
        for i in 0..count {
            let b = sim::mine(&self.tip(), 1, if i == 0 { txs } else { &[] });
            self.chain.push(b);
        }
        let at = self.tip().time as u64 + 60;
        self.env.ledger().set_timestamp(self.now().max(at));
    }

    pub fn relay(&self, blocks: &[Block]) {
        self.h().submit(&self.bytes(&sim::concat(blocks)));
    }

    /// Relays everything after the contract tip.
    pub fn relay_all(&self) {
        let from = (self.h().tip().height - self.chain[0].height) as usize + 1;
        self.relay(&self.chain[from..]);
    }

    pub fn write(&self, writer: &Address, script: &[u8], strike: i128, blocks: u32) -> u64 {
        self.c().write(
            writer,
            &SATS,
            &strike,
            &PREMIUM,
            &self.bytes(script),
            &(self.now() + 1_000_000),
            &(self.h().tip().height + blocks),
        )
    }

    pub fn proof(&self, block: &Block, pos: usize) -> Proof {
        (
            self.bytes(&block.txs[pos]),
            hashes(&self.env, &block.branch(pos)),
            pos as u32,
            block.height,
            self.bytes(&block.txs[0]),
            hashes(&self.env, &block.branch(0)),
        )
    }

    pub fn exercise(&self, id: u64, p: &Proof) -> Result<(), u32> {
        match self.c().try_exercise(&id, &p.0, &p.1, &p.2, &p.3, &p.4, &p.5) {
            Ok(_) => Ok(()),
            Err(Ok(e)) => Err(e.get_code()),
            Err(Err(e)) => panic!("host failure {e:?}"),
        }
    }

    pub fn verify(&self, p: &Proof, conf: u32) -> Result<headers::TxInfo, u32> {
        match self.h().try_verify(&p.0, &p.1, &p.2, &p.3, &p.4, &p.5, &conf) {
            Ok(Ok(i)) => Ok(i),
            Err(Ok(e)) => Err(e.get_code()),
            _ => panic!("host failure"),
        }
    }
}

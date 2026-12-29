extern crate std;

use crate::{Error, Mandate, OwnerKey, OwnerSig, Writer, WriterClient, AUTH, KEY};
use headers::sim::{self, Block};
use headers::{Headers, HeadersClient};
use ml_dsa::{MlDsa65, SigningKey};
use proptest::prelude::*;
use proptest::test_runner::{Config, RngAlgorithm, TestRng, TestRunner};
use puts::{Puts, PutsClient, Status};
use soroban_sdk::auth::{Context, CustomAccountInterface};
use soroban_sdk::crypto::Hash;
use soroban_sdk::testutils::{Address as _, EnvTestConfig, Ledger as _};
use soroban_sdk::token::{StellarAssetClient, TokenClient};
use soroban_sdk::xdr::ToXdr as _;
use soroban_sdk::xdr::{
    HashIdPreimage, HashIdPreimageSorobanAuthorizationWithAddress, InvokeContractArgs, Limits, ScSymbol, ScVal,
    SorobanAddressCredentials, SorobanAddressCredentialsWithDelegates, SorobanAuthorizationEntry,
    SorobanAuthorizedFunction, SorobanAuthorizedInvocation, SorobanCredentials, SorobanDelegateSignature, WriteXdr,
};
use soroban_sdk::{contract, contractimpl, vec, Address, Bytes, BytesN, Env, IntoVal, Symbol, TryFromVal, Val, Vec};
use std::cell::Cell;
use std::string::String;
use std::vec::Vec as List;

const FUNDS: i128 = 1_000_000;
const BUDGET: i128 = 2_000;
const MAX_PRICE: i128 = 50_000_000;
const UNTIL: u64 = 50_000;

/// A delegate that agrees when its signature is `true`. It records nothing: the
/// real G-account delegate runs on testnet in ops/writer.mjs.
#[contract]
struct Hand;

#[contractimpl]
impl CustomAccountInterface for Hand {
    type Signature = bool;
    type Error = soroban_sdk::Error;
    fn __check_auth(_env: Env, _payload: Hash<32>, agrees: bool, _contexts: Vec<Context>) -> Result<(), soroban_sdk::Error> {
        if agrees { Ok(()) } else { Err(soroban_sdk::Error::from_contract_error(1)) }
    }
}

/// An account that agrees to whatever its delegates sign.
#[contract]
struct Follower;

#[contractimpl]
impl CustomAccountInterface for Follower {
    type Signature = ();
    type Error = soroban_sdk::Error;
    fn __check_auth(env: Env, _payload: Hash<32>, _sig: (), _contexts: Vec<Context>) -> Result<(), soroban_sdk::Error> {
        for d in env.custom_account().get_delegated_signers().iter() {
            env.custom_account().delegate_auth(&d);
        }
        Ok(())
    }
}

/// One node of a signed call tree.
#[derive(Clone)]
struct Node(Address, &'static str, Vec<Val>, List<Node>);

/// Who signs: the owner with a key and a context string, or a list of delegates.
enum By<'a> {
    Owner(&'a SigningKey<MlDsa65>, &'a [u8]),
    Delegates(&'a [(Address, bool)]),
}

#[derive(Clone)]
struct Offer {
    writer: Address,
    sats: u64,
    strike: i128,
    premium: i128,
    script: u8,
    sell_by: u64,
    expiry: u32,
}

struct World {
    env: Env,
    puts: Address,
    headers: Address,
    cash: Address,
    account: Address,
    delegate: Address,
    holder: Address,
    owner: SigningKey<MlDsa65>,
    nonce: Cell<i64>,
    chain: List<Block>,
}

fn key(seed: u8) -> SigningKey<MlDsa65> {
    SigningKey::from_seed(&[seed; 32].into())
}

fn script(n: u8) -> [u8; 22] {
    let mut s = [n; 22];
    s[0] = 0x00;
    s[1] = 0x14;
    s
}

fn sign(env: &Env, k: &SigningKey<MlDsa65>, message: &[u8], purpose: &[u8]) -> OwnerSig {
    let sig = k.expanded_key().sign_deterministic(message, purpose).unwrap();
    BytesN::from_array(env, sig.encode().as_slice().try_into().unwrap())
}

fn public(env: &Env, k: &SigningKey<MlDsa65>) -> OwnerKey {
    BytesN::from_array(env, k.expanded_key().verifying_key().encode().as_slice().try_into().unwrap())
}

/// The key's proof for the account that is fixed to `puts`: its bytes, then the XDR of the address.
fn proof(env: &Env, k: &SigningKey<MlDsa65>, puts: &Address) -> OwnerSig {
    let mut message = public(env, k).to_array().to_vec();
    message.extend(puts.clone().to_xdr(env).iter());
    sign(env, k, &message, KEY)
}

impl World {
    /// The account holds the cash and the owner has signed a mandate.
    fn new() -> World {
        let env = Env::new_with_config(EnvTestConfig { capture_snapshot_at_drop: false });
        env.cost_estimate().disable_resource_limits();
        env.cost_estimate().budget().reset_unlimited();
        let (cp, prev) = sim::checkpoint();
        env.ledger().set_timestamp(cp.time as u64 + 60);
        let headers =
            env.register(Headers, (Bytes::from_slice(&env, &cp.header), cp.height, cp.time, Vec::from_array(&env, prev)));
        let cash = env.register_stellar_asset_contract_v2(Address::generate(&env)).address();
        let puts = env.register(Puts, (cash.clone(), headers.clone(), 6u32, 7200u64, 6u32, 10_000i128, 86_400u64));
        let owner = key(1);
        let account = env.register(Writer, (public(&env, &owner), proof(&env, &owner, &puts), puts.clone()));
        let delegate = env.register(Hand, ());
        let holder = Address::generate(&env);
        env.mock_all_auths();
        for who in [&account, &holder] {
            StellarAssetClient::new(&env, &cash).mint(who, &FUNDS);
        }
        env.set_auths(&[]);
        let w = World { env, puts, headers, cash, account, delegate, holder, owner, nonce: Cell::new(0), chain: std::vec![cp] };
        w.mandate(&w.terms()).unwrap();
        w
    }

    fn now(&self) -> u64 {
        self.env.ledger().timestamp()
    }

    fn height(&self) -> u32 {
        self.chain.last().unwrap().height
    }

    fn terms(&self) -> Mandate {
        let mut scripts = Vec::new(&self.env);
        for n in 1..=4 {
            scripts.push_back(Bytes::from_slice(&self.env, &script(n)));
        }
        Mandate {
            delegate: self.delegate.clone(),
            scripts,
            max_price: MAX_PRICE,
            min_premium_bps: 200,
            budget: BUDGET,
            valid_until: self.now() + UNTIL,
            last_expiry_height: self.height() + 100,
            seq: self.account().seq(),
        }
    }

    /// The mandate of `new` as the account stores it while nothing is spent.
    fn unspent(&self) -> Mandate {
        Mandate { seq: self.current().seq, ..self.terms() }
    }

    /// Exactly on every limit: 500 for 1000 sats is 50,000,000 per bitcoin, premium 2%.
    fn offer(&self) -> Offer {
        Offer {
            writer: self.account.clone(),
            sats: 1000,
            strike: 500,
            premium: 10,
            script: 1,
            sell_by: self.current().valid_until,
            expiry: self.current().last_expiry_height,
        }
    }

    fn current(&self) -> Mandate {
        self.account().mandate().unwrap()
    }

    fn account(&self) -> WriterClient<'_> {
        WriterClient::new(&self.env, &self.account)
    }

    fn puts(&self) -> PutsClient<'_> {
        PutsClient::new(&self.env, &self.puts)
    }

    fn balance(&self, who: &Address) -> i128 {
        TokenClient::new(&self.env, &self.cash).balance(who)
    }

    fn write_args(&self, o: &Offer) -> Vec<Val> {
        let script = Bytes::from_slice(&self.env, &script(o.script));
        (o.writer.clone(), o.sats, o.strike, o.premium, script, o.sell_by, o.expiry).into_val(&self.env)
    }

    fn pull(&self, strike: i128) -> Node {
        Node(self.cash.clone(), "transfer", (self.account.clone(), self.puts.clone(), strike).into_val(&self.env), List::new())
    }

    /// One signature for all of `list`.
    fn ladder(&self, list: &[Offer]) -> Node {
        let mut legs = Vec::new(&self.env);
        for o in list {
            legs.push_back(crate::Offer {
                sats: o.sats,
                strike: o.strike,
                premium: o.premium,
                btc_script: Bytes::from_slice(&self.env, &script(o.script)),
                sell_by: o.sell_by,
                expiry_height: o.expiry,
            });
        }
        self.on_account("offer", (legs,).into_val(&self.env))
    }

    /// The plain call on `puts`, which only the owner may sign.
    fn write_tree(&self, o: &Offer) -> Node {
        Node(self.puts.clone(), "write", self.write_args(o), std::vec![self.pull(o.strike)])
    }

    fn on_account(&self, name: &'static str, args: Vec<Val>) -> Node {
        Node(self.account.clone(), name, args, List::new())
    }

    fn invocation(&self, n: &Node) -> SorobanAuthorizedInvocation {
        SorobanAuthorizedInvocation {
            function: SorobanAuthorizedFunction::ContractFn(InvokeContractArgs {
                contract_address: n.0.clone().try_into().unwrap(),
                function_name: ScSymbol(n.1.try_into().unwrap()),
                args: n.2.iter().map(|v| ScVal::try_from_val(&self.env, &v).unwrap()).collect::<List<_>>().try_into().unwrap(),
            }),
            sub_invocations: n.3.iter().map(|c| self.invocation(c)).collect::<List<_>>().try_into().unwrap(),
        }
    }

    /// Signs `tree` for the account as a wallet would (CAP-71 payload), then calls `run`.
    fn call(&self, by: &By, tree: &Node, run: &Node) -> Result<Val, String> {
        self.call_for(&self.account, by, &[], tree, run)
    }

    /// The same for any account. `nested` signs under the first delegate.
    fn call_for(&self, account: &Address, by: &By, nested: &[(Address, bool)], tree: &Node, run: &Node) -> Result<Val, String> {
        let env = &self.env;
        let hand = |(a, yes): &(Address, bool), below: List<SorobanDelegateSignature>| SorobanDelegateSignature {
            address: a.clone().try_into().unwrap(),
            signature: if below.is_empty() { ScVal::Bool(*yes) } else { ScVal::Void },
            nested_delegates: below.try_into().unwrap(),
        };
        let nonce = self.nonce.replace(self.nonce.get() + 1);
        let expires = env.ledger().sequence() + 100;
        let invocation = self.invocation(tree);
        let preimage = HashIdPreimage::SorobanAuthorizationWithAddress(HashIdPreimageSorobanAuthorizationWithAddress {
            network_id: env.ledger().network_id().to_array().into(),
            nonce,
            signature_expiration_ledger: expires,
            address: account.clone().try_into().unwrap(),
            invocation: invocation.clone(),
        });
        let payload = env.crypto().sha256(&Bytes::from_slice(env, &preimage.to_xdr(Limits::none()).unwrap())).to_array();
        let (signature, mut hands): (Val, List<(Address, bool)>) = match by {
            By::Owner(k, purpose) => (sign(env, k, &payload, purpose).into_val(env), List::new()),
            By::Delegates(d) => (Val::VOID.into(), d.to_vec()),
        };
        hands.sort_by_key(|(a, _)| soroban_sdk::xdr::ScAddress::try_from(a.clone()).unwrap());
        let credentials = SorobanAddressCredentialsWithDelegates {
            address_credentials: SorobanAddressCredentials {
                address: account.clone().try_into().unwrap(),
                nonce,
                signature_expiration_ledger: expires,
                signature: ScVal::try_from_val(env, &signature).unwrap(),
            },
            delegates: hands
                .iter()
                .map(|d| hand(d, nested.iter().map(|n| hand(n, List::new())).collect()))
                .collect::<List<_>>()
                .try_into()
                .unwrap(),
        };
        env.set_auths(&[SorobanAuthorizationEntry {
            credentials: SorobanCredentials::AddressWithDelegates(credentials),
            root_invocation: invocation,
        }]);
        let out = env.try_invoke_contract::<Val, soroban_sdk::Error>(&run.0, &Symbol::new(env, run.1), run.2.clone());
        env.set_auths(&[]);
        match out {
            Ok(v) => Ok(v.unwrap()),
            Err(e) => Err(std::format!("{e:?} {:?}", env.host().get_diagnostic_events().unwrap().0.iter().rev().take(12).collect::<List<_>>())),
        }
    }

    fn owner(&self, tree: &Node) -> Result<Val, String> {
        self.call(&By::Owner(&self.owner, AUTH), tree, tree)
    }

    fn hand(&self, tree: &Node) -> Result<Val, String> {
        self.call(&By::Delegates(&[(self.delegate.clone(), true)]), tree, tree)
    }

    fn mandate(&self, m: &Mandate) -> Result<Val, String> {
        self.owner(&self.on_account("set_mandate", (m.clone(),).into_val(&self.env)))
    }

    /// The delegate offers `o`. The last put is the new one.
    fn write(&self, o: &Offer) -> Result<u64, String> {
        self.hand(&self.ladder(std::slice::from_ref(o))).map(|_| self.puts().count())
    }

    fn buy(&self, id: u64) {
        self.env.mock_all_auths();
        self.puts().buy(&id, &self.holder);
        self.env.set_auths(&[]);
    }

    /// Exercises put `id` with transaction `pos` of the first block after the checkpoint.
    fn prove(&self, id: u64, pos: usize) -> Result<(), String> {
        let block = &self.chain[1];
        let path = |pos: usize| {
            let mut v = Vec::new(&self.env);
            block.branch(pos).iter().for_each(|h| v.push_back(BytesN::from_array(&self.env, h)));
            v
        };
        let tx = |pos: usize| Bytes::from_slice(&self.env, &block.txs[pos]);
        match self.puts().try_exercise(&id, &tx(pos), &path(pos), &(pos as u32), &block.height, &tx(0), &path(0)) {
            Ok(_) => Ok(()),
            Err(e) => Err(std::format!("{e:?}")),
        }
    }

    fn mine(&mut self, count: u32, first: &[List<u8>]) {
        let mut new = List::new();
        for i in 0..count {
            let b = sim::mine(self.chain.last().unwrap(), 1, if i == 0 { first } else { &[] });
            self.chain.push(b.clone());
            new.push(b);
        }
        let tip = new.last().unwrap().time as u64;
        self.env.ledger().set_timestamp(self.now().max(tip + 60));
        HeadersClient::new(&self.env, &self.headers).submit(&Bytes::from_slice(&self.env, &sim::concat(&new)));
    }
}

fn refused<T: std::fmt::Debug>(got: Result<T, String>, want: Error) {
    let text = got.expect_err("must be refused");
    let code = want as u32;
    assert!(text.contains(&std::format!("Contract({code})")) || text.contains(&std::format!("#{code}")), "expected {want:?} in {text}");
}

#[test]
fn a_delegate_offers_and_the_money_comes_home_or_buys_bitcoin() {
    let mut w = World::new();
    let paid = w.write(&w.offer()).unwrap();
    let unpaid = w.write(&Offer { script: 2, ..w.offer() }).unwrap();
    assert_eq!(w.balance(&w.account), FUNDS - 1000);
    assert_eq!((w.current().budget, w.current().scripts.len()), (BUDGET - 1000, 2));
    w.buy(paid);
    w.buy(unpaid);
    assert_eq!(w.balance(&w.account), FUNDS - 1000 + 20, "premiums go to the account");

    w.mine(6, &[sim::tx(false, 7, &[(1000, &script(1))])]);
    w.prove(paid, 1).unwrap();
    assert_eq!(w.balance(&w.holder), FUNDS - 20 + 500);

    // nobody signs a reclaim: it can only pay the account
    w.mine(100, &[]);
    w.puts().start_reclaim(&unpaid);
    w.env.ledger().set_timestamp(w.now() + 86_400);
    w.puts().reclaim(&unpaid);
    assert_eq!(w.balance(&w.account), FUNDS - 500 + 20);
}

#[test]
fn the_owner_signs_anything_and_only_with_its_own_key_and_purpose() {
    let w = World::new();
    // outside every term of the mandate
    let wild = Offer { sats: 1, strike: 9000, premium: 1, script: 9, sell_by: w.now() + 900_000, expiry: w.height() + 4000, ..w.offer() };
    let tree = w.write_tree(&wild);
    assert!(w.call(&By::Owner(&key(2), AUTH), &tree, &tree).is_err(), "another key");
    assert!(w.call(&By::Owner(&w.owner, KEY), &tree, &tree).is_err(), "a signature for another purpose");
    let other = w.write_tree(&Offer { strike: 9001, ..wild.clone() });
    assert!(w.call(&By::Owner(&w.owner, AUTH), &tree, &other).is_err(), "another call than the signed one");
    assert_eq!(w.puts().count(), 0);
    w.owner(&tree).unwrap();
    assert_eq!(w.balance(&w.account), FUNDS - 9000);
    assert_eq!(w.current(), w.unspent(), "the owner does not use up the mandate");
    let out = Node(w.cash.clone(), "transfer", (w.account.clone(), w.holder.clone(), 100i128).into_val(&w.env), List::new());
    w.owner(&out).unwrap();
    assert_eq!(w.balance(&w.holder), FUNDS + 100);
}

#[test]
fn every_term_of_the_mandate_binds() {
    let w = World::new();
    let ok = w.offer();
    for (o, want) in [
        (Offer { script: 5, ..ok.clone() }, Error::ScriptNotListed),
        (Offer { strike: 501, premium: 11, ..ok.clone() }, Error::PriceTooHigh),
        (Offer { sats: 999, ..ok.clone() }, Error::PriceTooHigh),
        (Offer { premium: 9, ..ok.clone() }, Error::PremiumTooLow),
        (Offer { sats: 4002, strike: 2001, premium: 41, ..ok.clone() }, Error::OverBudget),
        (Offer { sell_by: ok.sell_by + 1, ..ok.clone() }, Error::MandateOver),
        (Offer { expiry: ok.expiry + 1, ..ok.clone() }, Error::ExpiryTooLate),
    ] {
        refused(w.write(&o), want);
    }
    assert_eq!((w.puts().count(), w.current()), (0, w.unspent()), "a refusal changes nothing");
    w.write(&ok).unwrap();
    refused(w.write(&ok), Error::ScriptNotListed);
    w.write(&Offer { sats: 3000, strike: 1500, premium: 30, script: 2, ..ok.clone() }).unwrap();
    refused(w.write(&Offer { sats: 2, strike: 1, premium: 1, script: 3, ..ok }), Error::OverBudget);
}

#[test]
fn a_delegate_signs_nothing_but_the_three_calls() {
    let w = World::new();
    let o = w.offer();
    let id = w.write(&o).unwrap();
    let next = Offer { script: 2, ..o };
    let args = w.write_args(&next);
    let write = |children: List<Node>| Node(w.puts.clone(), "write", args.clone(), children);
    let on_cash = |name, args| Node(w.cash.clone(), name, args, List::new());
    let env = &w.env;
    let other = env.register(Puts, (w.cash.clone(), w.headers.clone(), 6u32, 7200u64, 6u32, 10_000i128, 86_400u64));
    let elsewhere = Node(other.clone(), "write", w.write_args(&next), std::vec![Node(w.cash.clone(), "transfer", (w.account.clone(), other.clone(), 500i128).into_val(env), List::new())]);
    w.owner(&elsewhere).unwrap();
    let to_holder = on_cash("transfer", (w.account.clone(), w.holder.clone(), 500i128).into_val(env));
    let raised = w.terms();
    let new_key = (public(env, &key(2)), proof(env, &key(2), &w.puts));
    let before = w.balance(&w.account);
    for tree in [
        w.pull(500),
        w.write_tree(&next),
        w.ladder(&[]),
        Node(w.account.clone(), "offer", w.ladder(std::slice::from_ref(&next)).2, std::vec![w.pull(500)]),
        to_holder.clone(),
        on_cash("approve", (w.account.clone(), w.delegate.clone(), 500i128, 1000u32).into_val(env)),
        on_cash("burn", (w.account.clone(), 500i128).into_val(env)),
        write(std::vec![]),
        write(std::vec![w.pull(501)]),
        write(std::vec![to_holder.clone()]),
        write(std::vec![w.pull(500), to_holder]),
        write(std::vec![Node(other.clone(), "transfer", w.pull(500).2, List::new())]),
        write(std::vec![Node(w.cash.clone(), "transfer_all", w.pull(500).2, List::new())]),
        write(std::vec![w.pull(500), w.pull(500)]),
        // the strike transfer as the root would run without any put
        Node(w.cash.clone(), "transfer", w.pull(500).2, std::vec![write(std::vec![])]),
        elsewhere,
        Node(other, "cancel", vec![env, 1u64.into_val(env)], List::new()),
        Node(w.puts.clone(), "cancel", vec![env, id.into_val(env)], std::vec![w.pull(500)]),
        Node(w.puts.clone(), "buy", (id, w.account.clone()).into_val(env), std::vec![w.pull(10)]),
        w.on_account("set_mandate", (raised,).into_val(env)),
        w.on_account("set_owner", new_key.into_val(env)),
        w.on_account("revoke", Vec::new(env)),
    ] {
        refused(w.hand(&tree), Error::NotAllowed);
    }
    assert_eq!((w.balance(&w.account), w.puts().count()), (before, 1));
    assert_eq!(w.account().owner(), public(env, &w.owner));
}

#[test]
fn only_the_named_delegate_and_only_if_it_agrees() {
    let w = World::new();
    let tree = w.ladder(&[w.offer()]);
    let stranger = w.env.register(Hand, ());
    let (d, s) = ((w.delegate.clone(), true), (stranger, true));
    for list in [&[][..], &[s.clone()], &[d.clone(), s]] {
        refused(w.call(&By::Delegates(list), &tree, &tree), Error::NotDelegate);
    }
    assert!(w.call(&By::Delegates(&[(w.delegate.clone(), false)]), &tree, &tree).is_err());
    assert_eq!(w.puts().count(), 0);
    w.call(&By::Delegates(&[d]), &tree, &tree).unwrap();
}

/// This account may itself be the delegate of another account. Its own delegate
/// then sees that account's calls, and must not spend or collect for it.
#[test]
fn a_delegate_signs_only_for_this_account() {
    let w = World::new();
    let env = &w.env;
    let parent = env.register(Follower, ());
    let by = By::Delegates(&[(w.account.clone(), true)]);
    let hand = [(w.delegate.clone(), true)];
    let o = Offer { writer: parent.clone(), ..w.offer() };
    let pull = Node(w.cash.clone(), "transfer", (parent.clone(), w.puts.clone(), 500i128).into_val(env), List::new());
    let write = Node(w.puts.clone(), "write", w.write_args(&o), std::vec![pull]);
    refused(w.call_for(&parent, &by, &hand, &write, &write), Error::NotAllowed);
    let withdraw = Node(w.puts.clone(), "withdraw", vec![env, parent.into_val(env)], List::new());
    refused(w.call_for(&parent, &by, &hand, &withdraw, &withdraw), Error::NotAllowed);

    // the same with another writer account, whose mandate names this one
    let boss = key(3);
    let above = env.register(Writer, (public(env, &boss), proof(env, &boss, &w.puts), w.puts.clone()));
    let mandate = Mandate { delegate: w.account.clone(), seq: 0, ..w.terms() };
    let set = Node(above.clone(), "set_mandate", (mandate,).into_val(env), List::new());
    w.call_for(&above, &By::Owner(&boss, AUTH), &[], &set, &set).unwrap();
    let theirs = Node(above.clone(), "offer", w.ladder(&[w.offer()]).2, List::new());
    refused(w.call_for(&above, &by, &hand, &theirs, &theirs), Error::NotAllowed);
    assert_eq!(w.current(), w.unspent());
}

#[test]
fn a_ladder_is_one_signature_and_each_put_needs_its_own_payment() {
    let mut w = World::new();
    let o = w.offer();
    let list = [
        o.clone(),
        Offer { sats: 2000, strike: 900, premium: 18, script: 2, expiry: o.expiry - 40, ..o.clone() },
        Offer { sats: 1500, strike: 600, premium: 40, script: 3, sell_by: o.sell_by - 9, ..o.clone() },
    ];
    let ids = w.hand(&w.ladder(&list)).unwrap();
    assert_eq!(Vec::<u64>::try_from_val(&w.env, &ids).unwrap(), vec![&w.env, 1, 2, 3]);
    assert_eq!(w.balance(&w.account), FUNDS - 2000);
    assert_eq!((w.current().budget, w.current().scripts.len()), (0, 1));
    for (id, o) in (1..).zip(&list) {
        let p = w.puts().put(&id);
        assert_eq!((p.writer, p.sats, p.strike, p.premium), (w.account.clone(), o.sats, o.strike, o.premium));
        assert_eq!((p.btc_script, p.sell_by, p.expiry_height), (Bytes::from_slice(&w.env, &script(o.script)), o.sell_by, o.expiry));
        w.buy(id);
    }

    // one payment for the first put, one transaction that pays the other two
    let two = sim::tx(false, 8, &[(2000, &script(2)), (1500, &script(3))]);
    w.mine(6, &[sim::tx(false, 7, &[(1000, &script(1))]), two]);
    let before = w.balance(&w.holder);
    assert!(w.prove(2, 1).is_err(), "the payment of put 1 settles nothing else");
    for (id, pos) in [(1, 1), (2, 2), (3, 2)] {
        w.prove(id, pos).unwrap();
        assert!(w.prove(id, pos).is_err());
    }
    assert_eq!(w.balance(&w.holder) - before, 2000);
}

#[test]
fn a_ladder_is_written_whole_or_not_at_all() {
    let w = World::new();
    let o = w.offer();
    let second = Offer { script: 2, ..o.clone() };
    let rest = Offer { sats: 2002, strike: 1001, premium: 21, script: 3, ..o.clone() };
    for (list, want) in [
        (&[o.clone(), Offer { script: 5, ..o.clone() }][..], Error::ScriptNotListed),
        (&[o.clone(), o.clone()], Error::ScriptNotListed),
        (&[o.clone(), Offer { premium: 9, ..second.clone() }], Error::PremiumTooLow),
        // each fits the budget, together they are one unit over it
        (&[o.clone(), second.clone(), rest], Error::OverBudget),
    ] {
        refused(w.hand(&w.ladder(list)), want);
    }
    // a term only `puts` knows: the second put would end before the tip
    let ended = [o.clone(), Offer { expiry: 1, ..second.clone() }];
    assert!(w.hand(&w.ladder(&ended)).is_err() && w.owner(&w.ladder(&ended)).is_err());
    assert_eq!((w.puts().count(), w.balance(&w.account), w.current()), (0, FUNDS, w.unspent()));

    // the owner is above the mandate here too
    w.owner(&w.ladder(&[Offer { strike: 9000, script: 9, ..o }, second])).unwrap();
    assert_eq!((w.puts().count(), w.balance(&w.account), w.current()), (2, FUNDS - 9500, w.unspent()));
}

#[test]
fn a_delegate_brings_cash_home_even_after_the_mandate_ends() {
    let w = World::new();
    let o = w.offer();
    let id = w.write(&o).unwrap();
    w.env.ledger().set_timestamp(o.sell_by + 1);
    refused(w.write(&Offer { script: 2, sell_by: w.now() + 1, ..o.clone() }), Error::MandateOver);
    refused(w.write(&Offer { script: 2, ..o }), Error::MandateOver);
    let cancel = Node(w.puts.clone(), "cancel", vec![&w.env, id.into_val(&w.env)], List::new());
    w.hand(&cancel).unwrap();
    assert_eq!((w.balance(&w.account), w.puts().put(&id).status), (FUNDS, Status::Cancelled));
    assert_eq!(w.current().budget, BUDGET - 500, "a cancelled offer does not refill the budget");

    let withdraw = Node(w.puts.clone(), "withdraw", vec![&w.env, w.account.into_val(&w.env)], List::new());
    let nothing = w.hand(&withdraw).unwrap_err();
    assert!(nothing.contains("121"), "the signature passed, puts had no credit: {nothing}");
}

#[test]
fn revoke_and_a_new_owner_end_the_mandate() {
    let w = World::new();
    let tree = w.ladder(&[w.offer()]);
    w.owner(&w.on_account("revoke", Vec::new(&w.env))).unwrap();
    refused(w.hand(&tree), Error::NoMandate);
    w.mandate(&w.terms()).unwrap();

    let next = key(2);
    let wrong = (public(&w.env, &next), proof(&w.env, &w.owner, &w.puts));
    assert!(w.owner(&w.on_account("set_owner", wrong.into_val(&w.env))).is_err(), "a key nobody proved");
    let borrowed = sign(&w.env, &next, &public(&w.env, &next).to_array(), AUTH);
    assert!(w.owner(&w.on_account("set_owner", (public(&w.env, &next), borrowed).into_val(&w.env))).is_err());
    w.owner(&w.on_account("set_owner", (public(&w.env, &next), proof(&w.env, &next, &w.puts)).into_val(&w.env))).unwrap();
    refused(w.hand(&tree), Error::NoMandate);
    assert!(w.mandate(&w.terms()).is_err(), "the old key is out");
    let set = w.on_account("set_mandate", (w.terms(),).into_val(&w.env));
    w.call(&By::Owner(&next, AUTH), &set, &set).unwrap();
}

#[test]
#[should_panic]
fn an_account_cannot_be_made_with_a_key_nobody_holds() {
    let w = World::new();
    w.env.register(Writer, (public(&w.env, &key(1)), proof(&w.env, &key(2), &w.puts), w.puts.clone()));
}

/// A `puts` contract of the stranger's own, beside the one the World uses.
fn another_puts(w: &World) -> Address {
    w.env.register(Puts, (w.cash.clone(), w.headers.clone(), 6u32, 7200u64, 6u32, 10_000i128, 86_400u64))
}

#[test]
#[should_panic]
fn a_proof_made_for_one_puts_does_not_install_the_key_under_another() {
    let w = World::new();
    // the owner's key and its proof, public in the deployment transaction, with the stranger's puts
    let proof = proof(&w.env, &w.owner, &w.puts);
    w.env.register(Writer, (public(&w.env, &w.owner), proof, another_puts(&w)));
}

#[test]
fn set_owner_needs_a_proof_made_for_this_accounts_puts() {
    let w = World::new();
    let next = key(2);
    let carried = (public(&w.env, &next), proof(&w.env, &next, &another_puts(&w)));
    assert!(w.owner(&w.on_account("set_owner", carried.into_val(&w.env))).is_err(), "a proof made for another puts");
    let own = (public(&w.env, &next), proof(&w.env, &next, &w.puts));
    w.owner(&w.on_account("set_owner", own.into_val(&w.env))).unwrap();
}

#[test]
fn a_mandate_that_cannot_work_is_refused() {
    let w = World::new();
    let ok = w.terms();
    for bad in [
        Mandate { delegate: w.account.clone(), ..ok.clone() },
        Mandate { delegate: w.account().puts(), ..ok.clone() },
        Mandate { delegate: w.cash.clone(), ..ok.clone() },
        Mandate { scripts: Vec::new(&w.env), ..ok.clone() },
        Mandate { max_price: 0, ..ok.clone() },
        Mandate { min_premium_bps: 0, ..ok.clone() },
        Mandate { min_premium_bps: 10_001, ..ok.clone() },
        Mandate { budget: 0, ..ok.clone() },
        Mandate { budget: i128::MAX / 100_000_000 + 1, ..ok.clone() },
        Mandate { valid_until: w.now(), ..ok.clone() },
    ] {
        refused(w.mandate(&bad), Error::BadMandate);
    }
    assert_eq!(w.current(), w.unspent());
}

/// The owner signs a mandate against what it sees. Anybody may put that
/// signature on the ledger later, so it must be worth nothing once things moved.
#[test]
fn a_mandate_signed_before_an_offer_or_a_revoke_is_void() {
    let w = World::new();
    let smaller = Mandate { budget: 500, ..w.terms() };
    w.write(&w.offer()).unwrap();
    refused(w.mandate(&smaller), Error::StaleMandate);
    assert_eq!(w.current().budget, BUDGET - 500, "the two budgets do not add up");

    let signed = w.terms();
    w.owner(&w.on_account("revoke", Vec::new(&w.env))).unwrap();
    refused(w.mandate(&signed), Error::StaleMandate);
    assert_eq!(w.account().mandate(), None);

    let (one, two) = (w.terms(), Mandate { budget: 1, ..w.terms() });
    w.mandate(&one).unwrap();
    refused(w.mandate(&two), Error::StaleMandate);
}

/// Whatever the delegate signs, cash leaves the account only as the strike of a
/// put on the owner's terms, and never more than the budget in total.
#[test]
fn random_offers_never_leave_the_mandate() {
    let near = |at: i128| prop_oneof![Just(at - 1), Just(at), Just(at + 1), 1..at * 3];
    let wild = (near(1000), near(500), near(10), 1u8..7, -1i64..2, -1i32..2);
    let fair = (1000i128..1100, 1i128..=500, 10i128..20, 1u8..5, -1i64..1, -1i32..1);
    let offer = prop_oneof![1 => wild, 2 => fair];
    let ladders = prop::collection::vec((prop::collection::vec(offer, 1..4), any::<bool>()), 1..12);
    let rng = TestRng::from_seed(RngAlgorithm::ChaCha, &[11; 32]);
    let accepted = Cell::new(0);
    TestRunner::new_with_rng(Config { cases: 40, failure_persistence: None, ..Config::default() }, rng)
        .run(&ladders, |ladders| {
            let w = World::new();
            let m = w.terms();
            for (ladder, cancel) in ladders {
                let list: List<Offer> = ladder
                    .iter()
                    .map(|&(sats, strike, premium, script, late, high)| Offer {
                        writer: w.account.clone(),
                        sats: sats as u64,
                        strike,
                        premium,
                        script,
                        sell_by: m.valid_until.checked_add_signed(late).unwrap(),
                        expiry: m.last_expiry_height.checked_add_signed(high).unwrap(),
                    })
                    .collect();
                let before = w.puts().count();
                let written = w.hand(&w.ladder(&list)).is_ok();
                let last = w.puts().count();
                prop_assert_eq!(last - before, if written { list.len() as u64 } else { 0 });
                if written {
                    accepted.set(accepted.get() + 1);
                    if cancel {
                        w.hand(&Node(w.puts.clone(), "cancel", vec![&w.env, last.into_val(&w.env)], List::new())).unwrap();
                    }
                }
            }
            let (mut locked, mut total) = (0, 0);
            let mut seen = List::new();
            for id in 1..=w.puts().count() {
                let p = w.puts().put(&id);
                total += p.strike;
                locked += if p.status == Status::Open { p.strike } else { 0 };
                prop_assert!(m.scripts.contains(&p.btc_script) && !seen.contains(&p.btc_script));
                prop_assert!(p.strike * 100_000_000 <= m.max_price * p.sats as i128);
                prop_assert!(p.premium * 10_000 >= p.strike * m.min_premium_bps as i128);
                prop_assert!(p.sell_by <= m.valid_until && p.expiry_height <= m.last_expiry_height);
                seen.push(p.btc_script);
            }
            prop_assert!(total <= m.budget);
            prop_assert_eq!(w.current().budget, m.budget - total);
            prop_assert_eq!(w.balance(&w.account), FUNDS - locked);
            Ok(())
        })
        .unwrap();
    assert!(accepted.get() > 20, "only {} ladders were accepted", accepted.get());
}

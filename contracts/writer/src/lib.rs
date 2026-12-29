#![no_std]
//! A put writer whose money answers to two keys.
//!
//! The owner is one ML-DSA-65 key (FIPS 204, CAP-87) and can do anything. It
//! signs a mandate, and the delegate it names, any Stellar address (CAP-71),
//! can then offer puts inside those terms, cancel any unsold offer of the
//! account and collect a credit. One signature offers a whole ladder of puts,
//! all of them or none. The `puts` contract does not know about any of this: it
//! calls `writer.require_auth()` as it does for every writer.
//!
//! What a stolen delegate key can do: sell the owner's puts at the worst terms
//! the owner signed. The strike then goes to a holder only against bitcoin paid
//! to an address the owner listed, at no more than `max_price` per bitcoin.
//!
//! The owner signs CAP-71 credentials (`ADDRESS_V2`), which name the account.
//! The older `ADDRESS` kind does not, so use one key per account with it.
//!
//! The proof that installs an owner key signs the key and the `puts` contract
//! together. The proof is public in the deployment transaction, so a proof of
//! the key alone would let a stranger deploy this code with the same key and a
//! `puts` of his own, and show the owner an account that looks like theirs.

use soroban_sdk::{
    auth::{Context, ContractContext, CustomAccountInterface, InvokerContractAuthEntry, SubContractInvocation},
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    crypto::Hash,
    panic_with_error, symbol_short, vec,
    xdr::ToXdr,
    Address, Bytes, BytesN, Env, IntoVal, Symbol, TryFromVal, Val, Vec,
};

const SATS_PER_BTC: i128 = 100_000_000;
const DAY: u32 = 17_280;
const LIVE_EXTEND: u32 = 120 * DAY;
/// ML-DSA context strings. A signature made for one is never valid for the other.
const AUTH: &[u8] = b"hardfloor writer auth v1";
const KEY: &[u8] = b"hardfloor writer key v1";

pub type OwnerKey = BytesN<1952>;
pub type OwnerSig = BytesN<3309>;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    BadMandate = 201,
    NoMandate = 202,
    NotDelegate = 203,
    NotAllowed = 204,
    MandateOver = 205,
    ScriptNotListed = 206,
    PriceTooHigh = 207,
    PremiumTooLow = 208,
    OverBudget = 209,
    ExpiryTooLate = 210,
    StaleMandate = 211,
}

/// What the delegate may do, signed by the owner.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Mandate {
    pub delegate: Address,
    /// the owner's Bitcoin addresses still unused, one put each. List an address
    /// in one account only: `puts` counts a payment once per writer
    pub scripts: Vec<Bytes>,
    /// most cash per whole bitcoin
    pub max_price: i128,
    /// least premium, in hundredths of a percent of the strike
    pub min_premium_bps: u32,
    /// strikes the delegate may still lock. A cancelled offer does not refill it
    pub budget: i128,
    /// no new offer, and no offer on sale, after this time
    pub valid_until: u64,
    pub last_expiry_height: u32,
    /// `seq()` when the owner signed
    pub seq: u32,
}

/// One put to write. The fields are the arguments of `puts.write`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Offer {
    pub sats: u64,
    pub strike: i128,
    pub premium: i128,
    pub btc_script: Bytes,
    pub sell_by: u64,
    pub expiry_height: u32,
}

// The part of the `puts` contract this one uses.
#[contracttype]
#[derive(Clone)]
pub struct Config {
    pub cash: Address,
    pub headers: Address,
    pub min_conf: u32,
    pub max_tip_age_secs: u64,
    pub min_expiry_blocks: u32,
    pub max_open_strike: i128,
    pub challenge_secs: u64,
}

#[contractclient(name = "PutsClient")]
pub trait PutsInterface {
    fn config(env: Env) -> Config;
    fn write(
        env: Env,
        writer: Address,
        sats: u64,
        strike: i128,
        premium: i128,
        btc_script: Bytes,
        sell_by: u64,
        expiry_height: u32,
    ) -> u64;
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Owner,
    Mandate,
    Puts,
    /// the cash of `puts`, which cannot be asked while it is calling us
    Cash,
    Seq,
}

#[contractevent(topics = ["mandate_set"])]
pub struct MandateSet {
    #[topic]
    pub delegate: Address,
    pub budget: i128,
    pub valid_until: u64,
}

#[contractevent(topics = ["mandate_revoked"])]
pub struct MandateRevoked {}

#[contractevent(topics = ["owner_set"])]
pub struct OwnerSet {}

fn live(env: &Env) {
    env.storage().instance().extend_ttl(LIVE_EXTEND - 30 * DAY, LIVE_EXTEND);
}

/// Traps unless `key` made `sig` over `message` for this purpose.
fn verify(env: &Env, key: &OwnerKey, message: &Bytes, sig: &OwnerSig, purpose: &[u8]) {
    env.crypto().ml_dsa_65_verify(key, message, sig, &Bytes::from_slice(env, purpose));
}

/// Installs an owner key only if somebody can sign with it, for this `puts`.
/// The signed message is the key followed by the XDR of the `puts` address.
fn install(env: &Env, owner: &OwnerKey, proof: &OwnerSig, puts: &Address) {
    let mut message: Bytes = owner.clone().into();
    message.append(&puts.clone().to_xdr(env));
    verify(env, owner, &message, proof, KEY);
    env.storage().instance().set(&Key::Owner, owner);
    OwnerSet {}.publish(env);
}

/// Voids every mandate signed before this moment and not yet on the ledger.
fn move_on(env: &Env) {
    env.storage().instance().update(&Key::Seq, |seq: Option<u32>| seq.unwrap_or(0) + 1);
}

fn drop_mandate(env: &Env) {
    env.storage().instance().remove(&Key::Mandate);
    move_on(env);
}

fn cash(env: &Env) -> Address {
    env.storage().instance().get(&Key::Cash).unwrap()
}

/// The value of argument `i`, or a refusal if it is missing or of another type.
fn arg<T: TryFromVal<Env, Val>>(env: &Env, call: &ContractContext, i: u32) -> Result<T, Error> {
    let val = call.args.get(i).ok_or(Error::NotAllowed)?;
    T::try_from_val(env, &val).map_err(|_| Error::NotAllowed)
}

/// Takes one offer out of the mandate, or says which term it breaks.
fn spend(env: &Env, m: &mut Mandate, o: &Offer) -> Result<(), Error> {
    if env.ledger().timestamp() > m.valid_until || o.sell_by > m.valid_until {
        return Err(Error::MandateOver);
    }
    if o.expiry_height > m.last_expiry_height {
        return Err(Error::ExpiryTooLate);
    }
    if o.strike <= 0 || o.strike > m.budget {
        return Err(Error::OverBudget);
    }
    // set_mandate bounds the budget, so no product of the strike overflows
    if o.strike * SATS_PER_BTC > m.max_price.saturating_mul(o.sats as i128) {
        return Err(Error::PriceTooHigh);
    }
    if o.premium.saturating_mul(10_000) < o.strike * m.min_premium_bps as i128 {
        return Err(Error::PremiumTooLow);
    }
    let at = m.scripts.first_index_of(&o.btc_script).ok_or(Error::ScriptNotListed)?;
    m.scripts.remove(at);
    m.budget -= o.strike;
    Ok(())
}

#[contract]
pub struct Writer;

#[contractimpl]
impl Writer {
    /// `proof` is the owner key's signature over its own bytes followed by the XDR of
    /// `puts`. `puts` is fixed for good.
    pub fn __constructor(env: Env, owner: BytesN<1952>, proof: BytesN<3309>, puts: Address) {
        install(&env, &owner, &proof, &puts);
        env.storage().instance().set(&Key::Cash, &PutsClient::new(&env, &puts).config().cash);
        env.storage().instance().set(&Key::Puts, &puts);
        live(&env);
    }

    /// Writes every put in `offers` and returns their ids, or writes none. Each
    /// has its own strike locked and is settled by its own Bitcoin payment.
    /// The owner signs, or the delegate inside the mandate.
    pub fn offer(env: Env, offers: Vec<Offer>) -> Vec<u64> {
        let me = env.current_contract_address();
        me.require_auth();
        let (puts, cash) = (Self::puts(env.clone()), cash(&env));
        let mut ids = Vec::new(&env);
        for o in offers.iter() {
            // `puts` pulls exactly this strike, once
            env.authorize_as_current_contract(vec![
                &env,
                InvokerContractAuthEntry::Contract(SubContractInvocation {
                    context: ContractContext {
                        contract: cash.clone(),
                        fn_name: symbol_short!("transfer"),
                        args: (&me, &puts, o.strike).into_val(&env),
                    },
                    sub_invocations: vec![&env],
                }),
            ]);
            ids.push_back(PutsClient::new(&env, &puts).write(
                &me, &o.sats, &o.strike, &o.premium, &o.btc_script, &o.sell_by, &o.expiry_height,
            ));
        }
        ids
    }

    /// Replaces the whole mandate, unless the delegate wrote an offer or the owner
    /// ended a mandate after this one was signed. Owner only.
    pub fn set_mandate(env: Env, mandate: Mandate) {
        let me = env.current_contract_address();
        me.require_auth();
        if mandate.seq != Self::seq(env.clone()) {
            panic_with_error!(&env, Error::StaleMandate);
        }
        if [me, Self::puts(env.clone()), cash(&env)].contains(&mandate.delegate)
            || mandate.scripts.is_empty()
            || mandate.max_price <= 0
            || !(1..=10_000).contains(&mandate.min_premium_bps)
            || mandate.budget <= 0
            || mandate.budget > i128::MAX / SATS_PER_BTC
            || mandate.valid_until <= env.ledger().timestamp()
        {
            panic_with_error!(&env, Error::BadMandate);
        }
        live(&env);
        move_on(&env);
        env.storage().instance().set(&Key::Mandate, &mandate);
        MandateSet { delegate: mandate.delegate, budget: mandate.budget, valid_until: mandate.valid_until }.publish(&env);
    }

    /// Ends the mandate at once, and any signed one still on its way. Puts already
    /// on sale stay on sale. Owner only.
    pub fn revoke(env: Env) {
        env.current_contract_address().require_auth();
        drop_mandate(&env);
        live(&env);
        MandateRevoked {}.publish(&env);
    }

    /// Hands the account to a new key, and ends the old owner's mandate. Owner only.
    pub fn set_owner(env: Env, owner: BytesN<1952>, proof: BytesN<3309>) {
        env.current_contract_address().require_auth();
        install(&env, &owner, &proof, &Self::puts(env.clone()));
        drop_mandate(&env);
        live(&env);
    }

    pub fn owner(env: Env) -> BytesN<1952> {
        env.storage().instance().get(&Key::Owner).unwrap()
    }

    pub fn puts(env: Env) -> Address {
        env.storage().instance().get(&Key::Puts).unwrap()
    }

    /// The number the next mandate has to carry.
    pub fn seq(env: Env) -> u32 {
        env.storage().instance().get(&Key::Seq).unwrap_or(0)
    }

    pub fn mandate(env: Env) -> Option<Mandate> {
        env.storage().instance().get(&Key::Mandate)
    }
}

#[contractimpl]
impl CustomAccountInterface for Writer {
    /// The owner's signature, or nothing when the delegate signs.
    type Signature = Option<OwnerSig>;
    type Error = Error;

    fn __check_auth(
        env: Env,
        signature_payload: Hash<32>,
        owner_sig: Option<OwnerSig>,
        auth_contexts: Vec<Context>,
    ) -> Result<(), Error> {
        live(&env);
        if let Some(sig) = owner_sig {
            verify(&env, &Self::owner(env.clone()), &signature_payload.into(), &sig, AUTH);
            return Ok(());
        }

        let mut m = Self::mandate(env.clone()).ok_or(Error::NoMandate)?;
        if env.custom_account().get_delegated_signers() != Vec::from_array(&env, [m.delegate.clone()]) {
            return Err(Error::NotDelegate);
        }
        env.custom_account().delegate_auth(&m.delegate);

        // one call and nothing under it. A second entry could be any call at all
        let call = match (auth_contexts.len(), auth_contexts.get(0)) {
            (1, Some(Context::Contract(c))) => c,
            _ => return Err(Error::NotAllowed),
        };
        let me = env.current_contract_address();
        if call.contract == me && call.fn_name == symbol_short!("offer") {
            let offers: Vec<Offer> = arg(&env, &call, 0)?;
            if offers.is_empty() {
                return Err(Error::NotAllowed);
            }
            for o in offers.iter() {
                spend(&env, &mut m, &o)?;
            }
            move_on(&env);
            env.storage().instance().set(&Key::Mandate, &m);
            return Ok(());
        }
        // both only ever bring cash home, to the account that wrote the put
        let home = call.fn_name == symbol_short!("cancel")
            || (call.fn_name == Symbol::new(&env, "withdraw") && arg::<Address>(&env, &call, 0)? == me);
        if call.contract == Self::puts(env.clone()) && home {
            return Ok(());
        }
        Err(Error::NotAllowed)
    }
}

#[cfg(test)]
mod test;

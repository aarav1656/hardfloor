import { useEffect, useState } from 'react';
import { DEPLOYMENT, OWN_PAYMENT } from '../deployment.ts';
import { type Put, STATUS, getPut, money } from '../lib/puts.ts';
import { MEASUREMENTS } from '../measurements.ts';
import { OneAddress, PriceNote, ProofWindow, Source, TestOnly, TxLink, errorText } from '../ui.tsx';
import { Showcase } from './Showcase.tsx';

const INSTRUCTION_LIMIT = 400_000_000;
const CALLS = [
  ['submit_1', 'Relay 1 header'],
  ['submit_24_across_retarget', 'Relay 24 headers across a difficulty change'],
  ['submit_144', 'Relay 144 headers, one day'],
  ['exercise', 'Prove a payment and pay the holder'],
] as const;

// Each quote was read on its own page, each minimum from the venue's API, on 2026-12-28.
const SAID = [
  {
    quote:
      'We have expenses denominated primarily in United States dollars. As such, we are likely to need to sell a portion of the bitcoin we mine to generate dollars to meet expenses.',
    who: 'Cipher Mining, a listed miner, in its annual report for 2023',
    url: 'https://www.sec.gov/Archives/edgar/data/1819989/000095017024025442/cifr-20231231.htm',
  },
  {
    quote:
      'Electricity for the miners was paid each month with the bitcoin mined. Of the .9 BTC mined between 2021 and today, .7 BTC went to electricity costs.',
    who: 'A home miner with six machines, r/Bitcoin, 2024',
    url: 'https://www.reddit.com/r/Bitcoin/comments/1cr3m1b/psa_i_lost_nearly_all_my_bitcoin_by_mining_bitcoin/',
  },
  {
    quote: "Can't immediately pay my bills with it. Is influenced by the market trends, so if there's a crash like with Bitcoin, I lose money.",
    who: 'A freelancer on why they do not take crypto, r/freelance, 2018',
    url: 'https://www.reddit.com/r/freelance/comments/83xx0f/comment/dvlreeg/',
  },
  {
    quote: 'which crypto exchange allows for crypto options trading with expiration (call or put) without KYC?',
    who: 'A trader asking on r/CryptoFutures, 2024',
    url: 'https://www.reddit.com/r/CryptoFutures/comments/1g6c3cr/crypto_exchange_with_call_or_put_options_without/',
  },
];
const DERIBIT = 'https://support.deribit.com/hc/en-us/articles/';

function Need() {
  return (
    <section aria-labelledby="need">
      <h2 id="need">Dollar bills, bitcoin income</h2>
      <ul className="said">
        {SAID.map((s) => (
          <li key={s.url}>
            <blockquote>{s.quote}</blockquote>
            <a href={s.url} target="_blank" rel="noreferrer">
              {s.who}
            </a>
          </li>
        ))}
      </ul>
      <p>
        Deribit, a large bitcoin options venue, asks every client to{' '}
        <a href={`${DERIBIT}25944516151965-Verify-as-Individual`} target="_blank" rel="noreferrer">
          verify their identity before any deposit
        </a>
        ,{' '}
        <a href={`${DERIBIT}25944547383453-Custody-Policy`} target="_blank" rel="noreferrer">
          takes custody of margin
        </a>{' '}
        and{' '}
        <a href={`${DERIBIT}25944487427741-Restricted-Jurisdictions`} target="_blank" rel="noreferrer">
          is closed to residents of the United States, Canada and Japan
        </a>
        , among others. The smallest bitcoin option on Deribit, Binance, Bybit or OKX covers 0.01 BTC, about 483 USD of coins on
        2026-12-28. A put settled here covered 22,107 sats, 45 times less, with no exchange account.
      </p>
    </section>
  );
}

/** Shown only once ops/own-payment.mjs has recorded the settlement. */
function OwnBitcoin() {
  const own = OWN_PAYMENT;
  const [live, setLive] = useState<Put | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (DEPLOYMENT && own?.settled) getPut(DEPLOYMENT.puts.id, BigInt(own.put)).then(setLive, (err) => setError(errorText(err)));
  }, [own]);
  if (!own?.settled) return null;
  const changed = live && (STATUS[live.status] !== 'Exercised' || live.strike !== BigInt(own.strike) || live.sats !== BigInt(own.sats));
  return (
    <section aria-labelledby="own" className="card">
      <h2 id="own">Settled with the team's own bitcoin</h2>
      <p>This payment came from the team's own wallet. It is not a customer's.</p>
      <Source at={own.settled.at.slice(0, 16).replace('T', ' ') + ' UTC'} live={!!live} error={error} changed={changed ? [`put ${own.put}`] : []} />
      <dl className="facts">
        <dt>Floor</dt>
        <dd>{own.floor_usd.toLocaleString('en-US')} USD per BTC</dd>
        <dt>Bitcoin paid</dt>
        <dd>
          {own.settled.value.toLocaleString('en-US')} sats in block {own.settled.height.toLocaleString('en-US')}{' '}
          <a href={`https://mempool.space/tx/${own.settled.txid}`} target="_blank" rel="noreferrer">
            {own.settled.txid}
          </a>
        </dd>
        <dt>Paid to the holder</dt>
        <dd>
          {money(BigInt(own.strike))} <TxLink hash={own.settled.payout_tx} />
        </dd>
      </dl>
    </section>
  );
}

function Measured() {
  const m = MEASUREMENTS;
  if (!m) return null;
  return (
    <section aria-labelledby="measured">
      <h2 id="measured">Measured on Stellar testnet, {new Date(m.measured_at).toISOString().slice(0, 10)}</h2>
      <ul className="measured">
        {CALLS.flatMap(([key, label]) => {
          const c = m[key];
          return c?.successful
            ? [
                <li key={key}>
                  <h3>{label}</h3>
                  <dl className="facts">
                    <dt>Instructions</dt>
                    <dd>{c.instructions.toLocaleString('en-US')}</dd>
                    <dt>Share of the limit</dt>
                    <dd>{((c.instructions / INSTRUCTION_LIMIT) * 100).toFixed(1)}% of {INSTRUCTION_LIMIT.toLocaleString('en-US')}</dd>
                    <dt>Fee</dt>
                    <dd>{(c.fee_charged_stroops / 1e7).toFixed(6)} XLM</dd>
                    <dt>Transaction</dt>
                    <dd>
                      <TxLink hash={c.hash} />
                    </dd>
                  </dl>
                </li>,
              ]
            : [];
        })}
      </ul>
      <p>One day of Bitcoin is about 144 headers.</p>
      <p>After its checkpoint the contract needs every header up to the payment's block and 5 more: 6 confirmations.</p>
    </section>
  );
}

export function Overview() {
  return (
    <>
      <h1>A dollar floor for your bitcoin.</h1>
      <p className="lede">
        Lock in a price now. If bitcoin falls below it, send your coins to the writer's own Bitcoin address and a Stellar
        contract pays you that price in USDC. If it does not fall, keep your coins.
      </p>
      <p className="row">
        <a className="cta" href="#/try">
          Run a whole put on testnet
        </a>
      </p>

      <Showcase />
      <PriceNote />
      <OwnBitcoin />

      <ol className="steps">
        <li>
          <h2>A writer locks the money</h2>
          <p>They deposit the whole strike in USDC and name a Bitcoin address of their own.</p>
        </li>
        <li>
          <h2>You buy the floor</h2>
          <p>You pay a premium in USDC. The strike stays locked for you until a stated Bitcoin block.</p>
        </li>
        <li>
          <h2>You use it, or not</h2>
          <p>
            Below the strike, pay the bitcoin to the writer's address and hand the contract the proof. It checks the proof
            of work itself. No price feed, no bridge, nobody holds your coins.
          </p>
          <TestOnly />
        </li>
      </ol>

      <aside className="warning">
        <strong>Before you ever send coins:</strong> a Bitcoin payment cannot be undone, and the USDC arrives only after the
        payment is in a block and proven. A payment mined after the put's last block is yours to lose: the writer gets the
        coins and you get nothing. Pay from your own wallet, not from a large exchange batch, which cannot be proven.
      </aside>

      <section className="statements">
        <div>
          <h2>One address for every put</h2>
          <OneAddress />
        </div>
        <div>
          <h2>How long a proof stays valid</h2>
          <ProofWindow />
        </div>
      </section>

      <Need />

      <Measured />
    </>
  );
}

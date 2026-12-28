import { MEASUREMENTS } from '../measurements.ts';
import { OneAddress, PriceNote, ProofWindow, TestOnly, TxLink } from '../ui.tsx';
import { Showcase } from './Showcase.tsx';

const INSTRUCTION_LIMIT = 400_000_000;
const CALLS = [
  ['submit_1', 'Relay 1 header'],
  ['submit_24_across_retarget', 'Relay 24 headers across a difficulty change'],
  ['submit_144', 'Relay 144 headers, one day'],
  ['exercise', 'Prove a payment and pay the holder'],
] as const;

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

      <Measured />
    </>
  );
}

import { MEASUREMENTS } from '../measurements.ts';
import { Link } from '../router.tsx';
import { TxLink } from '../ui.tsx';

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
    <section className="plate" aria-labelledby="measured">
      <h2 id="measured">What each call costs</h2>
      <p>Measured on Stellar testnet, {new Date(m.measured_at).toISOString().slice(0, 10)}.</p>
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

export function NoOracle() {
  return (
    <>
      <div className="lead">
        <h1>It reads Bitcoin, not a price feed</h1>
        <p>Anyone can send the contract Bitcoin’s block headers. It checks each one by its own proof of work.</p>
      </div>
      <div className="checks">
        <section aria-labelledby="checks-h">
          <h2 id="checks-h">What it checks</h2>
          <ul>
            <li>Each header links to the last and meets Bitcoin’s difficulty</li>
            <li>Your payment is inside one of those blocks</li>
            <li>It pays the writer’s address at least the size of the put</li>
            <li>It was mined by the last block, with 6 confirmations</li>
          </ul>
        </section>
        <section aria-labelledby="never-h">
          <h2 id="never-h">What it never asks</h2>
          <ul>
            <li>The price of bitcoin</li>
            <li>Who made the payment</li>
            <li>A bridge, a wrapped coin or a custodian</li>
            <li>Permission from the writer</li>
          </ul>
        </section>
      </div>
      <Measured />
      <p>
        <Link to="/puts/headers">See the blocks it holds now</Link>
      </p>
    </>
  );
}

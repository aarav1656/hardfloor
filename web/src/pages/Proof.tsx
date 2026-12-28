import { DEPLOYMENT } from '../deployment.ts';
import { contractCode, explain } from '../lib/errors.ts';
import { TxLink } from '../ui.tsx';
import { Showcase } from './Showcase.tsx';

export function Proof() {
  const steps = DEPLOYMENT?.steps ?? [];
  return (
    <>
      <div className="lead">
        <h1>What it paid, and what it refused</h1>
        <p>One recorded run on Stellar testnet against real Bitcoin mainnet blocks.</p>
      </div>
      <Showcase />
      <section className="refusals" aria-labelledby="refused-h">
        <h2 id="refused-h">Refused by the contract</h2>
        <ul>
          {steps
            .filter((s) => s.refused)
            .map((s) => (
              <li key={s.step}>
                <h3>{s.step[0].toUpperCase() + s.step.slice(1)}</h3>
                <p>{contractCode(s.refused) !== null ? explain(s.refused) : s.refused}</p>
              </li>
            ))}
        </ul>
      </section>
      <section className="plate" aria-labelledby="ledger-h">
        <h2 id="ledger-h">Every transaction of the run</h2>
        <ul className="plainlist">
          {steps
            .filter((s) => s.hash)
            .map((s) => (
              <li key={s.hash}>
                {s.step[0].toUpperCase() + s.step.slice(1)} <TxLink hash={s.hash!} />
              </li>
            ))}
        </ul>
      </section>
    </>
  );
}

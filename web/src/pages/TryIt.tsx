import { useState } from 'react';
import { DEPLOYMENT } from '../deployment.ts';
import { type Note, type Outcome, STEPS, runDemo } from '../lib/demo.ts';
import { money } from '../lib/puts.ts';
import { Link } from '../router.tsx';
import { NOT_DEPLOYED, TestOnly, TxLink, errorText } from '../ui.tsx';

export function TryIt() {
  const [notes, setNotes] = useState<Note[][]>([]);
  const [state, setState] = useState<'idle' | 'running' | 'done' | 'failed'>('idle');
  const [error, setError] = useState('');
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  async function run() {
    setNotes([]);
    setOutcome(null);
    setState('running');
    try {
      setOutcome(
        await runDemo(DEPLOYMENT!, (step, note) =>
          setNotes((all) => {
            const next = STEPS.map((_, i) => all[i] ?? []);
            next[step] = [...next[step], note];
            return next;
          }),
        ),
      );
      setState('done');
    } catch (err) {
      setError(errorText(err));
      setState('failed');
    }
  }

  const current = notes.reduce((last, n, i) => (n.length ? i : last), -1);
  return (
    <>
      <div className="title">
        <h1>Run a whole put</h1>
        <p>One button, Stellar testnet, real Bitcoin mainnet blocks. You need no wallet and no bitcoin.</p>
      </div>
      <p className="warning">
        <strong>The Bitcoin payment in this run is a stranger's real mainnet transaction, not yours.</strong> Its receiving address plays the
        writer's address. The USDC is testnet USDC and has no value.
      </p>
      <TestOnly />
      <p>
        <button onClick={run} disabled={!DEPLOYMENT || state === 'running'}>
          {state === 'running' ? 'Running' : state === 'idle' ? 'Run the whole put' : 'Run again with new accounts'}
        </button>{' '}
        <Link className="btn quiet" to="/proof">
          See a finished one
        </Link>
      </p>
      <div aria-live="polite">
        {state === 'running' && <p className="working">Step {Math.min(current + 2, STEPS.length)} of {STEPS.length}. A full run takes a few minutes.</p>}
        {state === 'failed' && <p className="failure">The run stopped: {error}</p>}
        {outcome && (
          <section className="outcome" aria-labelledby="outcome-h">
            <h2 id="outcome-h">{money(outcome.paid)} paid for {outcome.sats.toLocaleString('en-US')} sats</h2>
            <p className="success">Every step finished: the holder was paid and the four bad calls were refused.</p>
            <p>
              The floor cost {money(outcome.premium)}. This run sets it just under today’s price, where the same coins sell for{' '}
              {outcome.worth.toFixed(2)} USD, so a real holder would keep them. It uses the floor anyway to show that it pays. <TxLink hash={outcome.tx}>Open the payout</TxLink>
            </p>
          </section>
        )}
      </div>
      {!DEPLOYMENT && <p className="failure">{NOT_DEPLOYED}</p>}
      <ol className="run">
        {STEPS.map((title, i) => (
          <li key={title} className={notes[i]?.length ? 'reached' : ''}>
            <h2>{title}</h2>
            {notes[i]?.length && i === 2 ? <TestOnly /> : null}
            {notes[i]?.map((n, j) => (
              <p key={j}>
                {n.text} {n.tx && <TxLink hash={n.tx} />}
                {n.btc && (
                  <a className="mono" href={`https://mempool.space/tx/${n.btc}`} target="_blank" rel="noreferrer">
                    Bitcoin tx {n.btc.slice(0, 10)}
                  </a>
                )}
              </p>
            ))}
          </li>
        ))}
      </ol>
    </>
  );
}

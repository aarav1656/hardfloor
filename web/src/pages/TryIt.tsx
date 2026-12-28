import { Check, LoaderCircle } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Notice, PageHead, Row, Ticket } from '../components/site.tsx';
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
      <PageHead title="Try a full run">One button, Stellar testnet, real Bitcoin mainnet blocks. You need no wallet and no bitcoin.</PageHead>
      <div className="mt-8 grid gap-4">
        <Notice tone="warn">
          <strong className="font-medium">The Bitcoin payment in this run is a stranger's real mainnet transaction, not yours.</strong> Its receiving
          address plays the writer's address. The USDC is testnet USDC and has no value.
        </Notice>
        <TestOnly />
      </div>
      <div className="mt-10 grid items-start gap-8 lg:grid-cols-[1fr_380px]">
        <div className="lg:order-2 lg:sticky lg:top-24">
          <Ticket title="The run">
            <div className="grid gap-5">
              <dl className="grid gap-2.5">
                <Row label="Steps">{STEPS.length}</Row>
                <Row label="Accounts">New, funded by the testnet faucet</Row>
                <Row label="Takes">A few minutes</Row>
              </dl>
              <Button variant="brand" size="lg" className="w-full" onClick={run} disabled={!DEPLOYMENT || state === 'running'}>
                {state === 'running' ? 'Running' : state === 'idle' ? 'Start the full run' : 'Run again with new accounts'}
              </Button>
              <Button asChild variant="outline" size="lg" className="w-full">
                <Link to="/proof">See a finished one</Link>
              </Button>
            </div>
          </Ticket>
        </div>
        <div className="grid gap-6 lg:order-1" aria-live="polite">
          {state === 'running' && (
            <Notice tone="busy">
              Step {Math.min(current + 2, STEPS.length)} of {STEPS.length}. A full run takes a few minutes.
            </Notice>
          )}
          {state === 'failed' && <Notice tone="bad">The run stopped: {error}</Notice>}
          {outcome && (
            <section aria-labelledby="outcome-h" className="grid gap-4 rounded-2xl border bg-card p-6 sm:p-8">
              <h2 id="outcome-h" className="text-[28px] leading-[34px] font-medium tracking-[-0.02em]">
                {money(outcome.paid)} paid for {outcome.sats.toLocaleString('en-US')} sats
              </h2>
              <Notice tone="good">Every step finished: the holder was paid and the four bad calls were refused.</Notice>
              <p className="text-[15px] leading-6 text-muted-foreground">
                The floor cost {money(outcome.premium)}. This run sets it just under today’s price, where the same coins sell for{' '}
                {outcome.worth.toFixed(2)} USD, so a real holder would keep them. It uses the floor anyway to show that it pays.{' '}
                <TxLink hash={outcome.tx}>Open the payout</TxLink>
              </p>
            </section>
          )}
          {!DEPLOYMENT && <Notice tone="bad">{NOT_DEPLOYED}</Notice>}
          <ol data-run className="grid">
            {STEPS.map((title, i) => {
              const reached = !!notes[i]?.length;
              const active = state === 'running' && i === current;
              return (
                <li key={title} className="relative grid grid-cols-[32px_1fr] gap-x-4 pb-8 last:pb-0">
                  <span
                    aria-hidden="true"
                    className={`z-10 grid size-8 place-items-center rounded-full border text-[13px] tabular-nums ${reached ? 'border-brand/50 bg-brand-soft text-brand' : 'bg-card text-muted-foreground'}`}
                  >
                    {active ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" /> : reached ? <Check className="size-4" /> : i + 1}
                  </span>
                  {i < STEPS.length - 1 && <span aria-hidden="true" className="absolute top-8 bottom-0 left-4 w-px bg-border" />}
                  <div className="min-w-0 pt-1">
                    <h2 className={`text-[16px] leading-6 font-medium ${reached ? '' : 'text-muted-foreground'}`}>{title}</h2>
                    {reached && i === 2 ? <div className="mt-2"><TestOnly /></div> : null}
                    {notes[i]?.map((n, j) => (
                      <p key={j} className="mt-1.5 text-[15px] leading-6 text-muted-foreground break-words">
                        {n.text} {n.tx && <TxLink hash={n.tx} />}
                        {n.btc && (
                          <a className="font-mono text-[13px] text-foreground underline underline-offset-4" href={`https://mempool.space/tx/${n.btc}`} target="_blank" rel="noreferrer">
                            Bitcoin tx {n.btc.slice(0, 10)}
                          </a>
                        )}
                      </p>
                    ))}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </>
  );
}

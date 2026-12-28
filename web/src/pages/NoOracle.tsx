import { Check, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Cell, DataRow, DataTable, Head, PageHead, SectionHead } from '../components/site.tsx';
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

const CHECKS = [
  ['What it checks', Check, 'text-good', ['Each header links to the last and meets Bitcoin’s difficulty', 'Your payment is inside one of those blocks', 'It pays the writer’s address at least the size of the put', 'It was mined by the last block, with 6 confirmations']],
  ['What it never asks', X, 'text-muted-foreground', ['The price of bitcoin', 'Who made the payment', 'A bridge, a wrapped coin or a custodian', 'Permission from the writer']],
] as const;

function Measured() {
  const m = MEASUREMENTS;
  if (!m) return null;
  const rows = CALLS.flatMap(([key, label]) => (m[key]?.successful ? [[key, label, m[key]] as const] : []));
  return (
    <section className="mt-20" aria-labelledby="measured">
      <SectionHead id="measured" title="What each call costs">
        Measured on Stellar testnet, {new Date(m.measured_at).toISOString().slice(0, 10)}. One day of Bitcoin is about 144 headers.
      </SectionHead>
      <DataTable
        head={
          <>
            <Head>Call</Head>
            <Head num>Instructions</Head>
            <Head num>Share of the limit</Head>
            <Head num>Fee</Head>
            <Head num>Transaction</Head>
          </>
        }
      >
        {rows.map(([key, label, c]) => (
          <DataRow key={key}>
            <Cell wide className="whitespace-normal font-medium md:max-w-[280px]">
              {label}
            </Cell>
            <Cell label="Instructions" num>
              {c.instructions.toLocaleString('en-US')}
            </Cell>
            <Cell label="Share of the limit" num>
              {((c.instructions / INSTRUCTION_LIMIT) * 100).toFixed(1)}% of {INSTRUCTION_LIMIT.toLocaleString('en-US')}
            </Cell>
            <Cell label="Fee" num>
              {(c.fee_charged_stroops / 1e7).toFixed(6)} XLM
            </Cell>
            <Cell label="Transaction" num>
              <TxLink hash={c.hash} />
            </Cell>
          </DataRow>
        ))}
      </DataTable>
      <p className="mt-4 text-[15px] text-muted-foreground">After its checkpoint the contract needs every header up to the payment's block and 5 more: 6 confirmations.</p>
    </section>
  );
}

export function NoOracle() {
  return (
    <>
      <PageHead title="It reads Bitcoin, not a price feed">Anyone can send the contract Bitcoin’s block headers. It checks each one by its own proof of work.</PageHead>
      <div className="mt-12 grid divide-y rounded-2xl border bg-card md:grid-cols-2 md:divide-x md:divide-y-0">
        {CHECKS.map(([title, Icon, tone, items]) => (
          <section key={title} aria-labelledby={`${title}-h`.replace(/ /g, '-')} className="p-6 sm:p-8">
            <h2 id={`${title}-h`.replace(/ /g, '-')} className="text-xl font-medium tracking-[-0.01em]">
              {title}
            </h2>
            <ul className="mt-5 grid gap-3.5">
              {items.map((t) => (
                <li key={t} className="flex gap-3 text-[16px] leading-6">
                  <Icon aria-hidden="true" className={`mt-0.5 size-[18px] shrink-0 ${tone}`} />
                  {t}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <Measured />
      <Button asChild variant="outline" className="mt-10">
        <Link to="/puts/headers">See the blocks it holds now</Link>
      </Button>
    </>
  );
}

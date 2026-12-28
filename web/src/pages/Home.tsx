import { useEffect, useState } from 'react';
import { ArrowRight, Bitcoin, Check, CircleDollarSign, ShieldX, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Payoff } from '../components/Payoff.tsx';
import { PutsTable } from '../components/PutsTable.tsx';
import { Out, SectionHead, Wrap } from '../components/site.tsx';
import { EXPLORER } from '../config.ts';
import { DEPLOYMENT, RECORDED } from '../deployment.ts';
import { usd } from '../lib/floor.ts';
import { useBtcPrice } from '../lib/price.ts';
import { STATUS, listPuts, money2 } from '../lib/puts.ts';
import { tipHeight } from '../lib/sources.ts';
import { Link } from '../router.tsx';

/** Open puts first, then the newest settled ones. */
function usePuts() {
  const [puts, setPuts] = useState(RECORDED?.puts ?? []);
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (DEPLOYMENT)
      listPuts(DEPLOYMENT.puts.id).then(
        (p) => (setPuts(p), setLive(true)),
        () => {},
      );
  }, []);
  return { puts, live };
}

const CHECKS = ['The full payout is locked before you pay the fee', 'No bridge, and nobody holds your coins', 'The contract never reads a price'];

export function Home() {
  const { puts, live } = usePuts();
  const btc = useBtcPrice();
  const [tip, setTip] = useState<number | null>(null);
  useEffect(() => {
    tipHeight().then(setTip, () => {});
  }, []);
  const demo = DEPLOYMENT?.demo;
  const put = puts.find((p) => p.id === BigInt(demo?.put_exercised ?? -1));
  const sale = puts.find((p) => p.id === BigInt(demo?.put_on_sale?.id ?? -1));
  if (!put || !sale || !demo?.payout_tx || !demo.price) return <Wrap className="py-24 text-bad">This build has no record of a finished put.</Wrap>;
  const payment = demo.payments[0];
  const open = puts.filter((p) => STATUS[p.status] === 'Open');
  const rows = [...open, ...puts.filter((p) => STATUS[p.status] === 'Exercised').reverse()].slice(0, 6);
  const proof = [
    {
      icon: Bitcoin,
      name: 'Bitcoin is paid',
      value: `${payment.value.toLocaleString('en-US')} sats`,
      says: `Mainnet block ${payment.height.toLocaleString('en-US')}. A stranger’s payment, standing in for the holder’s.`,
      link: <Out href={`https://mempool.space/tx/${payment.txid}`}>Payment</Out>,
    },
    {
      icon: ShieldX,
      name: 'A forged block is refused',
      value: '1 bit changed',
      says: 'The contract redoes Bitcoin’s proof of work and turns the header away.',
      link: (
        <Link to="/proof" className="underline decoration-border underline-offset-4 hover:decoration-current">
          Every refused call
        </Link>
      ),
    },
    {
      icon: CircleDollarSign,
      name: 'Dollars are paid',
      value: money2(put.strike),
      says: `Put ${put.id} on Stellar testnet. Bitcoin was at ${usd(Number(demo.price.btc_usd))}, above the floor, so this run only shows that the contract pays.`,
      link: <Out href={`${EXPLORER}/tx/${demo.payout_tx}`}>Payout</Out>,
    },
  ];
  return (
    <>
      <Wrap className="grid items-center gap-x-16 gap-y-12 pt-14 pb-20 lg:grid-cols-[1fr_520px] lg:pt-16 lg:pb-24">
        <div>
          <h1 className="text-[40px] leading-[1.08] font-medium tracking-[-0.035em] sm:text-[56px]">A dollar floor for your bitcoin</h1>
          <p className="mt-6 max-w-[46ch] text-lg leading-[1.6] text-muted-foreground">
            Pay a small fee and pick a price. If bitcoin falls below it, send your coins and a Stellar contract pays you that price in digital dollars
            (USDC).
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg">
              <Link to="/try">
                Try a full run <ArrowRight />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link to="/puts">See floors on sale</Link>
            </Button>
          </div>
          <ul className="mt-10 grid gap-3 text-[15px] text-muted-foreground">
            {CHECKS.map((t) => (
              <li key={t} className="flex items-center gap-2.5">
                <Check aria-hidden="true" className="size-4 shrink-0 text-brand" />
                {t}
              </li>
            ))}
          </ul>
        </div>
        <Payoff put={sale} />
      </Wrap>

      <section className="border-t py-20 lg:py-24" aria-labelledby="floors-h">
        <Wrap>
          <SectionHead id="floors-h" title="Floors on the desk">
            {btc ? `Bitcoin is at ${usd(btc.usd)} now (${btc.source}). ` : ''}Each floor is a put option. The writer has already locked its full payout.
          </SectionHead>
          <PutsTable
            puts={rows}
            tip={tip}
            phoneRows={3}
            action={() => (
              <Button asChild size="sm" variant="secondary">
                <Link to="/puts">Details</Link>
              </Button>
            )}
          />
          <p className="mt-4 text-sm text-muted-foreground">{live ? 'Read from testnet.' : RECORDED ? `Recorded ${RECORDED.at}. Reading testnet.` : 'Reading testnet.'}</p>
        </Wrap>
      </section>

      <section className="border-t py-20 lg:py-24" aria-labelledby="settled-h">
        <Wrap>
          <SectionHead id="settled-h" title="Settled by a real Bitcoin payment">
            You decide when to use your floor. The contract asks one question: was the bitcoin paid, in a block that carries real proof of work?
          </SectionHead>
          <ol className="grid border-t lg:grid-cols-3">
            {proof.map((b) => (
              <li key={b.name} className="border-b py-7 lg:border-b-0 lg:border-l lg:px-8 lg:py-8 lg:first:border-l-0 lg:first:pl-0">
                <b.icon aria-hidden="true" className="size-6 text-brand" strokeWidth={1.6} />
                <h3 className="mt-5 text-[15px] text-muted-foreground">{b.name}</h3>
                <p className="mt-1 text-[26px] leading-8 font-medium tracking-[-0.02em] tabular-nums">{b.value}</p>
                <p className="mt-3 text-[15px] leading-6 text-muted-foreground">{b.says}</p>
                <p className="mt-4 text-[15px]">{b.link}</p>
              </li>
            ))}
          </ol>
          <Button asChild variant="link" className="mt-6 px-0">
            <Link to="/no-oracle">
              How it reads Bitcoin <ArrowRight />
            </Link>
          </Button>
        </Wrap>
      </section>

      <section className="border-t py-20 lg:py-24" aria-labelledby="voice-h">
        <Wrap className="grid gap-x-16 gap-y-8 lg:grid-cols-[1fr_1.25fr]">
          <h2 id="voice-h" className="text-[28px] leading-[1.15] font-medium tracking-[-0.025em] sm:text-[34px]">
            Miners already sell bitcoin for dollars
          </h2>
          <figure>
            <blockquote className="text-[21px] leading-[1.5]">
              “As such, we are likely to need to sell a portion of the bitcoin we mine to generate dollars to meet expenses.”
            </blockquote>
            <figcaption className="mt-5 flex flex-wrap items-center justify-between gap-4 text-[15px] text-muted-foreground">
              <Out href="https://www.sec.gov/Archives/edgar/data/1819989/000095017024025442/cifr-20231231.htm">Cipher Mining, annual report for 2023</Out>
              <Button asChild variant="outline">
                <Link to="/why">Who else needs dollars</Link>
              </Button>
            </figcaption>
          </figure>
        </Wrap>
      </section>

      <Wrap className="pb-20 lg:pb-24">
        <section className="flex flex-wrap items-center justify-between gap-6 rounded-2xl border border-warn/30 bg-warn-soft p-7 sm:px-10" aria-labelledby="late-h">
          <div className="flex gap-4">
            <TriangleAlert aria-hidden="true" className="mt-1 size-5 shrink-0 text-warn" />
            <div>
              <h2 id="late-h" className="text-xl font-medium tracking-[-0.01em]">
                Late is lost
              </h2>
              <p className="mt-1.5 max-w-[62ch] text-[15px] leading-6 text-muted-foreground">
                A Bitcoin payment cannot be undone. Mined after the put’s last block, it goes to the writer and pays you nothing.
              </p>
            </div>
          </div>
          <Button asChild variant="outline">
            <Link to="/before-you-send">Read this before you send coins</Link>
          </Button>
        </section>
      </Wrap>
    </>
  );
}

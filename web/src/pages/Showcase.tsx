/**
 * The recorded put, shown as what moved: bitcoin above the floor line, USDC below it.
 * Ids and transactions come from deployments/testnet.json, the amounts from the contract.
 */
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Notice, Out, Row } from '../components/site.tsx';
import { TokenMark } from '../components/Token.tsx';
import { EXPLORER } from '../config.ts';
import { DEPLOYMENT, RECORDED } from '../deployment.ts';
import { floorUsd, usd } from '../lib/floor.ts';
import { useBtcPrice } from '../lib/price.ts';
import { type Put, getPut, money } from '../lib/puts.ts';
import { differs } from '../lib/recorded.ts';
import { Link } from '../router.tsx';
import { NOT_DEPLOYED, Source, TestOnly, errorText } from '../ui.tsx';

export function Showcase() {
  const d = DEPLOYMENT;
  const demo = d?.demo;
  const today = useBtcPrice();
  const [live, setLive] = useState<Put | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (d && demo) getPut(d.puts.id, BigInt(demo.put_exercised)).then(setLive, (err) => setError(errorText(err)));
  }, [d, demo]);
  const recorded = RECORDED?.puts.find((p) => p.id === BigInt(demo?.put_exercised ?? -1));
  const put = live ?? recorded;

  if (!d) return <Notice tone="bad">{NOT_DEPLOYED}</Notice>;
  if (!demo?.payout_tx || !demo.price) return <Notice tone="bad">This build's deployment file has no recorded run yet.</Notice>;
  const payment = demo.payments[0];
  const sale = demo.put_on_sale;
  const none = '······';

  return (
    <figure className="grid gap-4" aria-label="A put that was exercised">
      <figcaption className="grid gap-2">
        <p className="text-[17px] leading-7">A real put, exercised on Stellar testnet with a Bitcoin mainnet payment</p>
        <Source at={RECORDED?.at} live={!!live} error={error} changed={live && recorded ? differs([recorded], [live]).map((id) => `put ${id}`) : []} />
      </figcaption>
      <div className="grid divide-y rounded-2xl border bg-card lg:grid-cols-2 lg:divide-x lg:divide-y-0">
        <div className="p-6 sm:p-8">
          <p className="flex items-center gap-2.5 text-[15px] text-muted-foreground">
            <TokenMark code="BTC" className="size-6" /> Bitcoin, above the floor line
          </p>
          <p data-floor className="mt-4 text-[34px] leading-10 font-medium tracking-[-0.025em] tabular-nums" aria-live="polite">
            {put ? usd(floorUsd(put.strike, put.sats)) : none}
          </p>
          <p className="mt-1 text-[15px] leading-6 text-muted-foreground">
            floor per bitcoin. Reference price when it was written: {usd(Number(demo.price.btc_usd))}
            {today ? `. Reference price today: ${usd(today.usd)} (${today.source})` : ''}.
          </p>
          <dl className="mt-6 grid gap-2.5 border-t pt-5">
            <Row label="Size">{put ? `${put.sats.toLocaleString('en-US')} sats` : none}</Row>
            <Row label="Premium paid">{put ? money(put.premium) : none}</Row>
            <Row label="Bitcoin transaction">
              <Out href={`https://mempool.space/tx/${payment.txid}`} className="font-mono text-[13px] break-all">
                {payment.txid}
              </Out>
            </Row>
          </dl>
          <p className="mt-3 text-[13px] leading-5 text-muted-foreground">
            {payment.value.toLocaleString('en-US')} sats in block {payment.height.toLocaleString('en-US')}. A stranger's real payment, standing in for the holder's.
          </p>
        </div>
        <div className="p-6 sm:p-8">
          <p className="flex items-center gap-2.5 text-[15px] text-muted-foreground">
            <TokenMark code="USDC" className="size-6" /> USDC, below the floor line
          </p>
          <p className="mt-4 text-[34px] leading-10 font-medium tracking-[-0.025em] tabular-nums">{put ? money(put.strike) : none}</p>
          <p className="mt-1 text-[15px] leading-6 text-muted-foreground">paid to the holder</p>
          <dl className="mt-6 grid gap-2.5 border-t pt-5">
            <Row label="USDC payout transaction">
              <Out href={`${EXPLORER}/tx/${demo.payout_tx}`} className="font-mono text-[13px] break-all">
                {demo.payout_tx}
              </Out>
            </Row>
          </dl>
          <div className="mt-5">
            <TestOnly />
          </div>
          {sale && (
            <Button asChild variant="brand" size="lg" className="mt-6 w-full">
              <Link to="/puts">Put {sale.id} is on sale now</Link>
            </Button>
          )}
        </div>
      </div>
    </figure>
  );
}

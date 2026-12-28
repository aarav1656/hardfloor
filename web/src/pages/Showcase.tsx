/**
 * The recorded put, shown as what moved: bitcoin above the floor line, USDC below it.
 * Ids and transactions come from deployments/testnet.json, the amounts from the contract.
 */
import { useEffect, useState } from 'react';
import { EXPLORER } from '../config.ts';
import { DEPLOYMENT, RECORDED } from '../deployment.ts';
import { floorUsd, usd } from '../lib/floor.ts';
import { useBtcPrice } from '../lib/price.ts';
import { type Put, getPut, money } from '../lib/puts.ts';
import { differs } from '../lib/recorded.ts';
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

  if (!d) return <p className="failure">{NOT_DEPLOYED}</p>;
  if (!demo?.payout_tx || !demo.price) return <p className="failure">This build's deployment file has no recorded run yet.</p>;
  const payment = demo.payments[0];
  const sale = demo.put_on_sale;

  return (
    <figure className="receipt" aria-label="A put that was exercised">
      <div className="above">
        <p className="eyebrow">A real put, exercised on Stellar testnet with a Bitcoin mainnet payment</p>
        <Source at={RECORDED?.at} live={!!live} error={error} changed={live && recorded ? differs([recorded], [live]).map((id) => `put ${id}`) : []} />
        <p className="big" aria-live="polite">
          {put ? usd(floorUsd(put.strike, put.sats)) : '······'}
        </p>
        <p className="unit">
          floor per bitcoin. Reference price when it was written: {usd(Number(demo.price.btc_usd))}
          {today ? `. Reference price today: ${usd(today.usd)} (${today.source})` : ''}.
        </p>
        <dl className="moved">
          <dt>Size</dt>
          <dd>{put ? `${put.sats.toLocaleString('en-US')} sats` : '······'}</dd>
          <dt>Premium paid</dt>
          <dd>{put ? money(put.premium) : '······'}</dd>
          <dt>Bitcoin transaction</dt>
          <dd>
            <a href={`https://mempool.space/tx/${payment.txid}`} target="_blank" rel="noreferrer">
              {payment.txid}
            </a>
            <span className="note">
              {payment.value.toLocaleString('en-US')} sats in block {payment.height.toLocaleString('en-US')}. A stranger's real payment, standing in
              for the holder's.
            </span>
          </dd>
        </dl>
      </div>
      <div className="floor" aria-hidden="true" />
      <div className="below">
        <p className="paid">{put ? money(put.strike) : '······'} paid to the holder</p>
        <dl className="moved">
          <dt>USDC payout transaction</dt>
          <dd>
            <a href={`${EXPLORER}/tx/${demo.payout_tx}`} target="_blank" rel="noreferrer">
              {demo.payout_tx}
            </a>
          </dd>
        </dl>
        <TestOnly />
        {sale && (
          <p>
            <a href="#/puts">Put {sale.id} is on sale now</a>
          </p>
        )}
      </div>
    </figure>
  );
}

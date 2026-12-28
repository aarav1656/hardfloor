import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { usd } from '../lib/floor.ts';

const HIGH = 60_000;
const LOW = 30_000;
const START = 54_000;
const REST = 38_000;

const phone = matchMedia('(max-width: 640px)');
const usePhone = () =>
  useSyncExternalStore(
    (l) => {
      phone.addEventListener('change', l);
      return () => phone.removeEventListener('change', l);
    },
    () => phone.matches,
  );

const dollars = (v: number) => v.toFixed(2);
const whole = (v: number) => Math.round(v).toLocaleString('en-US');

/** Bitcoin is a ball and the put is the ground. Under the floor the coin drops to the writer and the dollars land on the slab. */
function Scene({ price, floor, sats, pays }: { price: number; floor: number; sats: number; pays: number }) {
  const small = usePhone();
  const under = price < floor;
  const ground = small ? 604 : 560;
  const x = small ? 846 : 1130;
  const r = small ? 44 : 66;
  const rise = small ? 170 : 300;
  const y = ground - r - (Math.max(0, price - floor) / (HIGH - floor)) * rise;
  const fallen = ground + (small ? 62 : 14) + ((floor - Math.min(price, floor)) / (floor - LOW)) * (small ? 40 : 88);
  const ringX = small ? 744 : 940;
  const left = small ? 540 : 120;
  const block = small ? 190 : 320;
  const tall = small ? 58 : 92;
  return (
    <svg className="scene" viewBox="0 0 1440 800" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <rect y="-1200" width="1440" height={1200 + ground} fill="#e8efe9" />
      <rect y={ground} width="1440" height={800 - ground} fill="#0f3b2c" />
      <rect x={x - r - 8} y={ground} width={(r + 8) * 2} height={800 - ground} fill="#0a2a1f" />
      <text x={left} y={ground + (small ? 82 : 142)} className="strike">
        {whole(floor)}
      </text>
      <text x={left} y={ground + (small ? 112 : 206)} className="under">
        {small ? 'your floor, in dollars' : 'dollars for each bitcoin, your floor'}
      </text>
      <g className="ring" style={{ transform: `translate(${ringX}px, ${fallen + r}px)`, opacity: under ? 1 : 0 }}>
        <circle r={r - 2} fill="#0f3b2c" stroke="#ff8a1f" strokeWidth="4" strokeDasharray="10 8" />
        <text y="-2" className="ring-word">
          market
        </text>
        <text y={small ? 16 : 22} className="ring-price">
          {whole(price)}
        </text>
      </g>
      <g className={under ? 'coin sold' : 'coin'} style={{ transform: `translate(${x}px, ${under ? 800 - r - 14 : y}px)` }}>
        <circle r={r} fill="#ff8a1f" />
        <text y="-2" className="coin-word">
          {under ? 'to the' : 'market'}
        </text>
        <text y={small ? 16 : 24} className="coin-price">
          {under ? 'writer' : whole(price)}
        </text>
      </g>
      <g className={under ? 'cash landed' : 'cash'} style={{ transform: `translate(${x - block / 2 - (small ? 22 : 0)}px, ${ground - tall}px)` }}>
        <rect width={block} height={tall} fill="#0a1f17" />
        <text x={block / 2} y={small ? 30 : 46} className="cash-sum">
          {dollars(pays)} USDC
        </text>
        <text x={block / 2} y={small ? 48 : 74} className="cash-word">
          for {sats.toLocaleString('en-US')} sats
        </text>
      </g>
    </svg>
  );
}

export function Fall({ children, floor, sats, pays, premium }: { children: ReactNode; floor: number; sats: number; pays: number; premium: number }) {
  const [price, setPrice] = useState(REST);
  const touched = useRef(false);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let frame = 0;
    let start = 0;
    const tick = (now: number) => {
      start ||= now;
      if (touched.current) return;
      const p = Math.min(1, Math.max(0, now - start - 500) / 1900);
      setPrice(START - (START - REST) * p * p);
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);
  const under = price < floor;
  const worth = (sats / 1e8) * price;
  return (
    <section className="fall" aria-label="What a put does when the price falls">
      <div className="fall-scene">
        <Scene price={price} floor={floor} sats={sats} pays={pays} />
        <div className="wrap fall-copy">{children}</div>
      </div>
      <div className="fall-read">
        <div className="wrap">
          <div className="fall-now">
            <label htmlFor="price">If bitcoin is at {usd(price)}</label>
            <p>
              {under ? (
                <>
                  <b>You get {dollars(pays)} USDC.</b> The same coins sell for {dollars(worth)} on the market.
                </>
              ) : (
                <>
                  <b>You keep your coins.</b> They are worth {dollars(worth)}. The put cost you {dollars(premium)} USDC.
                </>
              )}
            </p>
          </div>
          <input
            id="price"
            type="range"
            min={LOW}
            max={HIGH}
            step="100"
            value={price}
            aria-valuetext={`${usd(price)}, ${under ? 'below' : 'above'} the floor`}
            onChange={(e) => {
              touched.current = true;
              setPrice(Number(e.target.value));
            }}
          />
          <p className="fall-ends" aria-hidden="true">
            <span>{usd(LOW)}</span>
            <span>{usd(HIGH)}</span>
          </p>
        </div>
      </div>
    </section>
  );
}

import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Area, CartesianGrid, ComposedChart, Line, ReferenceDot, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { floorUsd, usd } from '../lib/floor.ts';
import { type Put, STATUS, money } from '../lib/puts.ts';
import { Link } from '../router.tsx';
import { Row, Status } from './site.tsx';

const LOW = 30_000;
const HIGH = 60_000;
const k = (v: number) => `${v / 1000}k`;

/** What one put is worth at every bitcoin price: flat under the floor, bitcoin's own line above it. */
export function Payoff({ put, live }: { put: Put; live: boolean }) {
  const [price, setPrice] = useState(38_000);
  const floor = floorUsd(put.strike, put.sats);
  const pays = Number(put.strike) / 1e7;
  const coins = (p: number) => (p * Number(put.sats)) / 1e8;
  const under = price < floor;
  const data = Array.from({ length: 61 }, (_, i) => LOW + i * 500).map((p) => ({ p, bare: coins(p), held: Math.max(coins(p), pays) }));
  return (
    <div className="w-full rounded-2xl border bg-card">
      <div className="flex items-center justify-between gap-4 border-b px-5 py-4 sm:px-6">
        <h2 className="text-[17px] font-medium tracking-[-0.01em]">
          {usd(floor)} floor <span className="text-muted-foreground">for {put.sats.toLocaleString('en-US')} sats</span>
        </h2>
        <Status tone={STATUS[put.status] === 'Open' ? 'good' : 'idle'}>{STATUS[put.status] === 'Open' ? (live ? 'On sale, testnet' : 'Reading testnet') : STATUS[put.status]}</Status>
      </div>
      <div className="p-5 sm:p-6">
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-[13px] text-muted-foreground">
          <span className="inline-flex items-center gap-2">
            <i aria-hidden="true" className="h-0.5 w-5 bg-chart-1" /> Your bitcoin with this floor
          </span>
          <span className="inline-flex items-center gap-2">
            <i aria-hidden="true" className="h-0 w-5 border-t-2 border-dashed border-chart-2" /> Without it
          </span>
        </div>
        <div className="mt-3 h-[220px]" role="img" aria-label={`Below ${usd(floor)} the value stays at ${pays.toFixed(2)} USDC. Above it, the value follows bitcoin.`}>
          <ResponsiveContainer>
            <ComposedChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: -18 }}>
              <defs>
                <linearGradient id="held" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="var(--chart-1)" stopOpacity={0.22} />
                  <stop offset="1" stopColor="var(--chart-1)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="p" type="number" domain={[LOW, HIGH]} ticks={[30_000, 40_000, 50_000, 60_000]} tickFormatter={k} axisLine={false} tickLine={false} tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }} />
              <YAxis domain={[10, 26]} ticks={[10, 15, 20, 25]} axisLine={false} tickLine={false} tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }} />
              <Line dataKey="bare" stroke="var(--chart-2)" strokeWidth={1.75} strokeDasharray="5 5" dot={false} isAnimationActive={false} />
              <Area dataKey="held" stroke="var(--chart-1)" strokeWidth={2} fill="url(#held)" isAnimationActive={false} />
              <ReferenceLine x={price} stroke="var(--muted-foreground)" strokeDasharray="3 3" />
              <ReferenceDot x={price} y={Math.max(coins(price), pays)} r={5} fill="var(--chart-1)" stroke="var(--card)" strokeWidth={2} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <div className="mt-5 flex items-baseline justify-between text-[15px]">
          <span id="say-l" className="text-muted-foreground">
            Say bitcoin is at
          </span>
          <strong className="font-medium tabular-nums">{usd(price)}</strong>
        </div>
        <Slider aria-labelledby="say-l" className="mt-3" min={LOW} max={HIGH} step={500} value={[price]} onValueChange={([v]) => setPrice(v)} />
        <dl className="mt-6 grid gap-2.5 border-t pt-5">
          <Row label="Your coins sell for">{coins(price).toFixed(2)} USD</Row>
          <Row label="The fee, paid once">{money(put.premium)}</Row>
          <Row label={under ? 'You send the coins and get' : 'You keep your coins, worth'} strong>
            {under ? `${pays.toFixed(2)} USDC` : `${coins(price).toFixed(2)} USD`}
          </Row>
        </dl>
        <Button asChild size="lg" variant="brand" className="mt-6 w-full">
          <Link to="/puts">
            See this floor on the desk <ArrowRight />
          </Link>
        </Button>
      </div>
    </div>
  );
}

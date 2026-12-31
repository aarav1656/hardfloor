import { Fragment, type ReactNode } from 'react';
import { TableCell, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { duration, floorUsd, usd } from '../lib/floor.ts';
import { type Put, STATUS, money2, onSale } from '../lib/puts.ts';
import { Cell, DataRow, DataTable, Head, Status } from './site.tsx';
import { TokenMark } from './Token.tsx';

const LOOK = { Open: ['good', 'On sale'], Sold: ['warn', 'Sold'], Exercised: ['idle', 'Paid out'], Reclaimed: ['idle', 'Reclaimed'], Cancelled: ['idle', 'Cancelled'] } as const;

export const PutStatus = ({ put }: { put: Put }) => {
  const [tone, label] = STATUS[put.status] === 'Open' && !onSale(put) ? (['idle', 'Sale closed'] as const) : LOOK[STATUS[put.status]];
  return <Status tone={tone}>{label}</Status>;
};

/** Floors as an option chain: the live price sits as a line between the floors above it and below it. */
export function PutsTable({ puts, price, tip, selected, action, phoneRows }: { puts: Put[]; price?: number | null; tip?: number | null; selected?: bigint | null; action: (p: Put) => ReactNode; phoneRows?: number }) {
  const at = price ? puts.findIndex((p) => floorUsd(p.strike, p.sats) < price) : -1;
  const line = price ? (at < 0 ? puts.length : at) : -1;
  return (
    <DataTable
      head={
        <>
          <Head>Floor</Head>
          <Head num>Covers</Head>
          <Head num>Pays you</Head>
          <Head num>Fee</Head>
          <Head num>Last block</Head>
          <Head>Status</Head>
          <Head>
            <span className="sr-only">Action</span>
          </Head>
        </>
      }
    >
      {[...puts, null].map((p, i) => (
        <Fragment key={p ? String(p.id) : 'end'}>
          {i === line && price && (
            <TableRow className="max-md:block hover:bg-transparent" aria-label="Bitcoin price now">
              <TableCell colSpan={7} className="p-0 max-md:block">
                <div className="relative flex h-10 items-center px-6 max-md:px-5">
                  <div aria-hidden="true" className="absolute inset-x-0 top-1/2 border-t border-dashed border-brand/50" />
                  <span className="relative rounded-full border border-brand/40 bg-card px-3 py-0.5 text-[13px] text-brand tabular-nums">Bitcoin {usd(price)} now</span>
                </div>
              </TableCell>
            </TableRow>
          )}
          {p && (
            <DataRow data-put={String(p.id)} data-state={selected === p.id ? 'selected' : undefined} className={cn(phoneRows !== undefined && i >= phoneRows && 'max-md:hidden')}>
              <Cell className="max-md:-order-2">
                <span className="flex items-center gap-3">
                  <TokenMark code="BTC" className="size-8" />
                  <span>
                    <b className="block font-medium tabular-nums">{usd(floorUsd(p.strike, p.sats))}</b>
                    <span className="text-[13px] text-muted-foreground">Put {String(p.id)}</span>
                  </span>
                </span>
              </Cell>
              <Cell label="Covers" num>
                {p.sats.toLocaleString('en-US')} sats
              </Cell>
              <Cell label="Pays you" num>
                {money2(p.strike)}
              </Cell>
              <Cell label="Fee" num>
                {money2(p.premium)}
              </Cell>
              <Cell label="Last block" num>
                {p.expiry_height.toLocaleString('en-US')}
                {tip != null && (STATUS[p.status] === 'Open' || STATUS[p.status] === 'Sold') && (
                  <span className="block text-[13px] text-muted-foreground">{p.expiry_height > tip ? `in about ${duration((p.expiry_height - tip) * 600)}` : 'reached'}</span>
                )}
              </Cell>
              <Cell className="max-md:-order-1 max-md:justify-self-end">
                <PutStatus put={p} />
              </Cell>
              <Cell wide className="md:text-right">
                {action(p)}
              </Cell>
            </DataRow>
          )}
        </Fragment>
      ))}
    </DataTable>
  );
}

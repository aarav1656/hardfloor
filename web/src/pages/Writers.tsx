import { sha256 } from '@noble/hashes/sha2.js';
import { StrKey } from '@stellar/stellar-sdk';
import { useEffect, useState } from 'react';
import { EXPLORER } from '../config.ts';
import { DEPLOYMENT, RECORDED } from '../deployment.ts';
import { view } from '../lib/chain.ts';
import { contractCode, reason } from '../lib/errors.ts';
import { toHex } from '../lib/btc.ts';
import { floorUsd, usd } from '../lib/floor.ts';
import { type Put, addr, listPuts, money, money2 } from '../lib/puts.ts';
import { differs, fromHex } from '../lib/recorded.ts';
import { Button } from '@/components/ui/button';
import { PutStatus } from '../components/PutsTable.tsx';
import { PutsTabs } from '../components/PutsTabs.tsx';
import { Cell, Figure, Notice, Out, PageHead, Row, SectionHead, DataRow, DataTable, Head } from '../components/site.tsx';
import { Link } from '../router.tsx';
import { NOT_DEPLOYED, Source, TestOnly, TxLink, errorText, short } from '../ui.tsx';

type Mandate = {
  delegate: string;
  scripts: Uint8Array[];
  max_price: bigint;
  min_premium_bps: number;
  budget: bigint;
  valid_until: bigint;
  last_expiry_height: number;
};

type Live = { owner: Uint8Array; mandate: Mandate | null; usdc: bigint | null; puts: Put[] };

/** One square per byte: the key as the contract holds it. A long key takes 96 to a row, a short one 16. */
function KeyBytes({ bytes, label }: { bytes: Uint8Array; label: string }) {
  const cols = bytes.length > 64 ? 96 : 16;
  return (
    <svg className="mt-4 w-full max-w-[420px] fill-brand" viewBox={`0 0 ${cols} ${Math.ceil(bytes.length / cols)}`} role="img" aria-label={label} shapeRendering="crispEdges">
      {Array.from(bytes, (v, i) => (
        <rect key={i} x={i % cols} y={Math.floor(i / cols)} width="1" height="1" fillOpacity={0.12 + (v / 255) * 0.88} />
      ))}
    </svg>
  );
}

const name = (s: string) => s[0].toUpperCase() + s.slice(1);
const when = (secs: bigint) => new Date(Number(secs) * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';

function recordedAccount(id: string): Live | null {
  const r = RECORDED?.writer;
  if (!RECORDED || r?.id !== id) return null;
  const m = r.mandate;
  return {
    owner: fromHex(r.owner),
    mandate: m && { ...m, scripts: m.scripts.map(fromHex), max_price: BigInt(m.max_price), budget: BigInt(m.budget), valid_until: BigInt(m.valid_until) },
    usdc: BigInt(r.usdc),
    puts: RECORDED.puts.filter((p) => p.writer === id),
  };
}

export function Writers() {
  const d = DEPLOYMENT;
  const w = d?.writer_account;
  const [read, setLive] = useState<Live | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!d || !w) return;
    Promise.all([
      view<Uint8Array>(w.id, 'owner'),
      view<Mandate | null>(w.id, 'mandate'),
      view<bigint>(d.cash.sac, 'balance', [addr(w.id)]).catch(() => null),
      listPuts(d.puts.id),
    ]).then(
      ([owner, mandate, usdc, all]) => setLive({ owner, mandate, usdc, puts: all.filter((p) => p.writer === w.id) }),
      (err) => setError(errorText(err)),
    );
  }, [d, w]);

  if (!d) return <Notice tone="bad">{NOT_DEPLOYED}</Notice>;
  if (!w) return <Notice tone="bad">This build's deployment file has no writer account yet.</Notice>;

  const recorded = recordedAccount(w.id);
  const live = read ?? recorded;
  // a new owner key, or a recorded put told differently; a spent budget or a sold put is not a difference
  const changed =
    read && recorded
      ? [
          ...(toHex(read.owner) === toHex(recorded.owner) ? [] : ['the owner key']),
          ...differs(recorded.puts, read.puts).map((id) => `put ${id}`),
        ]
      : [];

  const m = live?.mandate;
  const delegateKey = m && StrKey.isValidEd25519PublicKey(m.delegate) ? StrKey.decodeEd25519PublicKey(m.delegate) : null;
  const digest = live ? toHex(sha256(live.owner)) : '';
  const refused = w.steps.filter((s) => s.refused);
  const ledger = w.steps.filter((s) => s.hash);
  const rungs = [...w.puts.settled, w.puts.on_sale, w.puts.cancelled];
  const ladder = (live?.puts ?? [])
    .filter((p) => rungs.includes(Number(p.id)))
    .sort((a, b) => floorUsd(b.strike, b.sats) - floorUsd(a.strike, a.sats) || Number(a.id - b.id));
  const last = Math.max(...ladder.map((p) => p.expiry_height));

  const Can = ({ items }: { items: string[] }) => (
    <ul className="mt-3 grid gap-2">
      {items.map((t) => (
        <li key={t} className="flex gap-3 text-[15px] leading-6">
          <span aria-hidden="true" className="mt-2.5 size-1 shrink-0 rounded-full bg-muted-foreground" />
          {t}
        </li>
      ))}
    </ul>
  );
  return (
    <>
      <PageHead
        title="Lock the money with one key. Work with another."
        figures={
          live && (
            <>
              <Figure label="USDC in the account">{live.usdc === null ? 'no trustline' : money2(live.usdc)}</Figure>
              {m && <Figure label="Budget left">{money2(m.budget)}</Figure>}
            </>
          )
        }
      >
        A writer account is a contract. Its owner key moves the USDC. Its delegate key may only offer puts on the terms of a mandate: the highest
        price, the lowest fee, the Bitcoin addresses, the budget and the end date, all signed by the owner. A working key can live on a server
        without holding the money.
      </PageHead>
      <div className="mt-8">
        <PutsTabs tab="writers" />
      </div>
      <div className="mt-6">
        <Source at={RECORDED?.at} live={!!read} error={error} changed={changed} />
      </div>
      <div className="mt-8 grid divide-y rounded-2xl border bg-card md:grid-cols-2 md:divide-x md:divide-y-0">
        <section className="p-6 sm:p-8" aria-labelledby="owner-key">
          <h2 id="owner-key" className="text-xl font-medium tracking-[-0.01em]">Owner key</h2>
          {live && <KeyBytes bytes={live.owner} label={`The owner key, ${live.owner.length.toLocaleString('en-US')} bytes, one square per byte`} />}
          <p className="mt-4 font-mono text-[13px] leading-5 text-muted-foreground break-all">
            ML-DSA-65, a post-quantum signature
            {live && (
              <>
                <br />
                {live.owner.length.toLocaleString('en-US')} bytes, sha256 {digest.slice(0, 8)}...{digest.slice(-8)}
              </>
            )}
          </p>
          <h3 className="mt-6 text-[15px] font-medium">Can do anything</h3>
          <Can items={['Move the USDC', 'Write and replace the mandate', 'End the mandate at once, with any older one still on its way', 'Hand the account to a new key']} />
        </section>
        <section className="p-6 sm:p-8" aria-labelledby="delegate-key">
          <h2 id="delegate-key" className="text-xl font-medium tracking-[-0.01em]">Delegate key</h2>
          {delegateKey && <KeyBytes bytes={delegateKey} label="The delegate key, 32 bytes, one square per byte" />}
          <p className="mt-4 font-mono text-[13px] leading-5 text-muted-foreground break-all">
            {m ? m.delegate : w.delegate}
            {delegateKey && (
              <>
                <br />
                32 bytes
              </>
            )}
          </p>
          <h3 className="mt-6 text-[15px] font-medium">Can do three things</h3>
          <Can items={["Offer puts on the owner's terms, one at a time or as a ladder: several floors put on sale by one signature", 'Cancel any unsold offer of the account', 'Collect a credit']} />
          <p className="mt-3 text-[15px] leading-6 text-muted-foreground">Every other call is refused.</p>
        </section>
      </div>
      <div className="mt-4">
        <Notice tone="warn">Someone who steals the delegate key can sell puts at the owner's own worst terms. They cannot send the USDC anywhere.</Notice>
      </div>

      <section className="mt-20" aria-labelledby="rules-h">
        <SectionHead id="rules-h" title="Rules for a writer" />
        <ul className="mt-6 divide-y rounded-2xl border bg-card">
          {[
            'List a Bitcoin address in one account only. The puts contract counts a payment once per writer, so one payment to an address shared by two accounts pays out twice.',
            'Ending the mandate stops new offers. Offers already on sale stay on sale: cancel them first.',
            'The mandate, its Bitcoin addresses and its limits are public.',
            'If the owner key is lost, nobody can move the USDC that is in the account.',
          ].map((t) => (
            <li key={t} className="px-6 py-4 text-[16px] leading-6">
              {t}
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-20" aria-labelledby="account">
        <SectionHead id="account" title="The account" />
        {live && (
          <dl className="mt-6 grid gap-3 rounded-2xl border bg-card p-6 sm:p-8">
            <Row label="Contract">
              <Out href={`${EXPLORER}/contract/${w.id}`} className="font-mono text-[13px] break-all">
                {w.id}
              </Out>
            </Row>
            <Row label="USDC in the account">{live.usdc === null ? 'no USDC trustline' : money(live.usdc)}</Row>
            {m ? (
              <>
                <Row label="Highest price per bitcoin">{money(m.max_price)}</Row>
                <Row label="Lowest fee">{m.min_premium_bps / 100}% of the strike</Row>
                <Row label="Budget left">{money(m.budget)}</Row>
                <Row label="Addresses left">{m.scripts.length}, one put each</Row>
                <Row label="No offers after">{when(m.valid_until)}</Row>
                <Row label="Last expiry block">{m.last_expiry_height}</Row>
              </>
            ) : (
              <Row label="Mandate">none: the delegate can do nothing</Row>
            )}
          </dl>
        )}
      </section>

      <section className="mt-20" aria-labelledby="ladder">
        <SectionHead id="ladder" title="Four floors, one signature">
          The delegate signed once and all four puts went on sale together. If one put breaks a term, none is written. Each has its own size, floor,
          last block and Bitcoin address, its whole strike is locked, and only a payment to its own address settles it.
        </SectionHead>
        <div className="mt-6">
          <DataTable
            head={
              <>
                <Head>Floor and term</Head>
                <Head>Put</Head>
                <Head num>Locked</Head>
                <Head num>Fee</Head>
                <Head>Settled by</Head>
              </>
            }
          >
            {ladder.map((p) => {
              const paidBy = w.payments[w.puts.settled.indexOf(Number(p.id))];
              return (
                <DataRow key={String(p.id)} className="md:h-[84px]">
                  <Cell wide className="md:min-w-[260px]">
                    <span className="font-medium">{usd(floorUsd(p.strike, p.sats))}</span>
                    <span className="text-muted-foreground"> until block {p.expiry_height.toLocaleString('en-US')} </span>
                    <PutStatus put={p} />
                    <span aria-hidden="true" className="mt-2 block h-1 rounded-full bg-brand/80" style={{ width: `${((p.expiry_height - w.price.block_height) / (last - w.price.block_height)) * 100}%` }} />
                  </Cell>
                  <Cell label="Put">
                    Put {String(p.id)}: {p.sats.toLocaleString('en-US')} sats
                  </Cell>
                  <Cell label="Locked" num>{money2(p.strike)}</Cell>
                  <Cell label="Fee" num>{money2(p.premium)}</Cell>
                  <Cell label="Settled by" wide>
                    {paidBy ? (
                      <>
                        <Out href={`https://mempool.space/tx/${paidBy.txid}`} className="font-mono text-[13px]">
                          {short(paidBy.txid)}
                        </Out>{' '}
                        <span className="text-muted-foreground">in Bitcoin block {paidBy.height.toLocaleString('en-US')}</span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">Not settled</span>
                    )}
                  </Cell>
                </DataRow>
              );
            })}
          </DataTable>
        </div>
        <p className="mt-4 text-[15px] leading-6 text-muted-foreground">The payments are strangers' real mainnet transactions, not the holders'. The length of a floor is its term in Bitcoin blocks.</p>
        <div className="mt-4">
          <TestOnly />
        </div>
        <Button asChild variant="outline" className="mt-6">
          <Link to="/puts">All puts</Link>
        </Button>
      </section>

      <section className="mt-20" aria-labelledby="refused">
        <SectionHead id="refused" title="Refused calls" />
        <div className="mt-6">
          <DataTable
            head={
              <>
                <Head>Call</Head>
                <Head>Why</Head>
              </>
            }
          >
            {refused.map((s) => (
              <DataRow key={s.step} className="md:h-auto">
                <Cell wide className="font-medium md:w-[28%] md:align-top md:py-5">{name(s.step)}</Cell>
                <Cell wide className="text-muted-foreground whitespace-normal md:align-top md:py-5">
                  {contractCode(s.refused) !== null ? reason(s.refused) : 'The signature check turned it away: this is not the owner key\'s signature for this call or this puts contract.'}
                  <span className="ml-2 font-mono text-[13px]">{contractCode(s.refused) !== null ? `error ${contractCode(s.refused)}` : s.refused}</span>
                </Cell>
              </DataRow>
            ))}
          </DataTable>
        </div>
      </section>

      <section className="mt-20" aria-labelledby="ledger">
        <SectionHead id="ledger" title="On the ledger" />
        <div className="mt-6">
          <DataTable
            head={
              <>
                <Head>Step</Head>
                <Head num>Transaction</Head>
              </>
            }
          >
            {ledger.map((s) => (
              <DataRow key={s.hash} className="md:h-14">
                <Cell>{name(s.step)}</Cell>
                <Cell num>
                  <TxLink hash={s.hash!} />
                </Cell>
              </DataRow>
            ))}
          </DataTable>
        </div>
      </section>
    </>
  );
}

import { sha256 } from '@noble/hashes/sha2.js';
import { StrKey } from '@stellar/stellar-sdk';
import { useEffect, useState } from 'react';
import { EXPLORER } from '../config.ts';
import { DEPLOYMENT, RECORDED } from '../deployment.ts';
import { view } from '../lib/chain.ts';
import { contractCode, explain } from '../lib/errors.ts';
import { toHex } from '../lib/btc.ts';
import { floorUsd, usd } from '../lib/floor.ts';
import { type Put, STATUS, addr, listPuts, money } from '../lib/puts.ts';
import { differs, fromHex } from '../lib/recorded.ts';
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

/** One square per byte, 32 to a row: the key as the contract holds it. */
function KeyBytes({ bytes, label }: { bytes: Uint8Array; label: string }) {
  return (
    <svg className="keybytes" viewBox={`0 0 32 ${Math.ceil(bytes.length / 32)}`} role="img" aria-label={label} shapeRendering="crispEdges">
      {Array.from(bytes, (v, i) => (
        <rect key={i} x={i % 32} y={Math.floor(i / 32)} width="1" height="1" fillOpacity={0.12 + (v / 255) * 0.88} />
      ))}
    </svg>
  );
}

/** One put of a ladder: a floor as long as its term. */
function Rung({ p, from, to, paidBy }: { p: Put; from: number; to: number; paidBy?: { txid: string; height: number } }) {
  return (
    <li>
      <p>
        <strong>{usd(floorUsd(p.strike, p.sats))}</strong> until block {p.expiry_height.toLocaleString('en-US')} <span className="chip">{STATUS[p.status]}</span>
      </p>
      <div className="floor" aria-hidden="true" style={{ width: `${((p.expiry_height - from) / (to - from)) * 100}%` }} />
      <p>
        Put {String(p.id)}: {p.sats.toLocaleString('en-US')} sats, {money(p.strike)} locked, premium {money(p.premium)}.
        {paidBy && (
          <>
            {' '}
            Settled by{' '}
            <a href={`https://mempool.space/tx/${paidBy.txid}`} target="_blank" rel="noreferrer">
              {short(paidBy.txid)}
            </a>{' '}
            in Bitcoin block {paidBy.height.toLocaleString('en-US')}.
          </>
        )}
      </p>
    </li>
  );
}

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

  if (!d) return <p className="failure">{NOT_DEPLOYED}</p>;
  if (!w) return <p className="failure">This build's deployment file has no writer account yet.</p>;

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

  return (
    <>
      <div className="lead">
        <h1>Lock the money with one key. Work with another.</h1>
        <p>
        A writer account is a contract. Its owner key moves the USDC. Its delegate key may only offer puts on terms the owner signed, so a
        working key can live on a server without holding the money.
        </p>
      </div>

      <Source at={RECORDED?.at} live={!!read} error={error} changed={changed} />
      <div className="keys">
        <section className="key" aria-labelledby="owner-key">
          <h2 id="owner-key">Owner key</h2>
          {live && <KeyBytes bytes={live.owner} label={`The owner key, ${live.owner.length.toLocaleString('en-US')} bytes, one square per byte`} />}
          <p className="mono">
            ML-DSA-65, a post-quantum signature
            {live && (
              <>
                <br />
                {live.owner.length.toLocaleString('en-US')} bytes, sha256 {digest.slice(0, 8)}...{digest.slice(-8)}
              </>
            )}
          </p>
          <h3>Can do anything</h3>
          <ul>
            <li>Move the USDC</li>
            <li>Write and replace the mandate</li>
            <li>End the mandate at once, with any older one still on its way</li>
            <li>Hand the account to a new key</li>
          </ul>
        </section>
        <section className="key" aria-labelledby="delegate-key">
          <h2 id="delegate-key">Delegate key</h2>
          {delegateKey && <KeyBytes bytes={delegateKey} label="The delegate key, 32 bytes, one square per byte" />}
          <p className="mono">
            {m ? m.delegate : w.delegate}
            {delegateKey && <><br />32 bytes</>}
          </p>
          <h3>Can do three things</h3>
          <ul>
            <li>Offer puts on the owner's terms, one or a whole ladder</li>
            <li>Cancel any unsold offer of the account</li>
            <li>Collect a credit</li>
          </ul>
          <p>Every other call is refused.</p>
        </section>
      </div>
      <p>
        Someone who steals the delegate key can sell puts at the owner's own worst terms. They cannot send the USDC anywhere.
      </p>
      <h2>Rules for a writer</h2>
      <ul className="points">
        <li>List a Bitcoin address in one account only. The puts contract counts a payment once per writer, so one payment to an address shared by two accounts pays out twice.</li>
        <li>Ending the mandate stops new offers. Offers already on sale stay on sale: cancel them first.</li>
        <li>The mandate, its Bitcoin addresses and its limits are public.</li>
        <li>If the owner key is lost, nobody can move the USDC that is in the account.</li>
      </ul>

      <section className="card" aria-labelledby="account">
        <h2 id="account">The account</h2>
        {live && (
          <dl className="facts">
            <dt>Contract</dt>
            <dd>
              <a href={`${EXPLORER}/contract/${w.id}`} target="_blank" rel="noreferrer">
                {w.id}
              </a>
            </dd>
            <dt>USDC in the account</dt>
            <dd>{live.usdc === null ? 'no USDC trustline' : money(live.usdc)}</dd>
            {m ? (
              <>
                <dt>Highest price per bitcoin</dt>
                <dd>{money(m.max_price)}</dd>
                <dt>Lowest premium</dt>
                <dd>{m.min_premium_bps / 100}% of the strike</dd>
                <dt>Budget left</dt>
                <dd>{money(m.budget)}</dd>
                <dt>Addresses left</dt>
                <dd>{m.scripts.length}, one put each</dd>
                <dt>No offers after</dt>
                <dd>{when(m.valid_until)}</dd>
                <dt>Last expiry block</dt>
                <dd>{m.last_expiry_height}</dd>
              </>
            ) : (
              <>
                <dt>Mandate</dt>
                <dd>none: the delegate can do nothing</dd>
              </>
            )}
          </dl>
        )}
      </section>

      <section className="card" aria-labelledby="ladder">
        <h2 id="ladder">Four floors, one signature</h2>
        <p>
          The delegate signed once and all four puts went on sale together. If one put breaks a term, none is written. Each has its own size,
          floor, last block and Bitcoin address, its whole strike is locked, and only a payment to its own address settles it.
        </p>
        <ul className="ladder">
          {ladder.map((p) => (
            <Rung key={String(p.id)} p={p} from={w.price.block_height} to={last} paidBy={w.payments[w.puts.settled.indexOf(Number(p.id))]} />
          ))}
        </ul>
        <p>The payments are strangers' real mainnet transactions, not the holders'. The length of a floor is its term in Bitcoin blocks.</p>
        <TestOnly />
        <p>
          <Link to="/puts">All puts</Link>
        </p>
      </section>

      <section className="card" aria-labelledby="refused">
        <h2 id="refused">Refused calls</h2>
        <ul className="plainlist">
          {refused.map((s) => (
            <li key={s.step}>
              <strong>{s.step}</strong>
              <br />
              {contractCode(s.refused) !== null ? explain(s.refused) : `Refused by the signature check (${s.refused}).`}
            </li>
          ))}
        </ul>
      </section>

      <section className="card" aria-labelledby="ledger">
        <h2 id="ledger">On the ledger</h2>
        <ul className="plainlist">
          {ledger.map((s) => (
            <li key={s.hash}>
              {s.step} <TxLink hash={s.hash!} />
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

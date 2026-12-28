import { type FormEvent, useCallback, useEffect, useState } from 'react';
import type { Deployment } from '../config.ts';
import { DEPLOYMENT, RECORDED } from '../deployment.ts';
import { addressToScript, buildEvidence, displayHash, payingOutput, scriptToAddress } from '../lib/btc.ts';
import { type Signer, invoke, trust, view } from '../lib/chain.ts';
import { duration, floorUsd, nearMarket, usd } from '../lib/floor.ts';
import { addressGate, buyGate, tipFreshness } from '../lib/gate.ts';
import { type Price, useBtcPrice } from '../lib/price.ts';
import {
  type Put, STATUS, addr, cashAsset, contractTip, exerciseArgs, getPut, i128, listPuts, money, relay, u32, u64, units, writeArgs,
} from '../lib/puts.ts';
import { differs } from '../lib/recorded.ts';
import { assertUnused, blockHash, evidenceFor, tipHeight } from '../lib/sources.ts';
import { relayAccount, savedAccount, throwawayAccount } from '../lib/throwaway.ts';
import { connectWallet } from '../lib/wallet.ts';
import { Link } from '../router.tsx';
import { NOT_DEPLOYED, OneAddress, PriceNote, ProofWindow, Source, TestOnly, TxLink, errorText, refPrice, short } from '../ui.tsx';

type Chain = {
  contract: { height: number; hash: string; time: number };
  publicTip: number;
  publicHash: string;
};

async function readChain(d: Deployment): Promise<Chain> {
  const [contract, publicTip] = await Promise.all([contractTip(d.headers.id), tipHeight()]);
  return { contract, publicTip, publicHash: await blockHash(contract.height) };
}

type Done = string | { text: string; hash?: string } | void;
type Act = (label: string, job: (note: (t: string) => void) => Promise<Done>) => void;

/** Whole seconds, moved every 30 s so ages tick without refetching. */
function useNow() {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

const VIEWS = {
  list: ['Floors on sale', 'The full payout of each one is already locked in USDC. If you own one, show that you sent the bitcoin and get paid.'],
  write: ['Write a put', 'Lock the strike in USDC. You are paid the premium when someone buys.'],
  headers: ['Bitcoin headers', 'The Bitcoin blocks the contract holds. Anyone can send it the next ones.'],
};
type View = keyof typeof VIEWS;

export function Puts({ view: tab }: { view: View }) {
  if (!DEPLOYMENT) {
    return (
      <>
        <h1>Puts</h1>
        <p className="failure">{NOT_DEPLOYED}</p>
      </>
    );
  }
  return <Desk d={DEPLOYMENT} tab={tab} />;
}

function Desk({ d, tab }: { d: Deployment; tab: View }) {
  const price = useBtcPrice();
  const now = useNow();
  const [signer, setSigner] = useState<Signer | null>(savedAccount);
  const [held, setHeld] = useState<{ usdc: bigint | null; credit: bigint } | null>(null);
  const [puts, setPuts] = useState<Put[] | null>(null);
  const [chain, setChain] = useState<Chain | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [log, setLog] = useState<{ ok: boolean; text: string; hash?: string } | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  // the list and the headers are read apart, so one slow read does not hold back the other
  const shown = puts ?? (RECORDED ? [...RECORDED.puts].reverse() : null);

  const refresh = useCallback(async () => {
    try {
      const [p, c] = await Promise.all([listPuts(d.puts.id).then((l) => (setPuts(l), l)), readChain(d)]);
      setPuts(p);
      setChain(c);
      setReadError(null);
    } catch (err) {
      setReadError(errorText(err));
    }
  }, [d]);
  useEffect(() => {
    refresh();
  }, [refresh]);
  useEffect(() => {
    setHeld(null);
    if (!signer) return;
    const who = [addr(signer.address)];
    Promise.all([view<bigint>(d.cash.sac, 'balance', who).catch(() => null), view<bigint>(d.puts.id, 'credit', who)]).then(
      ([usdc, credit]) => setHeld({ usdc, credit }),
      (err) => setReadError(errorText(err)),
    );
  }, [signer, puts, d]);

  const act: Act = async (label, job) => {
    setBusy(label);
    setLog(null);
    let outcome: { ok: boolean; text: string; hash?: string };
    try {
      const done = await job(setBusy);
      outcome = typeof done === 'object' ? { ok: true, ...done } : { ok: true, text: `${label}: done.`, hash: done || undefined };
    } catch (err) {
      outcome = { ok: false, text: `${label}: ${errorText(err)}` };
    }
    // the list is read again before "done" is said, so the two never disagree
    setBusy(`${label}: reading the contract`);
    await refresh();
    setLog(outcome);
    setBusy(null);
  };

  // one click, no wallet: a throwaway account with test XLM only sends the headers
  const relayHeaders = () =>
    act('Relay headers', async (note) => {
      const sender = signer ?? (await relayAccount(note));
      const sent = await relay(sender, d.headers.id, note);
      return sent.hashes.length
        ? { text: `Relay headers: the contract now holds block ${sent.height}.`, hash: sent.hashes.at(-1) }
        : { text: `Relay headers: the contract already holds the public tip, block ${sent.height}. Nothing to send.` };
    });

  const guest = async (note: (t: string) => void) => {
    const made = await throwawayAccount(cashAsset(d), d.cash.sac, note);
    setSigner(made);
    return made;
  };
  const me = signer?.address;
  const first = (p: Put) => STATUS[p.status] === 'Open' || (!!me && (p.writer === me || p.holder === me));
  const row = (p: Put) => <PutRow key={String(p.id)} price={price} now={now} p={p} d={d} chain={chain} signer={signer} busy={!!busy} act={act} relayHeaders={relayHeaders} guest={guest} />;

  return (
    <>
      <div className="title">
        <h1>{VIEWS[tab][0]}</h1>
        <p>{VIEWS[tab][1]}</p>
      </div>
      <nav className="subnav" aria-label="Puts">
        <Link to="/puts" aria-current={tab === 'list' ? 'page' : undefined}>
          Puts
        </Link>
        <Link to="/puts/write" aria-current={tab === 'write' ? 'page' : undefined}>
          Write
        </Link>
        <Link to="/puts/headers" aria-current={tab === 'headers' ? 'page' : undefined}>
          Headers
        </Link>
        <Link to="/writers">Writer accounts</Link>
      </nav>
      <section className="card account" aria-labelledby="account-h">
        <h2 id="account-h" className="sr">
          Account
        </h2>
        <div className="row">
          {signer ? (
            <span className="mono">{short(signer.address)}</span>
          ) : (
            <>
              <button onClick={() => act('Connect wallet', async () => setSigner(await connectWallet()))} disabled={!!busy}>
                Connect wallet
              </button>
              <button
                className="plain"
                disabled={!!busy}
                onClick={() => act('Throwaway account', async (note) => setSigner(await throwawayAccount(cashAsset(d), d.cash.sac, note)))}
              >
                Use a throwaway testnet account
              </button>
            </>
          )}
          {signer && (
            <button className="plain" disabled={!!busy} onClick={() => act('USDC trustline', async () => (await trust(signer, cashAsset(d))).hash)}>
              Add USDC trustline
            </button>
          )}
          {signer && (
            <button className="plain" disabled={!!busy} onClick={() => act('Withdraw credit', async () => (await invoke(signer, d.puts.id, 'withdraw', [addr(signer.address)])).hash)}>
              Withdraw credit
            </button>
          )}
        </div>
        {held && (
          <p className="mono">
            {held.usdc === null ? 'no USDC trustline' : money(held.usdc)}
            {held.credit > 0n && `, ${money(held.credit)} waiting to be withdrawn`}
          </p>
        )}
      </section>

      <div hidden={tab !== 'headers'}>
        <HeadersPanel d={d} chain={chain} now={now} busy={!!busy} signer={signer} relayHeaders={relayHeaders} error={readError ?? ''} />
      </div>

      <div aria-live="polite">
        {busy && <p className="working">{busy}...</p>}
        {log && (
          <p className={log.ok ? 'success' : 'failure'}>
            {log.text} {log.hash && <TxLink hash={log.hash} />}
          </p>
        )}
      </div>

      <section className="list" aria-labelledby="puts-h" hidden={tab !== 'list'}>
        <h2 id="puts-h" className="sr">
          All puts
        </h2>
        <Source at={RECORDED?.at} live={!!puts} error={readError ?? ''} changed={puts && RECORDED ? differs(RECORDED.puts, puts).map((id) => `put ${id}`) : []} />
        {shown?.length === 0 && <p>No put has been written yet.</p>}
        {shown?.filter(first).map(row)}
        {shown?.some((p) => !first(p)) && (
          <details>
            <summary>Earlier puts ({shown.filter((p) => !first(p)).length})</summary>
            {shown.filter((p) => !first(p)).map(row)}
          </details>
        )}
        <PriceNote />
      </section>

      <div hidden={tab !== 'write'}>
        <WriteForm price={price} d={d} chain={chain} signer={signer} busy={!!busy} act={act} />
      </div>
    </>
  );
}

function HeadersPanel({ d, chain, now, busy, signer, relayHeaders, error }: { d: Deployment; chain: Chain | null; now: number; busy: boolean; signer: Signer | null; relayHeaders: () => void; error: string }) {
  const fresh = chain && tipFreshness(now, chain.contract.time, d.puts.max_tip_age_secs);
  return (
    <section className="card" aria-labelledby="headers">
      <h2 id="headers" className="sr">Headers the contract holds</h2>
      <Source at={RECORDED?.at} live={!!chain} error={error} />
      {!chain && RECORDED && (
        <dl className="facts">
          <dt>Block the contract holds</dt>
          <dd>{RECORDED.tip.height}, as recorded</dd>
          <dt>Oldest it accepts for a purchase</dt>
          <dd>{duration(d.puts.max_tip_age_secs)}</dd>
        </dl>
      )}
      {chain && fresh && (
        <>
          <p className={fresh.stale ? 'failure' : 'success'}>{fresh.stale ? 'Stale: relay headers before buying' : 'Fresh: puts can be bought'}</p>
          <dl className="facts">
            <dt>Block the contract holds</dt>
            <dd>
              {chain.contract.height}, {duration(fresh.ageSecs)} old
              {chain.contract.hash !== chain.publicHash && ' (a different block from the public sources)'}
            </dd>
            <dt>Oldest it accepts for a purchase</dt>
            <dd>{duration(d.puts.max_tip_age_secs)}</dd>
            {!fresh.stale && (
              <>
                <dt>Fresh for another</dt>
                <dd>{duration(fresh.freshForSecs)}</dd>
              </>
            )}
            <dt>Blocks behind the public tip</dt>
            <dd>
              {chain.publicTip - chain.contract.height} (public tip {chain.publicTip})
            </dd>
          </dl>
        </>
      )}
      <p className="row">
        <button disabled={busy} onClick={relayHeaders}>
          Relay headers
        </button>
      </p>
      <p className="fine">Anyone may relay.{!signer && ' With no wallet connected, a throwaway testnet account with test XLM sends them.'}</p>
    </section>
  );
}

function PutRow({ p, d, chain, signer, busy, act, price, now, relayHeaders, guest }: { price: Price | null; now: number; p: Put; d: Deployment; chain: Chain | null; signer: Signer | null; busy: boolean; act: Act; relayHeaders: () => void; guest: (note: (t: string) => void) => Promise<Signer> }) {
  const status = STATUS[p.status];
  const me = signer?.address;
  const buy = chain
    ? buyGate({
        now,
        sellBy: Number(p.sell_by),
        expiryHeight: p.expiry_height,
        maxTipAge: d.puts.max_tip_age_secs,
        minExpiryBlocks: d.puts.min_expiry_blocks,
        contractTip: chain.contract,
      })
    : { stale: false, reasons: ['Waiting for the contract headers.'] };
  const live = status === 'Open' || status === 'Sold';
  const blocksLeft = chain ? p.expiry_height - chain.publicTip : null;
  const [txid, setTxid] = useState('');
  const send = (fn: string, args: Parameters<typeof invoke>[3]) => async () => (await invoke(signer!, d.puts.id, fn, args)).hash;

  async function exercise(e: FormEvent) {
    e.preventDefault();
    act(`Exercise put ${p.id}`, async (note) => {
      note('Building the proof');
      const ev = await evidenceFor(txid);
      if (payingOutput(ev.tx, p.btc_script, p.sats) < 0) throw new Error('No output of that transaction pays enough to the address of this put.');
      if (ev.height > p.expiry_height) throw new Error('That payment was mined after the last block of the put.');
      const need = ev.height + p.conf - 1;
      const tip = await tipHeight();
      if (tip < need) throw new Error(`The payment needs ${need - tip} more blocks before it can be proven.`);
      await relay(signer!, d.headers.id, note, tip);
      note('Sending the proof');
      return (await invoke(signer!, d.puts.id, 'exercise', exerciseArgs(p.id, ev, ev.height))).hash;
    });
  }

  return (
    <article className="put">
      <div>
        <h3>
          Put {String(p.id)} <span className="chip">{status}</span>
        </h3>
        <p className="floorline">
          <strong>Floor {usd(floorUsd(p.strike, p.sats))} per BTC</strong>
          <span>{refPrice(price)}</span>
        </p>
        <p>
          Right to sell {p.sats.toLocaleString('en-US')} sats for <strong>{money(p.strike)}</strong>, premium {money(p.premium)}.
          {!live && ` Last block ${p.expiry_height}.`}
          {status === 'Sold' && ` A payment needs ${p.conf} confirmations.`}
        </p>
        <p className="mono">
          {p.writer === d.writer_account?.id ? <Link to="/writers">writer account</Link> : <>writer {short(p.writer)}</>}
          {p.holder && ` holder ${short(p.holder)}`}
        </p>
      </div>
      <div>
        {live && (
          <p>
            <strong>
              Last safe block {p.expiry_height}
              {blocksLeft !== null && (blocksLeft > 0 ? ` (about ${duration(blocksLeft * 600)} from now)` : ' (already reached)')}.
            </strong>{' '}
            A payment mined after block {p.expiry_height} is lost.
          </p>
        )}
        <div className="row">
          {status === 'Open' && me === p.writer && (
            <button className="plain" disabled={busy} onClick={() => act(`Cancel put ${p.id}`, send('cancel', [u64(p.id)]))}>
              Cancel and take back the strike
            </button>
          )}
          {status === 'Open' && me !== p.writer && (
            <>
              <button
                disabled={busy || buy.reasons.length > 0}
                onClick={() =>
                  act(`Buy put ${p.id}`, async (note) => {
                    const buyer = signer ?? (await guest(note));
                    note(`Buying put ${p.id}`);
                    return (await invoke(buyer, d.puts.id, 'buy', [u64(p.id), addr(buyer.address)])).hash;
                  })
                }
              >
                Buy for {money(p.premium)}
              </button>
              {!signer && <span>No wallet needed: a throwaway test account pays.</span>}
              {buy.reasons.map((r) => (
                <span key={r} className="failure">
                  {r}
                </span>
              ))}
              {buy.stale && (
                <button disabled={busy} onClick={relayHeaders}>
                  Relay headers
                </button>
              )}
            </>
          )}
          {status === 'Sold' && chain && chain.publicTip >= p.expiry_height + p.conf && !p.reclaim_at && (
            <button className="plain" disabled={busy || !signer} onClick={() =>
                act(`Start reclaim of put ${p.id}`, async (note) => {
                  await relay(signer!, d.headers.id, note);
                  return send('start_reclaim', [u64(p.id)])();
                })
              }
            >
              Start reclaim
            </button>
          )}
          {status === 'Sold' && p.reclaim_at > 0n && (
            <button className="plain" disabled={busy || !signer} onClick={() => act(`Reclaim put ${p.id}`, send('reclaim', [u64(p.id)]))}>
              Reclaim after {new Date(Number(p.reclaim_at) * 1000).toLocaleString()}
            </button>
          )}
        </div>
      </div>

      {status === 'Sold' && <PayPanel p={p} d={d} chain={chain} signer={signer} />}
      {status === 'Sold' && (
        <form onSubmit={exercise}>
          <TestOnly />
          <label htmlFor={`tx${p.id}`}>Bitcoin txid of the payment</label>
          <div className="row">
            <input id={`tx${p.id}`} value={txid} onChange={(e) => setTxid(e.target.value)} spellCheck={false} autoComplete="off" required />
            <button disabled={busy || !signer}>Prove and pay the holder</button>
          </div>
        </form>
      )}
    </article>
  );
}

/** The only place a Bitcoin address to pay appears. */
function PayPanel({ p, d, chain, signer }: { p: Put; d: Deployment; chain: Chain | null; signer: Signer | null }) {
  const [shown, setShown] = useState<{ address: string; lastSafeBlock: number; blocksLeft: number } | null>(null);
  const [reasons, setReasons] = useState<string[]>([]);
  const me = signer?.address;
  useEffect(() => setShown(null), [chain, me]);

  async function reveal() {
    setShown(null);
    try {
      // read again at the moment of showing: a cached tip could be an hour old
      const [fresh, now] = await Promise.all([readChain(d), getPut(d.puts.id, p.id)]);
      const gate = addressGate({
        sold: STATUS[now.status] === 'Sold',
        isHolder: !!me && now.holder === me,
        expiryHeight: now.expiry_height,
        now: Math.floor(Date.now() / 1000),
        maxTipAge: d.puts.max_tip_age_secs,
        contractTip: fresh.contract,
        publicTip: fresh.publicTip,
        publicHashAtContractTip: fresh.publicHash,
      });
      setReasons(gate.reasons);
      const address = scriptToAddress(now.btc_script);
      if (gate.show && address) setShown({ address, lastSafeBlock: gate.lastSafeBlock, blocksLeft: gate.blocksLeft });
    } catch (err) {
      setReasons([errorText(err)]);
    }
  }

  return (
    <div className="pay">
      <p>
        <strong>Before you pay:</strong> a Bitcoin payment cannot be undone, and the USDC arrives only after it is mined and proven. A
        payment mined after block {p.expiry_height} is lost to you.
      </p>
      <ul>
        <li>Pay from your own wallet. A large batch, such as an exchange withdrawal over 120 KB, can never be proven.</li>
        <li>Set a high fee so the payment is mined in time.</li>
        <li>Prove it soon after block {p.expiry_height}.</li>
      </ul>
      <ProofWindow />
      <TestOnly />
      <button className="plain" onClick={reveal}>
        Check and show the address to pay
      </button>
      {reasons.map((r) => (
        <p key={r} className="failure">
          {r}
        </p>
      ))}
      {shown && (
        <dl className="facts" role="status">
          <dt>Send at least</dt>
          <dd>{p.sats.toLocaleString('en-US')} sats, in one output</dd>
          <dt>To</dt>
          <dd className="address">
            {shown.address}
            <TestOnly />
          </dd>
          <dt>Last safe block</dt>
          <dd>
            {shown.lastSafeBlock} ({shown.blocksLeft} blocks left, about {Math.round(shown.blocksLeft / 6)} hours)
          </dd>
        </dl>
      )}
    </div>
  );
}

function WriteForm({ d, chain, signer, busy, act, price }: { price: Price | null; d: Deployment; chain: Chain | null; signer: Signer | null; busy: boolean; act: Act }) {
  const [f, setF] = useState({ sats: '40000', strike: '', premium: '', address: '', blocks: '144', hours: '12' });
  // start from a floor a little under today's price; whatever the writer typed stays
  useEffect(() => {
    if (!price) return;
    const { strike, premium } = nearMarket(40_000n, price.usd);
    setF((now) => ({ ...now, strike: now.strike || String(Number(strike) / 1e7), premium: now.premium || String(Number(premium) / 1e7) }));
  }, [price]);
  const floor = /^\d+$/.test(f.sats) && Number(f.sats) > 0 && Number(f.strike) > 0 ? Number(f.strike) / (Number(f.sats) / 1e8) : null;
  const field = (key: keyof typeof f, label: string, mode: 'numeric' | 'decimal' | 'text' = 'numeric') => (
    <div>
      <label htmlFor={key}>{label}</label>
      <input id={key} inputMode={mode} value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} spellCheck={false} autoComplete="off" required />
    </div>
  );

  function submit(e: FormEvent) {
    e.preventDefault();
    act('Write put', async () => {
      const script = addressToScript(f.address);
      await assertUnused(scriptToAddress(script)!);
      const tip = await contractTip(d.headers.id);
      const blocks = Number(f.blocks);
      const hours = Number(f.hours);
      if (!/^\d+$/.test(f.sats) || !/^\d+$/.test(f.blocks) || !(hours > 0)) throw new Error('Sats and blocks are whole numbers, hours is above zero.');
      return (
        await invoke(
          signer!,
          d.puts.id,
          'write',
          writeArgs({
            writer: signer!.address,
            sats: BigInt(f.sats),
            strike: units(f.strike),
            premium: units(f.premium),
            script,
            sellBy: Math.floor(Date.now() / 1000 + hours * 3600),
            expiryHeight: tip.height + blocks,
          }),
        )
      ).hash;
    });
  }

  return (
    <section className="card">
      <h2 className="sr">Terms</h2>
      <div className="warning">
        <p>
          <strong>Use a new Bitcoin address that nobody else will pay, and give it to nobody.</strong>
        </p>
        <OneAddress />
        <p>
          If anyone else sends it the put's size or more after the sale, the buyer can take your whole strike without sending any bitcoin. You
          are left with only what that payer sent. Check that your wallet will not hand out the same unused address again.
        </p>
      </div>
      <TestOnly />
      {floor && (
        <p className="floorline">
          <strong>Floor {usd(floor)} per BTC</strong>
          <span>{refPrice(price)}</span>
        </p>
      )}
      <p className="fine">The strike and premium start from a suggestion made from the reference price. The numbers you type are what is locked.</p>
      <form onSubmit={submit} className="grid">
        {field('sats', 'Size in sats')}
        {field('strike', 'Strike in USDC', 'decimal')}
        {field('premium', 'Premium in USDC', 'decimal')}
        {field('address', 'Your Bitcoin mainnet address', 'text')}
        {field('blocks', `Blocks until the last payment block (at least ${d.puts.min_expiry_blocks})`)}
        {field('hours', 'Hours it stays on sale', 'decimal')}
        <button disabled={!signer || busy || !chain}>Lock the strike</button>
      </form>
    </section>
  );
}

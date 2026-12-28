import { type FormEvent, useCallback, useEffect, useState } from 'react';
import type { Deployment } from '../config.ts';
import { DEPLOYMENT } from '../deployment.ts';
import { addressToScript, buildEvidence, displayHash, payingOutput, scriptToAddress } from '../lib/btc.ts';
import { type Signer, invoke, trust, view } from '../lib/chain.ts';
import { floorUsd, nearMarket, usd } from '../lib/floor.ts';
import { addressGate } from '../lib/gate.ts';
import { useBtcPrice } from '../lib/price.ts';
import {
  type Put, STATUS, addr, cashAsset, contractTip, exerciseArgs, getPut, i128, listPuts, money, relay, u32, u64, units, writeArgs,
} from '../lib/puts.ts';
import { assertUnused, blockHash, evidenceFor, tipHeight } from '../lib/sources.ts';
import { savedAccount, throwawayAccount } from '../lib/throwaway.ts';
import { connectWallet } from '../lib/wallet.ts';
import { NOT_DEPLOYED, TestOnly, TxLink, errorText, short } from '../ui.tsx';

type Chain = {
  contract: { height: number; hash: string; time: number };
  publicTip: number;
  publicHash: string;
};

async function readChain(d: Deployment): Promise<Chain> {
  const [contract, publicTip] = await Promise.all([contractTip(d.headers.id), tipHeight()]);
  return { contract, publicTip, publicHash: await blockHash(contract.height) };
}

type Act = (label: string, job: (note: (t: string) => void) => Promise<string | void>) => void;

export function Puts() {
  if (!DEPLOYMENT) {
    return (
      <>
        <h1>Puts</h1>
        <p className="failure">{NOT_DEPLOYED}</p>
      </>
    );
  }
  return <Desk d={DEPLOYMENT} />;
}

function Desk({ d }: { d: Deployment }) {
  const price = useBtcPrice();
  const [signer, setSigner] = useState<Signer | null>(savedAccount);
  const [held, setHeld] = useState<{ usdc: bigint | null; credit: bigint } | null>(null);
  const [puts, setPuts] = useState<Put[] | null>(null);
  const [chain, setChain] = useState<Chain | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [log, setLog] = useState<{ ok: boolean; text: string; hash?: string } | null>(null);
  const [readError, setReadError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [p, c] = await Promise.all([listPuts(d.puts.id), readChain(d)]);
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
      const hash = await job(setBusy);
      outcome = { ok: true, text: `${label}: done.`, hash: hash || undefined };
    } catch (err) {
      outcome = { ok: false, text: `${label}: ${errorText(err)}` };
    }
    // the list is read again before "done" is said, so the two never disagree
    setBusy(`${label}: reading the contract`);
    await refresh();
    setLog(outcome);
    setBusy(null);
  };

  const me = signer?.address;
  const first = (p: Put) => STATUS[p.status] === 'Open' || (!!me && (p.writer === me || p.holder === me));
  const row = (p: Put) => <PutRow key={String(p.id)} price={price} p={p} d={d} chain={chain} signer={signer} busy={!!busy} act={act} />;

  return (
    <>
      <h1>Puts</h1>
      <section className="card">
        <h2>Account and Bitcoin headers</h2>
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
          <button
            disabled={!signer || !!busy}
            onClick={() => act('Relay headers', async (note) => (await relay(signer!, d.headers.id, note)).hashes.at(-1))}
          >
            Relay headers
          </button>
        </div>
        {held && (
          <p className="mono">
            {held.usdc === null ? 'no USDC trustline' : money(held.usdc)}
            {held.credit > 0n && `, ${money(held.credit)} waiting to be withdrawn`}
          </p>
        )}
        {chain && (
          <dl className="facts">
            <dt>Bitcoin tip, public sources</dt>
            <dd>{chain.publicTip}</dd>
            <dt>Tip the contract holds</dt>
            <dd>
              {chain.contract.height} ({chain.publicTip - chain.contract.height} blocks behind)
              {chain.contract.hash !== chain.publicHash && ' on a different block from the public sources'}
            </dd>
          </dl>
        )}
        {!signer && <p>Connect a testnet wallet to write, buy, exercise or relay. Reading needs no wallet.</p>}
      </section>

      <div aria-live="polite">
        {busy && <p className="working">{busy}...</p>}
        {log && (
          <p className={log.ok ? 'success' : 'failure'}>
            {log.text} {log.hash && <TxLink hash={log.hash} />}
          </p>
        )}
        {readError && <p className="failure">{readError}</p>}
      </div>

      <section className="card">
        <h2>All puts</h2>
        {!puts && !readError && <p>Reading the contract...</p>}
        {puts?.length === 0 && <p>No put has been written yet.</p>}
        {puts?.filter(first).map(row)}
        {puts?.some((p) => !first(p)) && (
          <details>
            <summary>Earlier puts ({puts.filter((p) => !first(p)).length})</summary>
            {puts.filter((p) => !first(p)).map(row)}
          </details>
        )}
      </section>

      <WriteForm price={price} d={d} chain={chain} signer={signer} busy={!!busy} act={act} />
    </>
  );
}

function PutRow({ p, d, chain, signer, busy, act, price }: { price: number | null; p: Put; d: Deployment; chain: Chain | null; signer: Signer | null; busy: boolean; act: Act }) {
  const status = STATUS[p.status];
  const me = signer?.address;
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
      <h3>
        Put {String(p.id)} <span className="chip">{status}</span>
      </h3>
      <p className="floorline">
        <strong>Floor {usd(floorUsd(p.strike, p.sats))} per BTC</strong>
        <span>{price ? `BTC today ${usd(price)}` : 'reading the BTC price'}</span>
      </p>
      <p>
        Right to sell {p.sats.toLocaleString('en-US')} sats for <strong>{money(p.strike)}</strong>, premium {money(p.premium)}. Last block{' '}
        {p.expiry_height}.
        {status === 'Sold' && ` A payment needs ${p.conf} confirmations.`}
      </p>
      <p className="mono">
        writer {short(p.writer)}
        {p.holder && ` holder ${short(p.holder)}`}
      </p>

      <div className="row">
        {status === 'Open' && me === p.writer && (
          <button className="plain" disabled={busy} onClick={() => act(`Cancel put ${p.id}`, send('cancel', [u64(p.id)]))}>
            Cancel and take back the strike
          </button>
        )}
        {status === 'Open' && signer && me !== p.writer && (
          <button disabled={busy} onClick={() => act(`Buy put ${p.id}`, send('buy', [u64(p.id), addr(signer.address)]))}>
            Buy for {money(p.premium)}
          </button>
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
        <li>Prove it soon. About 27 days after block {p.expiry_height} a proof can stop working.</li>
      </ul>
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

function WriteForm({ d, chain, signer, busy, act, price }: { price: number | null; d: Deployment; chain: Chain | null; signer: Signer | null; busy: boolean; act: Act }) {
  const [f, setF] = useState({ sats: '40000', strike: '', premium: '', address: '', blocks: '144', hours: '12' });
  // start from a floor a little under today's price; whatever the writer typed stays
  useEffect(() => {
    if (!price) return;
    const { strike, premium } = nearMarket(40_000n, price);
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
      <h2>Write a put</h2>
      <p>You lock the strike in USDC now and are paid the premium when someone buys.</p>
      <p className="warning">
        <strong>Use a new Bitcoin address that nobody else will pay, and give it to nobody.</strong> If anyone else sends it the put's size or
        more after the sale, the buyer can take your whole strike without sending any bitcoin. You are left with only what that payer sent.
        Check that your wallet will not hand out the same unused address again.
      </p>
      <TestOnly />
      {floor && (
        <p className="floorline">
          <strong>Floor {usd(floor)} per BTC</strong>
          <span>{price ? `BTC today ${usd(price)}` : 'reading the BTC price'}</span>
        </p>
      )}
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

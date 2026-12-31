import { type FormEvent, useCallback, useEffect, useState } from 'react';
import type { Deployment } from '../config.ts';
import { DEPLOYMENT, RECORDED } from '../deployment.ts';
import { addressToScript, buildEvidence, displayHash, payingOutput, scriptToAddress } from '../lib/btc.ts';
import { type Signer, invoke, view } from '../lib/chain.ts';
import { duration, floorUsd, nearMarket, usd } from '../lib/floor.ts';
import { addressGate, buyGate, tipFreshness } from '../lib/gate.ts';
import { type Price, useBtcPrice } from '../lib/price.ts';
import {
  type Put, STATUS, addr, cashAsset, contractTip, exerciseArgs, getPut, i128, listPuts, money, money2, onSale, relay, u32, u64, units, writeArgs,
} from '../lib/puts.ts';
import { type Payment, paymentFor } from '../lib/payment.ts';
import { differs } from '../lib/recorded.ts';
import { assertUnused, blockHash, evidenceFor, tipHeight } from '../lib/sources.ts';
import { getTestUsdc, relayAccount, savedAccount, throwawayAccount } from '../lib/throwaway.ts';
import { connectWallet } from '../lib/wallet.ts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ChevronRight, TriangleAlert } from 'lucide-react';
import { Figure, Notice, PageHead, Row, Ticket } from '../components/site.tsx';
import { PutStatus, PutsTable } from '../components/PutsTable.tsx';
import { PutsTabs } from '../components/PutsTabs.tsx';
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

/** Sends the missing headers, then reads the contract again: the buy goes ahead only when it really holds them. */
async function updateBlocks(buyer: Signer, d: Deployment, note: (t: string) => void) {
  try {
    await relay(buyer, d.headers.id, note);
    note('Checking that the contract holds them');
    const tip = await contractTip(d.headers.id);
    if (tipFreshness(Math.floor(Date.now() / 1000), tip.time, d.puts.max_tip_age_secs).stale)
      throw new Error(`Bitcoin's newest block, ${tip.height}, is itself older than ${duration(d.puts.max_tip_age_secs)}. Try again after the next block.`);
  } catch (err) {
    throw new Error(`Could not update the Bitcoin blocks, so nothing was bought. ${errorText(err)}`);
  }
}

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
  write: ['Write a put', 'Lock the strike in USDC. You are paid the fee when someone buys.'],
  headers: ['Bitcoin headers', 'The Bitcoin blocks the contract holds. Anyone can send it the next ones.'],
};
type View = keyof typeof VIEWS;

export function Puts({ view: tab }: { view: View }) {
  if (!DEPLOYMENT) {
    return (
      <>
        <PageHead title="Puts" />
        <div className="mt-8">
          <Notice tone="bad">{NOT_DEPLOYED}</Notice>
        </div>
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
  const [picked, setPicked] = useState<bigint | null>(null);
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
  const first = (p: Put) => onSale(p, now) || (!!me && (p.writer === me || p.holder === me));
  const byFloor = (a: Put, b: Put) => floorUsd(b.strike, b.sats) - floorUsd(a.strike, a.sats) || Number(b.id - a.id);
  const main = shown?.filter(first).sort(byFloor);
  const earlier = shown?.filter((p) => !first(p)).sort(byFloor);
  const current = shown?.find((p) => p.id === picked) ?? main?.find((p) => onSale(p, now)) ?? main?.[0] ?? earlier?.[0] ?? null;
  const pick = (id: bigint) => {
    setPicked(id);
    // the ticket sits below the table: bring it into view
    document.getElementById('put-ticket')?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  const action = (p: Put) => (
    <Button
      variant="secondary"
      size="sm"
      data-select={String(p.id)}
      aria-label={`${onSale(p, now) && me !== p.writer ? 'Buy' : 'Details'} put ${p.id}`}
      className="max-md:w-full"
      onClick={() => pick(p.id)}
    >
      {onSale(p, now) && me !== p.writer ? 'Buy' : 'Details'}
    </Button>
  );

  const selling = shown?.filter((p) => onSale(p, now));
  const locked = shown?.filter((p) => STATUS[p.status] === 'Open' || STATUS[p.status] === 'Sold').reduce((sum, p) => sum + p.strike, 0n);
  const btc = price && <Figure label="Bitcoin, reference price">{usd(price.usd)}</Figure>;
  const figures =
    tab === 'list' ? (
      <>
        {btc}
        {selling && <Figure label="Floors on sale">{selling.length}</Figure>}
        {locked !== undefined && <Figure label="USDC locked">{money2(locked)}</Figure>}
        {chain && <Figure label="Latest Bitcoin block">{chain.publicTip.toLocaleString('en-US')}</Figure>}
      </>
    ) : tab === 'headers' ? (
      <>
        {chain && <Figure label="Block the contract holds">{chain.contract.height.toLocaleString('en-US')}</Figure>}
        {chain && <Figure label="Its age">{duration(tipFreshness(now, chain.contract.time, d.puts.max_tip_age_secs).ageSecs)}</Figure>}
      </>
    ) : (
      btc
    );
  return (
    <>
      <PageHead title={VIEWS[tab][0]} figures={figures}>
        {VIEWS[tab][1]}
      </PageHead>
      <div className="mt-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <PutsTabs tab={tab} />
        <section aria-labelledby="account-h" className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h2 id="account-h" className="sr-only">
            Account
          </h2>
          {signer ? (
            <span className="font-mono text-[13px] text-muted-foreground">{short(signer.address)}</span>
          ) : (
            <>
              <Button variant="secondary" disabled={!!busy} onClick={() => act('Connect wallet', async () => setSigner(await connectWallet()))}>
                Connect wallet
              </Button>
              <Button
                variant="outline"
                disabled={!!busy}
                onClick={() => act('Throwaway account', async (note) => setSigner(await throwawayAccount(cashAsset(d), d.cash.sac, note)))}
              >
                Use a throwaway testnet account
              </Button>
            </>
          )}
          {signer && (
            <>
              <Button
                variant="outline"
                disabled={!!busy}
                onClick={() =>
                  act('Get test USDC', async (note) => {
                    const hash = await getTestUsdc(signer, cashAsset(d), d.cash.sac, note);
                    return hash ? { text: 'Get test USDC: 60 test USDC bought with test XLM.', hash } : { text: 'Get test USDC: this account already holds enough test USDC.' };
                  })
                }
              >
                Get test USDC
              </Button>
              <span className="text-[13px] text-muted-foreground">Test money: bought with test XLM, no value.</span>
            </>
          )}
          {signer && (
            <Button
              variant="outline"
              disabled={!!busy}
              onClick={() => act('Withdraw credit', async () => (await invoke(signer, d.puts.id, 'withdraw', [addr(signer.address)])).hash)}
            >
              Withdraw credit
            </Button>
          )}
          {held && (
            <span className="font-mono text-[13px] text-muted-foreground tabular-nums">
              {held.usdc === null ? 'no USDC trustline' : money(held.usdc)}
              {held.credit > 0n && `, ${money(held.credit)} waiting to be withdrawn`}
            </span>
          )}
        </section>
      </div>

      <div aria-live="polite" className="empty:hidden mt-6 grid gap-3">
        {busy && <Notice tone="busy">{busy}...</Notice>}
        {log && (
          <Notice tone={log.ok ? 'good' : 'bad'}>
            {log.text} {log.hash && <TxLink hash={log.hash} />}
          </Notice>
        )}
      </div>

      <div className="mt-8" hidden={tab !== 'headers'}>
        <HeadersPanel d={d} chain={chain} now={now} busy={!!busy} signer={signer} relayHeaders={relayHeaders} error={readError ?? ''} />
      </div>

      <section className="mt-8" aria-labelledby="puts-h" hidden={tab !== 'list'}>
        <h2 id="puts-h" className="sr-only">
          All puts
        </h2>
        <div className="mb-4">
          <Source at={RECORDED?.at} live={!!puts} error={readError ?? ''} changed={puts && RECORDED ? differs(RECORDED.puts, puts).map((id) => `put ${id}`) : []} />
        </div>
        {shown?.length === 0 && <p className="rounded-2xl border bg-card p-8 text-[16px] text-muted-foreground">No put has been written yet.</p>}
        {shown && shown.length > 0 && (
          <div className="grid gap-8">
            <div className="min-w-0">
              {main && main.length > 0 && <PutsTable puts={main} price={price?.usd} tip={chain?.publicTip} selected={current?.id} action={action} />}
              {earlier && earlier.length > 0 && (
                <details className="group mt-6">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-[15px] text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
                    <ChevronRight aria-hidden="true" className="size-4 transition-transform group-open:rotate-90 motion-reduce:transition-none" />
                    Earlier puts ({earlier.length})
                  </summary>
                  <div className="mt-3">
                    <PutsTable puts={earlier} tip={chain?.publicTip} selected={current?.id} action={action} />
                  </div>
                </details>
              )}
              <div className="mt-6">
                <PriceNote />
              </div>
            </div>
            {current && (
              <PutTicket key={String(current.id)} price={price} now={now} p={current} d={d} chain={chain} signer={signer} busy={!!busy} act={act} guest={guest} />
            )}
          </div>
        )}
      </section>

      <div className="mt-8" hidden={tab !== 'write'}>
        <WriteForm price={price} d={d} chain={chain} signer={signer} busy={!!busy} act={act} />
      </div>
    </>
  );
}

function HeadersPanel({ d, chain, now, busy, signer, relayHeaders, error }: { d: Deployment; chain: Chain | null; now: number; busy: boolean; signer: Signer | null; relayHeaders: () => void; error: string }) {
  const fresh = chain && tipFreshness(now, chain.contract.time, d.puts.max_tip_age_secs);
  return (
    <div className="grid items-start gap-8 md:grid-cols-[1fr_380px]">
      <Ticket title="Headers the contract holds" aria-labelledby="headers" id="headers-ticket">
        <div className="grid gap-5">
          <Source at={RECORDED?.at} live={!!chain} error={error} />
          {!chain && RECORDED && (
            <dl className="grid gap-2.5">
              <Row label="Block the contract holds">{RECORDED.tip.height}, as recorded</Row>
              <Row label="Oldest it accepts for a purchase">{duration(d.puts.max_tip_age_secs)}</Row>
            </dl>
          )}
          {chain && fresh && (
            <>
              <Notice tone={fresh.stale ? 'bad' : 'good'}>{fresh.stale ? 'Stale: relay headers before buying' : 'Fresh: puts can be bought'}</Notice>
              <dl className="grid gap-2.5">
                <Row label="Block the contract holds">
                  {chain.contract.height}, {duration(fresh.ageSecs)} old
                  {chain.contract.hash !== chain.publicHash && ' (a different block from the public sources)'}
                </Row>
                <Row label="Oldest it accepts for a purchase">{duration(d.puts.max_tip_age_secs)}</Row>
                {!fresh.stale && <Row label="Fresh for another">{duration(fresh.freshForSecs)}</Row>}
                <Row label="Blocks behind the public tip">
                  {chain.publicTip - chain.contract.height} (public tip {chain.publicTip})
                </Row>
              </dl>
            </>
          )}
        </div>
      </Ticket>
      <Ticket title="Send the next blocks">
        <div className="grid gap-4">
          <p className="text-[15px] leading-6 text-muted-foreground">Anyone may relay.{!signer && ' With no wallet connected, a throwaway testnet account with test XLM sends them.'}</p>
          <Button variant="brand" size="lg" className="w-full" disabled={busy} onClick={relayHeaders}>
            Relay headers
          </Button>
        </div>
      </Ticket>
    </div>
  );
}

function PutTicket({ p, d, chain, signer, busy, act, price, now, guest }: { price: Price | null; now: number; p: Put; d: Deployment; chain: Chain | null; signer: Signer | null; busy: boolean; act: Act; guest: (note: (t: string) => void) => Promise<Signer> }) {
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
        publicTip: chain.publicTip,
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

  const hasActions =
    (status === 'Open') ||
    (status === 'Sold' && chain && chain.publicTip >= p.expiry_height + p.conf && !p.reclaim_at) ||
    (status === 'Sold' && p.reclaim_at > 0n);
  return (
    <Ticket id="put-ticket" data-put-ticket={String(p.id)} className="scroll-mt-24" title={`${usd(floorUsd(p.strike, p.sats))} floor`} aside={<PutStatus put={p} />}>
      <div className="grid gap-x-12 gap-y-5 lg:grid-cols-2">
       <div className="grid content-start gap-5">
        <p className="-mt-1 text-[13px] text-muted-foreground">
          Put {String(p.id)}. {refPrice(price)}
        </p>
        <dl className="grid gap-2.5">
          <Row label="Right to sell">{p.sats.toLocaleString('en-US')} sats</Row>
          <Row label="For">{money(p.strike)}</Row>
          <Row label="Fee">{money(p.premium)}</Row>
          <Row label="Last block">{p.expiry_height.toLocaleString('en-US')}</Row>
          {status === 'Sold' && <Row label="Payment needs">{p.conf} confirmations</Row>}
          <Row label="Writer">{p.writer === d.writer_account?.id ? <Link to="/writers" className="underline underline-offset-4">writer account</Link> : <span className="font-mono text-[13px]">{short(p.writer)}</span>}</Row>
          {p.holder && <Row label="Holder"><span className="font-mono text-[13px]">{short(p.holder)}</span></Row>}
        </dl>
        {live && (
          <Notice tone="warn">
            <p>
              <strong className="font-medium">
                Last safe block {p.expiry_height}
                {blocksLeft !== null && (blocksLeft > 0 ? ` (about ${duration(blocksLeft * 600)} from now)` : ' (already reached)')}.
              </strong>{' '}
              A payment mined after block {p.expiry_height} is lost.
            </p>
          </Notice>
        )}
       </div>
       <div className="grid content-start gap-5">
        {hasActions && (
          <div className="grid gap-3">
            {status === 'Open' && me === p.writer && (
              <Button variant="outline" size="lg" disabled={busy} onClick={() => act(`Cancel put ${p.id}`, send('cancel', [u64(p.id)]))}>
                Cancel and take back the strike
              </Button>
            )}
            {status === 'Open' && me !== p.writer && (
              <>
                <Button
                  variant="brand"
                  size="lg"
                  className="w-full"
                  disabled={busy || buy.reasons.length > 0}
                  onClick={() =>
                    act(`Buy put ${p.id}`, async (note) => {
                      const buyer = signer ?? (await guest(note));
                      const steps = buy.stale ? 2 : 1;
                      if (buy.stale) await updateBlocks(buyer, d, (t) => note(`Step 1 of ${steps}: ${t}`));
                      note(`${steps > 1 ? `Step ${steps} of ${steps}: b` : 'B'}uying put ${p.id}`);
                      return (await invoke(buyer, d.puts.id, 'buy', [u64(p.id), addr(buyer.address)])).hash;
                    })
                  }
                >
                  {buy.stale ? 'Update blocks and buy' : `Buy for ${money(p.premium)}`}
                </Button>
                {buy.stale && chain && (
                  <p className="text-[13px] leading-5 text-muted-foreground">
                    The contract's Bitcoin blocks are {duration(tipFreshness(now, chain.contract.time, d.puts.max_tip_age_secs).ageSecs)} old, over its limit of {duration(d.puts.max_tip_age_secs)}.
                    One click sends the missing headers from {signer ? 'your account' : 'a throwaway test account'}, then buys for {money(p.premium)}.
                  </p>
                )}
                {!signer && <p className="text-[13px] text-muted-foreground">No wallet needed: a throwaway test account pays.</p>}
                {buy.reasons.map((r) => (
                  <p key={r} className="flex gap-2 text-[14px] leading-5 text-warn">
                    <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    {r}
                  </p>
                ))}
              </>
            )}
            {status === 'Sold' && chain && chain.publicTip >= p.expiry_height + p.conf && !p.reclaim_at && (
              <Button
                variant="outline"
                size="lg"
                disabled={busy || !signer}
                onClick={() =>
                  act(`Start reclaim of put ${p.id}`, async (note) => {
                    await relay(signer!, d.headers.id, note);
                    return send('start_reclaim', [u64(p.id)])();
                  })
                }
              >
                Start reclaim
              </Button>
            )}
            {status === 'Sold' && p.reclaim_at > 0n && (
              <Button variant="outline" size="lg" disabled={busy || !signer} onClick={() => act(`Reclaim put ${p.id}`, send('reclaim', [u64(p.id)]))}>
                Reclaim after {new Date(Number(p.reclaim_at) * 1000).toLocaleString()}
              </Button>
            )}
          </div>
        )}
        {status === 'Sold' && <PayPanel p={p} d={d} chain={chain} signer={signer} />}
        {status === 'Sold' && (
          <form onSubmit={exercise} className="grid gap-3 border-t pt-5">
            <TestOnly />
            <FindPayment p={p} onFound={setTxid} />
            <Label htmlFor={`tx${p.id}`}>Bitcoin txid of the payment</Label>
            <Input id={`tx${p.id}`} value={txid} onChange={(e) => setTxid(e.target.value)} spellCheck={false} autoComplete="off" required className="font-mono" />
            <Button variant="brand" size="lg" className="w-full" disabled={busy || !signer}>
              Prove and pay the holder
            </Button>
          </form>
        )}
       </div>
      </div>
    </Ticket>
  );
}

function paymentText(f: Payment, p: Put) {
  switch (f.state) {
    case 'none':
      return `No payment to the address of this put yet. It counts if it is mined by block ${p.expiry_height}.`;
    case 'mempool':
      return `Payment seen, not in a block yet. It counts if it is mined by block ${p.expiry_height}.`;
    case 'confirming':
      return `Payment in block ${f.height}: ${f.have} of ${f.need} confirmations, about ${duration((f.need - f.have) * 600)} to go.`;
    case 'ready':
      return `Payment found in block ${f.height} with its confirmations. The txid is filled in: press Prove and pay the holder.`;
    case 'late':
      return `Payment mined in block ${f.height}, after the last block ${p.expiry_height}. It is not paid out.`;
    case 'early':
      return `The payment in block ${f.height} is older than the purchase and does not count.`;
    case 'short':
      return `${f.sats.toLocaleString('en-US')} sats arrived. This put needs ${p.sats.toLocaleString('en-US')} sats in one output.`;
  }
}

/** Saves the holder the hunt for a txid and says how long is left to wait. */
function FindPayment({ p, onFound }: { p: Put; onFound: (txid: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ tone: 'good' | 'warn' | 'bad'; text: string } | null>(null);

  async function look() {
    setBusy(true);
    setSaid(null);
    try {
      const f = await paymentFor(p);
      if (f.state === 'ready' || f.state === 'confirming') onFound(f.txid);
      const tone = f.state === 'ready' ? 'good' : f.state === 'late' || f.state === 'short' || f.state === 'early' ? 'bad' : 'warn';
      setSaid({ tone, text: paymentText(f, p) });
    } catch (err) {
      setSaid({ tone: 'bad', text: errorText(err) });
    }
    setBusy(false);
  }

  return (
    <div className="grid gap-3" aria-live="polite">
      <Button type="button" variant="secondary" size="lg" className="w-full" disabled={busy} onClick={look}>
        {busy ? 'Looking at the address...' : 'Find my payment'}
      </Button>
      {said && <Notice tone={said.tone}>{said.text}</Notice>}
    </div>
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
    <div className="grid gap-4 border-t pt-5">
      <Notice tone="warn">
        <p>
          <strong className="font-medium">Before you pay:</strong> a Bitcoin payment cannot be undone, and the USDC arrives only after it is mined and proven. A
          payment mined after block {p.expiry_height} is lost to you.
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Pay from your own wallet. A large batch, such as an exchange withdrawal over 120 KB, can never be proven.</li>
          <li>Set a high fee so the payment is mined in time.</li>
          <li>Prove it soon after block {p.expiry_height}.</li>
        </ul>
      </Notice>
      <div className="text-[13px] leading-5 text-muted-foreground">
        <ProofWindow />
      </div>
      <TestOnly />
      <Button variant="outline" size="lg" className="w-full" onClick={reveal}>
        Check and show the address to pay
      </Button>
      {reasons.map((r) => (
        <Notice key={r} tone="bad">
          {r}
        </Notice>
      ))}
      {shown && (
        <dl className="grid gap-2.5" role="status">
          <Row label="Send at least">{p.sats.toLocaleString('en-US')} sats, in one output</Row>
          <Row label="To">
            <span className="address break-all font-mono text-[13px]">{shown.address}</span>
          </Row>
          <Row label="Last safe block">
            {shown.lastSafeBlock} ({shown.blocksLeft} blocks left, about {Math.round(shown.blocksLeft / 6)} hours)
          </Row>
          <TestOnly />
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
    <div className="grid gap-2">
      <Label htmlFor={key}>{label}</Label>
      <Input id={key} inputMode={mode} value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} spellCheck={false} autoComplete="off" required />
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
    <div className="grid gap-8">
      <Notice tone="warn">
        <p>
          <strong className="font-medium">Use a new Bitcoin address that nobody else will pay, and give it to nobody.</strong>
        </p>
        <OneAddress />
        <p>
          If anyone else sends it the put's size or more after the sale, the buyer can take your whole strike without sending any bitcoin. You are
          left with only what that payer sent. Check that your wallet will not hand out the same unused address again.
        </p>
      </Notice>
      <form onSubmit={submit} className="grid items-start gap-8 lg:grid-cols-[1fr_380px]">
        <div className="grid gap-5 sm:grid-cols-2">
          <h2 className="sr-only">Terms</h2>
          {field('sats', 'Size in sats')}
          {field('strike', 'Strike in USDC', 'decimal')}
          {field('premium', 'Fee in USDC', 'decimal')}
          {field('hours', 'Hours it stays on sale', 'decimal')}
          <div className="sm:col-span-2">{field('address', 'Your Bitcoin mainnet address', 'text')}</div>
          <div className="sm:col-span-2">{field('blocks', `Blocks until the last payment block (at least ${d.puts.min_expiry_blocks})`)}</div>
          <p className="text-[14px] leading-5 text-muted-foreground sm:col-span-2">
            The strike and fee start from a suggestion made from the reference price. The numbers you type are what is locked.
          </p>
        </div>
        <Ticket title="Your put">
          <div className="grid gap-5">
            <dl className="grid gap-2.5">
              <Row label="Floor per BTC">{floor ? usd(floor) : 'Enter size and strike'}</Row>
              <Row label="You lock">{f.strike ? `${f.strike} USDC` : 'none yet'}</Row>
              <Row label="You earn when sold">{f.premium ? `${f.premium} USDC` : 'none yet'}</Row>
            </dl>
            {floor && <p className="-mt-2 text-[13px] text-muted-foreground">{refPrice(price)}</p>}
            <Button variant="brand" size="lg" className="w-full" disabled={!signer || busy || !chain}>
              Lock the strike
            </Button>
            {!signer && <p className="text-[13px] text-muted-foreground">Connect a wallet or use a throwaway testnet account above to write a put.</p>}
            <TestOnly />
          </div>
        </Ticket>
      </form>
    </div>
  );
}

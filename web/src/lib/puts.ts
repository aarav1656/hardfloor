/** Calls to the two contracts, as written in contracts/SURFACE.md. Hashes are in header byte order. */
import { Address, Asset, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import type { Deployment } from '../config.ts';
import { type Signer, invoke, view } from './chain.ts';
import { type Evidence, displayHash, parseHeader, toHex } from './btc.ts';
import { contractCode } from './errors.ts';
import { blockHash, headerRange, tipHeight } from './sources.ts';

export const STATUS = ['Open', 'Sold', 'Exercised', 'Reclaimed', 'Cancelled'] as const;

export type Put = {
  id: bigint;
  writer: string;
  holder?: string | null;
  sats: bigint;
  strike: bigint;
  premium: bigint;
  btc_script: Uint8Array;
  sell_by: bigint;
  expiry_height: number;
  bought_height: number;
  bought_at: bigint;
  /** confirmations a payment needs, set when the put is bought */
  conf: number;
  reclaim_at: bigint;
  status: number;
};
export type Tip = { height: number; hash: Uint8Array; time: bigint };

export const addr = (a: string) => new Address(a).toScVal();
export const u32 = (v: number) => nativeToScVal(v, { type: 'u32' });
export const u64 = (v: bigint | number) => nativeToScVal(BigInt(v), { type: 'u64' });
export const i128 = (v: bigint) => nativeToScVal(v, { type: 'i128' });
export const bytes = (b: Uint8Array) => nativeToScVal(b);
const hashes = (list: Uint8Array[]) => xdr.ScVal.scvVec(list.map(bytes));

/** An unsold put stops selling at `sell_by` and stays `Open` on the ledger. */
export const onSale = (p: Put, now = Date.now() / 1000) => STATUS[p.status] === 'Open' && now <= Number(p.sell_by);

/** The preferred put while it sells, else the one that sells longest, else the preferred one as it is. */
export function featuredPut(puts: Put[], preferred: bigint, now = Date.now() / 1000) {
  const open = puts.filter((p) => onSale(p, now)).sort((a, b) => Number(b.sell_by - a.sell_by));
  return open.find((p) => p.id === preferred) ?? open[0] ?? puts.find((p) => p.id === preferred);
}

export const cashAsset = (d: Deployment) => {
  const [code, issuer] = d.cash.asset.split(':');
  return new Asset(code, issuer);
};

/** "12.5" to 125000000. Throws on anything that is not a positive amount with at most 7 decimals. */
export function units(text: string): bigint {
  const m = /^(\d{1,12})(?:\.(\d{1,7}))?$/.exec(text.trim());
  const v = m ? BigInt(m[1]) * 10_000_000n + BigInt((m[2] ?? '').padEnd(7, '0')) : 0n;
  if (v <= 0n) throw new Error('Enter a positive amount with at most 7 decimals.');
  return v;
}
/** What an account still needs to hold enough test USDC for a put: an entry, and one transaction that adds the trustline (if missing) and buys. */
export const usdcSteps = (exists: boolean, held: bigint | null) => ({ fund: !exists, trust: held === null, buy: (held ?? 0n) < units('30') });
export const money = (v: bigint) => {
  const frac = (v % 10_000_000n).toString().padStart(7, '0').replace(/0+$/, '');
  return `${(v / 10_000_000n).toLocaleString('en-US')}${frac ? '.' + frac : ''} USDC`;
};

/** Two decimals, for tables. The detail views use money(), which keeps every digit. */
export const money2 = (v: bigint) => `${(Number(v) / 1e7).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDC`;

export const contractTip = async (headers: string) => {
  const t = await view<Tip>(headers, 'tip');
  return { height: t.height, hash: displayHash(t.hash), time: Number(t.time) };
};

/** All puts, newest first, 20 per read. */
export async function listPuts(puts: string): Promise<Put[]> {
  const count = Number(await view<bigint>(puts, 'count'));
  const out: Put[] = [];
  for (let start = 1; start <= count; start += 20) out.push(...(await view<Put[]>(puts, 'puts', [u64(start), u32(20)])));
  return out.reverse();
}

export const getPut = (puts: string, id: bigint) => view<Put>(puts, 'put', [u64(id)]);

export const writeArgs = (w: {
  writer: string;
  sats: bigint;
  strike: bigint;
  premium: bigint;
  script: Uint8Array;
  sellBy: number;
  expiryHeight: number;
}) => [addr(w.writer), u64(w.sats), i128(w.strike), i128(w.premium), bytes(w.script), u64(w.sellBy), u32(w.expiryHeight)];

export const exerciseArgs = (id: bigint, e: Evidence, height: number) => [
  u64(id),
  bytes(e.tx.stripped),
  hashes(e.branch),
  u32(e.pos),
  u32(height),
  bytes(e.coinbase.stripped),
  hashes(e.coinbaseBranch),
];

const BATCH = 24;

/** Height the contract shares with the public chain, at or below its tip (a replaced block moves it down). */
async function sharedHeight(headers: string, from: number) {
  for (let h = from; h > from - 144; h--) {
    const info = await view<{ hash: Uint8Array }>(headers, 'header', [u32(h)]);
    if (displayHash(info.hash) === (await blockHash(h))) return h;
  }
  throw new Error('The contract and the public sources share no block in the last 144.');
}

/** Sends the missing real headers, anyone may. Returns the new contract tip height. */
export async function relay(signer: Signer, headers: string, note: (text: string) => void, upTo?: number) {
  const tip = await contractTip(headers);
  const target = upTo ?? (await tipHeight());
  if (target <= tip.height && (await blockHash(tip.height)) === tip.hash) return { height: tip.height, hashes: [] as string[] };
  let at = await sharedHeight(headers, Math.min(tip.height, target));
  const sent: string[] = [];
  let size = BATCH;
  while (at < target) {
    const to = Math.min(at + size, target);
    note(`Relaying headers ${at + 1} to ${to}`);
    const raw = await headerRange(at + 1, to);
    if (parseHeader(raw[0]).prev !== (await blockHash(at))) throw new Error('A block was replaced while relaying. Try again.');
    const all = new Uint8Array(raw.length * 80);
    raw.forEach((r, i) => all.set(r, i * 80));
    try {
      sent.push((await invoke(signer, headers, 'submit', [bytes(all)])).hash);
      at = to;
    } catch (err) {
      // too many headers for one transaction's budget: halve and retry
      if (size > 1 && contractCode(err) === null && /budget|exceeded|resource/i.test(String(err))) size >>= 1;
      else throw err;
    }
  }
  return { height: at, hashes: sent };
}

export const scriptHex = toHex;

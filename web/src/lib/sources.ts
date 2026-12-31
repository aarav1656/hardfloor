/**
 * Independent public Bitcoin APIs that speak the same (Esplora) protocol.
 * Nothing they say is trusted: bytes are hashed and checked against proof of work in btc.ts,
 * and a block hash for a height is taken only when the sources that answer agree.
 */
import { type Evidence, buildEvidence, fromHex, parseHeader } from './btc.ts';

export const SOURCES = [
  { name: 'mempool.space', api: 'https://mempool.space/api' },
  { name: 'blockstream.info', api: 'https://blockstream.info/api' },
  { name: 'mempool.emzy.de', api: 'https://mempool.emzy.de/api' },
] as const;

type Source = (typeof SOURCES)[number];

// a source that says "too many requests" is left alone for ten minutes and the other one answers
const coolingUntil = new Map<string, number>();
// a source that did not connect in time is not waited for again while another one answers
const silentUntil = new Map<string, number>();
const silent = (s: Source) => Date.now() < (silentUntil.get(s.name) ?? 0);
/** The sources to ask at once: all of them when every one is silent, so a lost connection does not stick. */
const live = () => (SOURCES.every(silent) ? [...SOURCES] : SOURCES.filter((s) => !silent(s)));

async function get(s: Source, path: string): Promise<string> {
  if (Date.now() < (coolingUntil.get(s.name) ?? 0)) throw new Error(`${s.name} is rate limiting`);
  const res = await fetch(s.api + path, { signal: AbortSignal.timeout(8_000) }).catch((err) => {
    silentUntil.set(s.name, Date.now() + 120_000);
    throw new Error(`${s.name} did not answer`, { cause: err });
  });
  if (res.status === 429) coolingUntil.set(s.name, Date.now() + 600_000);
  if (!res.ok) throw new Error(`${s.name} answered ${res.status}`);
  return (await res.text()).trim();
}

/** First source that answers and passes `check`; the others are the fallback, silent ones last. */
export async function first<T>(path: string, check: (body: string) => T): Promise<T> {
  const failures: string[] = [];
  for (const s of [...SOURCES].sort((a, b) => Number(silent(a)) - Number(silent(b)))) {
    try {
      return check(await get(s, path));
    } catch (err) {
      failures.push(`${s.name}: ${err instanceof Error ? err.message : err}`);
    }
  }
  throw new Error(`No Bitcoin data source could answer. ${failures.join('. ')}`);
}

/** The same path from every source. Throws when two answers differ or none arrive. */
export async function agreed(path: string): Promise<{ body: string; from: string[] }> {
  const answers = await Promise.allSettled(live().map(async (s) => ({ name: s.name, body: await get(s, path) })));
  const ok = answers.flatMap((a) => (a.status === 'fulfilled' ? [a.value] : []));
  if (!ok.length) throw new Error('No Bitcoin data source answered. Try again.');
  if (ok.some((a) => a.body !== ok[0].body))
    throw new Error('The Bitcoin data sources disagree. A block is probably being replaced. Wait and try again.');
  return { body: ok[0].body, from: ok.map((a) => a.name) };
}

/** Highest height both answering sources have, so a lagging one is not read as a disagreement. */
export async function tipHeight(): Promise<number> {
  const answers = await Promise.allSettled(live().map((s) => get(s, '/blocks/tip/height').then(Number)));
  const ok = answers.flatMap((a) => (a.status === 'fulfilled' && Number.isSafeInteger(a.value) ? [a.value] : []));
  if (!ok.length) throw new Error('No Bitcoin data source answered. Try again.');
  return Math.min(...ok);
}

export const blockHash = async (height: number) => (await agreed(`/block-height/${height}`)).body;

// a header is fixed by its hash, so it is fetched once
const headerCache = new Map<string, Uint8Array>();

export async function headerBytes(hash: string) {
  const cached = headerCache.get(hash);
  if (cached) return cached;
  const raw = await first(`/block/${hash}/header`, (body) => {
    const bytes = fromHex(body);
    if (parseHeader(bytes).hash !== hash) throw new Error('returned a different header');
    return bytes;
  });
  headerCache.set(hash, raw);
  return raw;
}

/**
 * Consecutive raw headers for heights from..to inclusive. The sources are asked to agree on the
 * last block only; each earlier one is named by the hash inside its successor, so it cannot differ.
 */
export async function headerRange(from: number, to: number): Promise<Uint8Array[]> {
  const out: Uint8Array[] = [];
  let hash = await blockHash(to);
  for (let h = to; h >= from; h--) {
    const raw = await headerBytes(hash);
    out.unshift(raw);
    hash = parseHeader(raw).prev;
  }
  return out;
}

type AddressStats = { chain_stats: { tx_count: number }; mempool_stats: { tx_count: number } };

/**
 * A put's address must be unused: any payment to it after the sale pays the strike to the holder.
 * Every source that answers must report no confirmed and no mempool history.
 */
export async function assertUnused(address: string) {
  const answers = await Promise.allSettled(
    live().map(async (s) => {
      const a = JSON.parse(await get(s, `/address/${address}`)) as AddressStats;
      return a.chain_stats.tx_count + a.mempool_stats.tx_count;
    }),
  );
  const counts = answers.flatMap((a) => (a.status === 'fulfilled' && Number.isSafeInteger(a.value) ? [a.value] : []));
  if (!counts.length) throw new Error('No Bitcoin data source could check the address history. Try again.');
  if (counts.some((n) => n > 0))
    throw new Error('That address already has Bitcoin history. Use a new address that has never received anything.');
}

export type TxStatus = { confirmed: boolean; block_height?: number; block_hash?: string };

export async function evidenceFor(txid: string): Promise<Evidence & { height: number }> {
  const id = txid.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(id)) throw new Error('A Bitcoin txid is 64 hexadecimal characters.');
  const status = await first(`/tx/${id}/status`, (b) => JSON.parse(b) as TxStatus);
  if (!status.confirmed || status.block_height === undefined) throw new Error('That transaction is not in a block yet.');
  const hash = await blockHash(status.block_height);
  const header = await headerBytes(hash);
  const raw = await first(`/tx/${id}/hex`, fromHex);
  // the list and the bytes are fetched with fallback; buildEvidence rejects anything that does not hash to the header
  const txids = await first(`/block/${hash}/txids`, (b) => JSON.parse(b) as string[]);
  const coinbase = await first(`/tx/${txids[0]}/hex`, fromHex);
  const evidence = buildEvidence(raw, header, txids, coinbase);
  if (evidence.tx.txid !== id) throw new Error('The source returned a different transaction.');
  return { ...evidence, height: status.block_height };
}

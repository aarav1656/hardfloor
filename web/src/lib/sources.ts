/**
 * Two independent public Bitcoin APIs that speak the same (Esplora) protocol.
 * Nothing they say is trusted: bytes are hashed and checked against proof of work in btc.ts,
 * and a block hash for a height is taken only when the sources that answer agree.
 */
import { type Evidence, buildEvidence, fromHex, parseHeader } from './btc.ts';

export const SOURCES = [
  { name: 'mempool.space', api: 'https://mempool.space/api' },
  { name: 'blockstream.info', api: 'https://blockstream.info/api' },
] as const;

type Source = (typeof SOURCES)[number];

async function get(s: Source, path: string): Promise<string> {
  const res = await fetch(s.api + path, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${s.name} answered ${res.status}`);
  return (await res.text()).trim();
}

/** First source that answers and passes `check`; the other is the fallback. */
export async function first<T>(path: string, check: (body: string) => T): Promise<T> {
  const failures: string[] = [];
  for (const s of SOURCES) {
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
  const answers = await Promise.allSettled(SOURCES.map(async (s) => ({ name: s.name, body: await get(s, path) })));
  const ok = answers.flatMap((a) => (a.status === 'fulfilled' ? [a.value] : []));
  if (!ok.length) throw new Error('Neither Bitcoin data source answered. Try again.');
  if (ok.some((a) => a.body !== ok[0].body))
    throw new Error('The two Bitcoin data sources disagree. A block is probably being replaced. Wait and try again.');
  return { body: ok[0].body, from: ok.map((a) => a.name) };
}

/** Highest height both answering sources have, so a lagging one is not read as a disagreement. */
export async function tipHeight(): Promise<number> {
  const answers = await Promise.allSettled(SOURCES.map((s) => get(s, '/blocks/tip/height').then(Number)));
  const ok = answers.flatMap((a) => (a.status === 'fulfilled' && Number.isSafeInteger(a.value) ? [a.value] : []));
  if (!ok.length) throw new Error('Neither Bitcoin data source answered. Try again.');
  return Math.min(...ok);
}

export const blockHash = async (height: number) => (await agreed(`/block-height/${height}`)).body;

export const headerBytes = (hash: string) =>
  first(`/block/${hash}/header`, (body) => {
    const raw = fromHex(body);
    if (parseHeader(raw).hash !== hash) throw new Error('returned a different header');
    return raw;
  });

/** Consecutive raw headers for heights from..to inclusive, checked to link to each other. */
export async function headerRange(from: number, to: number): Promise<Uint8Array[]> {
  const out: Uint8Array[] = [];
  let prev: string | null = null;
  for (let h = from; h <= to; h++) {
    const raw = await headerBytes(await blockHash(h));
    const parsed = parseHeader(raw);
    if (prev && parsed.prev !== prev) throw new Error('The headers do not link. A block was replaced; try again.');
    prev = parsed.hash;
    out.push(raw);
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
    SOURCES.map(async (s) => {
      const a = JSON.parse(await get(s, `/address/${address}`)) as AddressStats;
      return a.chain_stats.tx_count + a.mempool_stats.tx_count;
    }),
  );
  const counts = answers.flatMap((a) => (a.status === 'fulfilled' && Number.isSafeInteger(a.value) ? [a.value] : []));
  if (!counts.length) throw new Error('Neither Bitcoin data source could check the address history. Try again.');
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

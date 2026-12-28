/**
 * deployments/recorded.json, written by ops/snapshot.mjs: what a page shows before testnet answers,
 * and the check that the answer still says the same.
 */
import type { Put } from './puts.ts';

type Json = string | number;
export type RawPut = Omit<Put, 'id' | 'sats' | 'strike' | 'premium' | 'sell_by' | 'bought_at' | 'reclaim_at' | 'btc_script'> & {
  id: Json;
  sats: Json;
  strike: Json;
  premium: Json;
  sell_by: Json;
  bought_at: Json;
  reclaim_at: Json;
  btc_script: string;
};

export const fromHex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (b) => parseInt(b, 16));

export const recordedPut = (p: RawPut): Put => ({
  ...p,
  id: BigInt(p.id),
  sats: BigInt(p.sats),
  strike: BigInt(p.strike),
  premium: BigInt(p.premium),
  sell_by: BigInt(p.sell_by),
  bought_at: BigInt(p.bought_at),
  reclaim_at: BigInt(p.reclaim_at),
  btc_script: fromHex(p.btc_script),
});

/** Status numbers that no later call changes: exercised, reclaimed, cancelled. */
const FINAL = [2, 3, 4];

/**
 * Ids of recorded puts the chain now tells differently. A put's terms never change and a finished put
 * stays finished; an open put being bought, or a new put, is not a difference.
 */
export function differs(recorded: Put[], live: Put[]): bigint[] {
  const by = new Map(live.map((p) => [p.id, p]));
  return recorded
    .filter((r) => {
      const l = by.get(r.id);
      return (
        !l ||
        l.writer !== r.writer ||
        l.sats !== r.sats ||
        l.strike !== r.strike ||
        l.premium !== r.premium ||
        l.expiry_height !== r.expiry_height ||
        l.btc_script.join() !== r.btc_script.join() ||
        (FINAL.includes(r.status) && l.status !== r.status)
      );
    })
    .map((r) => r.id);
}

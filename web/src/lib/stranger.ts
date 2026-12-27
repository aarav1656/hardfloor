/**
 * The demo cannot make a mainnet payment, so it uses one a stranger already made: an ordinary
 * output in a chosen block becomes the put's Bitcoin address.
 */
import { fromHex } from './btc.ts';
import { first } from './sources.ts';

export type Stranger = { txid: string; address: string; script: Uint8Array; sats: bigint };

type ApiTx = {
  txid: string;
  size: number;
  vin: { is_coinbase?: boolean }[];
  vout: { scriptpubkey: string; scriptpubkey_type: string; scriptpubkey_address?: string; value: number }[];
};

const STANDARD = ['p2pkh', 'p2sh', 'v0_p2wpkh', 'v1_p2tr'];

/** `count` payments of about 40,000 sats to different addresses in one block, small enough to prove cheaply. */
export async function strangerPayments(blockHash: string, count: number): Promise<Stranger[]> {
  const out: Stranger[] = [];
  for (let start = 25; start <= 600 && out.length < count; start += 25) {
    const txs = await first(`/block/${blockHash}/txs/${start}`, (b) => JSON.parse(b) as ApiTx[]);
    for (const tx of txs) {
      if (out.length === count || tx.size > 600 || tx.vin.some((v) => v.is_coinbase)) continue;
      const o = tx.vout.find((v) => STANDARD.includes(v.scriptpubkey_type) && v.value >= 25_000 && v.value <= 60_000);
      if (!o?.scriptpubkey_address || out.some((s) => s.address === o.scriptpubkey_address)) continue;
      out.push({ txid: tx.txid, address: o.scriptpubkey_address, script: fromHex(o.scriptpubkey), sats: BigInt(o.value) });
    }
  }
  if (out.length < count) throw new Error('That block has no suitable small payment. Run again in a few minutes.');
  return out;
}

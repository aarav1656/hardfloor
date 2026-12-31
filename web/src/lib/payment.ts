/** Where a holder's payment stands, from the history of the put's Bitcoin address. Mirrors the rules of `exercise`. */
import { scriptToAddress, toHex } from './btc.ts';
import type { Put } from './puts.ts';
import { type TxStatus, first, tipHeight } from './sources.ts';

export type AddressTx = { txid: string; vout: { scriptpubkey: string; value: number }[]; status: TxStatus };

export type Payment =
  | { state: 'none' }
  | { state: 'short'; txid: string; sats: bigint }
  | { state: 'early' | 'late' | 'ready'; txid: string; height: number }
  | { state: 'confirming'; txid: string; height: number; have: number; need: number }
  | { state: 'mempool'; txid: string };

// best first: what can be proven now, then what still can, then what explains a refusal
const ORDER: Payment['state'][] = ['ready', 'confirming', 'mempool', 'late', 'short', 'early', 'none'];

export function findPayment(
  txs: AddressTx[],
  put: { script: string; sats: bigint; boughtHeight: number; expiryHeight: number; conf: number },
  tip: number,
): Payment {
  const found = txs.flatMap((t): Payment[] => {
    const paid = t.vout.filter((o) => o.scriptpubkey === put.script).map((o) => BigInt(o.value));
    if (!paid.length) return [];
    // one output has to carry the whole amount
    const sats = paid.reduce((a, b) => (b > a ? b : a));
    const txid = t.txid;
    if (sats < put.sats) return [{ state: 'short', txid, sats }];
    const height = t.status.block_height;
    if (!t.status.confirmed || height === undefined) return [{ state: 'mempool', txid }];
    if (height > put.expiryHeight) return [{ state: 'late', txid, height }];
    if (height <= put.boughtHeight) return [{ state: 'early', txid, height }];
    const have = Math.max(0, tip - height + 1);
    return [have < put.conf ? { state: 'confirming', txid, height, have, need: put.conf } : { state: 'ready', txid, height }];
  });
  // among equals the oldest block: it has the most confirmations and is the least likely to be replaced
  const age = (p: Payment) => ('height' in p ? p.height : 0);
  return found.sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || age(a) - age(b))[0] ?? { state: 'none' };
}

/** Reads the put's address at a public Bitcoin source. Nothing here is trusted: `exercise` checks the proof. */
// shortcut: one page, the 25 newest confirmed payments. A put's address is new and paid once; page further if that changes.
export async function paymentFor(p: Put) {
  const [txs, tip] = await Promise.all([
    first(`/address/${scriptToAddress(p.btc_script)}/txs`, (b) => JSON.parse(b) as AddressTx[]),
    tipHeight(),
  ]);
  const put = { script: toHex(p.btc_script), sats: p.sats, boughtHeight: p.bought_height, expiryHeight: p.expiry_height, conf: p.conf };
  return findPayment(txs, put, tip);
}

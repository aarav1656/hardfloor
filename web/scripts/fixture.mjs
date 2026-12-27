// Refetches test/fixtures/block.json from a public API: real mainnet data for block 981872.
import { writeFile } from 'node:fs/promises';

const api = 'https://mempool.space/api';
const txid = '5db6db41530d213aafea5f5292833c31481279cb4d01c7393276a5eeda7821f0';
const get = async (p) => {
  const r = await fetch(api + p, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(p + ' ' + r.status);
  return (await r.text()).trim();
};
const status = JSON.parse(await get(`/tx/${txid}/status`));
const fixture = {
  source: api,
  height: status.block_height,
  hash: status.block_hash,
  header: await get(`/block/${status.block_hash}/header`),
  txid,
  tx: await get(`/tx/${txid}/hex`),
  txids: JSON.parse(await get(`/block/${status.block_hash}/txids`)),
  merkleProof: JSON.parse(await get(`/tx/${txid}/merkle-proof`)),
  outputs: JSON.parse(await get(`/tx/${txid}`)).vout.map((o) => ({ script: o.scriptpubkey, address: o.scriptpubkey_address ?? null, sats: o.value })),
};
fixture.coinbase = await get(`/tx/${fixture.txids[0]}/hex`);
await writeFile(new URL('../test/fixtures/block.json', import.meta.url), JSON.stringify(fixture));
console.log(fixture.height, fixture.hash, fixture.txids.length, 'txids');

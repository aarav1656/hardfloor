// Prints what the chain says after the browser checks: node test/live/state.ts
import { readFileSync } from 'node:fs';
import { STATUS, contractTip, listPuts } from '../../src/lib/puts.ts';
import { tipHeight } from '../../src/lib/sources.ts';

const d = JSON.parse(readFileSync(new URL('../../../deployments/testnet.json', import.meta.url), 'utf8'));
for (const [name, c] of [['puts', d.puts], ['drill', d.drill_puts]] as const)
  for (const p of await listPuts(c.id)) console.log(name, String(p.id), STATUS[p.status], 'last block', p.expiry_height, 'bought at', p.bought_height);
console.log('contract tip', (await contractTip(d.headers.id)).height, 'public tip', await tipHeight());

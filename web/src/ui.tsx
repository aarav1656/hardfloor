import type { ReactNode } from 'react';
import { Info } from 'lucide-react';
import { Notice, Out } from './components/site.tsx';
import { EXPLORER } from './config.ts';
import { usd } from './lib/floor.ts';
import type { Price } from './lib/price.ts';

export const TxLink = ({ hash, children }: { hash: string; children?: ReactNode }) => (
  <Out href={`${EXPLORER}/tx/${hash}`} className="font-mono text-[13px]">
    {children ?? `tx ${hash.slice(0, 10)}`}
  </Out>
);

export const short = (a: string) => `${a.slice(0, 5)}...${a.slice(-5)}`;

export const TestOnly = () => (
  <p className="flex items-start gap-2 text-sm leading-5">
    <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
    Do not send real bitcoin. The payout is test USDC with no value.
  </p>
);

export const refPrice = (p: Price | null) => (p ? `Reference price ${usd(p.usd)} (${p.source})` : 'Reading the reference price');

/** Once per page that shows a price next to a put. */
export const PriceNote = () => <p className="text-sm text-muted-foreground">The reference price is only for reading a floor. The contract never sees a price: no call takes one.</p>;

export const OneAddress = () => (
  <p>
    The contract checks that the bitcoin was paid, not who paid it. Anyone's payment of the right size to a put's address pays that put's
    holder. So a writer uses a new address for every put, and this app refuses an address that has any history.
  </p>
);

export const ProofWindow = () => (
  <p>
    A payment can be proven while the contract keeps its block: at least 8,192 blocks, about 8 weeks. After a put's last block that leaves at
    least 3,872 blocks, about 27 days.
  </p>
);

/** Where the figures on screen come from: the record, the chain, or the record because the chain cannot be read. */
export function Source({ at, live, error, changed = [] }: { at?: string; live: boolean; error: string; changed?: (bigint | string)[] }) {
  if (error)
    return (
      <Notice tone="warn" role="alert">
        Live read failed: {at ? `showing the values recorded ${at}` : 'no recorded values to show'}. ({error})
      </Notice>
    );
  if (changed.length)
    return (
      <Notice tone="warn" role="alert">
        The contract differs from the record of {at} ({changed.map(String).join(', ')}). Showing the contract.
      </Notice>
    );
  return <p className="text-sm text-muted-foreground">{live ? 'Read from testnet.' : at ? `Recorded ${at}. Reading testnet...` : 'Reading testnet...'}</p>;
}

export { words as errorText } from './lib/errors.ts';

export const NOT_DEPLOYED = 'This build found no deployments/testnet.json, so there are no contract addresses to call.';

import type { ReactNode } from 'react';
import { EXPLORER } from './config.ts';
import { usd } from './lib/floor.ts';
import type { Price } from './lib/price.ts';

export const TxLink = ({ hash, children }: { hash: string; children?: ReactNode }) => (
  <a className="mono" href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer">
    {children ?? `tx ${hash.slice(0, 10)}`}
  </a>
);

export const short = (a: string) => `${a.slice(0, 5)}...${a.slice(-5)}`;

export const TestOnly = () => <p className="testonly">Do not send real bitcoin. The payout is test USDC with no value.</p>;

export const refPrice = (p: Price | null) => (p ? `Reference price ${usd(p.usd)} (${p.source})` : 'Reading the reference price');

/** Once per page that shows a price next to a put. */
export const PriceNote = () => <p className="fine">The reference price is only for reading a floor. The contract never sees a price: no call takes one.</p>;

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

export const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

export const NOT_DEPLOYED = 'This build found no deployments/testnet.json, so there are no contract addresses to call.';

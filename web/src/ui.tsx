import type { ReactNode } from 'react';
import { EXPLORER } from './config.ts';

export const TxLink = ({ hash, children }: { hash: string; children?: ReactNode }) => (
  <a className="mono" href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer">
    {children ?? `tx ${hash.slice(0, 10)}`}
  </a>
);

export const short = (a: string) => `${a.slice(0, 5)}...${a.slice(-5)}`;

export const TestOnly = () => <p className="testonly">Do not send real bitcoin. The payout is test USDC with no value.</p>;

export const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

export const NOT_DEPLOYED = 'This build found no deployments/testnet.json, so there are no contract addresses to call.';

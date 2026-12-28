import type { Deployment, OwnPayment, Snapshot } from './config.ts';
import { recordedPut } from './lib/recorded.ts';

// resolved at build time; absent until the contracts are deployed
const files = import.meta.glob<{ default: Deployment }>('../../deployments/testnet.json', { eager: true });
export const DEPLOYMENT: Deployment | null = Object.values(files)[0]?.default ?? null;

const snapshots = import.meta.glob<{ default: Snapshot }>('../../deployments/recorded.json', { eager: true });
const snapshot = Object.values(snapshots)[0]?.default;
/** Ignored once the record names a newer put contract. */
export const RECORDED =
  snapshot && snapshot.puts_id === DEPLOYMENT?.puts.id
    ? { at: snapshot.at.slice(0, 16).replace('T', ' ') + ' UTC', tip: snapshot.headers_tip, puts: snapshot.puts.map(recordedPut), writer: snapshot.writer }
    : null;

const own = import.meta.glob<{ default: OwnPayment }>('../../deployments/own-payment.json', { eager: true });
export const OWN_PAYMENT: OwnPayment | null = Object.values(own)[0]?.default ?? null;

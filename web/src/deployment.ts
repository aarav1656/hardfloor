import type { Deployment } from './config.ts';

// resolved at build time; absent until the contracts are deployed
const files = import.meta.glob<{ default: Deployment }>('../../deployments/testnet.json', { eager: true });
export const DEPLOYMENT: Deployment | null = Object.values(files)[0]?.default ?? null;

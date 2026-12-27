import { Networks } from '@stellar/stellar-sdk';

export const PASSPHRASE = Networks.TESTNET;
export const RPC_URL = 'https://soroban-testnet.stellar.org';
export const HORIZON = 'https://horizon-testnet.stellar.org';
export const FRIENDBOT = 'https://friendbot.stellar.org';
export const EXPLORER = 'https://stellar.expert/explorer/testnet';

export type Deployment = {
  headers: { id: string; wasm_hash: string; checkpoint: { height: number; hash: string } };
  puts: {
    id: string;
    wasm_hash: string;
    min_conf: number;
    max_tip_age_secs: number;
    min_expiry_blocks: number;
    max_open_strike: string;
    challenge_secs: number;
  };
  cash: { sac: string; asset: string; decimals: number };
};

// resolved at build time; absent until the contracts are deployed
const files = import.meta.glob<{ default: Deployment }>('../../deployments/testnet.json', { eager: true });
export const DEPLOYMENT: Deployment | null = Object.values(files)[0]?.default ?? null;

import { Networks } from '@stellar/stellar-sdk';

export const PASSPHRASE = Networks.TESTNET;
export const RPC_URL = 'https://soroban-testnet.stellar.org';
export const HORIZON = 'https://horizon-testnet.stellar.org';
export const FRIENDBOT = 'https://friendbot.stellar.org';
export const EXPLORER = 'https://stellar.expert/explorer/testnet';

type Measured = { hash: string; instructions: number; fee_charged_stroops: number; successful: boolean };
export type Measurements = {
  measured_at: string;
  submit_1?: Measured;
  submit_24_across_retarget?: Measured;
  submit_144?: Measured;
  exercise?: Measured;
};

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
  /** the writer account contract and the run ops/writer.mjs records */
  writer_account?: {
    id: string;
    delegate: string;
    puts: { settled: number[]; on_sale: number; cancelled: number; owner: number };
    payments: { txid: string; height: number; value: number }[];
    price: { block_height: number };
    steps: { step: string; hash?: string; refused?: string }[];
  };
  /** the recorded run ops/demo.sh leaves behind */
  demo?: {
    payments: { txid: string; height: number; value: number }[];
    put_exercised: number;
    payout_tx?: string;
    put_on_sale?: { id: number };
    price?: { btc_usd: number | string; at: string; block_height: number };
  };
};

/** A testnet account made in this tab, for people without a wallet. The key is in session storage only. */
import { Asset, Keypair } from '@stellar/stellar-sdk';
import { type Signer, accountExists, buyWithXlm, friendbot, keypairSigner, trust, view } from './chain.ts';
import { addr, units } from './puts.ts';

const KEY = 'hardfloor-testnet-key';
const RELAY_KEY = 'hardfloor-testnet-relay-key';

export function savedAccount(): Signer | null {
  const secret = sessionStorage.getItem(KEY);
  return secret ? keypairSigner(secret) : null;
}

/** An account with test XLM only, for sending headers. It is never the signer for buying: it has no trustline and no USDC. */
export async function relayAccount(note: (text: string) => void): Promise<Signer> {
  let secret = sessionStorage.getItem(RELAY_KEY);
  if (!secret) {
    secret = Keypair.random().secret();
    sessionStorage.setItem(RELAY_KEY, secret);
  }
  const signer = keypairSigner(secret);
  note('Funding a testnet account with XLM');
  await friendbot(signer.address);
  return signer;
}

/** Funds it with test XLM, adds the USDC trustline and buys enough testnet USDC for a near market put. */
export async function throwawayAccount(asset: Asset, sac: string, note: (text: string) => void): Promise<Signer> {
  let secret = sessionStorage.getItem(KEY);
  if (!secret) {
    secret = Keypair.random().secret();
    sessionStorage.setItem(KEY, secret);
  }
  const signer = keypairSigner(secret);
  note('Funding a testnet account');
  if (!(await accountExists(signer.address))) await friendbot(signer.address);
  const held = await view<bigint>(sac, 'balance', [addr(signer.address)]).catch(() => null);
  if (held === null) {
    note('Adding the USDC trustline');
    await trust(signer, asset);
  }
  if ((held ?? 0n) < units('30')) {
    note('Buying testnet USDC');
    await buyWithXlm(signer, asset, '60');
  }
  return signer;
}

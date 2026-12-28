/** A testnet account made in this tab, for people without a wallet. The key is in session storage only. */
import { Asset, Keypair } from '@stellar/stellar-sdk';
import { type Signer, accountExists, buyWithXlm, friendbot, keypairSigner, view } from './chain.ts';
import { addr, usdcSteps } from './puts.ts';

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

/** Any account, wallet or throwaway: test XLM from the faucet if it has none, then the USDC trustline and the purchase in one transaction. Resolves the hash of the purchase, or null when it already holds enough. */
export async function getTestUsdc(signer: Signer, asset: Asset, sac: string, note: (text: string) => void): Promise<string | null> {
  const exists = await accountExists(signer.address);
  const held = exists ? await view<bigint>(sac, 'balance', [addr(signer.address)]).catch(() => null) : null;
  const need = usdcSteps(exists, held);
  if (need.fund) {
    note('Funding the account with test XLM');
    await friendbot(signer.address);
  }
  if (!need.buy) return null;
  note(need.trust ? 'Adding the USDC trustline and buying testnet USDC' : 'Buying testnet USDC');
  return (await buyWithXlm(signer, asset, '60', need.trust)).hash;
}

/** A fresh testnet account made in this tab, ready to buy or write a near market put. */
export async function throwawayAccount(asset: Asset, sac: string, note: (text: string) => void): Promise<Signer> {
  let secret = sessionStorage.getItem(KEY);
  if (!secret) {
    secret = Keypair.random().secret();
    sessionStorage.setItem(KEY, secret);
  }
  const signer = keypairSigner(secret);
  await getTestUsdc(signer, asset, sac, note);
  return signer;
}

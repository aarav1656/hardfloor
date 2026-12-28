import { PASSPHRASE } from '../config.ts';
import type { Signer } from './chain.ts';

let ready: Promise<typeof import('@creit.tech/stellar-wallets-kit/sdk').StellarWalletsKit> | null = null;

// loaded on demand: most visitors never connect a wallet
function kit() {
  ready ??= (async () => {
    const [{ StellarWalletsKit }, { defaultModules }, { Networks }] = await Promise.all([
      import('@creit.tech/stellar-wallets-kit/sdk'),
      import('@creit.tech/stellar-wallets-kit/modules/utils'),
      import('@creit.tech/stellar-wallets-kit/types'),
    ]);
    StellarWalletsKit.init({ modules: defaultModules(), network: Networks.TESTNET });
    return StellarWalletsKit;
  })();
  return ready;
}

// not every wallet reports its network; a wrong one fails signature checks on testnet anyway
async function onTestnet(k: Awaited<ReturnType<typeof kit>>) {
  const net = await k.getNetwork().catch(() => null);
  if (net && net.networkPassphrase !== PASSPHRASE) throw new Error('Your wallet is not on testnet. Switch networks and try again.');
}

export async function connectWallet(): Promise<Signer> {
  const k = await kit();
  const { address } = await k.authModal();
  await onTestnet(k);
  return {
    address,
    sign: async (txXdr) => {
      await onTestnet(k);
      return (await k.signTransaction(txXdr, { networkPassphrase: PASSPHRASE, address })).signedTxXdr;
    },
  };
}

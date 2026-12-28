import {
  Account,
  Address,
  Asset,
  Contract,
  Keypair,
  Operation,
  TransactionBuilder,
  rpc,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';
import { FRIENDBOT, HORIZON, PASSPHRASE, RPC_URL } from '../config.ts';
import { again } from './again.ts';
import { explain } from './errors.ts';

const server = new rpc.Server(RPC_URL);

export type Signer = { address: string; sign: (txXdr: string) => Promise<string> };
export type Sent = { hash: string; value: unknown };

export function keypairSigner(secret: string): Signer {
  const kp = Keypair.fromSecret(secret);
  return {
    address: kp.publicKey(),
    sign: async (x) => {
      const tx = TransactionBuilder.fromXDR(x, PASSPHRASE);
      tx.sign(kp);
      return tx.toXDR();
    },
  };
}

function previewTx(source: Account, op: xdr.Operation) {
  const tx = new TransactionBuilder(source, { fee: '1000000', networkPassphrase: PASSPHRASE }).addOperation(op).setTimeout(120).build();
  return { tx, run: again(() => server.simulateTransaction(tx)) };
}

/** Read-only call, or a dry run that must succeed or be refused without moving anything. */
export async function view<T>(contract: string, fn: string, args: xdr.ScVal[] = [], source?: string): Promise<T> {
  const account = new Account(source ?? Keypair.random().publicKey(), '0');
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error('Testnet RPC did not answer in 20 seconds.')), 20_000)));
  const sim = await Promise.race([previewTx(account, new Contract(contract).call(fn, ...args)).run, late]).finally(() => clearTimeout(timer));
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return (sim.result ? scValToNative(sim.result.retval) : null) as T;
}

/** Polls until final. A pending transaction is never reported as success. */
async function awaitLedger(hash: string): Promise<unknown> {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 1500));
    const res = await server.getTransaction(hash).catch(() => null);
    if (res?.status === rpc.Api.GetTransactionStatus.SUCCESS) return res.returnValue ? scValToNative(res.returnValue) : null;
    if (res?.status === rpc.Api.GetTransactionStatus.FAILED)
      throw new Error(`The transaction failed on the ledger and nothing moved. Hash ${hash}`);
  }
  throw new Error(`No final result after 90 seconds. Check transaction ${hash} before retrying.`);
}

async function sendSigned(signer: Signer, op: xdr.Operation, soroban: boolean): Promise<Sent> {
  try {
    const account = await again(() => server.getAccount(signer.address));
    let tx = new TransactionBuilder(account, { fee: '1000000', networkPassphrase: PASSPHRASE }).addOperation(op).setTimeout(120).build();
    if (soroban) {
      const unsigned = tx;
      const sim = await again(() => server.simulateTransaction(unsigned));
      if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
      if (rpc.Api.isSimulationRestore(sim)) throw new Error('A contract entry is archived and needs a restore before this call.');
      tx = rpc.assembleTransaction(tx, sim).build();
    }
    const signed = TransactionBuilder.fromXDR(await signer.sign(tx.toXDR()), PASSPHRASE);
    const hash = Array.from(signed.hash(), (b) => b.toString(16).padStart(2, '0')).join('');
    const sent = await server.sendTransaction(signed);
    if (sent.status === 'ERROR') throw new Error(`The network refused the transaction (${sent.errorResult?.result.type ?? 'unknown'}).`);
    if (sent.status === 'TRY_AGAIN_LATER') throw new Error('The network is busy and nothing was sent. Try again.');
    return { hash, value: await awaitLedger(hash) };
  } catch (err) {
    throw new Error(explain(err));
  }
}

export const invoke = (signer: Signer, contract: string, fn: string, args: xdr.ScVal[]) =>
  sendSigned(signer, Operation.invokeContractFunction({ contract, function: fn, args }), true);

/** Deploys an instance of an already uploaded wasm and returns its contract id. */
export async function deploy(signer: Signer, wasmHash: string, constructorArgs: xdr.ScVal[]) {
  const sent = await sendSigned(
    signer,
    Operation.createCustomContract({
      address: new Address(signer.address),
      wasmHash: Uint8Array.from(wasmHash.match(/../g)!, (h) => parseInt(h, 16)) as never,
      constructorArgs,
    }),
    true,
  );
  return { hash: sent.hash, id: String(sent.value) };
}

export async function accountExists(address: string) {
  try {
    await server.getAccount(address);
    return true;
  } catch (err) {
    if (/account not found/i.test(String(err))) return false;
    throw new Error('Testnet RPC did not answer. Try again.');
  }
}

export async function friendbot(address: string) {
  if (await accountExists(address)) return;
  const res = await fetch(`${FRIENDBOT}?addr=${address}`, { signal: AbortSignal.timeout(45_000) });
  const body = await res.json().catch(() => null);
  if (res.ok && body?.hash) await awaitLedger(body.hash);
  else if (!(await accountExists(address))) throw new Error('Friendbot (the testnet faucet) refused. Wait a minute and try again.');
}

export const trust = (signer: Signer, asset: Asset) => sendSigned(signer, Operation.changeTrust({ asset }), false);

/** Buys `amount` of the cash asset with XLM on the testnet DEX. */
export async function buyWithXlm(signer: Signer, asset: Asset, amount: string) {
  const q = new URLSearchParams({
    source_assets: 'native',
    destination_asset_type: 'credit_alphanum4',
    destination_asset_code: asset.getCode(),
    destination_asset_issuer: asset.getIssuer()!,
    destination_amount: amount,
  });
  const res = await fetch(`${HORIZON}/paths/strict-receive?${q}`, { signal: AbortSignal.timeout(20_000) });
  const best = (await res.json().catch(() => null))?._embedded?.records?.[0];
  if (!res.ok || !best) throw new Error('The testnet DEX has no offer for that amount of USDC right now.');
  const path = (best.path as { asset_type: string; asset_code: string; asset_issuer: string }[]).map((p) =>
    p.asset_type === 'native' ? Asset.native() : new Asset(p.asset_code, p.asset_issuer),
  );
  return sendSigned(
    signer,
    Operation.pathPaymentStrictReceive({
      sendAsset: Asset.native(),
      sendMax: (Number(best.source_amount) * 1.05).toFixed(7),
      destination: signer.address,
      destAsset: asset,
      destAmount: amount,
      path,
    }),
    false,
  );
}

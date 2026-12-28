/**
 * The whole story on testnet with throwaway accounts and a fresh pair of contracts, deployed
 * from the same wasm as the public ones, so no other visitor can move the tip under it.
 */
import { Keypair, xdr } from '@stellar/stellar-sdk';
import type { Deployment } from '../config.ts';
import { parseHeader } from './btc.ts';
import { buyWithXlm, deploy, friendbot, invoke, keypairSigner, trust, view } from './chain.ts';
import { contractCode, explain } from './errors.ts';
import { floorUsd, nearMarket, usd } from './floor.ts';
import { btcPrice } from './price.ts';
import {
  type Put, STATUS, addr, bytes, cashAsset, exerciseArgs, i128, money, relay, u32, u64, units, writeArgs,
} from './puts.ts';
import { blockHash, evidenceFor, headerBytes, headerRange, tipHeight } from './sources.ts';
import { strangerPayments } from './stranger.ts';

export type Note = { text: string; tx?: string; btc?: string };
export type Report = (step: number, note: Note) => void;

export const STEPS = [
  'Two throwaway testnet accounts, funded',
  'Testnet USDC for both, bought with test XLM',
  "Pick a stranger's real Bitcoin payment",
  'Deploy a fresh header chain and put contract',
  'The writer locks the strike in two puts',
  'The holder pays the premiums',
  'Refuse a forged header, then relay the real ones',
  'Prove the payment and pay the holder',
  'Refuse a replay, a short payment and an early reclaim',
];

const header = async (height: number) => headerBytes(await blockHash(height));

/** A dry run that has to be refused with one exact contract error; anything else fails the demo. */
async function mustRefuse(contract: string, fn: string, args: xdr.ScVal[], code: number, source: string) {
  try {
    await view(contract, fn, args, source);
  } catch (err) {
    if (contractCode(err) === code) return explain(err);
    throw new Error(`Expected contract error ${code} from ${fn}, got: ${explain(err)}`);
  }
  throw new Error(`${fn} was accepted but had to be refused with contract error ${code}.`);
}

/** What the holder sent and got. `worth` is the price of the same coins at the reference price of the run. */
export type Outcome = { sats: bigint; paid: bigint; premium: bigint; worth: number; tx: string };

export async function runDemo(d: Deployment, report: Report): Promise<Outcome> {
  const writer = keypairSigner(Keypair.random().secret());
  const holder = keypairSigner(Keypair.random().secret());

  await Promise.all([friendbot(writer.address), friendbot(holder.address)]);
  report(0, { text: `Writer ${writer.address}. Holder ${holder.address}. Their keys live only in this tab.` });

  // two puts of at most 60,000 sats at today's price, plus room for the price of the testnet USDC
  const quote = await btcPrice();
  const price = quote.usd;
  const cash = cashAsset(d);
  const most = nearMarket(60_000n, price);
  const cost = (v: bigint) => String(Math.ceil(Number(v * 2n) / 1e7) + 1);
  for (const [who, amount] of [[writer, cost(most.strike)], [holder, cost(most.premium)]] as const) {
    await trust(who, cash);
    report(1, { text: `${amount} USDC bought`, tx: (await buyWithXlm(who, cash, amount)).hash });
  }

  // the newest block that already has enough confirmations: the checkpoint sits one below it
  const tip = await tipHeight();
  const payHeight = tip - (d.puts.min_conf - 1);
  const start = payHeight - 1;
  const [pay, other] = await strangerPayments(await blockHash(payHeight), 2);
  const terms = [pay, other].map((p) => nearMarket(p.sats, price));
  const { strike, premium } = terms[0];
  report(2, {
    text: `${pay.sats.toLocaleString('en-US')} sats to ${pay.address} in block ${payHeight}. This is a stranger's payment, not the holder's. It stands in for the holder's own.`,
    btc: pay.txid,
  });

  const epochStart = parseHeader(await header(start - (start % 2016))).time;
  const prevTimes = (await headerRange(start - 10, start - 1)).map((raw) => parseHeader(raw).time);
  const headers = await deploy(writer, d.headers.wasm_hash, [
    bytes(await header(start)),
    u32(start),
    u32(epochStart),
    xdr.ScVal.scvVec(prevTimes.map(u32)),
  ]);
  report(3, { text: `Header chain ${headers.id}, checkpoint block ${start}`, tx: headers.hash });
  const maxAge = Math.max(d.puts.max_tip_age_secs, 6 * 3600);
  const puts = await deploy(writer, d.puts.wasm_hash, [
    addr(d.cash.sac),
    addr(headers.id),
    u32(d.puts.min_conf),
    u64(maxAge),
    u32(d.puts.min_expiry_blocks),
    i128(units('1000')),
    u64(d.puts.challenge_secs),
  ]);
  report(3, { text: `Put contract ${puts.id}`, tx: puts.hash });

  const expiryHeight = start + Math.max(d.puts.min_expiry_blocks, 12);
  const sellBy = Math.floor(Date.now() / 1000) + 3600;
  const ids: bigint[] = [];
  // the second put asks for one sat more than its stranger was paid
  for (const [i, script, sats] of [[0, pay.script, pay.sats], [1, other.script, other.sats + 1n]] as const) {
    const { strike, premium } = terms[i];
    const sent = await invoke(writer, puts.id, 'write', writeArgs({ writer: writer.address, sats, strike, premium, script, sellBy, expiryHeight }));
    ids.push(sent.value as bigint);
    report(4, {
      text: `Put ${sent.value}: ${sats.toLocaleString('en-US')} sats for ${money(strike)}, a floor of ${usd(floorUsd(strike, sats))} per BTC (reference price ${usd(price)}, ${quote.source}). Last block ${expiryHeight}.`,
      tx: sent.hash,
    });
  }
  const [a, b] = ids;
  for (const [i, id] of ids.entries())
    report(5, { text: `Put ${id} bought for ${money(terms[i].premium)}`, tx: (await invoke(holder, puts.id, 'buy', [u64(id), addr(holder.address)])).hash });

  const forged = Uint8Array.from(await header(payHeight));
  forged[76] ^= 1;
  report(6, { text: `Header of block ${payHeight} with one bit of its nonce changed. ${await mustRefuse(headers.id, 'submit', [bytes(forged)], 5, holder.address)}` });
  const relayed = await relay(holder, headers.id, () => {}, tip);
  for (const hash of relayed.hashes) report(6, { text: `Real headers up to block ${relayed.height} accepted`, tx: hash });

  const evidence = await evidenceFor(pay.txid);
  const balance = () => view<bigint>(d.cash.sac, 'balance', [addr(holder.address)]);
  const before = await balance();
  const proof = await invoke(holder, puts.id, 'exercise', exerciseArgs(a, evidence, evidence.height));
  const [after, paid] = await Promise.all([balance(), view<Put>(puts.id, 'put', [u64(a)])]);
  if (after - before !== strike || STATUS[paid.status] !== 'Exercised') throw new Error('The holder was not paid the strike.');
  report(7, { text: `Holder USDC went from ${money(before)} to ${money(after)}. Put ${a} is Exercised.`, tx: proof.hash });

  report(8, { text: `Same proof again. ${await mustRefuse(puts.id, 'exercise', exerciseArgs(a, evidence, evidence.height), 107, holder.address)}` });
  const short = await evidenceFor(other.txid);
  report(8, { text: `Payment one sat short of put ${b}. ${await mustRefuse(puts.id, 'exercise', exerciseArgs(b, short, short.height), 115, holder.address)}` });
  report(8, { text: `Writer reclaims put ${b} early. ${await mustRefuse(puts.id, 'start_reclaim', [u64(b)], 117, writer.address)}` });
  return { sats: pay.sats, paid: strike, premium, worth: (Number(pay.sats) / 1e8) * price, tx: proof.hash };
}

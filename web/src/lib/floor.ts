/** A put's strike and size read as a price per bitcoin. Cash amounts have 7 decimals, 1 BTC is 1e8 sats. */
export const floorUsd = (strike: bigint, sats: bigint) => (Number(strike) / 1e7) / (Number(sats) / 1e8);

export const usd = (v: number) => `${Math.round(v).toLocaleString('en-US')} USD`;

/** Strike in cash units for a floor a little under today's price, and a 2% premium, both to the cent. */
export function nearMarket(sats: bigint, price: number) {
  const strike = BigInt(Math.round((Number(sats) / 1e8) * price * 0.97 * 100)) * 100_000n;
  const premium = BigInt(Math.max(1, Math.round((Number(strike) / 1e7) * 0.02 * 100))) * 100_000n;
  return { strike, premium };
}

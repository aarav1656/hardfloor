/** A put's strike and size read as a price per bitcoin. Cash amounts have 7 decimals, 1 BTC is 1e8 sats. */
export const floorUsd = (strike: bigint, sats: bigint) => (Number(strike) / 1e7) / (Number(sats) / 1e8);

export const usd = (v: number) => `${Math.round(v).toLocaleString('en-US')} USD`;

/** A span in the largest plain unit, to one decimal: "34 minutes", "4 hours", "7 days". */
export function duration(secs: number) {
  const s = Math.max(0, Math.round(secs));
  const n = (v: number, unit: string) => `${v} ${unit}${v === 1 ? '' : 's'}`;
  if (s < 90) return n(s, 'second');
  if (Math.round(s / 60) < 60) return n(Math.round(s / 60), 'minute');
  if (s < 2 * 86400) return n(Math.round(s / 360) / 10, 'hour');
  return n(Math.round(s / 8640) / 10, 'day');
}

/** Strike in cash units for a floor a little under today's price, and a 2% premium, both to the cent. */
export function nearMarket(sats: bigint, price: number) {
  const strike = BigInt(Math.round((Number(sats) / 1e8) * price * 0.97 * 100)) * 100_000n;
  const premium = BigInt(Math.max(1, Math.round((Number(strike) / 1e7) * 0.02 * 100))) * 100_000n;
  return { strike, premium };
}

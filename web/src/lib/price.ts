/** Today's BTC price in USD, for reading a floor. Nothing on chain uses it: no contract call takes a price. */
import { useEffect, useState } from 'react';

const SOURCES = [
  { name: 'Coinbase', url: 'https://api.coinbase.com/v2/prices/BTC-USD/spot', read: (b: any) => Number(b?.data?.amount) },
  { name: 'mempool.space', url: 'https://mempool.space/api/v1/prices', read: (b: any) => Number(b?.USD) },
];

export type Price = { usd: number; source: string };

export async function btcPrice(): Promise<Price> {
  for (const s of SOURCES) {
    try {
      const res = await fetch(s.url, { signal: AbortSignal.timeout(15_000) });
      const usd = s.read(await res.json());
      if (res.ok && usd > 0) return { usd, source: s.name };
    } catch {
      // the next source answers instead
    }
  }
  throw new Error('No BTC price source answered. Try again.');
}

export function useBtcPrice() {
  const [price, setPrice] = useState<Price | null>(null);
  useEffect(() => {
    btcPrice().then(setPrice, () => setPrice(null));
  }, []);
  return price;
}

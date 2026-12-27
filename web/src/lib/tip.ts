import { useEffect, useState } from 'react';
import { type Header, parseHeader } from './btc.ts';
import { blockHash, headerBytes, tipHeight } from './sources.ts';

export type Tip = { height: number; header: Header };

/** The live Bitcoin mainnet tip both sources agree on, refreshed every 30 seconds. */
export function useBitcoinTip() {
  const [tip, setTip] = useState<Tip | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    let timer: number | undefined;
    const load = async () => {
      try {
        const height = await tipHeight();
        const header = parseHeader(await headerBytes(await blockHash(height)));
        if (!live) return;
        setTip({ height, header });
        setError(null);
      } catch (err) {
        if (live) setError(err instanceof Error ? err.message : String(err));
      }
      if (live) timer = window.setTimeout(load, 30_000);
    };
    load();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, []);
  return { tip, error };
}

export const minutesAgo = (time: number) => Math.max(0, Math.round((Date.now() / 1000 - time) / 60));

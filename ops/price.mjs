// The BTC price the demo puts are priced against, and the terms that follow.
// The contract reads no price: this only picks the numbers the writer asks.
const FLOOR_OF_SPOT = 0.92;
const MARGIN = 2;
const LISTED_MARGIN_PCT = 10;
export const PREMIUM_RULE =
  `floor = ${FLOOR_OF_SPOT * 100}% of spot rounded down to 500 USD; premium = ${MARGIN} x the Black-Scholes put value ` +
  "at 30 day realized volatility and zero rate for the term to expiry, rounded up to 0.01 USDC";

async function json(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${res.status} from ${url}`);
  return res.json();
}

/** Annualized volatility of the last 30 daily log returns, closes oldest first. */
function volatility(closes) {
  const last = closes.slice(-31);
  const r = last.slice(1).map((c, i) => Math.log(c / last[i]));
  const mean = r.reduce((a, b) => a + b, 0) / r.length;
  return Math.sqrt((r.reduce((a, b) => a + (b - mean) ** 2, 0) / (r.length - 1)) * 365);
}

export async function market() {
  const spot = [
    ["https://api.coinbase.com/v2/prices/BTC-USD/spot", (j) => Number(j.data.amount)],
    ["https://api.kraken.com/0/public/Ticker?pair=XBTUSD", (j) => Number(j.result.XXBTZUSD.c[0])],
  ];
  const sources = await Promise.all(spot.map(async ([url, pick]) => ({ url, usd: pick(await json(url)) })));
  const [a, b] = sources.map((s) => s.usd);
  if (!(a > 0 && b > 0 && Math.abs(a - b) / a < 0.01)) throw new Error(`price sources disagree: ${a} and ${b}`);

  // both lists drop the running day; Coinbase is newest first
  const coinbase = await json("https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=86400");
  const kraken = await json("https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=1440");
  const vol = Math.max(
    volatility(coinbase.map((c) => c[4]).reverse().slice(0, -1)),
    volatility(kraken.result.XXBTZUSD.map((c) => Number(c[4])).slice(0, -1)),
  );
  const btc_usd = Math.round((a + b) / 2);
  return {
    at: new Date().toISOString(),
    sources,
    btc_usd,
    volatility_30d: Number(vol.toFixed(4)),
    floor_usd: Math.floor((btc_usd * FLOOR_OF_SPOT) / 500) * 500,
    premium_rule: PREMIUM_RULE,
  };
}

/** A put near `days` days out as the largest options venue asks for it: floor at most 92% of spot. */
export async function listed(btc_usd, days) {
  const url = "https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=option";
  const floor_usd = Math.floor((btc_usd * FLOOR_OF_SPOT) / 1000) * 1000;
  const until = Date.now() + days * 86_400_000;
  const puts = (await json(url)).result
    .map((r) => ({ ...r, parts: r.instrument_name.split("-") }))
    .filter((r) => r.parts[3] === "P" && Number(r.parts[2]) === floor_usd && r.ask_price > 0)
    .map((r) => ({ ...r, off: Math.abs(Date.parse(r.parts[1].replace(/^(\d+)([A-Z]+)(\d+)$/, "$1 $2 20$3 08:00 UTC")) - until) }))
    .sort((a, b) => a.off - b.off);
  if (!puts.length || puts[0].off > 4 * 86_400_000) throw new Error(`no listed put at ${floor_usd} USD about ${days} days out`);
  const [r] = puts;
  return {
    floor_usd,
    listed: { url, instrument: r.instrument_name, ask_btc: r.ask_price, underlying_usd: r.underlying_price },
    ask_usd_per_btc: r.ask_price * r.underlying_price,
    premium_rule: `floor = ${FLOOR_OF_SPOT * 100}% of spot rounded down to 1000 USD; premium = the listed ask plus ${LISTED_MARGIN_PCT}%, rounded up to 0.01 USDC`,
  };
}

/** Strike and premium in 7 decimal USDC units for `sats` at the listed ask plus the writer's margin. */
export function listedTerms({ floor_usd: k, ask_usd_per_btc: ask }, sats) {
  const cents = Math.max(1, Math.ceil((ask * (100 + LISTED_MARGIN_PCT) * sats) / 1e8));
  return { sats, strike: String((sats * k) / 10), premium: String(cents * 100_000) };
}

/** Standard normal distribution, Abramowitz and Stegun 26.2.17. */
function cdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const poly = t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const tail = (Math.exp((-x * x) / 2) / Math.sqrt(2 * Math.PI)) * poly;
  return x >= 0 ? 1 - tail : tail;
}

/** Strike and premium in 7 decimal USDC units for `sats` over `blocks` blocks. */
export function terms({ btc_usd: s, floor_usd: k, volatility_30d: v }, sats, blocks) {
  const sd = v * Math.sqrt((blocks * 600) / (365 * 86400));
  const d1 = (Math.log(s / k) + (sd * sd) / 2) / sd;
  const perBtc = k * cdf(sd - d1) - s * cdf(-d1);
  const cents = Math.max(1, Math.ceil(((MARGIN * perBtc * sats) / 1e8) * 100));
  return { sats, strike: String((sats * k) / 10), premium: String(cents * 100_000) };
}

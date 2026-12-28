import { Link } from '../router.tsx';

// Each quote was read on its own page, each minimum from the venue's API, on 2026-12-28.
const SAID = [
  {
    quote:
      'We have expenses denominated primarily in United States dollars. As such, we are likely to need to sell a portion of the bitcoin we mine to generate dollars to meet expenses.',
    who: 'Cipher Mining, a listed miner, in its annual report for 2023',
    url: 'https://www.sec.gov/Archives/edgar/data/1819989/000095017024025442/cifr-20231231.htm',
  },
  {
    quote:
      'Electricity for the miners was paid each month with the bitcoin mined. Of the .9 BTC mined between 2021 and today, .7 BTC went to electricity costs.',
    who: 'A home miner with six machines, r/Bitcoin, 2024',
    url: 'https://www.reddit.com/r/Bitcoin/comments/1cr3m1b/psa_i_lost_nearly_all_my_bitcoin_by_mining_bitcoin/',
  },
  {
    quote: "Can't immediately pay my bills with it. Is influenced by the market trends, so if there's a crash like with Bitcoin, I lose money.",
    who: 'A freelancer on why they do not take crypto, r/freelance, 2018',
    url: 'https://www.reddit.com/r/freelance/comments/83xx0f/comment/dvlreeg/',
  },
  {
    quote: 'which crypto exchange allows for crypto options trading with expiration (call or put) without KYC?',
    who: 'A trader asking on r/CryptoFutures, 2024',
    url: 'https://www.reddit.com/r/CryptoFutures/comments/1g6c3cr/crypto_exchange_with_call_or_put_options_without/',
  },
];
const DERIBIT = 'https://support.deribit.com/hc/en-us/articles/';


export function Why() {
  return (
    <>
      <div className="lead">
        <h1>Dollar bills, bitcoin income</h1>
        <p>Rent, power and wages are due in dollars. A floor fixes what your coins are worth on the day.</p>
      </div>
      <ul className="said">
        {SAID.map((s) => (
          <li key={s.url}>
            <blockquote>{s.quote}</blockquote>
            <a href={s.url} target="_blank" rel="noreferrer">
              {s.who}
            </a>
          </li>
        ))}
      </ul>
      <section className="plate" aria-labelledby="small-h">
        <h2 id="small-h">A put for 22,107 sats, with no exchange account</h2>
      <p>
        Deribit, a large bitcoin options venue, asks every client to{' '}
        <a href={`${DERIBIT}25944516151965-Verify-as-Individual`} target="_blank" rel="noreferrer">
          verify their identity before any deposit
        </a>
        ,{' '}
        <a href={`${DERIBIT}25944547383453-Custody-Policy`} target="_blank" rel="noreferrer">
          takes custody of margin
        </a>{' '}
        and{' '}
        <a href={`${DERIBIT}25944487427741-Restricted-Jurisdictions`} target="_blank" rel="noreferrer">
          is closed to residents of the United States, Canada and Japan
        </a>
        , among others. The smallest bitcoin option on Deribit, Binance, Bybit or OKX covers 0.01 BTC, about 483 USD of coins on
        2026-12-28. A put settled here covered 22,107 sats, 45 times less, with no exchange account.
      </p>
        <p>
          <Link className="btn" to="/puts">
            See floors on sale
          </Link>
        </p>
      </section>
    </>
  );
}

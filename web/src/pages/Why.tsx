import { Button } from '@/components/ui/button';
import { Out, PageHead, Row, Ticket } from '../components/site.tsx';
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
      <PageHead title="Dollar bills, bitcoin income">Rent, power and wages are due in dollars. A floor fixes what your coins are worth on the day.</PageHead>
      <ul className="mt-12">
        {SAID.map((s) => (
          <li key={s.url} className="grid gap-x-12 gap-y-3 border-b py-8 first:border-t md:grid-cols-[1fr_280px]">
            <blockquote className="text-[19px] leading-8">“{s.quote}”</blockquote>
            <Out href={s.url} className="self-start text-[15px] leading-6 text-muted-foreground">
              {s.who}
            </Out>
          </li>
        ))}
      </ul>
      <section className="mt-20 grid items-start gap-x-16 gap-y-10 lg:grid-cols-[1fr_400px]" aria-labelledby="small-h">
        <div>
          <h2 id="small-h" className="text-[28px] leading-[1.15] font-medium tracking-[-0.02em] sm:text-[34px]">
            A put for 22,107 sats, with no exchange account
          </h2>
          <p className="mt-5 text-[17px] leading-7 text-muted-foreground">
            Deribit, a large bitcoin options venue, asks every client to{' '}
            <Out href={`${DERIBIT}25944516151965-Verify-as-Individual`}>verify their identity before any deposit</Out>,{' '}
            <Out href={`${DERIBIT}25944547383453-Custody-Policy`}>takes custody of margin</Out> and{' '}
            <Out href={`${DERIBIT}25944487427741-Restricted-Jurisdictions`}>is closed to residents of the United States, Canada and Japan</Out>, among
            others. The smallest bitcoin option on Deribit, Binance, Bybit or OKX covers 0.01 BTC, about 483 USD of coins on 2026-12-28. A put settled
            here covered 22,107 sats, 45 times less, with no exchange account.
          </p>
        </div>
        <Ticket title="The smallest put, side by side">
          <dl className="grid gap-2.5">
            <Row label="Smallest option elsewhere">0.01 BTC, about 483 USD</Row>
            <Row label="A put settled here">22,107 sats</Row>
            <Row label="Smaller by" strong>
              45 times
            </Row>
          </dl>
          <Button asChild size="lg" variant="brand" className="mt-6 w-full">
            <Link to="/puts">See floors on sale</Link>
          </Button>
        </Ticket>
      </section>
    </>
  );
}

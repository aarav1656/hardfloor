import { DEPLOYMENT, RECORDED } from '../deployment.ts';
import { Fall } from '../components/Fall.tsx';
import { floorUsd, usd } from '../lib/floor.ts';
import { money } from '../lib/puts.ts';
import { Link } from '../router.tsx';
import { TxLink } from '../ui.tsx';

export function Home() {
  const demo = DEPLOYMENT?.demo;
  const put = RECORDED?.puts.find((p) => p.id === BigInt(demo?.put_exercised ?? -1));
  const sale = RECORDED?.puts.find((p) => p.id === BigInt(demo?.put_on_sale?.id ?? -1));
  if (!put || !demo?.payout_tx || !demo.price) return <p className="wrap failure">This build has no record of a finished put.</p>;
  const payment = demo.payments[0];
  return (
    <>
      <Fall floor={floorUsd(put.strike, put.sats)} sats={Number(put.sats)} pays={Number(put.strike) / 1e7} premium={Number(put.premium) / 1e7}>
        <h1>
          A dollar floor <br />
          for your bitcoin.
        </h1>
        <p>Pay a small fee and pick a price. If bitcoin falls below it, send your coins and a Stellar contract pays you that price in digital dollars (USDC).</p>
        <p className="actions">
          <Link className="btn" to="/try">
            Run a whole put
          </Link>
          <Link className="btn quiet" to="/puts">
            See floors on sale
          </Link>
        </p>
      </Fall>

      <section className="wrap settled" aria-labelledby="settled-h">
        <h2 id="settled-h">Settled by a real Bitcoin payment</h2>
        <ol className="beats">
          <li className="beat-btc">
            <h3>Bitcoin is paid</h3>
            <p className="sum">{payment.value.toLocaleString('en-US')} sats</p>
            <p>
              In mainnet block {payment.height.toLocaleString('en-US')}. A stranger’s payment, standing in for the holder’s.{' '}
              <a href={`https://mempool.space/tx/${payment.txid}`} target="_blank" rel="noreferrer">
                Open the payment
              </a>
            </p>
          </li>
          <li className="beat-no">
            <h3>A forged block is refused</h3>
            <p className="sum">1 bit changed</p>
            <p>
              The contract redoes Bitcoin’s proof of work and turns the header away. <Link to="/proof">Every refused call</Link>
            </p>
          </li>
          <li className="beat-usdc">
            <h3>Dollars are paid</h3>
            <p className="sum">{money(put.strike)}</p>
            <p>
              Put {String(put.id)} on Stellar testnet. Bitcoin was at {usd(Number(demo.price.btc_usd))}, above the floor, so this run only shows that the
              contract pays.{' '}
              <TxLink hash={demo.payout_tx}>Open the payout</TxLink>
            </p>
          </li>
        </ol>
      </section>

      <section className="field" aria-labelledby="oracle-h">
        <div className="wrap ask">
          <h2 id="oracle-h">Nobody tells the contract the price</h2>
          <div>
            <p>
              You decide when to use your floor. The contract only asks one question: was the bitcoin paid, in a block that
              carries real proof of work?
            </p>
            <p>Nobody can fake a price, because the contract reads none. No bridge. Nobody holds your coins.</p>
            <p>
              <Link to="/no-oracle">How it reads Bitcoin</Link>
            </p>
          </div>
        </div>
      </section>

      <section className="wrap voice" aria-labelledby="voice-h">
        <h2 id="voice-h">Miners already sell bitcoin for dollars</h2>
        <blockquote>“As such, we are likely to need to sell a portion of the bitcoin we mine to generate dollars to meet expenses.”</blockquote>
        <p>
          <a href="https://www.sec.gov/Archives/edgar/data/1819989/000095017024025442/cifr-20231231.htm" target="_blank" rel="noreferrer">
            Cipher Mining, annual report for 2023
          </a>
          <Link className="btn quiet" to="/why">
            Who else needs dollars
          </Link>
        </p>
      </section>

      <section className="wrap pair" aria-label="Before you use a put">
        <div className="late">
          <h2>Late is lost</h2>
          <p>A Bitcoin payment cannot be undone. Mined after the put’s last block, it goes to the writer and pays you nothing.</p>
          <p>
            <Link to="/before-you-send">Read this before you send coins</Link>
          </p>
        </div>
        {sale && (
          <div className="sale">
            <h2>{usd(floorUsd(sale.strike, sale.sats))}, on testnet</h2>
            <p>
              Put {String(sale.id)} covers {sale.sats.toLocaleString('en-US')} sats until block {sale.expiry_height.toLocaleString('en-US')} for a
              premium of {money(sale.premium)}.
            </p>
            <p>
              <Link to="/puts">See all puts</Link>
            </p>
          </div>
        )}
      </section>
    </>
  );
}

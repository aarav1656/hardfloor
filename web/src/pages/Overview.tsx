import { TestOnly } from '../ui.tsx';
import { Showcase } from './Showcase.tsx';

export function Overview() {
  return (
    <>
      <h1>A dollar floor for your bitcoin.</h1>
      <Showcase />
      <p className="lede">
        Lock in a price now. If bitcoin falls below it, send your coins to the writer's own Bitcoin address and a Stellar
        contract pays you that price in USDC. If it does not fall, keep your coins.
      </p>
      <p className="row">
        <a className="cta" href="#/try">
          Run a whole put on testnet
        </a>
      </p>

      <ol className="steps">
        <li>
          <h2>A writer locks the money</h2>
          <p>They deposit the whole strike in USDC and name a Bitcoin address of their own.</p>
        </li>
        <li>
          <h2>You buy the floor</h2>
          <p>You pay a premium in USDC. The strike stays locked for you until a stated Bitcoin block.</p>
        </li>
        <li>
          <h2>You use it, or not</h2>
          <p>
            Below the strike, pay the bitcoin to the writer's address and hand the contract the proof. It checks the proof
            of work itself. No price feed, no bridge, nobody holds your coins.
          </p>
          <TestOnly />
        </li>
      </ol>

      <aside className="warning">
        <strong>Before you ever send coins:</strong> a Bitcoin payment cannot be undone, and the USDC arrives only after the
        payment is in a block and proven. A payment mined after the put's last block is yours to lose: the writer gets the
        coins and you get nothing. Pay from your own wallet, not from a large exchange batch, which cannot be proven.
      </aside>
    </>
  );
}

import { minutesAgo, useBitcoinTip } from '../lib/tip.ts';

export function Overview() {
  const { tip, error } = useBitcoinTip();
  return (
    <>
      <h1>A dollar floor for your bitcoin.</h1>
      <p className="lede">
        Lock in a price now. If bitcoin falls below it, send your coins to the writer's own Bitcoin address and a Stellar
        contract pays you that price in USDC. If it does not fall, keep your coins.
      </p>

      <p className="row">
        <a className="cta" href="#/try">
          Run a whole put on testnet
        </a>
      </p>

      <figure className="scene" aria-label="How a put is used">
        <div className="sky">
          <p className="height-label">Bitcoin mainnet, block</p>
          <p className="height" aria-live="polite">
            {tip ? tip.height.toLocaleString('en-US') : '······'}
          </p>
          <p className="stamp">
            {tip ? (
              <>
                <span className="hash">{tip.header.hash}</span>
                <span>found {minutesAgo(tip.header.time)} min ago</span>
              </>
            ) : (
              <span>{error ?? 'Reading the tip from two public sources'}</span>
            )}
          </p>
          <div className="lane">
            <span className="end">Your bitcoin</span>
            <span className="track">
              <span className="token btc" aria-hidden="true">₿</span>
            </span>
            <span className="end">Writer's own Bitcoin address</span>
          </div>
        </div>
        <div className="floor" aria-hidden="true" />
        <div className="ground">
          <div className="lane back">
            <span className="end">You</span>
            <span className="track">
              <span className="token usdc" aria-hidden="true">$</span>
            </span>
            <span className="end">USDC locked in a Stellar contract</span>
          </div>
          <p className="under">The floor: the writer locks the full strike before you pay the premium.</p>
        </div>
      </figure>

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

import { Link } from '../router.tsx';

const STEPS = [
  {
    name: 'A writer locks the money',
    says: 'They deposit the whole strike in USDC and name a Bitcoin address of their own.',
    you: 'Your bitcoin',
    contract: 'The whole strike',
    writer: 'Waits for a premium',
  },
  {
    name: 'You buy the floor',
    says: 'You pay a premium in USDC. The strike stays locked for you until a stated Bitcoin block.',
    you: 'Your bitcoin, and a floor',
    contract: 'The whole strike',
    writer: 'Your premium',
  },
  {
    name: 'Below the floor, you use it',
    says: 'Pay the bitcoin to the writer’s address, wait for 6 confirmations and hand the contract the proof.',
    you: 'The strike, in USDC',
    contract: 'Nothing of this put',
    writer: 'Your bitcoin, and the premium',
  },
];

export function HowItWorks() {
  return (
    <>
      <div className="lead">
        <h1>The right to sell at a price you chose</h1>
        <p>That right is called a put. Above the floor you ignore it. Below the floor it pays.</p>
      </div>
      <ol className="stations">
        {STEPS.map((s) => (
          <li key={s.name}>
            <div>
              <h2>{s.name}</h2>
              <p>{s.says}</p>
            </div>
            <dl>
              <div className={s.you.includes('strike') ? 'usdc' : 'btc'}>
                <dt>You</dt>
                <dd>{s.you}</dd>
              </div>
              <div className={s.contract.includes('strike') ? 'usdc' : undefined}>
                <dt>Contract</dt>
                <dd>{s.contract}</dd>
              </div>
              <div className={s.writer.includes('bitcoin') ? 'btc' : undefined}>
                <dt>Writer</dt>
                <dd>{s.writer}</dd>
              </div>
            </dl>
          </li>
        ))}
      </ol>
      <section className="extra" aria-label="More about puts">
        <div>
          <h2>If it never falls</h2>
          <p>Keep your coins. After the last block the writer takes the strike back and keeps the premium.</p>
        </div>
        <div>
          <h2>If you do fall</h2>
          <p>Everything depends on the payment being mined in time.</p>
          <p>
            <Link to="/before-you-send">Before you send</Link>
          </p>
        </div>
        <div>
          <h2>If you write</h2>
          <p>You buy bitcoin at a price you like, or keep a premium for offering to.</p>
          <p>
            <Link to="/puts/write">Write a put</Link>
          </p>
        </div>
      </section>
    </>
  );
}

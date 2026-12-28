import { OneAddress, ProofWindow, TestOnly } from '../ui.tsx';

export function BeforeYouSend() {
  return (
    <>
      <div className="lead">
        <h1>A late payment is lost</h1>
        <p>A Bitcoin payment cannot be undone. Read these rules before any coins leave your wallet.</p>
      </div>
      <TestOnly />
      <dl className="rules">
        <div className="hard">
          <dt>Be mined by the last block</dt>
          <dd>A payment mined after the put’s last block is yours to lose: the writer gets the coins and you get nothing. Set a high fee and leave time.</dd>
        </div>
        <div>
          <dt>Pay from your own wallet</dt>
          <dd>A large batch, such as an exchange withdrawal over 120 KB, can never be proven.</dd>
        </div>
        <div>
          <dt>Pay the whole size in one output</dt>
          <dd>One sat short is refused. The dollars arrive only after the payment is in a block and proven.</dd>
        </div>
        <div>
          <dt>Prove it soon</dt>
          <dd>
            <ProofWindow />
          </dd>
        </div>
        <div>
          <dt>One address for every put</dt>
          <dd>
            <OneAddress />
          </dd>
        </div>
      </dl>
    </>
  );
}

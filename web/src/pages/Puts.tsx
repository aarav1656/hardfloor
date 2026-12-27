import { type FormEvent, useState } from 'react';
import { scriptToAddress, toHex } from '../lib/btc.ts';
import { SOURCES, evidenceFor } from '../lib/sources.ts';

type Result = Awaited<ReturnType<typeof evidenceFor>>;

export function Puts() {
  const [txid, setTxid] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function check(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult(await evidenceFor(txid));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  }

  return (
    <>
      <h1>Puts</h1>
      <section className="card">
        <h2>Prove a Bitcoin payment</h2>
        <p>
          Paste a mainnet txid. Your browser fetches the block from {SOURCES.map((s) => s.name).join(' and ')}, builds the
          Merkle branch and checks it against the block header.
        </p>
        <form onSubmit={check}>
          <label htmlFor="txid">Bitcoin txid</label>
          <div className="row">
            <input id="txid" value={txid} onChange={(e) => setTxid(e.target.value)} spellCheck={false} autoComplete="off" required />
            <button disabled={busy}>{busy ? 'Checking' : 'Build proof'}</button>
          </div>
        </form>
        {error && (
          <p className="failure" role="alert">
            {error}
          </p>
        )}
        {result && (
          <div role="status">
            <p className="success">The payment is in block {result.height.toLocaleString('en-US')}. The proof checks out here.</p>
            <dl className="facts">
              <dt>Block hash</dt>
              <dd>{result.header.hash}</dd>
              <dt>Position in block</dt>
              <dd>{result.pos}</dd>
              <dt>Branch length</dt>
              <dd>{result.branch.length} hashes</dd>
              <dt>Bytes sent to the contract</dt>
              <dd>{result.tx.stripped.length} (transaction without witness data)</dd>
              <dt>Pays</dt>
              <dd>
                <ul>
                  {result.tx.outputs.slice(0, 8).map((o, i) => (
                    <li key={i}>
                      {o.sats.toLocaleString('en-US')} sats to {scriptToAddress(o.script) ?? `script ${toHex(o.script)}`}
                    </li>
                  ))}
                  {result.tx.outputs.length > 8 && <li>and more outputs</li>}
                </ul>
              </dd>
            </dl>
          </div>
        )}
      </section>
    </>
  );
}

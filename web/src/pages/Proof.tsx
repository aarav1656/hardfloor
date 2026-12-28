import { Cell, DataRow, DataTable, Head, PageHead, SectionHead, Status } from '../components/site.tsx';
import { DEPLOYMENT } from '../deployment.ts';
import { contractCode, reason } from '../lib/errors.ts';
import { TxLink } from '../ui.tsx';
import { Showcase } from './Showcase.tsx';

const name = (s: string) => s[0].toUpperCase() + s.slice(1);

export function Proof() {
  const steps = DEPLOYMENT?.steps ?? [];
  return (
    <>
      <PageHead title="What it paid, and what it refused">One recorded run on Stellar testnet against real Bitcoin mainnet blocks.</PageHead>
      <div className="mt-12">
        <Showcase />
      </div>
      <section className="mt-20" aria-labelledby="refused-h">
        <SectionHead id="refused-h" title="Refused by the contract">
          Each bad call below was sent to the contract and turned away.
        </SectionHead>
        <DataTable
          head={
            <>
              <Head>Call</Head>
              <Head>Result</Head>
              <Head>Why</Head>
            </>
          }
        >
          {steps
            .filter((s) => s.refused)
            .map((s) => (
              <DataRow key={s.step} className="md:h-auto">
                <Cell wide className="font-medium whitespace-normal md:w-[28%] md:align-top md:py-5">
                  {name(s.step)}
                </Cell>
                <Cell label="Result" className="md:align-top md:py-5">
                  <Status tone="good">Refused</Status>
                </Cell>
                <Cell wide className="text-muted-foreground whitespace-normal md:align-top md:py-5">
                  {contractCode(s.refused) !== null ? reason(s.refused) : s.refused}
                  {contractCode(s.refused) !== null && <span className="ml-2 font-mono text-[13px]">error {contractCode(s.refused)}</span>}
                </Cell>
              </DataRow>
            ))}
        </DataTable>
      </section>
      <section className="mt-20" aria-labelledby="ledger-h">
        <SectionHead id="ledger-h" title="Every transaction of the run" />
        <DataTable
          head={
            <>
              <Head>Step</Head>
              <Head num>Transaction</Head>
            </>
          }
        >
          {steps
            .filter((s) => s.hash)
            .map((s) => (
              <DataRow key={s.hash} className="md:h-14">
                <Cell>{name(s.step)}</Cell>
                <Cell num>
                  <TxLink hash={s.hash!} />
                </Cell>
              </DataRow>
            ))}
        </DataTable>
      </section>
    </>
  );
}

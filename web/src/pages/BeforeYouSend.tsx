import { Notice, PageHead } from '../components/site.tsx';
import { OneAddress, ProofWindow, TestOnly } from '../ui.tsx';

export function BeforeYouSend() {
  return (
    <>
      <PageHead title="A late payment is lost">A Bitcoin payment cannot be undone. Read these rules before any coins leave your wallet.</PageHead>
      <div className="mt-8 grid gap-6">
        <TestOnly />
        <Notice tone="warn">
          <p className="text-lg font-medium">Be mined by the last block</p>
          <p className="text-muted-foreground">A payment mined after the put’s last block is yours to lose: the writer gets the coins and you get nothing. Set a high fee and leave time.</p>
        </Notice>
      </div>
      <dl className="mt-10 border-t">
        {[
          ['Pay from your own wallet', <p key="a">A large batch, such as an exchange withdrawal over 120 KB, can never be proven.</p>],
          ['Pay the whole size in one output', <p key="b">One sat short is refused. The dollars arrive only after the payment is in a block and proven.</p>],
          ['Prove it soon', <ProofWindow key="c" />],
          ['One address for every put', <OneAddress key="d" />],
        ].map(([title, body]) => (
          <div key={String(title)} className="grid gap-x-12 gap-y-2 border-b py-7 md:grid-cols-[340px_1fr]">
            <dt className="text-[19px] leading-7 font-medium">{title}</dt>
            <dd className="max-w-[62ch] text-[17px] leading-7 text-muted-foreground">{body}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

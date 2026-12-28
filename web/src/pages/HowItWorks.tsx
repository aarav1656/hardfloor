import { Button } from '@/components/ui/button';
import { PageHead, Row } from '../components/site.tsx';
import { TokenMark } from '../components/Token.tsx';
import { Link } from '../router.tsx';

const STEPS = [
  {
    name: 'A writer locks the money',
    says: 'They deposit the full payout in USDC and name a Bitcoin address of their own.',
    you: 'Your bitcoin',
    contract: 'The full payout',
    writer: 'Waits for a fee',
  },
  {
    name: 'You buy the floor',
    says: 'You pay a fee in USDC. The payout stays locked for you until a stated Bitcoin block.',
    you: 'Your bitcoin, and a floor',
    contract: 'The full payout',
    writer: 'Your fee',
  },
  {
    name: 'Below the floor, you use it',
    says: 'Pay the bitcoin to the writer’s address, wait for 6 confirmations and hand the contract the proof.',
    you: 'The payout, in USDC',
    contract: 'Nothing of this put',
    writer: 'Your bitcoin, and the fee',
  },
];

const mark = (v: string, btc = false) => (v.includes('payout') ? <TokenMark code="USDC" className="size-5 self-center" /> : btc && v.includes('bitcoin') ? <TokenMark code="BTC" className="size-5 self-center" /> : null);
const Holds = ({ who, v, btc }: { who: string; v: string; btc?: boolean }) => (
  <Row label={who}>
    <span className="inline-flex items-baseline gap-2">
      {mark(v, btc)}
      {v}
    </span>
  </Row>
);

const MORE = [
  ['If it never falls', <p key="a">Keep your coins. After the last block the writer takes the payout back and keeps the fee.</p>],
  [
    'If bitcoin does fall',
    <>
      <p>Everything depends on the payment being mined in time.</p>
      <Button asChild variant="link" className="mt-1 h-auto px-0">
        <Link to="/before-you-send">Before you send</Link>
      </Button>
    </>,
  ],
  [
    'If you write',
    <>
      <p>You buy bitcoin at a price you like, or keep a fee for offering to.</p>
      <Button asChild variant="link" className="mt-1 h-auto px-0">
        <Link to="/puts/write">Write a put</Link>
      </Button>
    </>,
  ],
] as const;

export function HowItWorks() {
  return (
    <>
      <PageHead title="The right to sell at a price you chose">That right is called a put. Above the floor you ignore it. Below the floor it pays.</PageHead>
      <ol className="mt-12 divide-y rounded-2xl border bg-card">
        {STEPS.map((s, i) => (
          <li key={s.name} className="grid gap-x-12 gap-y-6 p-6 sm:p-8 md:grid-cols-[1.1fr_1fr]">
            <div className="flex gap-4">
              <span className="grid size-8 shrink-0 place-items-center rounded-full border text-sm font-medium tabular-nums">{i + 1}</span>
              <div>
                <h2 className="text-xl leading-8 font-medium tracking-[-0.01em]">{s.name}</h2>
                <p className="mt-1.5 text-[15px] leading-6 text-muted-foreground">{s.says}</p>
              </div>
            </div>
            <dl className="grid content-center gap-3">
              <Holds who="You" v={s.you} btc />
              <Holds who="Contract" v={s.contract} />
              <Holds who="Writer" v={s.writer} btc />
            </dl>
          </li>
        ))}
      </ol>
      <section aria-label="More about puts" className="mt-16 border-t">
        {MORE.map(([title, body]) => (
          <div key={title} className="grid gap-x-12 gap-y-2 border-b py-8 text-[17px] leading-7 md:grid-cols-2">
            <h2 className="text-[22px] leading-8 font-medium tracking-[-0.015em]">{title}</h2>
            <div className="text-muted-foreground">{body}</div>
          </div>
        ))}
      </section>
    </>
  );
}

import type { ComponentProps, ReactNode } from 'react';
import { ArrowUpRight, CircleAlert, CircleCheck, Info, LoaderCircle, TriangleAlert } from 'lucide-react';
import { Table, TableCell, TableHead, TableHeader, TableRow, TableBody } from '@/components/ui/table';
import { cn } from '@/lib/utils';

export const Wrap = ({ className, ...p }: ComponentProps<'div'>) => <div className={cn('mx-auto w-full max-w-[1200px] px-5 sm:px-8', className)} {...p} />;

/** The top of an inner page: what it is, one sentence, and the figures that matter on the right. */
export function PageHead({ title, children, figures }: { title: ReactNode; children?: ReactNode; figures?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-12 gap-y-8 border-b pt-12 pb-9 sm:pt-16">
      <div className="max-w-[640px]">
        <h1 className="text-[34px] leading-[1.12] font-medium tracking-[-0.025em] sm:text-[44px]">{title}</h1>
        {children && <div className="mt-4 text-[17px] leading-7 text-muted-foreground">{children}</div>}
      </div>
      {figures && <dl className="flex flex-wrap gap-x-12 gap-y-5">{figures}</dl>}
    </div>
  );
}

export const Figure = ({ label, children, note }: { label: string; children: ReactNode; note?: ReactNode }) => (
  <div>
    <dt className="text-sm text-muted-foreground">{label}</dt>
    <dd className="mt-1 text-[26px] leading-8 font-medium tracking-[-0.02em] tabular-nums">{children}</dd>
    {note && <dd className="mt-0.5 text-[13px] text-muted-foreground">{note}</dd>}
  </div>
);

/** A section head in two columns: the title left, the sentence that explains it right. */
export const SectionHead = ({ title, id, children }: { title: ReactNode; id?: string; children?: ReactNode }) => (
  <div className="mb-9 grid items-end gap-x-12 gap-y-3 md:grid-cols-2">
    <h2 id={id} className="text-[28px] leading-[1.15] font-medium tracking-[-0.02em] sm:text-[34px]">
      {title}
    </h2>
    {children && <p className="max-w-[52ch] text-[17px] leading-7 text-muted-foreground">{children}</p>}
  </div>
);

/** A label and its value on one line. */
export const Row = ({ label, children, strong }: { label: ReactNode; children: ReactNode; strong?: boolean }) => (
  <div className={cn('flex items-baseline justify-between gap-6 text-[15px]', strong && 'font-medium')}>
    <dt className={strong ? undefined : 'text-muted-foreground'}>{label}</dt>
    <dd className="text-right tabular-nums">{children}</dd>
  </div>
);

const TONES = { good: 'bg-good', warn: 'bg-warn', bad: 'bg-bad', idle: 'bg-muted-foreground/50' };
export const Status = ({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) => (
  <span className="inline-flex items-center gap-2 text-sm whitespace-nowrap text-muted-foreground">
    <span aria-hidden="true" className={cn('size-2 rounded-full', TONES[tone])} />
    {children}
  </span>
);

export const Out = ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => (
  <a href={href} target="_blank" rel="noreferrer" className={cn('underline decoration-border underline-offset-4 hover:decoration-current', className)}>
    {children}
    <ArrowUpRight aria-hidden="true" className="ml-1 inline size-3.5 shrink-0 align-[-0.15em]" />
  </a>
);

const NOTICES = {
  idle: ['bg-card', Info, 'text-muted-foreground'],
  warn: ['border-warn/30 bg-warn-soft', TriangleAlert, 'text-warn'],
  bad: ['border-bad/30 bg-bad-soft', CircleAlert, 'text-bad'],
  good: ['border-good/30 bg-good-soft', CircleCheck, 'text-good'],
  busy: ['bg-card', LoaderCircle, 'animate-spin text-muted-foreground motion-reduce:animate-none'],
} as const;

/** A message that must be seen: a warning, a failure, a result, or a step that is running. */
export function Notice({ tone = 'idle', className, children, ...p }: { tone?: keyof typeof NOTICES } & ComponentProps<'div'>) {
  const [box, Icon, icon] = NOTICES[tone];
  return (
    <div data-tone={tone} className={cn('flex gap-3 rounded-xl border p-4 text-[15px] leading-6', box, className)} {...p}>
      <Icon aria-hidden="true" className={cn('mt-0.5 size-[18px] shrink-0', icon)} />
      <div className="min-w-0 flex-1 space-y-2 [&_a]:underline [&_a]:underline-offset-4">{children}</div>
    </div>
  );
}

/** One surface with a ticket inside: a title line, a body, and the action at the bottom. */
export const Ticket = ({ title, aside, children, className, ...p }: { title: ReactNode; aside?: ReactNode } & Omit<ComponentProps<'section'>, 'title'>) => (
  <section className={cn('rounded-2xl border bg-card', className)} {...p}>
    <div className="flex items-center justify-between gap-4 border-b px-5 py-4 sm:px-6">
      <h2 className="text-[17px] font-medium tracking-[-0.01em]">{title}</h2>
      {aside}
    </div>
    <div className="p-5 sm:p-6">{children}</div>
  </section>
);

/** A table that stacks each row into a card under 768px. Cells carry the label they show there. */
export const DataTable = ({ head, children, className }: { head: ReactNode; children: ReactNode; className?: string }) => (
  <div className={cn('overflow-hidden rounded-2xl border bg-card', className)}>
    <Table className="text-[15px] max-md:block max-md:[&_tbody]:block max-md:[&_thead]:hidden">
      <TableHeader>
        <TableRow className="bg-muted hover:bg-muted">{head}</TableRow>
      </TableHeader>
      <TableBody>{children}</TableBody>
    </Table>
  </div>
);

export const Head = ({ num, className, ...p }: { num?: boolean } & ComponentProps<'th'>) => (
  <TableHead className={cn('h-11 px-3 text-[13px] font-normal text-muted-foreground first:pl-6 last:pr-6', num && 'text-right', className)} {...p} />
);

export const DataRow = ({ className, ...p }: ComponentProps<'tr'>) => (
  <TableRow className={cn('md:h-[68px] max-md:grid max-md:grid-cols-2 max-md:gap-x-4 max-md:gap-y-4 max-md:p-5', className)} {...p} />
);

export const Cell = ({ label, num, wide, className, ...p }: { label?: string; num?: boolean; wide?: boolean } & ComponentProps<'td'>) => (
  <TableCell
    data-label={label}
    className={cn(
      'px-3 py-3 first:pl-6 last:pr-6 max-md:block max-md:p-0 max-md:whitespace-normal max-md:first:pl-0 max-md:last:pr-0',
      label && 'max-md:before:mb-0.5 max-md:before:block max-md:before:text-[13px] max-md:before:text-muted-foreground max-md:before:content-[attr(data-label)]',
      num && 'tabular-nums md:text-right',
      wide && 'max-md:col-span-2',
      className,
    )}
    {...p}
  />
);

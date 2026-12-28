import { cn } from '@/lib/utils';
import { Link } from '../router.tsx';

const TABS = [
  ['list', 'Puts', '/puts'],
  ['write', 'Write', '/puts/write'],
  ['headers', 'Headers', '/puts/headers'],
  ['writers', 'Writers', '/writers'],
] as const;

export type PutsTab = (typeof TABS)[number][0];

/** The strip every page about puts shares. It scrolls sideways on a phone and never wraps. */
export const PutsTabs = ({ tab }: { tab: PutsTab }) => (
  <nav aria-label="Puts" className="flex w-fit max-w-full flex-nowrap items-center gap-1 overflow-x-auto rounded-lg bg-muted p-1">
    {TABS.map(([key, label, to]) => (
      <Link
        key={key}
        to={to}
        aria-current={tab === key ? 'page' : undefined}
        className={cn(
          'inline-flex h-11 shrink-0 items-center rounded-md px-4 text-[15px] whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground md:h-9',
          tab === key && 'bg-card text-foreground shadow-sm ring-1 ring-border',
        )}
      >
        {label}
      </Link>
    ))}
  </nav>
);

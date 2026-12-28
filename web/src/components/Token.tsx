import btc from 'cryptocurrency-icons/svg/color/btc.svg';
import usdc from 'cryptocurrency-icons/svg/color/usdc.svg';
import { cn } from '@/lib/utils';

export const TokenMark = ({ code, className }: { code: 'BTC' | 'USDC'; className?: string }) => (
  <img src={code === 'BTC' ? btc : usdc} alt="" className={cn('size-7 shrink-0', className)} />
);

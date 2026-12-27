import type { Deployment } from '../src/config.ts';

const files = import.meta.glob<{ default: Deployment & { drill_puts: Partial<Deployment['puts']> } }>('../../deployments/testnet.json', { eager: true });
const d = Object.values(files)[0]?.default;
export const DEPLOYMENT: Deployment | null = d ? { ...d, puts: { ...d.puts, ...d.drill_puts } } : null;

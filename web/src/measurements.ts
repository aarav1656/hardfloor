import type { Measurements } from './config.ts';

// resolved at build time like deployment.ts; absent until the numbers are measured
const files = import.meta.glob<{ default: Measurements }>('../../deployments/measurements.json', { eager: true });
export const MEASUREMENTS: Measurements | null = Object.values(files)[0]?.default ?? null;

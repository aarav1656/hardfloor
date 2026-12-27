// QA build against drill_puts (1 block expiry, 60 s challenge) so reclaim can be run in the browser:
// vite build -c e2e/drill.config.ts && vite preview -c e2e/drill.config.ts --port 4179
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const drill: Plugin = {
  name: 'drill-deployment',
  enforce: 'pre',
  resolveId: (source) => (source.endsWith('/deployment.ts') ? fileURLToPath(new URL('./drill-deployment.ts', import.meta.url)) : null),
};

export default defineConfig({
  root: fileURLToPath(new URL('..', import.meta.url)),
  base: './',
  plugins: [drill, react()],
  server: { fs: { allow: ['..'] } },
  build: { outDir: 'dist-drill', chunkSizeWarningLimit: 1500 },
});

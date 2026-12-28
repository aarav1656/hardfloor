import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Served from the site root. BASE_PATH overrides that.
export default defineConfig({
  plugins: [react()],
  base: process.env.BASE_PATH ?? '/',
  build: { chunkSizeWarningLimit: 1500 },
  server: { fs: { allow: ['..'] } },
});

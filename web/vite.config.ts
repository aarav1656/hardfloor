import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Served from the site root. BASE_PATH overrides that.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  base: process.env.BASE_PATH ?? '/',
  build: { chunkSizeWarningLimit: 1500 },
  server: { fs: { allow: ['..'] } },
});

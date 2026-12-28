import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// static hosting from any path
export default defineConfig({
  plugins: [react()],
  base: './',
  build: { chunkSizeWarningLimit: 1500 },
  server: { fs: { allow: ['..'] } },
});

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Build-only: the dashboard is always served by Express from client/dist, in
 * development exactly as in production. Use `npm run client:watch` to rebuild
 * on save while working on the UI.
 */
export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true },
});

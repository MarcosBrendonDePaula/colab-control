import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// O build sai em ../skill/web, que é a pasta servida pelo servidor Bun (skill/server/server.ts).
export default defineConfig({
  plugins: [react()],
  build: { outDir: '../skill/web', emptyOutDir: true, chunkSizeWarningLimit: 900 },
  server: { port: 5173, proxy: { '/api': 'http://127.0.0.1:8098' } },
});

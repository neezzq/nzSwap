import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiPort = Number(process.env.PORT || 8787);

// The static build (GitHub Pages) is served from /<repo>/; BASE_PATH sets it.
const base = process.env.VITE_STATIC === '1' ? process.env.BASE_PATH || '/nzSwap/' : '/';

export default defineConfig({
  base,
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': `http://localhost:${apiPort}` },
  },
  build: { outDir: 'dist', sourcemap: false },
});

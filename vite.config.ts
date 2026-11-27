import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  server: { port: 5273, strictPort: false },
  build: { outDir: 'dist', assetsDir: 'assets', chunkSizeWarningLimit: 1400 },
});

import { resolve } from 'node:path';
import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';

// Tudo é embutido no bundle (workspace @ycs/* e SDKs de IA): o app empacotado não precisa de node_modules.
export default defineConfig({
  main: {
    build: { externalizeDeps: false, rollupOptions: { input: { index: resolve(__dirname, 'src/main/index.ts') } } },
  },
  preload: {
    // Preload com sandbox precisa ser um único arquivo CommonJS sem dependências externas.
    build: { externalizeDeps: false, rollupOptions: { input: { index: resolve(__dirname, 'src/preload/index.ts') } } },
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    plugins: [react()],
    build: { rollupOptions: { input: { index: resolve(__dirname, 'src/renderer/index.html') } } },
  },
});

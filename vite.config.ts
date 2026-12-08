import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Single self-contained HTML (including the manifold-3d WASM) that runs from file://
export default defineConfig({
  plugins: [viteSingleFile()],
  build: { assetsInlineLimit: 100_000_000, target: 'es2022' },
  optimizeDeps: { exclude: ['manifold-3d'] },
  // geometry tests run in parallel and compete for the CPU: 5 s is too tight for the larger ones
  test: { testTimeout: 30_000 },
});

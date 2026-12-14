import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Both builds are a single self-contained HTML file (all JS/CSS inlined).
// "singlefile" -> dist-web/ (the offline .html), "app" -> dist-app/ (loaded by Electron).
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [viteSingleFile()],
  build: {
    outDir: mode === 'app' ? 'dist-app' : 'dist-web',
    emptyOutDir: true,
    chunkSizeWarningLimit: 4000,
    assetsInlineLimit: 100000000,
  },
}));

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  const isVercelDemoBuild = process.env.VERCEL_DEMO_BUILD === 'true';

  return {
    plugins: [react(), tailwindcss()],
    // Vercel serves public/ from its CDN. The deploy script preserves the
    // source assets there while Vite writes the built app directly into it.
    publicDir: (isVercelDemoBuild ? false : 'public') as false | 'public',
    build: {
      outDir: isVercelDemoBuild ? 'public' : 'dist',
      emptyOutDir: true,
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});

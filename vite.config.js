import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// GitHub Pages serves the site from /furoclavcoxtour/ — override with VITE_BASE if needed.
export default defineConfig({
  base: process.env.VITE_BASE || '/furoclavcoxtour/',
  plugins: [react(), tailwindcss()],
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          supabase: ['@supabase/supabase-js'],
          charts: ['chart.js', 'react-chartjs-2'],
          exceljs: ['exceljs'],
        },
      },
    },
  },
  server: { port: 5173 },
  preview: { port: 4173 },
});

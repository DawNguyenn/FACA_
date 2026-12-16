import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    modulePreload: {
      resolveDependencies(_filename, deps) {
        return deps.filter((dep) => !dep.includes('vendor-antd') && !dep.includes('vendor-pdf'));
      },
    },
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (
            id.includes('/react/') ||
            id.includes('/react-dom/') ||
            id.includes('/react-router') ||
            id.includes('/scheduler/')
          ) {
            return 'vendor-react';
          }
          if (
            id.includes('/antd/') ||
            id.includes('/@ant-design/') ||
            id.includes('/rc-') ||
            id.includes('/@rc-component/')
          ) {
            return 'vendor-antd';
          }
          if (id.includes('/pdfjs-dist/')) {
            return 'vendor-pdf';
          }
          if (id.includes('/xlsx/') || id.includes('/exceljs/')) {
            return 'vendor-excel';
          }
          return undefined;
        },
      },
    },
  },
  server: {
    proxy: {
      // Chuyển tiếp mọi request /api/* từ Vite (vd :5173) sang Backend Node.js
      '/api': {
        target: 'http://localhost:5000', // Cổng của Node.js Express Backend
        changeOrigin: true,
        secure: false,
        timeout: 60000,
        proxyTimeout: 60000,
      },
    },
  },
});

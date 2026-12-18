import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// В dev-режиме /api проксируется на сервер; в Docker то же делает nginx.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // ws: true — проксировать и WebSocket (socket.io живёт под /api/socket.io).
    proxy: { '/api': { target: process.env.API_PROXY_TARGET ?? 'http://localhost:3000', ws: true } },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    mockReset: true,
  },
});

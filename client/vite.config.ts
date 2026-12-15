import { defineConfig } from 'vitest/config';

// In Docker the dev server proxies /api to the api service; outside Docker it
// falls back to an API running on this machine.
const apiTarget = process.env['API_PROXY_TARGET'] ?? 'http://localhost:3000';
// Bind mounts on some hosts (older Docker Desktop, WSL1) miss file events.
const usePolling = process.env['VITE_USE_POLLING'] === 'true';
// IP addresses and localhost always work; add LAN names such as raspberrypi.local here.
const allowedHosts = (process.env['VITE_ALLOWED_HOSTS'] ?? '')
  .split(',')
  .map((host) => host.trim())
  .filter((host) => host !== '');

export default defineConfig({
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    allowedHosts,
    proxy: {
      '/api': { target: apiTarget },
    },
    watch: usePolling ? { usePolling: true, interval: 300 } : {},
  },
  preview: {
    proxy: {
      '/api': { target: apiTarget },
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    // Phaser alone is about 1.2 MB minified; one cached chunk is fine on a LAN.
    chunkSizeWarningLimit: 1600,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});

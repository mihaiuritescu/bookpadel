import type { ClientRequest, IncomingMessage } from 'node:http';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import vue from '@vitejs/plugin-vue';
import vuetify, { transformAssetUrls } from 'vite-plugin-vuetify';
import { defineConfig } from 'vitest/config';
import { securityHeaders } from './security-headers.ts';
import { tokensPlugin } from './src/styles/tokens-plugin.ts';

export default defineConfig({
  plugins: [vue({ template: { transformAssetUrls } }), vuetify(), tailwindcss(), tokensPlugin()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // Vuetify components are found one by one as pages open. Bundling them on
  // discovery would reload the page in the middle of whatever you were doing.
  optimizeDeps: { exclude: ['vuetify'] },
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    headers: securityHeaders,
    proxy: {
      // One address for the browser, so cookies stay first-party and no CORS is needed.
      '/api': {
        target: process.env.API_URL ?? 'http://localhost:3000',
        // Replaces whatever the browser sent, so nobody can fake their IP address.
        configure: (proxy) => {
          const describeClient = (toApi: ClientRequest, request: IncomingMessage) => {
            toApi.setHeader('X-Forwarded-For', request.socket.remoteAddress ?? '');
            toApi.setHeader('X-Forwarded-Host', request.headers.host ?? '');
            toApi.setHeader('X-Forwarded-Proto', 'http');
          };
          proxy.on('proxyReq', describeClient);
          proxy.on('proxyReqWs', describeClient);
        },
        ws: true,
      },
    },
  },
  preview: { host: true, headers: securityHeaders },
  test: { include: ['src/**/*.test.ts'] },
});

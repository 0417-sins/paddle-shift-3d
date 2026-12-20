import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
// @ts-expect-error 纯 Node ESM 联机房间中继模块
import { attachPvpRelayServer } from './server/multiplayerRelay.mjs';

function pvpRelayVitePlugin(): Plugin {
  return {
    name: 'paddle-shift-pvp-relay',
    configureServer(server) {
      if (server.httpServer) {
        attachPvpRelayServer(server.httpServer, '/ws-pvp');
      }
    },
    configurePreviewServer(server) {
      if (server.httpServer) {
        attachPvpRelayServer(server.httpServer, '/ws-pvp');
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), pvpRelayVitePlugin()],
  server: {
    port: 5173,
  },
  build: {
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) {
            return 'three-vendor';
          }
          if (
            id.includes('node_modules/react-dom') ||
            id.includes('node_modules/react/')
          ) {
            return 'react-vendor';
          }
          return undefined;
        },
      },
    },
  },
});

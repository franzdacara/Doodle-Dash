import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const API = process.env.API_URL || 'http://localhost:3001';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    host: true, // reachable from phones on the same Wi-Fi for testing
    // Let tunnels (ngrok) reach the dev server. A leading dot allows every
    // subdomain, so this keeps working when ngrok gives you a new URL.
    allowedHosts: ['.ngrok-free.dev', '.ngrok-free.app', '.ngrok.app', '.ngrok.io'],
    proxy: {
      '/socket.io': { target: API, ws: true },
      '/health': API,
    },
  },
});

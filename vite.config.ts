import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'ColorPals',
        short_name: 'ColorPals',
        description: 'Colour, paint and draw together.',
        display: 'standalone',
        theme_color: '#f5f5f5',
        background_color: '#f5f5f5',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        globIgnores: ['**/heic2any-*.js'],
        navigateFallbackDenylist: [/^\/api/, /^\/socket\.io/],
        // Big files are kept the first time they are used, not at install.
        runtimeCaching: [{ urlPattern: /\/api\/pages\/[^/]+\/image/, handler: 'CacheFirst', options: { cacheName: 'added-pages', expiration: { maxEntries: 200 } } }, { urlPattern: /\/assets\/.+\.(wasm|js)$/, handler: 'CacheFirst', options: { cacheName: 'big-files', expiration: { maxEntries: 6 } } }],
      },
    }),
  ],
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  // The room and account server, reached through the same address so phones work too.
  server: { proxy: { '/socket.io': { target: 'http://localhost:3001', ws: true }, '/api': 'http://localhost:3001' } },
})

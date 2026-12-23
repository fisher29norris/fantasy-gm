import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'

// GitHub Pages serves the app from /<repository>/.
const base = process.env.BASE_PATH ?? '/fantasy-gm/'

export default defineConfig({
  base,
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['apple-touch-icon.png', 'favicon.svg'],
      // Data files are saved by src/data, so the service worker only holds the app shell.
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png}'], globIgnores: ['data/**'], navigateFallbackDenylist: [/\/data\//] },
      manifest: {
        name: 'Fantasy GM', short_name: 'Fantasy GM',
        description: 'Personal fantasy football general manager',
        start_url: base, scope: base, id: base, display: 'standalone',
        background_color: '#0c1512', theme_color: '#0c1512',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  test: { include: ['tests/**/*.test.ts'] },
})

import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: '/cookmate/',
  plugins: [
    react(),
    {
      name: 'development-csp',
      transformIndexHtml(html, context) {
        return context.server ? html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '') : html
      },
    },
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'],
      manifest: {
        name: 'CookMate · 私人菜谱本',
        short_name: 'CookMate',
        description: '把每一道家常好味道，留在自己的菜谱本里。',
        theme_color: '#f5f6f0',
        background_color: '#f5f6f0',
        display: 'standalone',
        start_url: '/cookmate/',
        scope: '/cookmate/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        navigateFallback: 'index.html',
        globPatterns: ['**/*.{js,css,html,svg,png,webp,webmanifest}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      },
    }),
  ],
})

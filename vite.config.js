import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  server: {
    watch: {
      ignored: ['**/src-tauri/target/**']
    }
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'Mr.Summaries Notes',
        short_name: 'Mr.Summaries Notes',
        description: 'Offline-first university notes',
        theme_color: '#111827',
        background_color: '#f8fafc',
        display: 'standalone',
        dir: 'rtl',
        lang: 'he'
      },
      workbox: { navigateFallback: '/index.html' }
    })
  ]
})

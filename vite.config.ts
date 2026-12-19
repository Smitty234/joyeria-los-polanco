import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// Relative base + HashRouter: the build works from any sub-path
// (GitHub Pages serves it under /joyeria-los-polanco/) without extra config.
export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // A new version waits until the user taps Actualizar (src/lib/pwa.ts) or closes the app,
      // so a sale being typed is never reloaded away.
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.png', 'apple-touch-icon.png'],
      // The manifest is shown by the phone's OS, so its text is Spanish.
      manifest: {
        name: 'Joyería Los Polanco',
        short_name: 'Los Polanco',
        description: 'Ventas e inventario de Joyería Los Polanco',
        lang: 'es-NI',
        theme_color: '#000000',
        background_color: '#000000',
        display: 'standalone',
        // Generated from the JP logo (gold mark on black).
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
})

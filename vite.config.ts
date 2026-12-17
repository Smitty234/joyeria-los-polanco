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
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg'],
      // The manifest is shown by the phone's OS, so its text is Spanish.
      manifest: {
        name: 'Joyería Los Polanco',
        short_name: 'Los Polanco',
        description: 'Ventas e inventario de Joyería Los Polanco',
        lang: 'es-NI',
        theme_color: '#1c1917',
        background_color: '#fafaf9',
        display: 'standalone',
        icons: [
          // Placeholder; proper PNG icons come in the polish step.
          { src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
    }),
  ],
})

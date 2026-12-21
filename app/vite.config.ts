import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  build: {
    // Inline character PNG sprites (<100KB) as data URIs so SVG <image> renders
    // reliably in packaged Electron app.asar and file:// paths with spaces on any OS.
    assetsInlineLimit: 100_000,
  },
  plugins: [react(), tailwindcss()],
})

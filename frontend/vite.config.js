import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

import { vendorChunk } from './vite.chunks.js'

export default defineConfig({
  plugins: [react()],

  server: {
    host: '127.0.0.1',
    port: 7532,
    strictPort: true,
  },

  build: {
    // The default 500 kB warning threshold is kept on purpose.
    rollupOptions: {
      output: {
        manualChunks: vendorChunk,
      },
    },
  },
})

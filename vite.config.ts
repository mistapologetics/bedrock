import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { offline } from './offline'

export default defineConfig({
  plugins: [react(), offline()],
  server: { port: 5180 },
  preview: { port: 5181 },
  define: { 'process.env.IS_PREACT': JSON.stringify('false') },
  build: { chunkSizeWarningLimit: 4000 },
})

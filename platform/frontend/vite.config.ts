import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    // Vite's default only targets browsers from ~2023. Old tablets are often stuck on
    // much earlier versions, where newer syntax leaves a blank page.
    target: ['chrome64', 'edge79', 'firefox67', 'safari12'],
  },
})

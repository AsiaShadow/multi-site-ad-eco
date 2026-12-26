import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  base: '/reels/',
  plugins: [vue()],
  build: {
    outDir: 'dist',
    emptyOutDir: true
  },
  server: {
    port: 5173,
    proxy: {
      '/reels/api': { target: 'http://localhost:18280', changeOrigin: true },
      '/reels/sdk.js': { target: 'http://localhost:18280', changeOrigin: true }
    }
  }
})

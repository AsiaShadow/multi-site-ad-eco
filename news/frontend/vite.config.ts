import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  base: '/news/',
  plugins: [vue()],
  build: {
    outDir: 'dist',
    emptyOutDir: true
  },
  server: {
    port: 5172,
    proxy: {
      '/news/api': { target: 'http://localhost:18280', changeOrigin: true },
      '/news/sdk.js': { target: 'http://localhost:18280', changeOrigin: true }
    }
  }
})

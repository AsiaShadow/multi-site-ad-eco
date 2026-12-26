import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  base: '/mall/',
  plugins: [vue()],
  build: {
    outDir: 'dist',
    emptyOutDir: true
  },
  server: {
    port: 5171,
    proxy: {
      '/mall/api': {
        target: 'http://localhost:18280',
        changeOrigin: true
      }
    }
  }
})

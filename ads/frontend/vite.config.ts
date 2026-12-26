import {defineConfig} from 'vite'
import vue from '@vitejs/plugin-vue'
export default defineConfig({base:'/ads/', plugins:[vue()],server:{proxy:{'/ads/api':'http://localhost:18280'}}})

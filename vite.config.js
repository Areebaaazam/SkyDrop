import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const policy = "default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'"

export default defineConfig({
  base: './',
  plugins: [react(), { name: 'production-content-policy', apply: 'build', transformIndexHtml: () => [{
    tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend',
  }] }],
  server: { allowedHosts: ['.nextlevel.ae'] },
})

/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],

  server: {
    host: true, // escuta em 0.0.0.0: acessível de fora do container
    port: 5173,
    // O navegador só fala com o Vite; o Vite repassa /api para o Laravel.
    // Mesma origem → sem CORS, e os headers da resposta (Idempotent-Replayed, Retry-After)
    // ficam legíveis no JavaScript. "backend" é o nome do serviço na rede do Docker.
    proxy: {
      '/api': process.env.API_URL ?? 'http://backend:8000',
    },
    // No Windows, o container não é avisado quando um arquivo muda na pasta montada:
    // sem polling, o recarregamento automático não funciona.
    watch: { usePolling: true },
  },

  test: {
    environment: 'jsdom', // simula o navegador (document, window, sessionStorage...)
    setupFiles: ['./src/test/setup.ts'],
  },
})

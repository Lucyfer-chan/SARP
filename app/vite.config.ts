/// <reference types="vitest/config" />
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vite'
import { configDefaults } from 'vitest/config'
import { VitePWA } from 'vite-plugin-pwa'
import { readFileSync } from 'node:fs'

// a versão do app (package.json), para a página Novidades
const versao = (JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }).version

// base './' deixa o app funcionar em qualquer pasta ou endereço.
// server.fs.allow permite ler os pacotes YAML em ../pacotes.
// VitePWA gera o service worker que deixa o app funcionar sem internet
// e o manifesto que permite "Adicionar à tela inicial" no celular.
export default defineConfig({
  base: './',
  define: { __VERSAO__: JSON.stringify(versao) },
  plugins: [
    svelte(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      // /livros/ são os PDFs publicados junto com o site: não são telas do app.
      // skipWaiting e clientsClaim: a versão nova assume assim que é baixada,
      // sem esperar que todas as abas do site sejam fechadas. O aviso e a
      // recarga ficam em src/lib/atualizacao.svelte.ts.
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,woff2}'],
        navigateFallbackDenylist: [/^\/livros\//],
        skipWaiting: true,
        clientsClaim: true,
      },
      manifest: {
        name: 'SARP — Fichas',
        short_name: 'SARP',
        description: 'Fichas de personagem do Sistema Aberto de Role-Play',
        lang: 'pt-BR',
        theme_color: '#1b2430',
        background_color: '#e9ecef',
        display: 'standalone',
        start_url: './',
        icons: [{ src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      },
    }),
  ],
  // o jsPDF traz conversores de HTML e SVG que o app não usa (ver src/lib/vazio)
  resolve: { alias: Object.fromEntries(['html2canvas', 'canvg', 'dompurify'].map((m) => [m, new URL('./src/lib/vazio/index.ts', import.meta.url).pathname])) },
  server: { fs: { allow: ['..'] } },
  // *.emulador.test.ts precisam dos emuladores do Firebase: rodam à parte (vitest.emulador.config.ts)
  test: { environment: 'node', exclude: [...configDefaults.exclude, '**/*.emulador.test.ts'] },
})

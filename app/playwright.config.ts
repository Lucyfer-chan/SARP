// Testes de tela (app/testes-tela/*.tela.ts): abrem o app compilado num navegador de verdade.
// Rodam no GitHub em cada Pull Request (workflow "Testes de tela"), junto com os emuladores
// do Firebase para o teste da mesa. No seu computador: `npm run test:tela` (a mesa só roda
// com os emuladores ligados; sem eles, esse teste é pulado).
import { defineConfig, devices } from '@playwright/test'

const PORTA = 4317

export default defineConfig({
  testDir: 'testes-tela',
  testMatch: '*.tela.ts',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: 'relatorio-tela' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORTA}/`,
    locale: 'pt-BR',
    trace: 'retain-on-failure',
    serviceWorkers: 'block',
    screenshot: 'only-on-failure',
    // um Chromium já instalado (ex.: CHROMIUM=/caminho/do/chrome), em vez do que o Playwright baixa
    launchOptions: process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {},
  },
  projects: [
    { name: 'computador', use: { ...devices['Desktop Chrome'] } },
    { name: 'celular', use: { ...devices['Pixel 7'] }, grep: /@celular/ },
  ],
  webServer: {
    // o app compilado falando com os emuladores (VITE_EMULADORES=1), servido pelo vite preview
    command: `npx vite build --outDir dist-tela && npx vite preview --outDir dist-tela --port ${PORTA} --strictPort --host 127.0.0.1`,
    url: `http://127.0.0.1:${PORTA}/`,
    timeout: 180_000,
    reuseExistingServer: !process.env.CI,
    env: { VITE_EMULADORES: '1' },
  },
})

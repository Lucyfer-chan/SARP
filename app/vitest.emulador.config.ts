// Testes do SARP na nuvem contra os emuladores do Firebase (Auth + Firestore com as regras de verdade).
// Rodam pelo firebase/: npm run test:app (o CI faz isso em .github/workflows/firebase.yml).
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { environment: 'node', include: ['src/**/*.emulador.test.ts'], testTimeout: 20000, fileParallelism: false },
})

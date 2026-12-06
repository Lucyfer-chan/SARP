// Testes do SARP na nuvem contra os emuladores do Firebase (Auth + Firestore com as regras de verdade).
// Rodam pelo firebase/: npm run test:app (o CI faz isso em .github/workflows/firebase.yml).
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node', include: ['src/**/*.emulador.test.ts'], testTimeout: 20000, fileParallelism: false,
    // O emulador do Firestore às vezes corrompe um fluxo de escuta ("RESOURCE_EXHAUSTED: Received
    // message larger than max", com tamanhos absurdos) e o teste fica esperando até o prazo. Cai
    // num teste diferente a cada vez, também no main: tenta de novo uma vez antes de falhar.
    retry: 1,
  },
})

import type { CapacitorConfig } from '@capacitor/cli'

// App Android do SARP. A interface é a mesma de app/src, empacotada em app/dist.
const config: CapacitorConfig = {
  appId: 'br.sarp.fichas',
  appName: 'SARP',
  webDir: 'dist',
  server: {
    // O servidor da mesa roda em http:// na rede de casa. Com o app em https://,
    // o Android bloquearia essas chamadas; por isso o app usa http:// também.
    androidScheme: 'http',
    cleartext: true,
  },
  android: { allowMixedContent: true },
  // As chamadas ao servidor saem pelo HTTP nativo do Android, sem bloqueios do navegador embutido.
  plugins: { CapacitorHttp: { enabled: true } },
}

export default config

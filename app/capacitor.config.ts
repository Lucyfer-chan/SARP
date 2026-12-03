import type { CapacitorConfig } from '@capacitor/cli'

// App Android do SARP. A interface é a mesma de app/src, empacotada em app/dist.
const config: CapacitorConfig = {
  appId: 'br.sarp.fichas',
  appName: 'SARP',
  webDir: 'dist',
  server: {
    // O app sempre rodou em http://localhost no Android. Fica assim: trocar o esquema muda a
    // "origem" do app, e as fichas guardadas no celular sumiriam na atualização.
    androidScheme: 'http',
  },
  // O Firebase fala com a nuvem pelo próprio navegador embutido (conexões que ficam abertas);
  // o HTTP nativo do Capacitor não serve para isso.
  plugins: { CapacitorHttp: { enabled: false } },
}

export default config

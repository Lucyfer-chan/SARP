// Atualização do site.
//
// O service worker guarda o app no aparelho para ele abrir sem internet. Por
// isso, depois de um merge, quem já tinha o site aberto continuava vendo a
// versão antiga até fechar todas as abas. Aqui o app descobre que chegou uma
// versão nova e a aplica:
//   - na hora, se a aba estiver escondida (ninguém está olhando);
//   - na próxima troca de tela (a tela atual já guardou o que tinha);
//   - ou quando a pessoa clica em "Atualizar" no aviso.
// O app também procura versões novas a cada 30 minutos e quando a aba volta a
// aparecer, porque uma mesa pode ficar aberta por horas.

export const atualizacao = $state({ disponivel: false })

const INTERVALO = 30 * 60 * 1000

export function aplicarAtualizacao() {
  location.reload()
}

export function vigiarAtualizacoes(registro: ServiceWorkerRegistration) {
  // Na primeira visita não há versão antiga: a troca de controle não é uma atualização.
  const tinhaVersao = !!navigator.serviceWorker.controller
  let recarregando = false

  const recarregar = () => {
    if (recarregando) return
    recarregando = true
    aplicarAtualizacao()
  }

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!tinhaVersao) return
    if (document.visibilityState === 'hidden') recarregar()
    else atualizacao.disponivel = true
  })

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (atualizacao.disponivel) recarregar()
    } else {
      registro.update().catch(() => { /* sem internet agora */ })
    }
  })

  window.addEventListener('hashchange', () => {
    if (atualizacao.disponivel) recarregar()
  })

  setInterval(() => registro.update().catch(() => {}), INTERVALO)
}

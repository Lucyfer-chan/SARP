// Para onde a seta de voltar leva: a ficha e as configurações da mesa abrem de lugares diferentes
// (a lista de fichas, a mesa, o mapa), e voltar é para o lugar de onde a pessoa veio.
const veioDe = new Map<string, string>()

/** As telas que lembram de onde vieram; as abas da mesma ficha contam como uma tela só. */
function tela(rota: string): string | null {
  const p = rota.replace(/^#\/?/, '').split('/')
  if (p[0] === 'ficha' && p[1]) return `ficha/${p[1]}`
  if (p[0] === 'mesas' && p[1] && p[2] === 'configuracoes') return `configuracoes/${p[1]}`
  return null
}
/** Chamado a cada troca de tela. Só lugares de partida contam: a lista de fichas, as mesas e a mesa. */
export function lembrarVolta(de: string, para: string) {
  const t = tela(para)
  if (!t || tela(de) === t) return
  if (/^(#\/?)?$|^#\/mesas?(\/|$)/.test(de)) veioDe.set(t, de || '#/')
}
export const voltaDe = (rota: string, padrao: string): string => veioDe.get(tela(rota) ?? '') ?? padrao

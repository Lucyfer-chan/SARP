// Como cada tela mostra os itens: em lista (uma linha por item) ou em grade (cartões compactos).
// A escolha fica no aparelho, uma por tela.
export type Modo = 'lista' | 'grade'
export type TelaExibicao = 'fichas' | 'mesas' | 'oficina'

const CHAVE = 'sarp.exibicao'
/** O jeito de cada tela antes da escolha existir. */
export const PADRAO: Record<TelaExibicao, Modo> = { fichas: 'lista', mesas: 'lista', oficina: 'grade' }

export function lerExibicao(texto: string | null): Record<TelaExibicao, Modo> {
  const r = { ...PADRAO }
  try {
    const o = JSON.parse(texto ?? '{}') as Record<string, unknown>
    for (const t of Object.keys(PADRAO) as TelaExibicao[]) if (o[t] === 'lista' || o[t] === 'grade') r[t] = o[t] as Modo
  } catch { /* texto estragado: fica o padrão */ }
  return r
}

function carregar() {
  try { return lerExibicao(localStorage.getItem(CHAVE)) } catch { return { ...PADRAO } }
}

export const exibicao = $state(carregar())

export function mudarExibicao(tela: TelaExibicao, modo: Modo) {
  exibicao[tela] = modo
  try { localStorage.setItem(CHAVE, JSON.stringify(exibicao)) } catch { /* sem armazenamento */ }
}

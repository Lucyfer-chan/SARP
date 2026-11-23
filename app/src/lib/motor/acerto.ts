// Tabela de Acerto: do nível e do d20 até o grau.
import type { Faixa, Sistema } from './tipos'

export const GRAUS_LIMIAR = ['parcial', 'moderado', 'sucesso', 'excepcional', 'critico'] as const

export function limitarNivel(s: Sistema, nivel: number): number {
  return Math.max(s.teste.nivel_minimo, Math.min(s.teste.nivel_maximo, Math.trunc(nivel)))
}

export function faixa(s: Sistema, nivel: number): Faixa {
  const n = limitarNivel(s, nivel)
  const f = s.tabela_acerto.faixas.find((f) => f.de <= n && n <= f.ate)
  if (!f) throw new Error(`nível ${n} fora da tabela`)
  return f
}

export function grau(s: Sistema, nivel: number, d20: number): string {
  const f = faixa(s, nivel)
  if (d20 <= f.catastrofica_ate) return 'catastrofica'
  let r = 'falha'
  for (const g of GRAUS_LIMIAR) if (d20 >= f[g]) r = g
  return r
}

export function nomeGrau(s: Sistema, id: string): string {
  return s.graus.find((g) => g.id === id)?.nome ?? id
}

export type ModoRolagem = 'normal' | 'vantagem' | 'desvantagem'

export interface Rolagem { dados: number[]; escolhido: number; grau: string; grauDoDado?: string }

/** Ordem dos graus, do pior ao melhor. */
export const ORDEM_GRAUS = ['catastrofica', 'falha', 'parcial', 'moderado', 'sucesso', 'excepcional', 'critico'] as const

/** Move o grau n passos na ordem (vantagem +1, desvantagem −1), sem passar das pontas. */
export function moverGrau(g: string, n: number): string {
  const i = ORDEM_GRAUS.indexOf(g as (typeof ORDEM_GRAUS)[number])
  if (i < 0) return g
  return ORDEM_GRAUS[Math.max(0, Math.min(ORDEM_GRAUS.length - 1, i + n))]
}

/**
 * Rola o teste. Vantagem e desvantagem seguem o sistema (teste.vantagem):
 *  - "sobe_um_grau" (padrão do SARP): um d20; o grau sobe (ou desce) um passo;
 *  - "maior_de_2": dois d20, fica o maior (ou o menor).
 */
export function rolar(s: Sistema, nivel: number, modo: ModoRolagem = 'normal',
                      aleatorio: () => number = Math.random): Rolagem {
  const d = () => 1 + Math.floor(aleatorio() * 20)
  const regra = (s.teste as { vantagem?: string }).vantagem ?? 'sobe_um_grau'
  if (modo === 'normal' || regra !== 'maior_de_2') {
    const v = d()
    const g = grau(s, nivel, v)
    if (modo === 'normal') return { dados: [v], escolhido: v, grau: g }
    const novo = moverGrau(g, modo === 'vantagem' ? 1 : -1)
    return { dados: [v], escolhido: v, grau: novo, grauDoDado: g }
  }
  const dados = [d(), d()]
  const escolhido = modo === 'vantagem' ? Math.max(...dados) : Math.min(...dados)
  return { dados, escolhido, grau: grau(s, nivel, escolhido) }
}

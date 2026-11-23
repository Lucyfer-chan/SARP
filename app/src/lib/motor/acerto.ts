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

export interface Rolagem { dados: number[]; escolhido: number; grau: string }

export function rolar(s: Sistema, nivel: number, modo: ModoRolagem = 'normal',
                      aleatorio: () => number = Math.random): Rolagem {
  const d = () => 1 + Math.floor(aleatorio() * 20)
  const dados = modo === 'normal' ? [d()] : [d(), d()]
  const escolhido = modo === 'vantagem' ? Math.max(...dados)
    : modo === 'desvantagem' ? Math.min(...dados) : dados[0]
  return { dados, escolhido, grau: grau(s, nivel, escolhido) }
}

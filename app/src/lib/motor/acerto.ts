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
 *  - "maior_de_2" (o do Core, Manual 1.8): dois d20, fica o maior (ou o menor);
 *  - "sobe_um_grau": um d20; o grau sobe (ou desce) um passo. Um cenário pode escolher esta.
 * Sem nada no pacote, vale "sobe_um_grau"; o Core define "maior_de_2" e todo cenário herda.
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

/** O que o painel de rolagem recebe. */
export interface AlvoRolagem {
  nome: string
  nivel: number
  modo?: ModoRolagem
  aviso?: string
  /** grau mínimo para a ação dar certo (ex.: nível de poder) */
  minimo?: string
  /** teste a mais depois deste (ex.: o preço do prodígio); `falha` é o lembrete se der falha */
  extra?: { nome: string; nivel: number; falha: string }
  /** ataque com uma arma: o dano sai do grau (Parcial a Crítico, já com o ataque surpresa) */
  dano?: { porGrau: number[]; tipo?: string; distancia: boolean; surpresa: boolean }
  /** o que acontece se der falha (ex.: frenesi de fome) */
  seFalhar?: string
  /** o que está sendo testado: um Crítico Natural pode melhorar (lib/motor/evolucao) */
  /** o que fazer com o resultado: a pessoa confirma no botão, e aí não dá mais para rolar de novo */
  aplicar?: { rotulo: (grau: string) => string; fazer: (grau: string) => void }
  evolui?: { tipo: 'pericia' | 'atributo'; id: string }
}

/** O grau alcançado chega ao mínimo? */
export function alcancaGrau(g: string, minimo: string): boolean {
  const o = ORDEM_GRAUS as readonly string[]
  return o.indexOf(g) >= o.indexOf(minimo)
}

/** Falha ou pior. */
export const falhou = (g: string) => g === 'falha' || g === 'catastrofica'

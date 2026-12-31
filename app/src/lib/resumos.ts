// Resumo dos personagens da mesa: o que os jogadores veem uns dos outros. As fichas continuam
// privadas; o app do Mestre publica só este resumo, em mesas/{mesa}/resumos/{dono}~{ficha}.
//  - personagens: conforme a configuração da mesa ("nao", só o "estado" ou também os "numeros");
//  - NPCs: só os que o Mestre escolheu mostrar (o documento existir é a escolha), com nome,
//    retrato e estado; nunca os números nem a origem.
import type { FichaCalc } from './motor/ficha'
import type { Ficha } from './motor/tipos'

export type ModoResumo = 'nao' | 'estado' | 'numeros'
export const MODOS_RESUMO: { id: ModoResumo; nome: string; explica: string }[] = [
  { id: 'estado', nome: 'Estado geral', explica: 'Retrato, nome, origem e como o personagem está: ileso, ferido, grave…' },
  { id: 'numeros', nome: 'Estado e números', explica: 'Também a vida de cada parte do corpo e a Energia.' },
  { id: 'nao', nome: 'Não mostrar', explica: 'Os jogadores não veem o resumo uns dos outros.' },
]
export const modoDe = (m: { resumo?: ModoResumo } | undefined): ModoResumo => m?.resumo ?? 'estado'

export const ESTADOS = {
  ileso: 'Ileso', ferido: 'Ferido', grave: 'Grave', inconsciente: 'Inconsciente', morrendo: 'Morrendo', morto: 'Morto',
} as const
export type EstadoGeral = keyof typeof ESTADOS

export interface Resumo {
  id: string; dono: string; npc: boolean; nome: string; origem: string; retrato: string | null
  estado: EstadoGeral
  saude?: { nome: string; atual: number; base: number }[]
  energia?: { atual: number; maxima: number }
}
export const chaveResumo = (f: { dono: string; id: string }) => `${f.dono}~${f.id}`

/** Como o personagem está, pelo pior que lhe aconteceu. */
export function estadoGeral(saude: FichaCalc['saude']): EstadoGeral {
  const conds = saude.flatMap((m) => (m.estado === 'destruido' ? [m.ao_destruir] : m.estado === 'zerado' ? [m.ao_zerar] : []))
    .filter(Boolean)   // um membro a mais destruído não tem condição
  if (conds.includes('morte')) return 'morto'
  if (conds.includes('morrendo')) return 'morrendo'
  if (conds.includes('inconsciente')) return 'inconsciente'
  const total = saude.reduce((a, m) => a + m.base + m.agravado, 0)
  const atual = saude.reduce((a, m) => a + Math.max(0, m.atual), 0)
  if (conds.length || (total > 0 && atual < total / 2)) return 'grave'
  return atual < total ? 'ferido' : 'ileso'
}

export function resumir(f: { dono: string; id: string; dados: Ficha }, c: FichaCalc, npc: boolean, modo: ModoResumo, origem = ''): Resumo {
  const n = f.dados.ficha
  return {
    id: chaveResumo(f), dono: f.dono, npc, nome: (n.nome || 'Sem nome').slice(0, 120), origem: npc ? '' : origem.slice(0, 200),
    retrato: n.retrato ?? null, estado: estadoGeral(c.saude),
    ...(modo === 'numeros' && !npc ? {
      saude: c.saude.map((m) => ({ nome: m.nome, atual: Math.max(0, m.atual), base: m.base })),
      energia: { atual: Math.max(0, c.energia.restante), maxima: c.energia.maxima },
    } : {}),
  }
}

/** Texto igual para resumos iguais, seja qual for a ordem dos campos (a nuvem muda a ordem). */
export const assinatura = (r: unknown): string => Array.isArray(r) ? `[${r.map(assinatura).join()}]`
  : r && typeof r === 'object' ? `{${Object.entries(r).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}:${assinatura(v)}`).join()}}`
  : JSON.stringify(r)

/**
 * O que falta gravar e apagar para a nuvem ficar igual à mesa.
 * `quero`: o resumo de cada ficha da mesa, ou null quando ela não pode ser calculada aqui (o que está na nuvem fica).
 */
export function diferencas(naNuvem: Resumo[], quero: { id: string; npc: boolean; resumo: Resumo | null }[], modo: ModoResumo): { gravar: Resumo[]; apagar: string[] } {
  const tem = new Map(naNuvem.map((r) => [r.id, r]))
  const daMesa = new Map(quero.map((q) => [q.id, q]))
  return {
    gravar: quero.flatMap((q) => {
      const r = tem.get(q.id)
      if (!q.resumo || (q.npc ? !r : modo === 'nao')) return []
      return !r || assinatura(r) !== assinatura(q.resumo) ? [q.resumo] : []
    }),
    apagar: naNuvem.filter((r) => !daMesa.has(r.id) || (modo === 'nao' && !daMesa.get(r.id)!.npc)).map((r) => r.id),
  }
}

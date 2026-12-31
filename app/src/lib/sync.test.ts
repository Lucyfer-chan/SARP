import { describe, expect, it } from 'vitest'
import type { Ficha, Melhoria } from './motor/tipos'
import { baseDe, mesclarEvolucao, planejar, type FichaLocal } from './sync'

const m = (id: string, quando: number, custo?: number): Melhoria => ({ id, quando, tipo: 'pericia', alvo: 'combate', valor: 1, meio: 'xp', ...(custo ? { custo } : {}) })
const ficha = (evolucao: Melhoria[], xp: number, dano = 0): Ficha => ({ ficha: { sistema: 'x', nome: 'Mara' }, atributos: {},
  ...(evolucao.length ? { evolucao } : {}), estado: { dano: dano ? { tronco: dano } : {}, contadores: xp ? { xp } : {} } })

describe('sincronização da evolução', () => {
  it('junta o que cada lado registrou e respeita o que um lado desfez', () => {
    expect(mesclarEvolucao(['a', 'b'], [m('a', 1), m('b', 2), m('c', 3)], [m('a', 1), m('d', 4)])!.map((x) => x.id)).toEqual(['a', 'c', 'd'])
    expect(mesclarEvolucao(['a'], undefined, [m('a', 1)])).toBeUndefined()
    expect(mesclarEvolucao(undefined, [m('a', 1)], undefined)!.map((x) => x.id)).toEqual(['a'])
  })
  it('compra feita sem conexão não se perde quando o mestre causou dano depois: nem a melhoria, nem o XP', () => {
    const antes = ficha([m('a', 1, 1)], 10)
    const local: FichaLocal = { id: 'f', atualizada: 200, pendente: true, dados: ficha([m('a', 1, 1), m('b', 150, 4)], 6), base: baseDe(100, antes) }
    const p = planejar([local], [], [{ id: 'f', atualizada: 300, apagada: false, dados: ficha([m('a', 1, 1)], 13, 50) }])   // o mestre também deu 3 XP
    expect(p.enviar[0].dados.evolucao!.map((x) => x.id)).toEqual(['a', 'b'])
    expect(p.enviar[0].dados.estado).toMatchObject({ contadores: { xp: 9 }, dano: { tronco: 50 } })
  })
  const comCritico = (f: Ficha, ids: string[]): Ficha => ({ ...f, ...(ids.length ? { criticos: ids.map((id) => ({ id, quando: 1, tipo: 'pericia' as const, alvo: 'combate' })) } : {}) })
  it('o ponto que o mestre confirmou não volta a ser pedido, e o que o jogador pediu depois fica', () => {
    const antes = comCritico(ficha([], 0), ['c1'])
    const local: FichaLocal = { id: 'f', atualizada: 400, pendente: true, dados: comCritico(ficha([], 0), ['c1', 'c2']), base: baseDe(100, antes) }
    const p = planejar([local], [], [{ id: 'f', atualizada: 300, apagada: false, mestreEm: 300, dados: ficha([m('c1', 250)], 0) }])
    expect(p.enviar[0].dados.criticos!.map((x) => x.id)).toEqual(['c2'])
    expect(p.enviar[0].dados.evolucao!.map((x) => x.id)).toEqual(['c1'])
  })
  it('a ficha que o mestre tirou da mesa não volta sozinha, mesmo com mudanças daqui', () => {
    const na = (mesa?: string): Ficha => ({ ...ficha([], 0), ficha: { sistema: 'x', nome: 'Mara', ...(mesa ? { mesa } : {}) } })
    const local: FichaLocal = { id: 'f', atualizada: 400, pendente: true, dados: na('m1'), base: baseDe(100, na('m1')) }
    const p = planejar([local], [], [{ id: 'f', atualizada: 300, apagada: false, mestreEm: 300, dados: na() }])
    expect(p.enviar[0].dados.ficha).toEqual({ sistema: 'x', nome: 'Mara' })
  })
})

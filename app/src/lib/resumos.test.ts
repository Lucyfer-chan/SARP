import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { calcular } from './motor/ficha'
import { resolver } from './motor/pacotes'
import { resumoOrigem } from './motor/origem'
import type { Ficha, Pacote } from './motor/tipos'
import { assinatura, diferencas, estadoGeral, resumir } from './resumos'

const RAIZ = join(__dirname, '../../..')
const catalogo = new Map<string, Pacote>(readdirSync(join(RAIZ, 'pacotes')).filter((f) => f.endsWith('.yaml')).map((f) => {
  const p = parse(readFileSync(join(RAIZ, 'pacotes', f), 'utf8')) as Pacote
  return [p.pacote.id, p]
}))
const s = resolver('cybervamp-2277', catalogo)
const mara = parse(readFileSync(join(RAIZ, 'fichas/exemplo-cybervamp.yaml'), 'utf8')) as Ficha
const com = (estado: Ficha['estado']) => calcular(s, { ...mara, estado })
const cheio = Object.fromEntries(com({}).saude.map((m) => [m.id, m.base]))

describe('resumo dos personagens', () => {
  it('o estado geral sai do pior que aconteceu', () => {
    expect(estadoGeral(com({}).saude)).toBe('ileso')
    expect(estadoGeral(com({ dano: { tronco: 1 } }).saude)).toBe('ferido')
    expect(estadoGeral(com({ agravado: { tronco: 1 } }).saude)).toBe('ferido')
    expect(estadoGeral(com({ dano: { braco_direito: cheio.braco_direito } }).saude)).toBe('grave')
    expect(estadoGeral(com({ dano: { cabeca: cheio.cabeca } }).saude)).toBe('inconsciente')
    // a regra do Core: um cenário pode trocar o que o tronco em 0 causa (o torpor dos vampiros)
    const semTorpor = calcular({ ...s, membros_por_origem: undefined }, { ...mara, estado: { dano: { cabeca: cheio.cabeca, tronco: cheio.tronco } } })
    expect(estadoGeral(semTorpor.saude)).toBe('morrendo')
    expect(estadoGeral(com({ agravado: { cabeca: cheio.cabeca } }).saude)).toBe('morto')
  })
  it('uma opção secreta não chega aos outros jogadores', () => {
    const opcoes = [{ id: 'membro', nome: 'Membro' }, { id: 'infiltrado', nome: 'Infiltrado', secreta: true,
      escolhas: [{ id: 'verdadeira', nome: 'A verdadeira', tipo: 'pericia' as const, valor: 5, opcoes: ['hacking'] }] }]
    const cultura = mara.ficha.cultura!
    const nome = s.culturas!.find((c) => c.id === cultura)!.nome
    const s2 = { ...s, culturas: s.culturas!.map((c) => (c.id === cultura ? { ...c, opcoes } : c)) }
    const de = (cultura_opcao: string) => calcular(s2, { ...mara, ficha: { ...mara.ficha, cultura_opcao }, escolhas: { ...mara.escolhas, 'cultura_opcao/verdadeira': ['hacking'] } })
    const secreto = de('infiltrado')
    expect(resumoOrigem(secreto.origem)).toContain(`${nome}: Infiltrado`)
    expect(resumoOrigem(secreto.origem, true)).toBe(resumoOrigem(com({}).origem))   // como quem não escolheu opção
    expect(JSON.stringify(resumir({ dono: 'caio', id: 'f1', dados: mara }, secreto, false, 'numeros', resumoOrigem(secreto.origem, true)))).not.toContain('Infiltrado')
    expect(resumoOrigem(de('membro').origem, true)).toContain(`${nome}: Membro`)
    // o bônus continua valendo
    const hacking = (c: typeof secreto) => c.pericias.find((p) => p.id === 'hacking')!.total
    expect(hacking(secreto) - hacking(de('membro'))).toBe(5)
  })
  const f = { dono: 'caio', id: 'f1', dados: mara }
  const npc = { dono: 'bia', id: 'n1', dados: mara }
  it('os números só vão com a escolha do Mestre, e nunca os de um NPC', () => {
    expect(resumir(f, com({}), false, 'estado', 'Mortal')).toMatchObject({ id: 'caio~f1', estado: 'ileso', origem: 'Mortal' })
    expect(resumir(f, com({}), false, 'estado')).not.toHaveProperty('saude')
    expect(resumir(f, com({}), false, 'numeros')).toMatchObject({ saude: expect.any(Array), energia: expect.any(Object) })
    const r = resumir(npc, com({}), true, 'numeros', 'Vampiro')
    expect(r).not.toHaveProperty('saude')
    expect(r.origem).toBe('')
  })
  it('grava só o que mudou; o NPC só entra se já estiver à mostra; o que saiu da mesa é apagado', () => {
    const a = resumir(f, com({}), false, 'estado'), n = resumir(npc, com({}), true, 'estado')
    const quero = [{ id: a.id, npc: false, resumo: a }, { id: n.id, npc: true, resumo: n }]
    expect(diferencas([], quero, 'estado')).toEqual({ gravar: [a], apagar: [] })
    expect(diferencas([a, n], quero, 'estado')).toEqual({ gravar: [], apagar: [] })
    expect(diferencas([a, { ...n, estado: 'grave' }], quero, 'nao')).toEqual({ gravar: [n], apagar: [a.id] })
    expect(diferencas([a, n], [quero[1]], 'estado').apagar).toEqual([a.id])
    expect(diferencas([a], [{ id: a.id, npc: false, resumo: null }], 'estado')).toEqual({ gravar: [], apagar: [] })
    expect(assinatura({ b: 1, a: [{ d: 2, c: null }] })).toBe(assinatura({ a: [{ c: null, d: 2 }], b: 1 }))
  })
})

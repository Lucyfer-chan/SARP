import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { BONUS_DA_FICHA, calcular, penalidades } from './ficha'
import { resolver } from './pacotes'
import type { Ficha, Pacote } from './tipos'

const ler = (n: string) => parse(readFileSync(new URL(`../../../../${n}`, import.meta.url), 'utf8'))
const pacotes = new Map(['sarp-core', 'modulo-magia', 'aerthe', 'cybervamp-2277'].map((n) => { const p = ler(`pacotes/${n}.yaml`) as Pacote; return [p.pacote.id, p] }))
const s = resolver('cybervamp-2277', pacotes)
const mara = ler('fichas/exemplo-cybervamp.yaml') as Ficha
const com = (x: Partial<Ficha>): Ficha => ({ ...structuredClone(mara), ...x })
const couraca = { id: 'couraca', nome: 'Couraça', tipo: 'armadura', mobilidade: 2, durabilidade: 1000 }
const escudo = { id: 'broquel', nome: 'Broquel', tipo: 'escudo', mobilidade: 1, durabilidade: 500 }

describe('Origem dos bônus e penalidades', () => {
  it('as partes de cada linha somam o bônus e o extra', () => {
    const f = com({ itens_proprios: [couraca], equipamento: [...(mara.equipamento ?? []), { item: 'couraca', equipado: true }],
                    bonus: [{ alvo: 'esquiva', valor: 3, origem: 'ficha' }, { alvo: 'AGI', valor: -1, origem: 'Maldição' }] })
    const c = calcular(s, f)
    for (const l of [...c.atributos, ...c.pericias]) expect(l.partes.reduce((a, p) => a + p.valor, 0), l.nome).toBe(l.bonus + l.extra)
    expect(c.atributos.find((l) => l.id === 'AGI')!.partes).toContainEqual({ de: 'Maldição', valor: -1 })
    expect(c.pericias.find((l) => l.id === 'esquiva')!.partes).toContainEqual({ de: BONUS_DA_FICHA, valor: 3 })
  })
  it('a Mobilidade diz de qual peça vem, e junta as perícias por peça', () => {
    const f = com({ itens_proprios: [couraca, escudo], equipamento: [{ item: 'broquel', equipado: true }, { item: 'couraca', equipado: true }] })
    const p = penalidades(calcular(s, f).pericias)
    expect(p.map((x) => x.de)).toEqual(['Couraça (Mobilidade 2)', 'Broquel (Mobilidade 1)'])
    expect(p[0].em).toContainEqual({ nome: 'Esquiva', valor: -10 })
    expect(penalidades(calcular(s, com({ itens_proprios: [couraca], equipamento: [{ item: 'couraca', equipado: false }] })).pericias)).toEqual([])
  })
})

import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse, stringify } from 'yaml'
import type { Pacote } from './motor/tipos'
import { validar } from './motor/validar'
import { completo, definir, herdado, linhas, novoPacote, removerItem, restaurarItem, salvarItem } from './editor-sistemas'

const RAIZ = join(__dirname, '../../..')
const catalogo = new Map<string, Pacote>(
  readdirSync(join(RAIZ, 'pacotes')).filter((f) => f.endsWith('.yaml')).map((f) => {
    const p = parse(readFileSync(join(RAIZ, 'pacotes', f), 'utf8')) as Pacote
    return [p.pacote.id, p]
  }),
)

describe('Editor de sistemas', () => {
  let p = novoPacote({ nome: 'Meu Mundo', tipo: 'cenario', herda: 'sarp-core', modulos: ['modulo-magia'] }, catalogo.keys())
  const base = herdado(p, catalogo)!

  it('pacote novo herda tudo e valida', () => {
    expect(p.pacote.id).toBe('meu-mundo')
    const s = completo(p, catalogo)
    expect(s.pericias.some((x) => x.id === 'arcanismo')).toBe(true)
    expect(validar(s).erros).toEqual([])
    expect(linhas(p, base, s, 'pericias').every((l) => l.origem === 'herdado')).toBe(true)
  })

  it('mudar um item herdado grava só a diferença', () => {
    const per = base.pericias.find((x) => x.id === 'combate')!
    p = salvarItem(p, base, 'pericias', { ...per, nome: 'Luta' })
    expect(p.pericias).toEqual([{ id: 'combate', nome: 'Luta' }])
    const s = completo(p, catalogo)
    expect(s.pericias.find((x) => x.id === 'combate')).toMatchObject({ nome: 'Luta', grupo: per.grupo })
    expect(linhas(p, base, s, 'pericias').find((l) => l.item.id === 'combate')!.origem).toBe('alterado')
    // voltar ao nome original tira do pacote
    p = salvarItem(p, base, 'pericias', { ...per })
    expect(p.pericias).toBeUndefined()
  })

  it('remover herdado grava remover: true; restaurar desfaz', () => {
    p = removerItem(p, base, 'pericias', 'arcanismo')
    expect(p.pericias).toEqual([{ id: 'arcanismo', remover: true }])
    let s = completo(p, catalogo)
    expect(s.pericias.some((x) => x.id === 'arcanismo')).toBe(false)
    expect(linhas(p, base, s, 'pericias').find((l) => l.item.id === 'arcanismo')!.origem).toBe('removido')
    p = restaurarItem(p, 'pericias', 'arcanismo')
    s = completo(p, catalogo)
    expect(s.pericias.some((x) => x.id === 'arcanismo')).toBe(true)
  })

  it('espécie nova com bônus; item novo; sobrevive a YAML ida e volta', () => {
    // o Core é neutro: o cenário declara os atributos que usa
    for (const [id, sigla, nome] of [['agilidade', 'AGI', 'Agilidade'], ['vigor', 'CON', 'Vigor'], ['forca', 'FOR', 'Força'], ['intelecto', 'INT', 'Intelecto']])
      p = salvarItem(p, base, 'atributos', { id, sigla, nome, grupo: 'fisico' })
    p = salvarItem(p, base, 'especies', { id: 'gnomo', nome: 'Gnomo', bonus: { INT: 6, AGI: 4, FOR: 0 } })
    p = salvarItem(p, base, 'itens', { id: 'cajado', nome: 'Cajado', tipo: 'arma', mod_dano: 1, tipo_dano: 'impacto', peso_kg: 2 })
    const volta = parse(stringify(p)) as Pacote
    const s = completo(volta, catalogo)
    expect(s.especies![0]).toEqual({ id: 'gnomo', nome: 'Gnomo', bonus: { INT: 6, AGI: 4 } })
    expect(validar(s).erros).toEqual([])
  })

  it('mudar bônus de espécie herdada: o atributo tirado vira 0', () => {
    const filho = novoPacote({ nome: 'Aerthe Sombrio', tipo: 'cenario', herda: 'aerthe' }, catalogo.keys())
    const b = herdado(filho, catalogo)!
    const orc = b.especies!.find((e) => e.id === 'orc')!
    expect(orc.bonus).toEqual({ FOR: 4, AGI: 2 })
    const f2 = salvarItem(filho, b, 'especies', { ...orc, bonus: { FOR: 4, CON: 2 } } as never)
    expect(f2.especies).toEqual([{ id: 'orc', bonus: { CON: 2, AGI: 0 } }])
    const s = completo(f2, catalogo)
    expect(validar(s).erros).toEqual([])
    expect(s.especies!.find((e) => e.id === 'orc')!.tracos).toEqual(orc.tracos)
  })

  it('regras soltas e listas: só grava o que difere', () => {
    let q = definir(p, base, 'dano.base_por_mod', 200)
    expect(q.dano).toBeUndefined()
    q = definir(q, base, 'dano.base_por_mod', 250)
    expect(q.dano).toEqual({ base_por_mod: 250 })
    q = definir(q, base, 'criacao.pericias.pontos', 100)
    expect(completo(q, catalogo).criacao.pericias).toEqual({ pontos: 100, maximo_na_criacao: 25 })
    q = definir(q, base, 'criacao.pericias.pontos', undefined)
    expect(q.criacao).toBeUndefined()
    q = definir(q, base, 'moedas.unidades', ['Ouro', 'Prata'])
    expect(completo(q, catalogo).moedas).toEqual({ unidades: ['Ouro', 'Prata'] })
  })
})

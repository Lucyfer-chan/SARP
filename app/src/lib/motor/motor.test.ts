// Testes do motor: o app tem que bater com a planilha e com o sarp.py.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { grau } from './acerto'
import { aplicarDano, calcular } from './ficha'
import { avaliar } from './formula'
import { gerarNpc, nomesEmGrupo } from './npc'
import { mesclar, resolver } from './pacotes'
import type { Ficha, Pacote } from './tipos'
import { validar } from './validar'
import planilha from './planilha-acerto.test.json'

const RAIZ = join(__dirname, '../../../..')
const catalogo = new Map<string, Pacote>(
  readdirSync(join(RAIZ, 'pacotes')).filter((f) => f.endsWith('.yaml')).map((f) => {
    const p = parse(readFileSync(join(RAIZ, 'pacotes', f), 'utf8')) as Pacote
    return [p.pacote.id, p]
  }),
)
const aerthe = resolver('aerthe', catalogo)
const dany = parse(readFileSync(join(RAIZ, 'fichas/dany-devito-sama.yaml'), 'utf8')) as Ficha

describe('Tabela de Acerto', () => {
  it('é idêntica às cores da planilha em todos os 100 níveis × 20 resultados', () => {
    for (const [nivel, coluna] of Object.entries(planilha as Record<string, string[]>))
      coluna.forEach((esperado, i) => expect(grau(aerthe, Number(nivel), i + 1), `nível ${nivel}, d20=${i + 1}`).toBe(esperado))
  })
  it('limita níveis acima de 100', () => {
    expect(grau(aerthe, 150, 7)).toBe('critico')
  })
})

describe('Pacotes', () => {
  it('os três sistemas validam sem erros', () => {
    for (const id of ['sarp-core', 'aerthe', 'cybervamp-2277'])
      expect(validar(resolver(id, catalogo))).toEqual({ erros: [], avisos: [] })
  })
  it('herança: renomear, remover e mudar custo', () => {
    const s = mesclar(aerthe, {
      pericias: [{ id: 'caca', remover: true }, { id: 'conducao', nome: 'Pilotagem' }],
      acoes: [{ id: 'investida', custo: 15 }],
    }) as typeof aerthe
    expect(s.pericias.find((p) => p.id === 'caca')).toBeUndefined()
    expect(s.pericias.find((p) => p.id === 'conducao')?.nome).toBe('Pilotagem')
    expect(s.acoes.find((a) => a.id === 'investida')).toMatchObject({ custo: 15, nome: 'Investida (9 m)' })
  })
  it('Aerthe liga o Módulo Magia; Cybervamp não', () => {
    expect(aerthe.pericias.some((p) => p.id === 'arcanismo')).toBe(true)
    expect(resolver('cybervamp-2277', catalogo).pericias.some((p) => p.id === 'arcanismo')).toBe(false)
  })
})

describe('Fórmulas', () => {
  it('aritmética e funções', () => {
    expect(avaliar('AGI * 2.5', { AGI: 20 })).toBe(50)
    expect(avaliar('max(1, (CON - 3) / 2)', { CON: 15 })).toBe(6)
    expect(avaliar('arred_cima(50 / INT)', { INT: 16 })).toBe(4)
  })
  it('recusa o que não é permitido', () => {
    expect(() => avaliar('AGI; alert(1)', { AGI: 1 })).toThrow()
    expect(() => avaliar('XYZ', { AGI: 1 })).toThrow(/desconhecida/)
  })
})

describe('Ficha do Dany (igual ao sarp.py e à planilha)', () => {
  const c = calcular(aerthe, dany)
  const linha = (lista: typeof c.atributos, id: string) => lista.find((l) => l.id === id)!
  it('atributos', () => {
    expect(c.totais).toEqual({ AGI: 20, CON: 16, FOR: 14, INT: 16, SAB: 15, VON: 13, CAR: 69, EMP: 16, SOC: 16 })
    expect(linha(c.atributos, 'AGI').limiares).toEqual([6, 13, 16, 19, 20])
    expect(linha(c.atributos, 'CAR').limiares).toEqual([3, 4, 7, 13, 20])
  })
  it('perícias', () => {
    expect(linha(c.pericias, 'acrobacia')).toMatchObject({ total: 90, limiares: [3, 4, 5, 8, 20] })
    expect(linha(c.pericias, 'esquiva')).toMatchObject({ total: 64, limiares: [3, 4, 7, 14, 20] })
    expect(linha(c.pericias, 'combate')).toMatchObject({ total: 1, limiares: [16, 17, 18, 19, 20] })
  })
  it('saúde, energia e armas', () => {
    expect(c.saude.map((m) => m.base)).toEqual([400, 1600, 720, 720, 880, 880])
    expect(c.energia).toMatchObject({ maxima: 50, porTurno: 20 })
    expect(c.armas.find((a) => a.item.id === 'wakizashi')?.porGrau).toEqual([150, 300, 450, 600, 1200])
    expect(c.armas.find((a) => a.item.id === 'adaga_arremesso')?.base).toBe(150)
  })
})

describe('Inventário e carga', () => {
  it('itens próprios, guardados e limite de carga (FOR × 5)', () => {
    const f: Ficha = structuredClone(dany)
    const antes = calcular(aerthe, f)
    expect(antes.carga.limite).toBe(70)
    f.itens_proprios = [{ id: 'proprio-bigorna', nome: 'Bigorna', tipo: 'comum', peso_kg: 40 }]
    f.equipamento!.push({ item: 'proprio-bigorna', quantidade: 2 })
    const c = calcular(aerthe, f)
    expect(c.erros).toEqual([])
    expect(c.pesoTotal).toBeCloseTo(antes.pesoTotal + 80)
    expect(c.carga.sobrecarregado).toBe(true)
    f.equipamento!.find((e) => e.item === 'proprio-bigorna')!.guardado = true
    const g = calcular(aerthe, f)
    expect(g.pesoTotal).toBeCloseTo(antes.pesoTotal)
    expect(g.pesoGuardado).toBe(80)
    expect(g.carga.sobrecarregado).toBe(false)
  })
  it('arma guardada sai da tabela de combate; armadura guardada não muda AGI', () => {
    const f: Ficha = structuredClone(dany)
    for (const e of f.equipamento!) if (e.item === 'wakizashi' || e.item === 'armadura_couro_fervido') e.guardado = true
    const c = calcular(aerthe, f)
    expect(c.armas.some((a) => a.item.id === 'wakizashi')).toBe(false)
    expect(c.totais.AGI).toBe(21)
  })
})

describe('NPCs rápidos', () => {
  let semente = 1
  const rng = () => ((semente = (semente * 16807) % 2147483647) / 2147483647)
  it('guarda comum de Aerthe: pontos da criação, perícias e itens do cenário', () => {
    const f = gerarNpc(aerthe, { nome: 'Guarda', modelo: 'guarda', nivel: 'comum', especie: '*', mesa: 'm1', rng })
    const soma = Object.values(f.atributos).reduce((a, b) => a + b, 0)
    expect(soma).toBe(5 * 9 + 60)
    expect(Object.values(f.pericias!).reduce((a, b) => a + b, 0)).toBe(120)
    expect(Object.keys(f.pericias!)).toContain('combate')
    expect(f.equipamento).toEqual([{ item: 'armadura_couro_fervido', equipado: true }, { item: 'wakizashi', equipado: true }])
    expect(f.ficha.mesa).toBe('m1')
    const c = calcular(aerthe, f)
    expect(c.erros).toEqual([])
    expect(c.especie).toBeTruthy()
    // foco em FOR/CON/AGI: cada um acima de qualquer atributo fora do foco
    const menorFoco = Math.min(f.atributos.FOR, f.atributos.CON, f.atributos.AGI)
    expect(menorFoco).toBeGreaterThan(Math.max(f.atributos.INT, f.atributos.CAR, f.atributos.SOC))
  })
  it('nível multiplica os pontos; sem modelo = NPC em branco', () => {
    const f = gerarNpc(aerthe, { nome: 'Chefe', modelo: 'bandido', nivel: 'veterano', rng })
    expect(Object.values(f.atributos).reduce((a, b) => a + b, 0)).toBe(45 + 120)
    expect(Object.values(f.pericias!).reduce((a, b) => a + b, 0)).toBe(240)
    const v = gerarNpc(aerthe, { nome: '', rng })
    expect(v.ficha.nome).toBe('NPC')
    expect(Object.values(v.atributos).every((x) => x === 0)).toBe(true)
  })
  it('nomes em grupo não repetem', () => {
    expect(nomesEmGrupo('Goblin', 3, ['Goblin', 'Goblin 3'])).toEqual(['Goblin 2', 'Goblin 4', 'Goblin 5'])
  })
})

describe('Dano agravado', () => {
  it('braço de 720 que leva 820: inoperante e base cai para 620', () => {
    const f = aplicarDano(aerthe, dany, 'braco_esquerdo', 820)
    const m = calcular(aerthe, f).saude.find((x) => x.id === 'braco_esquerdo')!
    expect(m).toMatchObject({ base: 620, atual: 0, agravado: 100, estado: 'zerado' })
  })
  it('agravado igual à saúde base original destrói o membro', () => {
    const f = aplicarDano(aerthe, dany, 'cabeca', 800)
    expect(calcular(aerthe, f).saude[0].estado).toBe('destruido')
  })
})

// ---------------------------------------------------------------------
import { chamar, normalizarServidor, planejar, type FichaLocal } from '../sync'
describe('Sincronização (a versão mais nova vence)', () => {
  const f = (id: string, atualizada: number, nome = id, pendente = false): FichaLocal =>
    ({ id, atualizada, pendente, dados: { ficha: { sistema: 'aerthe', nome }, atributos: {} } })
  const r = (id: string, atualizada: number, nome = id, apagada = false) =>
    ({ id, atualizada, apagada, dados: apagada ? null : f(id, atualizada, nome).dados })

  it('ficha nova aqui sobe; ficha nova lá desce', () => {
    const p = planejar([f('a', 10, 'a', true)], [], [r('b', 5)])
    expect(p.enviar.map((x) => x.id)).toEqual(['a'])
    expect(p.fichas.map((x) => x.id).sort()).toEqual(['a', 'b'])
  })
  it('editada aqui depois: sobe; editada lá depois: desce', () => {
    expect(planejar([f('a', 20, 'aqui', true)], [], [r('a', 10, 'lá')]).enviar[0].dados.ficha.nome).toBe('aqui')
    const p = planejar([f('a', 10, 'aqui')], [], [r('a', 20, 'lá')])
    expect(p.enviar).toEqual([])
    expect(p.fichas[0].dados.ficha.nome).toBe('lá')
  })
  it('apagada aqui: apaga lá, a não ser que lá seja mais nova', () => {
    expect(planejar([], [{ id: 'a', atualizada: 30 }], [r('a', 20)]).apagar.map((x) => x.id)).toEqual(['a'])
    const p = planejar([], [{ id: 'a', atualizada: 10 }], [r('a', 20, 'lá')])
    expect([p.apagar.length, p.fichas[0]?.dados.ficha.nome]).toEqual([0, 'lá'])
  })
  it('apagada lá: some daqui, a não ser que aqui tenha mudança mais nova', () => {
    expect(planejar([f('a', 10)], [], [r('a', 20, '', true)]).fichas).toEqual([])
    expect(planejar([f('a', 30, 'a', true)], [], [r('a', 20, '', true)]).enviar.map((x) => x.id)).toEqual(['a'])
  })
})

describe('Mestre e jogador mudando a mesma ficha', () => {
  const dados = (nome: string, dano: number, energia = 0) =>
    ({ ficha: { sistema: 'aerthe', nome }, atributos: {}, estado: { dano: { tronco: dano }, energia_gasta: energia } })
  const base = { atualizada: 100, estado: { dano: { tronco: 100 }, energia_gasta: 0 } }

  it('dano dos dois lados soma; o resto vem da versão mais nova', () => {
    // jogador (aqui): +50 de dano e trocou o nome às 300; mestre (lá): +300 de dano às 200
    const aqui: FichaLocal = { id: 'v', atualizada: 300, pendente: true, base, dados: dados('Vex renomeado', 150, 12) }
    const p = planejar([aqui], [], [{ id: 'v', atualizada: 200, apagada: false, dados: dados('Vex', 400) }])
    const f = p.fichas[0]
    expect(f.dados.estado?.dano).toEqual({ tronco: 450 })
    expect(f.dados.estado?.energia_gasta).toBe(12)
    expect(f.dados.ficha.nome).toBe('Vex renomeado')
    expect(f.atualizada).toBe(301)
    expect(p.enviar.map((x) => x.id)).toEqual(['v'])
  })
  it('mudança do mestre mais nova que a do jogador: também soma', () => {
    const aqui: FichaLocal = { id: 'v', atualizada: 150, pendente: true, base, dados: dados('Vex', 120) }
    const p = planejar([aqui], [], [{ id: 'v', atualizada: 200, apagada: false, dados: dados('Vex', 400) }])
    expect(p.fichas[0].dados.estado?.dano).toEqual({ tronco: 420 })
    expect(p.enviar.length).toBe(1)
  })
  it('sem mudança aqui: só recebe a do mestre', () => {
    const aqui: FichaLocal = { id: 'v', atualizada: 100, base, dados: dados('Vex', 100) }
    const p = planejar([aqui], [], [{ id: 'v', atualizada: 200, apagada: false, dados: dados('Vex', 400) }])
    expect([p.fichas[0].dados.estado?.dano, p.enviar.length]).toEqual([{ tronco: 400 }, 0])
  })
})

describe('Endereço do servidor', () => {
  it('completa o http:// e tira espaços e barras', () => {
    expect(normalizarServidor(' 192.168.0.10:2277/ ')).toBe('http://192.168.0.10:2277')
    expect(normalizarServidor('http://192.168.0.10:2277')).toBe('http://192.168.0.10:2277')
    expect(normalizarServidor('HTTPS://mesa.exemplo.com')).toBe('HTTPS://mesa.exemplo.com')
  })
  it('página que não é do SARP vira mensagem clara, não "null"', async () => {
    const original = globalThis.fetch
    globalThis.fetch = (async () => new Response('<!doctype html><html></html>', { status: 200 })) as typeof fetch
    try {
      await expect(chamar('192.168.0.10:2277', 'POST', '/api/entrar', {})).rejects.toThrow(/não respondeu como um servidor do SARP/)
    } finally {
      globalThis.fetch = original
    }
  })
})

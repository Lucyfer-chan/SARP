import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { danoDoGrau, deltaDoEstado, escolherReacao, planejarAtaque, resolverAtaque, type DadosDoAtaque } from './ataque'
import { calcular } from './ficha'
import { resolver } from './pacotes'
import type { Ficha, Pacote } from './tipos'

const RAIZ = join(__dirname, '../../../..')
const catalogo = new Map<string, Pacote>(
  readdirSync(join(RAIZ, 'pacotes')).filter((f) => f.endsWith('.yaml')).map((f) => {
    const p = parse(readFileSync(join(RAIZ, 'pacotes', f), 'utf8')) as Pacote
    return [p.pacote.id, p]
  }),
)
const cyber = resolver('cybervamp-2277', catalogo)
const mara = parse(readFileSync(join(RAIZ, 'fichas/exemplo-cybervamp.yaml'), 'utf8')) as Ficha
const calcMara = calcular(cyber, mara)
const machado = calcMara.armas.find((a) => a.item.id === 'machado')!
const revolver = calcMara.armas.find((a) => a.item.id === 'revolver')!

/** Dados que caem nos valores dados, em ordem (d20 e o dado do local). */
const dados = (...valores: number[]) => {
  let i = 0
  return () => ((valores[i++ % valores.length] - 0.5) / 20)
}
const dadosD6 = (d20: number[], d6: number) => {
  const fila = [...d20.map((v) => (v - 0.5) / 20), (d6 - 0.5) / 6]
  let i = 0
  return () => fila[Math.min(i++, fila.length - 1)]
}
const ataque = (grau: string, extra: Partial<DadosDoAtaque> = {}): DadosDoAtaque =>
  ({ arma: 'Machado', tipoDano: 'cortante', distancia: false, porGrau: machado.porGrau, grau, minimo: 'parcial', ...extra })

describe('planejar o ataque', () => {
  it('corpo a corpo só até o alcance da arma', () => {
    expect(planejarAtaque(cyber, calcMara, machado, 1.5)).toMatchObject({ ok: true, minimo: 'parcial', custo: 10, distancia: false })
    expect(planejarAtaque(cyber, calcMara, machado, 3).motivo).toContain('Longe demais')
  })
  it('à distância: dificuldade do Mestre, um grau a mais além do alcance efetivo, nada além do máximo', () => {
    // a regra do Core; o pacote do Cybervamp troca o grau a mais por Desvantagem (teste abaixo)
    const s = { ...cyber, distancia: { ...cyber.distancia, alem_alcance_efetivo: '+1_grau_dificuldade' } }
    expect(planejarAtaque(s, calcMara, revolver, 15, 'moderado')).toMatchObject({ ok: true, minimo: 'moderado', custo: 8 })
    expect(planejarAtaque(s, calcMara, revolver, 30, 'moderado')).toMatchObject({ ok: true, minimo: 'sucesso' })
    expect(planejarAtaque(s, calcMara, revolver, 61).motivo).toContain('Fora do alcance')
  })
  it('o sistema pode trocar o grau a mais por Desvantagem (o Cybervamp troca)', () => {
    expect(planejarAtaque(cyber, calcMara, revolver, 30)).toMatchObject({ ok: true, minimo: 'parcial', modo: 'desvantagem' })
  })
})

describe('a reação do alvo', () => {
  it('contra tiro, só esquiva, com Desvantagem', () => {
    expect(escolherReacao(cyber, calcMara, true, null)).toMatchObject({ id: 'esquivar', modo: 'desvantagem' })
  })
  it('sem Energia para nenhuma reação, não reage', () => {
    expect(escolherReacao(cyber, calcMara, false, 5)).toBeNull()
  })
  it('corpo a corpo, escolhe a de maior nível entre aparar e esquivar', () => {
    const r = escolherReacao(cyber, calcMara, false, null)!
    const combate = calcMara.pericias.find((p) => p.id === 'combate')!.total
    const esquiva = calcMara.pericias.find((p) => p.id === 'esquiva')!.total
    expect(r.id).toBe(combate >= esquiva ? 'aparar' : 'esquivar')
  })
})

describe('resolver o ataque', () => {
  it('ataque abaixo do mínimo erra e não muda nada', () => {
    const r = resolverAtaque(cyber, mara, 'Mara', ataque('falha'))
    expect(r).toMatchObject({ acertou: false, dano: 0 })
    expect(r.ficha).toBe(mara)
    expect(resolverAtaque(cyber, mara, 'Mara', ataque('moderado', { minimo: 'sucesso' })).acertou).toBe(false)
  })
  it('reação que empata ou passa anula o golpe e gasta a Energia da reação', () => {
    const r = resolverAtaque(cyber, mara, 'Mara', ataque('sucesso'), { emCombate: true, aleatorio: dados(20) })
    expect(r).toMatchObject({ acertou: true, dano: 0 })
    expect(r.reacao?.deuCerto).toBe(true)
    expect(r.ficha.estado?.energia_gasta).toBe((mara.estado?.energia_gasta ?? 0) + r.energiaReacao)
    expect(r.energiaReacao).toBeGreaterThan(0)
  })
  it('reação que falha: o golpe chega ao local do dado, a armadura absorve antes', () => {
    // reação com 1 (catastrófica), local 2 no d6 (tronco)
    const r = resolverAtaque(cyber, mara, 'Mara', ataque('sucesso'), { emCombate: false, aleatorio: dadosD6([1], 2) })
    expect(r.reacao?.deuCerto).toBe(false)
    expect(r.energiaReacao).toBe(0)
    expect(r.membro).toBe('tronco')
    expect(r.dano).toBe(danoDoGrau(machado.porGrau, 'sucesso'))
    expect(r.passou).toBe(r.dano - r.absorvido)
    const antes = calcular(cyber, mara).saude.find((m) => m.id === 'tronco')!.atual
    const depois = calcular(cyber, r.ficha).saude.find((m) => m.id === 'tronco')!.atual
    expect(antes - depois).toBe(r.passou)
    expect(r.texto).toContain('no tronco')
  })
  it('esquiva que falha deixa passar só a diferença entre os graus', () => {
    // contra tiro a reação é esquiva; ataque Excepcional, esquiva tira Parcial
    const tiro = ataque('excepcional', { distancia: true, porGrau: revolver.porGrau, tipoDano: null })
    const nivel = calcMara.pericias.find((p) => p.id === 'esquiva')!.total
    // procura um d20 que dê Parcial para esse nível (com Desvantagem rola dois e fica o menor)
    let d = 1
    const s = cyber.tabela_acerto.faixas.find((f) => f.de <= nivel && nivel <= f.ate)!
    d = s.parcial
    const r = resolverAtaque(cyber, mara, 'Mara', tiro, { emCombate: false, aleatorio: dadosD6([d, d], 2) })
    expect(r.reacao?.rolagem.grau).toBe('parcial')
    expect(r.dano).toBe(danoDoGrau(revolver.porGrau, 'excepcional') - danoDoGrau(revolver.porGrau, 'parcial'))
  })
  it('sem Energia para reagir, o golpe entra inteiro', () => {
    const cansada: Ficha = { ...mara, estado: { ...mara.estado, energia_gasta: calcMara.energia.maxima } }
    const r = resolverAtaque(cyber, cansada, 'Mara', ataque('moderado', { tipoDano: null }), { emCombate: true, aleatorio: dadosD6([], 2) })
    expect(r.reacao).toBeUndefined()
    expect(r.dano).toBe(danoDoGrau(machado.porGrau, 'moderado'))
    expect(r.texto).toContain('não teve Energia')
  })
  it('a diferença das fichas vira o delta que a mesa grava', () => {
    const r = resolverAtaque(cyber, mara, 'Mara', ataque('sucesso'), { emCombate: true, aleatorio: dadosD6([1], 2) })
    const d = deltaDoEstado(mara, r.ficha)
    expect((d.dano.tronco ?? 0) + (d.agravado.tronco ?? 0)).toBeGreaterThan(0)
    expect(d.energia_gasta).toBe(r.energiaReacao)
  })
})

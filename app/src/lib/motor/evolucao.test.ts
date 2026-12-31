import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse, stringify } from 'yaml'
import { comEvolucao, confirmarCritico, descrever, desfazer, desistirDoCritico, diasDeTreino, impedeSubir, mudarXp, opcoesDeXp, pedirCritico, podeDesfazer, registrar, xpDaFicha } from './evolucao'
import { calcular } from './ficha'
import { mesclar, resolver } from './pacotes'
import type { Ficha, Pacote } from './tipos'
import { validar } from './validar'

const RAIZ = join(__dirname, '../../../..')
const catalogo = new Map<string, Pacote>(readdirSync(join(RAIZ, 'pacotes')).filter((f) => f.endsWith('.yaml')).map((f) => {
  const p = parse(readFileSync(join(RAIZ, 'pacotes', f), 'utf8')) as Pacote
  return [p.pacote.id, p]
}))
const cyber = resolver('cybervamp-2277', catalogo)
const aerthe = resolver('aerthe', catalogo)
const mara = () => parse(readFileSync(join(RAIZ, 'fichas/exemplo-cybervamp.yaml'), 'utf8')) as Ficha
const opcao = (f: Ficha, tipo: string, alvo: string, valor?: number) =>
  opcoesDeXp(cyber, f, calcular(cyber, f)).find((o) => o.tipo === tipo && o.alvo === alvo && (valor === undefined || o.valor === valor))

describe('evolução: custos do Livro do Jogador do Cybervamp', () => {
  it('perícia 1, atributo novo valor × 2, Disciplinas 5 ou 7 × nível, nova 10 ou 15', () => {
    const f = mara()
    expect(opcao(f, 'pericia', 'hacking')).toMatchObject({ custo: 1, muda: '1 → 2' })
    const int = calcular(cyber, f).atributos.find((a) => a.id === 'INT')!
    expect(opcao(f, 'atributo', 'INT')).toMatchObject({ custo: (int.total + 1) * 2, muda: `${int.total} → ${int.total + 1}` })
    expect(opcao(f, 'poder', 'furia')?.custo).toBe(15)           // do clã, 2 → 3
    expect(opcao(f, 'poder', 'potencia')?.custo).toBe(14)        // de fora, 1 → 2
    expect(opcao(f, 'poder', 'metamorfose')?.custo).toBe(10)     // nova, do clã
    expect(opcao(f, 'poder', 'resiliencia')?.custo).toBe(15)     // nova, de fora
    expect(opcao(f, 'poder', 'dominio')).toBeUndefined()         // exclusiva de outro clã
  })
  it('Qualidade custo × 3, Defeito tirado × 3, Antecedente nível × 2 (o 5 custa 20), Status não se compra', () => {
    const f = mara()
    const q = cyber.tracos!.find((t) => t.custo === 2 && t.categoria === 'Qualidades físicas' && !f.tracos_comprados![t.id])!
    expect(opcao(f, 'traco', q.id)?.custo).toBe(6)
    expect(opcao(f, 'traco', 'sede_de_inocencia')).toMatchObject({ custo: 6, valor: 0, grupo: 'tirar' })
    expect(opcao(f, 'traco', 'aliados')).toMatchObject({ custo: 4, valor: 2, muda: 'nível 1 → 2' })
    f.tracos_comprados!.aliados = 4
    expect(opcao(f, 'traco', 'aliados')).toMatchObject({ custo: 20, valor: 6, muda: 'nível 4 → 5' })
    expect(opcao(f, 'traco', 'status_de_coalizao')).toBeUndefined()
  })
  it('mortal não compra Disciplina', () => {
    const f = mara(); f.ficha.especie = 'mortal'; f.poderes = {}
    expect(opcoesDeXp(cyber, f, calcular(cyber, f)).some((o) => o.grupo === 'poder')).toBe(false)
  })
})

describe('evolução: na ficha', () => {
  it('comprar desconta o XP, soma no total e não mexe nos pontos da criação; desfazer volta tudo', () => {
    const f = mara()
    const antes = calcular(cyber, f)
    mudarXp(cyber, f, 20)
    const m1 = registrar(cyber, f, { tipo: 'pericia', alvo: 'combate', valor: 1, meio: 'xp', custo: 1, nota: ' treino com o Líder ' })
    const m2 = registrar(cyber, f, { tipo: 'poder', alvo: 'furia', valor: 1, meio: 'xp', custo: 15 })
    const c = calcular(cyber, f)
    expect(xpDaFicha(cyber, c)).toBe(4)
    const combate = c.pericias.find((p) => p.id === 'combate')!
    // +1 do ponto e +5 da Disciplina (a Fúria soma em Combate)
    expect(combate).toMatchObject({ entrada: 24, valor: 25, evoluido: 1 })
    expect(c.poderes.find((p) => p.poder.id === 'furia')!.nivel).toBe(3)
    expect(c.criacao).toEqual(antes.criacao)
    expect(c.tracosComprados).toEqual(antes.tracosComprados)
    expect(m1.nota).toBe('treino com o Líder')
    expect(descrever(cyber, m2)).toMatch(/\+1 nível$/)
    expect(desfazer(cyber, f, m1.id)).toBe(true)
    expect(desfazer(cyber, f, m2.id)).toBe(true)
    expect(f.evolucao).toBeUndefined()
    expect(xpDaFicha(cyber, calcular(cyber, f))).toBe(20)
    expect(calcular(cyber, f).pericias).toEqual(antes.pericias)
  })
  it('só a última melhoria de cada coisa se desfaz', () => {
    const f = mara()
    const a = registrar(cyber, f, { tipo: 'traco', alvo: 'aliados', valor: 2, meio: 'xp', custo: 4 })
    const b = registrar(cyber, f, { tipo: 'traco', alvo: 'aliados', valor: 3, meio: 'xp', custo: 6 })
    expect([podeDesfazer(f, a), podeDesfazer(f, b)]).toEqual([false, true])
    expect(desfazer(cyber, f, a.id)).toBe(false)
    expect(comEvolucao(f).tracos_comprados!.aliados).toBe(3)
    desfazer(cyber, f, b.id)
    expect(comEvolucao(f).tracos_comprados!.aliados).toBe(2)
  })
  it('tirar um Defeito tira o traço, sem devolver nem cobrar pontos da criação', () => {
    const f = mara()
    registrar(cyber, f, { tipo: 'traco', alvo: 'sede_de_inocencia', valor: 0, meio: 'xp', custo: 6 })
    const c = calcular(cyber, f)
    expect(c.origem.tracos.some((t) => t.traco.id === 'sede_de_inocencia')).toBe(false)
    expect(c.tracosComprados.ganhos).toBe(2)
  })
  it('o teto da perícia e o máximo da geração impedem; subir o atributo abre o teto', () => {
    const f = mara(); f.pericias!.hacking = 29                    // Intelecto 6: teto 30
    expect(impedeSubir(cyber, calcular(cyber, f), 'pericia', 'hacking')).toMatch(/teto \(30\)/i)
    registrar(cyber, f, { tipo: 'atributo', alvo: 'INT', valor: 1, meio: 'critico' })
    expect(impedeSubir(cyber, calcular(cyber, f), 'pericia', 'hacking')).toBeUndefined()
    f.atributos.FOR = 25
    expect(impedeSubir(cyber, calcular(cyber, f), 'atributo', 'FOR')).toMatch(/máximo \(25\)/)
  })
  it('treino: 50 dias ÷ o atributo do aprendizado; o Aerthe tem treino e Crítico Natural, sem XP', () => {
    expect(diasDeTreino(cyber, calcular(cyber, mara()))).toBeCloseTo(8.4)   // 50 ÷ 6, arredondado para cima
    expect(aerthe.evolucao).toMatchObject({ critico_natural: 1, treino: { dias: 50 } })
    const f: Ficha = { ficha: { sistema: 'aerthe', nome: 'X' }, atributos: { INT: 24 } }
    const c = calcular(aerthe, f)
    expect(xpDaFicha(aerthe, c)).toBeNull()
    expect(opcoesDeXp(aerthe, f, c)).toEqual([])
    expect(impedeSubir(aerthe, c, 'atributo', 'INT')).toBeUndefined()   // o máximo de 25 é só da criação
  })
  it('bate com o sarp.py', () => {
    const f = mara()
    registrar(cyber, f, { tipo: 'pericia', alvo: 'combate', valor: 3, meio: 'treino', dias: 25 })
    registrar(cyber, f, { tipo: 'atributo', alvo: 'VIG', valor: 1, meio: 'critico' })
    registrar(cyber, f, { tipo: 'poder', alvo: 'metamorfose', valor: 1, meio: 'xp', custo: 10 })
    registrar(cyber, f, { tipo: 'traco', alvo: 'sede_de_inocencia', valor: 0, meio: 'xp', custo: 6 })
    const arq = join(mkdtempSync(join(tmpdir(), 'sarp-')), 'f.yaml')
    writeFileSync(arq, stringify(f))
    const saida = execFileSync('python3', [join(RAIZ, 'ferramentas/sarp.py'), 'ficha', arq], { encoding: 'utf8' })
    const c = calcular(cyber, f)
    for (const l of [...c.atributos, ...c.pericias])
      expect(Number(new RegExp(`^  ${l.nome} +(\\d+) `, 'm').exec(saida)?.[1]), l.nome).toBe(l.total)
    expect(saida).not.toContain('Sede de Inocência')
    expect(saida).toContain(`QUALIDADES E DEFEITOS: ${c.tracosComprados.gastos} de ${c.tracosComprados.disponiveis}`)
  })
})

it('validação: contador, custo e traço que não existem', () => {
  const s = mesclar(cyber, { evolucao: { xp: { contador: 'exp', pericia: 'NOVU', magia: 3, nao_compra: ['nada'] } } }) as typeof cyber
  const e = validar(s).erros.join('\n')
  for (const x of ["contador cita 'exp'", 'xp.pericia', 'xp.magia não existe', "traço 'nada' não existe"]) expect(e).toContain(x)
})

describe('Crítico Natural numa mesa', () => {
  it('o pedido não soma nada; confirmar soma uma vez só; recusar tira', () => {
    const f = mara()
    const antes = calcular(cyber, f).pericias.find((p) => p.id === 'hacking')!.total
    const a = pedirCritico(f, 'pericia', 'hacking'), b = pedirCritico(f, 'pericia', 'hacking')
    expect(calcular(cyber, f).pericias.find((p) => p.id === 'hacking')!.total).toBe(antes)
    const copia = structuredClone(f)
    expect(confirmarCritico(cyber, f, a)).toMatchObject({ id: a, meio: 'critico', valor: 1 })
    f.criticos = copia.criticos                       // o pedido chegou de novo, de outro aparelho
    expect(confirmarCritico(cyber, f, a)).toBeNull()
    desistirDoCritico(f, b)
    expect(f.criticos).toBeUndefined()
    expect(calcular(cyber, f).pericias.find((p) => p.id === 'hacking')!.total).toBe(antes + 1)
  })
})

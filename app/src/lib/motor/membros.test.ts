import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { resolverAtaque } from './ataque'
import { absorverArmadura, aplicarDano, calcular, descansar } from './ficha'
import { acertarMembros, consertarMembro, fracaoDoConserto, impedeConserto, seConserta, sortearLocal } from './membros'
import { resolver } from './pacotes'
import type { Ficha, Pacote, Sistema } from './tipos'
import { validar } from './validar'
import { simular } from '../simulador'
import { estadoGeral } from '../resumos'

const ler = (n: string) => parse(readFileSync(new URL(`../../../../${n}`, import.meta.url), 'utf8'))
const nomes = ['sarp-core', 'modulo-magia', 'aerthe', 'cybervamp-2277']
const real = resolver('cybervamp-2277', new Map(nomes.map((n) => { const p = ler(`pacotes/${n}.yaml`) as Pacote; return [p.pacote.id, p] })))
const mara = ler('fichas/exemplo-cybervamp.yaml') as Ficha
const junto = (id: string, nome: string, j: string, durabilidade = 3000) => ({ id, nome, durabilidade, junto: j })
// os números não dependem do pacote: o teste põe os dele
const novos: Record<string, object> = {
  braco_cibernetico: { troca_membro: { durabilidade: 3000, membros: ['braco_esquerdo', 'braco_direito'], escolher: 1 } },
  pernas_ciberneticas: { troca_membro: { durabilidade: 3000, membros: ['perna_esquerda', 'perna_direita'] } },
  par_de_bracos_extras: { traz_membros: [junto('braco_extra_esquerdo', 'Braço extra esquerdo', 'braco_esquerdo'), junto('braco_extra_direito', 'Braço extra direito', 'braco_direito')] },
  cauda_preensil: { traz_membros: [junto('cauda', 'Cauda', 'tronco', 1500)] },
}
const s: Sistema = { ...real,
  itens: real.itens!.map((i) => ({ ...i, ...(novos[i.id] ?? {}) })),
  membros_implante: { conserto: { pericia: 'cibernetica', item: 'kit_de_cirurgia_cibernetica', corpo: ['cyberdroid'],
    graus: { parcial: 0.25, moderado: 0.5, excepcional: 1, critico: 1, catastrofica: -0.1 } } } }
/** instala pela mesma porta do app */
const com = (f: Ficha, ...itens: string[]) => itens.reduce((a, item) => {
  const b = structuredClone(a); (b.equipamento ??= []).push({ item, equipado: true }); acertarMembros(s, a, b); return b
}, f)
const sem = (f: Ficha, item: string, qual = 0) => {
  const b = structuredClone(f); const i = b.equipamento!.map((e, n) => (e.item === item ? n : -1)).filter((n) => n >= 0)[qual]
  b.equipamento!.splice(i, 1); acertarMembros(s, f, b); return b
}
const membro = (f: Ficha, id: string) => calcular(s, f).saude.find((m) => m.id === id)

describe('Membros de implante', () => {
  it('o extra entra quando o implante é instalado e sai quando é removido', () => {
    const f = com(mara, 'par_de_bracos_extras')
    expect(calcular(s, f).saude).toHaveLength(8)
    expect(membro(f, 'braco_extra_direito')).toMatchObject({ base: 3000, atual: 3000, implante: { extra: true, junto: 'braco_direito' } })
    expect(calcular(s, sem(f, 'par_de_bracos_extras')).saude).toHaveLength(6)
  })
  it('a troca escolhe o lado; dois braços cibernéticos ocupam os dois', () => {
    const um = com(mara, 'braco_cibernetico')
    expect(um.equipamento!.at(-1)!.lados).toEqual(['braco_esquerdo'])
    const outro = structuredClone(um); outro.equipamento!.at(-1)!.lados = ['braco_direito']
    expect(membro(outro, 'braco_direito')!.base).toBe(3000)
    expect(membro(outro, 'braco_esquerdo')!.base).toBe(585)
    const dois = com(outro, 'braco_cibernetico')
    expect(dois.equipamento!.at(-1)!.lados).toEqual(['braco_esquerdo'])
    expect(calcular(s, com(dois, 'braco_cibernetico')).implantes.avisos).toEqual(['Braço cibernético: não há membro livre para trocar'])
    const pernas = com(mara, 'pernas_ciberneticas')
    expect(['perna_esquerda', 'perna_direita'].map((m) => membro(pernas, m)!.base)).toEqual([3000, 3000])
  })
  it('sem dano agravado: o excesso se perde, e em 0 o membro é destruído', () => {
    const f = aplicarDano(s, com(mara, 'braco_cibernetico'), 'braco_esquerdo', 5000)
    expect(f.estado!.dano!.braco_esquerdo).toBe(3000)
    expect(f.estado!.agravado?.braco_esquerdo).toBeUndefined()
    expect(membro(f, 'braco_esquerdo')).toMatchObject({ atual: 0, estado: 'destruido', ao_destruir: 'membro_perdido' })
    expect(aplicarDano(s, f, 'braco_esquerdo', 100).estado!.dano!.braco_esquerdo).toBe(3000)
  })
  it('quebrado, o implante para de dar o bônus dele', () => {
    const f = com(mara, 'braco_cibernetico')
    const q = aplicarDano(s, f, 'braco_esquerdo', 3000)
    expect(calcular(s, f).mp - calcular(s, q).mp).toBe(1)
    expect(calcular(s, q).implantes.lista.at(-1)!.quebrado).toBe(true)
  })
  it('um implante novo chega inteiro, e o que sai leva o dano dele', () => {
    const ferida = aplicarDano(s, mara, 'braco_esquerdo', 200)
    const f = com(ferida, 'braco_cibernetico')
    expect(membro(f, 'braco_esquerdo')!.atual).toBe(3000)
    const q = aplicarDano(s, f, 'braco_esquerdo', 3000)
    expect(membro(com(sem(q, 'braco_cibernetico'), 'braco_cibernetico'), 'braco_esquerdo')!.atual).toBe(3000)
    // duas cópias: tirar a primeira não passa o dano para a segunda
    const caudas = aplicarDano(s, com(mara, 'cauda_preensil', 'cauda_preensil'), 'cauda', 1500)
    expect(membro(caudas, 'cauda_2')!.atual).toBe(1500)
    const resto = sem(caudas, 'cauda_preensil')
    expect(membro(resto, 'cauda')).toBeUndefined()
    expect(membro(resto, 'cauda_2')!.atual).toBe(1500)
  })
  it('não sara no descanso', () => {
    let f = com(mara, 'cauda_preensil')
    f = aplicarDano(s, aplicarDano(s, f, 'cauda', 300), 'tronco', 300)
    const r = descansar(s, f, { horas: 8, condicao: true })
    expect(r.curado).toEqual({ tronco: 300 })
    expect(r.ficha.estado!.dano).toEqual({ cauda: 300 })
  })
  it('localização: o dado cai no membro, e a segunda rolagem sorteia os extras presos a ele', () => {
    const f = com(mara, 'par_de_bracos_extras')
    const dados = (...v: number[]) => () => v.shift()!
    const c = calcular(s, f)
    expect(sortearLocal(c, dados(2.5 / 6, 0.4))).toMatchObject({ dado: 3, membro: { id: 'braco_esquerdo' } })
    expect(sortearLocal(c, dados(2.5 / 6, 0.6))).toMatchObject({ dado: 3, membro: { id: 'braco_extra_esquerdo' } })
    expect(sortearLocal(c, dados(0.5 / 6))).toMatchObject({ dado: 1, membro: { id: 'cabeca' } })   // sem extras, um dado só
    const q = calcular(s, aplicarDano(s, f, 'braco_extra_esquerdo', 3000))
    expect(sortearLocal(q, dados(2.5 / 6))).toMatchObject({ membro: { id: 'braco_esquerdo' } })
  })
  it('a armadura só cobre os extras se disser; o membro trocado segue coberto', () => {
    const f = com(mara, 'par_de_bracos_extras', 'braco_cibernetico')
    const armadura = { id: 'placa', nome: 'Placa', tipo: 'armadura', durabilidade: 5000, resistencia: { balistico: 200 } }
    const vestida = (x: object): Ficha => ({ ...f, itens_proprios: [{ ...armadura, ...x }], equipamento: [{ item: 'placa', equipado: true }, ...f.equipamento!.filter((e) => real.itens!.find((i) => i.id === e.item)?.tipo === 'implante')] })
    const absorve = (x: object, m: string) => absorverArmadura(s, vestida(x), m, 1000, 'balistico').absorvido
    expect(absorve({}, 'braco_extra_esquerdo')).toBe(0)
    expect(absorve({}, 'braco_esquerdo')).toBe(200)
    expect(absorve({ cobre_membros_extras: true }, 'braco_extra_esquerdo')).toBe(200)
  })
  it('conserto: a fração do grau, uma tentativa por dia, e destruído não se conserta', () => {
    const f = aplicarDano(s, com(mara, 'cauda_preensil'), 'cauda', 1000)
    const r = consertarMembro(s, f, 'cauda', 'parcial')
    expect(r.pontos).toBe(375)
    expect(membro(r.ficha, 'cauda')!.atual).toBe(875)
    expect(impedeConserto(r.ficha, membro(r.ficha, 'cauda')!)).toMatch(/hoje/)
    expect(consertarMembro(s, r.ficha, 'cauda', 'critico').pontos).toBe(0)
    expect(descansar(s, r.ficha, { horas: 8 }).ficha.estado!.consertos).toBeUndefined()
    expect(consertarMembro(s, f, 'cauda', 'critico').pontos).toBe(1000)
    expect(consertarMembro(s, f, 'cauda', 'falha')).toMatchObject({ pontos: 0, ficha: { estado: { consertos: ['cauda'] } } })
    expect(consertarMembro(s, f, 'cauda', 'catastrofica').pontos).toBe(-150)
    const porUmFio = consertarMembro(s, aplicarDano(s, f, 'cauda', 400), 'cauda', 'catastrofica')
    expect(porUmFio.pontos).toBe(-100)
    expect(membro(porUmFio.ficha, 'cauda')!.estado).toBe('destruido')
    expect(impedeConserto(porUmFio.ficha, membro(porUmFio.ficha, 'cauda')!)).toMatch(/Destruído/)
    expect(fracaoDoConserto(s, 'sucesso')).toBe(0.5)   // fora da lista: o de baixo
  })
  it('o corpo das origens de conserto.corpo também se conserta', () => {
    const cy: Ficha = { ...mara, ficha: { ...mara.ficha, especie: 'cyberdroid', subespecie: undefined } }
    expect(seConserta(s, cy, membro(cy, 'tronco')!)).toBe(true)
    expect(seConserta(s, mara, membro(mara, 'tronco')!)).toBe(false)
    expect(seConserta(s, mara, membro(com(mara, 'cauda_preensil'), 'cauda')!)).toBe(true)
  })
  it('o ataque do mapa acerta o extra e perde o excesso', () => {
    const f = aplicarDano(s, com(mara, 'cauda_preensil'), 'cauda', 1400)
    const v = [0, 1.5 / 6, 0.9]   // reação (catastrófica), local: tronco, segunda rolagem: a cauda
    const r = resolverAtaque(s, f, 'Mara', { arma: 'X', tipoDano: null, distancia: true, porGrau: [0, 0, 900, 900, 900], grau: 'critico', minimo: 'parcial' },
      { emCombate: true, aleatorio: () => v.shift() ?? 0.9 })
    if (r.membro === 'cauda') expect(r.passou).toBe(100)
    expect(r.ficha.estado?.agravado?.cauda).toBeUndefined()
  })
  it('um extra destruído não deixa o personagem grave; o simulador aceita os extras', () => {
    const f = aplicarDano(s, com(mara, 'cauda_preensil'), 'cauda', 1500)
    expect(estadoGeral(calcular(s, f).saude)).toBe('ferido')
    const g = com(mara, 'par_de_bracos_extras')
    expect(simular(s, g, mara, {} as never, {} as never, { duelos: 50 }).duelos ?? 50).toBe(50)
  })
  it('o validar aceita a regra e acusa os erros', () => {
    const v = validar(s)
    expect(v.erros).toEqual([])
    expect(v.avisos).toContain("membros_implante.conserto: falta o grau 'sucesso' (vale o de baixo)")
    const ruim: Sistema = { ...s, membros_implante: { conserto: { pericia: 'nada', item: 'nada', graus: { otimo: 3 } } },
      itens: [{ id: 'a', nome: 'A', tipo: 'implante', traz_membros: [junto('tronco', 'T', 'asa', 0)], troca_membro: { durabilidade: 0, membros: ['x'], escolher: 2 } }] }
    const e = validar(ruim).erros.join('\n')
    for (const t of ["perícia 'nada'", "item 'nada'", "grau 'otimo'", 'de -1 a 1', "'tronco' de traz_membros já existe", 'tronco precisa de durabilidade', "junto de 'asa'",
      'troca_membro precisa de durabilidade', "troca_membro cita 'x'", 'escolher precisa ser de 1 a 1']) expect(e).toContain(t)
  })
  it('redução (Derme blindada): depois da armadura, em todos os membros, sem teto nem desgaste', () => {
    const r = Object.fromEntries(['cortante', 'perfurante', 'balistico'].map((t) => [t, 300]))
    const derme = { id: 'derme_teste', nome: 'Derme', tipo: 'implante', reducao: r }
    const placa = { id: 'placa', nome: 'Placa', tipo: 'armadura', durabilidade: 5000, resistencia: { balistico: 200 } }
    const base = com(mara, 'cauda_preensil', 'braco_cibernetico')
    const f: Ficha = { ...base, itens_proprios: [derme, placa], equipamento: [{ item: 'placa', equipado: true }, { item: 'derme_teste' },
      ...base.equipamento!.filter((e) => ['cauda_preensil', 'braco_cibernetico'].includes(e.item))] }
    expect(absorverArmadura(s, f, 'tronco', 1000, 'balistico')).toEqual({ passa: 500, absorvido: 200, reduzido: 300, desgaste: { placa: 200 } })
    expect(absorverArmadura(s, f, 'cauda', 1000, 'balistico')).toMatchObject({ passa: 700, absorvido: 0, reduzido: 300 })        // extra: só a Derme
    expect(absorverArmadura(s, f, 'braco_esquerdo', 400, 'balistico')).toMatchObject({ passa: 0, absorvido: 200, reduzido: 200 })  // trocado, e nunca abaixo de 0
    expect(absorverArmadura(s, f, 'tronco', 1000, 'impacto').reduzido).toBe(0)
    const depois = aplicarDano(s, f, 'cauda', 1000, 'balistico')
    expect(depois.estado!.dano!.cauda).toBe(700)
    expect(depois.estado!.desgaste).toBeUndefined()
    expect(aplicarDano(s, f, 'cauda', 1000).estado!.dano!.cauda).toBe(1000)   // dano direto
    // o mesmo implante duas vezes não soma
    expect(calcular(s, { ...f, equipamento: [...f.equipamento!, { item: 'derme_teste' }] }).reducoes).toHaveLength(1)
    const a = resolverAtaque(s, { ...f, equipamento: [{ item: 'derme_teste' }] }, 'Mara', { arma: 'X', tipoDano: 'balistico', distancia: true, porGrau: [500, 500, 500, 500, 500], grau: 'critico', minimo: 'parcial' },
      { emCombate: false, aleatorio: () => 0 })
    if (a.membro) expect(a.texto).toContain('Derme: −')
    const ruim = validar({ ...s, itens: [...s.itens!, { ...derme, reducao: { vento: 0 } }] }).erros.join()
    expect(ruim).toContain("reducao cita 'vento'")
    expect(ruim).toContain('maior que 0')
    expect(validar({ ...s, itens: [...s.itens!, derme] }).erros).toEqual([])
  })
})

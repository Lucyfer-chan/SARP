// As opções de regra que um cenário liga no pacote (pedidas pelo Cybervamp): descanso que tira agravado e
// devolve um contador ao máximo, torpor, teto só dos pontos, poderes que não somam e conserto por membro.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { simular } from '../simulador'
import { estadoGeral } from '../resumos'
import { impedeSubir } from './evolucao'
import { aplicarDano, calcular, descansar } from './ficha'
import { consertarMembro, impedeConserto, seConserta } from './membros'
import { resolver } from './pacotes'
import type { Ficha, Pacote, RegraDescanso, Sistema } from './tipos'
import { validar } from './validar'

const ler = (n: string) => parse(readFileSync(new URL(`../../../../${n}`, import.meta.url), 'utf8'))
const pacotes = new Map(['sarp-core', 'modulo-magia', 'aerthe', 'cybervamp-2277'].map((n) => { const p = ler(`pacotes/${n}.yaml`) as Pacote; return [p.pacote.id, p] }))
const real = resolver('cybervamp-2277', pacotes)
const mara = ler('fichas/exemplo-cybervamp.yaml') as Ficha   // vampira
const vampiros = real.implantes!.de!
const sepulcro: RegraDescanso = { modo: 'completo', condicao: 'Dormiu no sepulcro', agravado: 'VIG * 5', contadores: { fome: 1, vontade: 'max' } }
const s: Sistema = { ...real,
  descanso: sepulcro,
  especies: real.especies!.map((e) => ({ ...e, ...(vampiros.includes(e.id) ? { descanso: undefined } : {}),
    ...(e.id === 'mortal' ? { descanso: { modo: 'por_hora' as const, formula: 'VIG', horas: 8, contadores: { vontade: 'max' as const } } } : {}) })),
  condicoes: [...(real.condicoes ?? []).filter((c) => !c.id.startsWith('torpor')), { id: 'torpor_breve', nome: 'Torpor breve', como: 'inconsciente' }, { id: 'torpor_longo', nome: 'Torpor longo', como: 'inconsciente' }],
  membros_por_origem: [{ de: vampiros, membros: { tronco: { ao_zerar: 'torpor_breve', ao_destruir: 'torpor_longo' } } }],
  criacao: { ...real.criacao, pericias: { ...real.criacao.pericias, teto_conta_origem: false } },
  regras_poderes: { ...real.regras_poderes, bonus_pericia: 'maior' },
  membros_implante: { conserto: { pericia: 'cibernetica', corpo: { mecanica: 'todos', biologica: ['braco_esquerdo', 'braco_direito', 'perna_esquerda', 'perna_direita'] },
    graus: { parcial: 0.25, moderado: 0.5, sucesso: 0.75, excepcional: 1, critico: 1, catastrofica: -0.1 } } } }
const com = (estado: Ficha['estado'], f = mara): Ficha => ({ ...structuredClone(f), estado })
const de = (especie: string, subespecie?: string): Ficha => ({ ...structuredClone(mara), poderes: {}, tracos_comprados: {}, equipamento: [], estado: {}, ficha: { ...mara.ficha, especie, subespecie } })
const contador = (f: Ficha, id: string) => calcular(s, f).contadores.find((c) => c.contador.id === id)!
const membro = (f: Ficha, id: string, sis = s) => calcular(sis, f).saude.find((m) => m.id === id)!
const vig = calcular(s, mara).totais.VIG

describe('Regras que o cenário liga', () => {
  it('o pacote de teste é válido, e o validar acusa os erros', () => {
    expect(validar(s).erros).toEqual([])
    const e = validar({ ...s, descanso: { modo: 'por_hora', formula: 'VIG', agravado: 'NADA * 2', horas: 0, contadores: { fome: 'muito' as never } },
      membros_por_origem: [{ de: ['elfo'], membros: { asa: { ao_zerar: 'sono' } } }], condicoes: [...s.condicoes!, { id: 'x', nome: 'X', como: 'y' }],
      regras_poderes: { bonus_pericia: 'menor' as never }, membros_implante: { conserto: { pericia: 'cibernetica', graus: {}, corpo: { elfo: ['asa'] } } } }).erros.join('\n')
    for (const t of ['só vale no modo completo', 'descanso.agravado:', 'descanso.horas', 'número ou max', "origem 'elfo'", "membro 'asa'", "condição 'sono'", "como 'y'", 'soma ou maior', "corpo: origem 'elfo'"])
      expect(e).toContain(t)
  })
  it('o sepulcro tira VIGOR × 5 do agravado de cada membro, menos do destruído', () => {
    const f = com({ dano: { tronco: 40 }, agravado: { tronco: 500, braco_direito: 10, perna_direita: 9999 } })
    const r = descansar(s, f, { horas: 8, condicao: true })
    expect(r.agravado).toEqual({ tronco: vig * 5, braco_direito: 10 })
    expect(r.ficha.estado).toMatchObject({ dano: {}, agravado: { tronco: 500 - vig * 5, perna_direita: 9999 } })
    expect(r.ficha.estado!.agravado).not.toHaveProperty('braco_direito')
    // sem a condição, nada; e no pacote sem o campo, como antes
    expect(descansar(s, f, { horas: 8 }).agravado).toEqual({})
    expect(descansar({ ...s, descanso: { ...sepulcro, agravado: undefined } }, f, { horas: 8, condicao: true }).agravado).toEqual({})
  })
  it('a Vontade volta ao máximo, sem a que está presa em implantes', () => {
    const f = com({ contadores: { vontade: -3 } })
    const max = contador(f, 'vontade').max
    const r = descansar(s, f, { horas: 8, condicao: true })
    expect(r.contadores.vontade).toBe(max)
    expect(contador(r.ficha, 'vontade').atual).toBe(max)
    expect(r.contadores.fome).toBe(contador(f, 'fome').atual + 1)
    expect(descansar(s, f, { horas: 8 }).contadores).not.toHaveProperty('vontade')   // fora do sepulcro
    const preso = com({ contadores: { vontade: -3 } }, { ...mara, equipamento: [...mara.equipamento!, { item: 'braco_cibernetico' }] })
    expect(contador(preso, 'vontade')).toMatchObject({ preso: (contador(f, 'vontade').preso ?? 0) + 1, max: max - 1 })
    expect(descansar(s, preso, { horas: 8, condicao: true }).contadores.vontade).toBe(max - 1)
  })
  it('no mortal, só um descanso completo (8 horas) devolve a Vontade', () => {
    const f = { ...de('mortal', 'comum'), estado: { contadores: { vontade: -2 } } }
    expect(descansar(s, f, { horas: 6 }).contadores).toEqual({})
    expect(descansar(s, f, { horas: 8 }).contadores).toEqual({ vontade: contador(f, 'vontade').max })
  })
  it('tronco do vampiro: torpor, não morte; no mortal, como no Core', () => {
    const base = membro(mara, 'tronco').base
    const zero = aplicarDano(s, com({}), 'tronco', base)
    expect(membro(zero, 'tronco').condicao).toEqual({ id: 'torpor_breve', nome: 'Torpor breve', como: 'inconsciente' })
    expect(estadoGeral(calcular(s, zero).saude)).toBe('inconsciente')
    const fim = com({ agravado: { tronco: base } })
    expect(membro(fim, 'tronco').condicao!.id).toBe('torpor_longo')
    expect(estadoGeral(calcular(s, fim).saude)).toBe('inconsciente')
    expect(estadoGeral(calcular(s, com({ agravado: { cabeca: membro(mara, 'cabeca').base } })).saude)).toBe('morto')
    const m = de('mortal', 'comum')
    expect(membro({ ...m, estado: { agravado: { tronco: membro(m, 'tronco').base } } }, 'tronco').condicao!.id).toBe('morte')
    // o duelo continua acabando quando o tronco cai
    const r = simular(s, mara, mara, {} as never, {} as never, { duelos: 50 })
    expect(JSON.stringify(r)).toBe(JSON.stringify(simular({ ...s, membros_por_origem: [] }, mara, mara, {} as never, {} as never, { duelos: 50 })))
  })
  it('o teto limita só os pontos; a origem fica por cima', () => {
    const p = calcular(s, mara).pericias.find((l) => l.teto !== undefined && l.teto < 100 && l.partes.some((x) => x.valor > 0) && (calcular(s, mara).origem.pericias[l.id]?.valor ?? 0) > 0)!
    const noTeto: Ficha = { ...structuredClone(mara), pericias: { ...mara.pericias, [p.id]: p.teto! - 1 } }
    const aviso = (sis: Sistema, f: Ficha) => calcular(sis, f).pericias.find((l) => l.id === p.id)!.aviso
    expect(aviso(s, noTeto)).toBeUndefined()
    expect(aviso(s, { ...noTeto, pericias: { ...noTeto.pericias, [p.id]: p.teto! } })).toBe(`Acima do teto (${p.teto})`)
    expect(impedeSubir(s, calcular(s, noTeto), 'pericia', p.id)).toMatch(/No teto/)
    const antes: Sistema = { ...s, criacao: real.criacao }
    if (real.criacao.pericias.teto_conta_origem !== false) expect(aviso(antes, noTeto)).toBe(`Acima do teto (${p.teto})`)
    const umAMenos = { ...noTeto, pericias: { ...noTeto.pericias, [p.id]: p.teto! - 2 } }
    expect(impedeSubir(s, calcular(s, umAMenos), 'pericia', p.id)).toBeUndefined()
  })
  it('o máximo de atributo da geração não conta a origem, também com XP', () => {
    const c = calcular(s, mara), max = c.criacao.geracao!.maximo_atributo!
    const sigla = c.atributos.find((l) => (c.origem.atributos[l.id]?.valor ?? 0) > 0)!.id
    const cheio = { ...structuredClone(mara), atributos: { ...mara.atributos, [sigla]: max - (s.atributo_valor_inicial ?? 1) - 1 } }
    expect(impedeSubir(s, calcular(s, cheio), 'atributo', sigla)).toBeUndefined()
    const noMax = { ...cheio, atributos: { ...cheio.atributos, [sigla]: cheio.atributos[sigla] + 1 } }
    expect(calcular(s, noMax).atributos.find((l) => l.id === sigla)!.aviso).toBeUndefined()
    expect(impedeSubir(s, calcular(s, noMax), 'atributo', sigla)).toMatch(/No máximo/)
  })
  it('dois poderes na mesma perícia: vale o maior', () => {
    const per = new Map<string, string[]>()
    for (const p of s.poderes!) if (p.pericia) per.set(p.pericia, [...(per.get(p.pericia) ?? []), p.id])
    const [pericia, [a, b]] = [...per].find(([, l]) => l.length > 1)!
    const f = { ...structuredClone(mara), poderes: { [a]: 1, [b]: 3 } }
    const linha = (sis: Sistema) => calcular(sis, f).pericias.find((l) => l.id === pericia)!
    const soma = { ...s, regras_poderes: { ...s.regras_poderes, bonus_pericia: 'soma' as const } }
    expect(linha(soma).total - linha(s).total).toBe(5)
    expect(linha(s).partes.filter((x) => /nível/.test(x.de))).toEqual([{ de: `${s.poderes!.find((p) => p.id === b)!.nome} (nível 3)`, valor: 15 }])
  })
  it('conserto no corpo: o mecânico inteiro, e no biológico só os braços e as pernas, que não saram', () => {
    const mec = de('cyberdroid', 'mecanica'), bio = de('cyberdroid', 'biologica')
    expect(seConserta(s, mec, membro(mec, 'tronco'))).toBe(true)
    expect(seConserta(s, bio, membro(bio, 'tronco'))).toBe(false)
    expect(seConserta(s, bio, membro(bio, 'braco_direito'))).toBe(true)
    const ferido = { ...bio, estado: { dano: { tronco: 5, braco_direito: 5 } } }
    expect(descansar(s, ferido, { horas: 8 }).curado).toEqual({ tronco: 5 })
    // tira o dano comum e depois o agravado, por fração do máximo do membro
    const max = membro(mec, 'tronco').base
    const f = { ...mec, estado: { dano: { tronco: 100 }, agravado: { tronco: max - 150 } } }
    const r = consertarMembro(s, f, 'tronco', 'parcial')
    expect(r.pontos).toBe(Math.round(max * 0.25))
    expect(membro(r.ficha, 'tronco')).toMatchObject({ dano: 0, agravado: max - 50 - r.pontos })
    expect(consertarMembro(s, f, 'tronco', 'critico').ficha.estado).toMatchObject({ dano: {}, agravado: {} })
    expect(impedeConserto(mec, membro({ ...mec, estado: { agravado: { tronco: 3 } } }, 'tronco'))).toBeUndefined()
  })
})

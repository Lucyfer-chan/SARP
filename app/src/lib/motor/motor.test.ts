// Testes do motor: o app tem que bater com a planilha e com o sarp.py.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { faixa, grau, moverGrau, rolar } from './acerto'
import { absorverArmadura, aplicarDano, calcular, gastaParaIniciarCombate } from './ficha'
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
const cyber = resolver('cybervamp-2277', catalogo)
const mara = parse(readFileSync(join(RAIZ, 'fichas/exemplo-cybervamp.yaml'), 'utf8')) as Ficha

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
    for (const id of ['sarp-core', 'aerthe', 'cybervamp-2277']) {
      const v = validar(resolver(id, catalogo))
      expect(v.erros).toEqual([])
      // os únicos avisos aceitos são os traços com efeito ainda a definir
      expect(v.avisos.filter((a) => !a.endsWith('efeito a definir'))).toEqual([])
    }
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

const limiaresDe = (n: number) => (['parcial', 'moderado', 'sucesso', 'excepcional', 'critico'] as const).map((g) => faixa(aerthe, n)[g])

describe('Ficha do Dany (igual ao sarp.py; regra de espécie + cultura)', () => {
  const c = calcular(aerthe, dany)
  const linha = (lista: typeof c.atributos, id: string) => lista.find((l) => l.id === id)!
  it('atributos', () => {
    // Humano (+2 AGI; +1 CON, FOR, CAR, EMP) + cultura Imperial (+2 VON, +2 AGI). Core 1.7: armadura não tira AGI
    expect(c.totais).toEqual({ AGI: 22, CON: 16, FOR: 14, INT: 15, SAB: 14, VON: 14, CAR: 69, EMP: 16, SOC: 15 })
    expect(linha(c.atributos, 'AGI').limiares).toEqual(limiaresDe(22))
    expect(linha(c.atributos, 'CAR').limiares).toEqual([3, 4, 7, 13, 20])
  })
  it('perícias', () => {
    // couro fervido: Mobilidade 1 = −5 em Acrobacia, Esquiva, Furtividade, Atletismo
    expect(c.mobilidade).toMatchObject({ pontos: 1, penalidade: -5 })
    expect(linha(c.pericias, 'acrobacia').total).toBe(85)
    expect(linha(c.pericias, 'esquiva').total).toBe(59)
    expect(linha(c.pericias, 'combate')).toMatchObject({ total: 1, limiares: [16, 17, 18, 19, 20] })
  })
  it('saúde, energia e armas', () => {
    expect(c.saude.map((m) => m.base)).toEqual([400, 1600, 720, 720, 880, 880])
    // Core 1.7: inicial 20 + AGI, máxima 20 + AGI × 2, recupera 5 + (AGI + FÔLEGO) ÷ 4 − Fadiga; dano 200 × Mod
    expect(c.fadiga.valor).toBe(Math.round((c.pesoTotal / 14) * 10) / 10)
    expect(c.energia).toMatchObject({ inicial: 42, maxima: 64 })
    expect(c.energia.porTurno).toBeCloseTo(5 + (22 + 16) / 4 - c.fadiga.valor)
    const wak = c.armas.find((a) => a.item.id === 'wakizashi')!
    expect(wak.porGrau).toEqual([100, 200, 300, 400, 800])
    expect(wak.semProficiencia).toBe(false)                       // Iniciado combatente (Imperial): espadas
    expect(c.armas.find((a) => a.item.id === 'besta_repeticao')!.semProficiencia).toBe(true)
    expect(c.armas.find((a) => a.item.id === 'adaga_arremesso')?.base).toBe(100)
  })
})

describe('Core 1.7: MP, classes de armadura, Fadiga e proficiência', () => {
  const vestir = (itens: string[], extra: Partial<Ficha> = {}): Ficha => ({
    ficha: { sistema: 'cybervamp-2277', nome: 'X', especie: 'casa_drakul' }, atributos: { AGI: 11, VIG: 11, FOR: 11 },
    equipamento: itens.map((item) => ({ item, equipado: true })), ...extra,
  })
  it('acima do MP, a arma causa dano como se o Mod fosse o MP; arma de fogo ignora', () => {
    const c = calcular(cyber, vestir(['machado', 'revolver']))
    const mp = c.derivados.find((d) => d.id === 'modificador_porte')!.valor
    const machado = c.armas.find((a) => a.item.id === 'machado')!
    expect(mp).toBeLessThan(4)
    expect(machado).toMatchObject({ limitadaPeloMP: true, mod: mp, base: Math.round(200 * mp) })
    expect(c.armas.find((a) => a.item.id === 'revolver')!.limitadaPeloMP).toBe(false)
  })
  it('peças no mesmo membro não se somam; vale a que mais protege', () => {
    const f = vestir(['colete_balistico', 'jaqueta_de_fibra'])
    // colete (média, 50%): balístico 600; jaqueta (leve, 25%): 200 → vale o colete
    expect(absorverArmadura(cyber, f, 'tronco', 1000, 'balistico')).toMatchObject({ absorvido: 500, desgaste: { colete_balistico: 500 } })
    expect(absorverArmadura(cyber, f, 'braco_direito', 1000, 'balistico')).toMatchObject({ absorvido: 200 })
  })
  it('Cybervamp: nenhuma armadura exige proficiência; Mobilidade no lugar de Agilidade', () => {
    const c = calcular(cyber, vestir(['armadura_tatica']))
    expect(c.esquivaComDesvantagem).toBe(false)
    expect(c.fadiga.valor).toBeCloseTo(12 / 11, 1)                        // 12 kg ÷ FOR 11, sem dobrar
    expect(c.mobilidade).toMatchObject({ pontos: 2, penalidade: -10 })
    expect(c.armaduras[0].teto).toBe(0.5)                                // classe pela proteção: média
    expect(c.totais.AGI).toBe(calcular(cyber, vestir([])).totais.AGI)   // armadura não tira Agilidade
  })
  it('implantes e exoesqueleto não pesam; exoesqueleto soma +2 ao MP; Potência corta a Fadiga', () => {
    const c = calcular(cyber, vestir(['pernas_ciberneticas', 'exoesqueleto_corporativo', 'machado']))
    expect(c.fadiga.peso).toBe(2)                                        // só o machado
    expect(c.carga.carregado).toBe(2)
    const sem = calcular(cyber, vestir(['machado']))
    expect(c.mp).toBeCloseTo(sem.mp + 2)
    expect(c.armas.find((a) => a.item.id === 'machado')!.limitadaPeloMP).toBe(false)   // MP 4,2 + 2
    const assalto = (poderes = {}) => calcular(cyber, vestir(['armadura_de_assalto'], { poderes }))
    expect(assalto({ potencia: 1 }).fadiga.valor).toBeCloseTo(assalto().fadiga.valor / 2, 1)
  })
  it('coice: arma de fogo com MP abaixo do mínimo ataca com Desvantagem', () => {
    const c = calcular(cyber, vestir(['metralhadora_leve', 'revolver']))   // FOR 11: MP 3,2
    expect(c.armas.find((a) => a.item.id === 'metralhadora_leve')).toMatchObject({ coice: true, limitadaPeloMP: false })
    expect(c.armas.find((a) => a.item.id === 'revolver')!.coice).toBe(false)   // MP mínimo 3
  })
  it('Fome 4 ou 5 corta a recuperação pela metade, antes do mínimo de 2', () => {
    const fome = (n: number, extra: string[] = []) => calcular(cyber, vestir(extra, { estado: { contadores: { fome: n - 2 } } })).energia.porTurno
    expect(fome(4)).toBeCloseTo(fome(3) / 2)
    expect(fome(5)).toBeCloseTo(fome(3) / 2)
    expect(fome(4, Array(10).fill('sepulcro_portatil'))).toBe(2)
  })
  it('armas brancas leves custam menos Energia por ataque', () => {
    const energia = (id: string) => cyber.itens!.find((i) => i.id === id)!.energia
    expect([energia('faca_ou_canivete'), energia('facao'), energia('machado'), energia('motosserra')]).toEqual([4, 6, 10, 10])
  })
  it('recuperação nunca fica abaixo de 2', () => {
    const f = vestir(['armadura_de_assalto'])
    f.equipamento!.push({ item: 'machado', quantidade: 80 })
    expect(calcular(cyber, f).energia.porTurno).toBe(2)
  })
})

describe('Espécie, cultura e posição', () => {
  const base = (ficha: Partial<Ficha['ficha']>, escolhas: Record<string, string[]> = {}): Ficha => ({
    ficha: { sistema: 'aerthe', nome: 'X', anatomia: 'humanoide', ...ficha },
    atributos: {}, escolhas,
  })
  it('elfa da floresta (Rios): bônus fixos + escolha + traços da opção', () => {
    const c = calcular(aerthe, base({ especie: 'elfo', cultura: 'elfos_floresta', cultura_opcao: 'rios', posicao: 'xama' },
      { 'cultura/atributo': ['EMP'], 'cultura/lingua_povo': ['floresta_rios'], 'posicao/pericia': ['conviccao'] }))
    expect(c.erros).toEqual([])
    expect(c.totais).toMatchObject({ AGI: 5, CON: 3, SAB: 3, EMP: 3, FOR: 1 })
    const per = (id: string) => c.pericias.find((p) => p.id === id)!.total
    expect(per('percepcao_natural')).toBe(6)   // Sentidos aguçados
    expect(per('persuasao')).toBe(6)           // Negociador dos rios
    expect(per('conviccao')).toBe(6)           // posição Xamã
    expect(c.origem.tracos.map((t) => t.traco.id)).toEqual(expect.arrayContaining(['transe', 'mascara_natureza', 'negociador_rios']))
    expect(c.origem.linguas.map((l) => l.id)).toEqual(['floresta_rios'])
    expect(c.origem.pendentes).toBe(1)        // falta a língua do povo vizinho
  })
  it('humano: +2 físico e +1 em quatro; escolhas inválidas ou repetidas não contam', () => {
    const c = calcular(aerthe, base({ especie: 'humano' }, { 'especie/fisico': ['INT'], 'especie/livres': ['CON', 'CON', 'SOC'] }))
    expect(c.totais.INT).toBe(1)
    expect(c.totais).toMatchObject({ CON: 2, SOC: 2 })
    expect(c.origem.pendentes).toBe(1 + 2 + 1) // físico, mais 2 livres, e a perícia da Versatilidade
  })
  it('caudato e draconiano ganham a cauda (fora do dado de localização)', () => {
    const d = calcular(aerthe, base({ especie: 'draconiano' }))
    const cauda = d.saude.find((m) => m.id === 'cauda')!
    expect(cauda.base).toBe(3 * 50)
    expect(d.anatomia!.membros.find((m) => m.id === 'cauda')!.localizacao).toEqual([])
    const e = calcular(aerthe, base({ especie: 'elfo', variante: 'caudato' }))
    expect(e.saude.find((m) => m.id === 'cauda')!.base).toBe(3 * 35)
  })
  it('origem e adoção: língua base da origem e um benefício dela', () => {
    const c = calcular(aerthe, base({ especie: 'elfo', cultura: 'novandala', cultura_origem: 'elfos_floresta' },
      { 'origem/heranca': ['traco:mascara_natureza'], 'traco:prodigio/pericia': ['medicina'] }))
    expect(c.erros).toEqual([])
    expect(c.origem.tracos.map((t) => t.traco.id)).toContain('mascara_natureza')
    expect(c.origem.tracos.map((t) => t.traco.id)).not.toContain('guerreiro_floresta')
    expect(c.pericias.find((p) => p.id === 'medicina')!.total).toBe(6)
  })
  it('talento com escolha de atributo (Atleta) soma no total', () => {
    const c = calcular(aerthe, base({ especie: 'humano', cultura: 'primeiros_homens' }, { 'traco:atleta/atributo': ['FOR'], 'cultura/atributo': ['FOR'] }))
    expect(c.totais.FOR).toBe(1 + 2 + 1)
  })
})

describe('Vantagem', () => {
  it('Core 1.7: dois d20, fica o maior (ou o menor)', () => {
    const seq = [0.1, 0.8]   // d20 = 3 e 17
    const proximo = () => { let i = 0; return () => seq[i++ % 2] }
    expect(rolar(aerthe, 21, 'vantagem', proximo())).toMatchObject({ dados: [3, 17], escolhido: 17 })
    expect(rolar(aerthe, 21, 'desvantagem', proximo())).toMatchObject({ dados: [3, 17], escolhido: 3 })
  })
  it('regra "sobe_um_grau": mesmo d20, grau um passo acima ou abaixo', () => {
    const umGrau = { ...aerthe, teste: { ...aerthe.teste, vantagem: 'sobe_um_grau' } } as typeof aerthe
    const fixo = () => 0.5   // d20 = 11
    const n = rolar(umGrau, 21, 'normal', fixo)
    const v = rolar(umGrau, 21, 'vantagem', fixo)
    const d = rolar(umGrau, 21, 'desvantagem', fixo)
    expect([n.dados, v.dados, d.dados]).toEqual([[11], [11], [11]])
    expect(v.grau).toBe(moverGrau(n.grau, 1))
    expect(d.grau).toBe(moverGrau(n.grau, -1))
    expect(moverGrau('critico', 1)).toBe('critico')
    expect(moverGrau('catastrofica', -1)).toBe('catastrofica')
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
    expect(c.totais.AGI).toBe(22)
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

describe('Core 1.7 neutro', () => {
  it('o Core não tem atributos; os cenários declaram os seus e os papéis', () => {
    const core = resolver('sarp-core', catalogo)
    expect(core.atributos).toEqual([])
    expect(aerthe.papeis).toMatchObject({ vida: 'CON', agilidade: 'AGI' })
    expect(cyber.papeis).toMatchObject({ vida: 'VIG', agilidade: 'AGI' })
    expect(core.dano.base_por_mod).toBe(200)
    expect((core.teste as { vantagem?: string }).vantagem).toBe('maior_de_2')
  })
})

describe('Cybervamp 2277 (igual ao sarp.py)', () => {
  const c = calcular(cyber, mara)
  const per = (id: string) => c.pericias.find((p) => p.id === id)!.total
  it('clã, coalizão e traços comprados', () => {
    expect(c.erros).toEqual([])
    // Vârcolac: FOR +2, AGI +2, INT −2; sem valor inicial (compra de 5 em cada já está nos pontos)
    expect(c.totais).toEqual({ FOR: 16, AGI: 17, VIG: 13, INT: 6, CAR: 9, VON: 11 })
    expect(c.origem.tracos.map((t) => t.traco.id)).toEqual(expect.arrayContaining(['perdicao_sangue_quente', 'faro_de_cacador']))
    expect(c.tracosComprados).toEqual({ gastos: 5, ganhos: 2, disponiveis: 12 })
  })
  it('Disciplinas somam +5 por nível na perícia ligada', () => {
    expect(per('combate')).toBe(1 + 24 + 5 + 10)       // perícia de clã + Fúria 2
    expect(per('iniciativa')).toBe(1 + 14 + 5)          // Celeridade 1
    expect(per('sobrevivencia')).toBe(1 + 14 + 5)       // perícia da Raiz
    expect(c.poderes.find((p) => p.poder.id === 'furia')?.atual?.nome).toBe('Punho de Aço')
    expect(c.poderes.find((p) => p.poder.id === 'celeridade')?.poder.niveis[2].nome).toBe('Surto de Energia')
  })
  it('saúde por VIGOR, energia do Core 1.7 e contadores', () => {
    expect(c.saude.map((m) => m.base)).toEqual([325, 1300, 585, 585, 715, 715])
    expect(c.energia).toMatchObject({ inicial: 37, maxima: 54 })
    expect(c.energia.porTurno).toBeCloseTo(12.3)   // 5 + (AGI 17 + VIG 13) ÷ 4 − Fadiga 0,2 (5,8 kg ÷ FOR 16, ½ pela Potência)
    expect(gastaParaIniciarCombate(c)).toBe(17)
    const fome = c.contadores.find((x) => x.contador.id === 'fome')!
    expect(fome).toMatchObject({ atual: 3, max: 5 })
    expect(fome.estado).toMatch(/^Faminto/)
    expect(c.contadores.find((x) => x.contador.id === 'virtude')).toMatchObject({ inicial: 22, atual: 22 })
  })
  it('armadura absorve até a Resistência, até o teto da classe, e se desgasta', () => {
    // Jaqueta de couro sintético (leve, teto 25%): tronco e braços; Corte 150, Balístico 50; Durabilidade 1000
    expect(absorverArmadura(cyber, mara, 'tronco', 200, 'cortante')).toMatchObject({ absorvido: 50, passa: 150 })
    expect(absorverArmadura(cyber, mara, 'tronco', 800, 'cortante')).toMatchObject({ absorvido: 150, passa: 650 })
    expect(absorverArmadura(cyber, mara, 'cabeca', 800, 'cortante')).toMatchObject({ absorvido: 0 })
    const f = aplicarDano(cyber, mara, 'tronco', 800, 'cortante')
    expect(f.estado?.dano?.tronco).toBe(650)
    expect(f.estado?.desgaste).toEqual({ jaqueta_de_couro_sintetico: 150 })
    expect(calcular(cyber, f).armaduras[0]).toMatchObject({ gasta: 150, restante: 850 })
  })
})

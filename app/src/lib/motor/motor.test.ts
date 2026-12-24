// Testes do motor: o app tem que bater com a planilha e com o sarp.py.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { faixa, grau, moverGrau, rolar } from './acerto'
import { absorverArmadura, aplicarDano, calcular, descansar, gastaParaIniciarCombate, nivelDoTraco, regraDescanso } from './ficha'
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
// Ficha de teste: orc das estepes guerreiro, com os pontos da cultura e do antecedente distribuídos
const exemplo: Ficha = {
  ficha: { sistema: 'aerthe', nome: 'Brakka', especie: 'orc', subespecie: 'orc_estepes', cultura: 'orc_estepes',
           posicao: 'guerreiro', anatomia: 'humanoide' },
  atributos: { AGI: 11, CON: 11, FOR: 11 },
  escolhas: { 'posicao/armadura': ['armadura_pesada'], 'posicao/arma': ['machados'] },
  pontos_origem: { cultura: { montaria: 5, mira: 10, intimidacao: 5 }, posicao: { combate: 10 } },
  pericias: { combate: 14 },
  equipamento: [{ item: 'armadura_couro_fervido', equipado: true }, { item: 'machado_de_batalha', equipado: true }],
}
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

describe('Ficha de exemplo do Aerthe: espécie, subespécie, cultura e antecedente', () => {
  const c = calcular(aerthe, exemplo)
  const per = (id: string) => c.pericias.find((l) => l.id === id)!
  it('atributos: espécie 4 + subespécie 6 (orcs)', () => {
    expect(c.erros).toEqual([])
    expect(c.totais).toEqual({ AGI: 14, CON: 14, FOR: 18, INT: 1, SAB: 1, VON: 1, CAR: 1, EMP: 1, SOC: 1 })
  })
  it('perícias: pontos livres + 20 da cultura + 10 do antecedente', () => {
    expect(per('combate').total).toBe(1 + 14 + 10)
    expect(per('mira').total).toBe(1 + 10)
    expect(per('montaria').total).toBe(6)
    expect(c.origem.pools.map((p) => [p.chave, p.gastos, p.restantes, p.erro])).toEqual([
      ['cultura', 20, 0, undefined], ['posicao', 10, 0, undefined]])
  })
  it('traits condicionais aparecem ao lado da perícia, fora do total', () => {
    expect(per('mira').condicionais).toEqual([expect.objectContaining({ valor: 5, nome: 'Arqueiro montado' })])
    expect(per('combate').condicionais?.map((x) => x.nome)).toEqual(['Morte selvagem', 'Investida'])
    expect(per('percepcao').condicionais?.map((x) => x.nome)).toEqual(['Visão no escuro'])
  })
  it('proficiências da cultura e do antecedente', () => {
    expect(c.origem.proficiencias.map((p) => p.id)).toEqual(['armadura_leve', 'armadura_media', 'armadura_pesada', 'machados'])
    expect(c.esquivaComDesvantagem).toBe(false)
    expect(c.armas[0]).toMatchObject({ semProficiencia: false, limitadaPeloMP: false, base: 800 })   // MP 4,6
  })
  it('saúde, energia e Fadiga (peso carregado ÷ FORÇA)', () => {
    expect(c.saude.map((m) => m.base)).toEqual([350, 1400, 630, 630, 770, 770])
    expect(c.energia).toMatchObject({ inicial: 34, maxima: 48 })
    expect(c.fadiga.valor).toBeCloseTo(0.6)
    expect(c.energia.porTurno).toBeCloseTo(5 + (14 + 14) / 4 - 0.6)
    expect(c.mobilidade).toMatchObject({ pontos: 1, penalidade: -5 })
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

describe('Espécie, cultura e antecedente', () => {
  const base = (ficha: Partial<Ficha['ficha']>, escolhas: Record<string, string[]> = {},
                pontos: Ficha['pontos_origem'] = {}): Ficha => ({
    ficha: { sistema: 'aerthe', nome: 'X', anatomia: 'humanoide', ...ficha },
    atributos: {}, escolhas, pontos_origem: pontos,
  })
  it('elfa da floresta (Rios), xamã: subespécie, tronco e antecedente', () => {
    const c = calcular(aerthe, base({ especie: 'elfo', subespecie: 'elfo_floresta', cultura: 'elfos_floresta', cultura_opcao: 'rios',
      posicao: 'xama' }, { 'cultura/lingua_povo': ['floresta_rios'] }, { cultura_opcao: { comercio: 20 } }))
    expect(c.erros).toEqual([])
    expect(c.totais).toMatchObject({ AGI: 5, EMP: 3, SAB: 3, SOC: 3, FOR: 1 })
    const per = (id: string) => c.pericias.find((p) => p.id === id)!
    expect(per('percepcao').total).toBe(6)     // Sentidos aguçados (sempre)
    expect(per('comercio').total).toBe(21)     // perícia do tronco dos Rios
    expect(per('comercio').condicionais?.map((x) => x.nome)).toEqual(['Tronco dos Rios'])
    expect(c.origem.tracos.map((t) => t.traco.id)).toEqual(expect.arrayContaining(['transe', 'mascara_natureza', 'tronco_rios', 'ponte_mundos']))
    expect(c.origem.linguas.map((l) => l.id)).toEqual(['floresta_rios'])
    expect(c.origem.pendentes).toBe(1)        // falta a língua do povo vizinho
    expect(c.origem.proficiencias.map((p) => p.id)).toEqual(expect.arrayContaining(['hastes', 'arcos']))
  })
  it('humano: +1 em tudo e +1 da subespécie', () => {
    const c = calcular(aerthe, base({ especie: 'humano', subespecie: 'novos_homens' }))
    expect(c.totais).toEqual({ AGI: 2, CON: 2, FOR: 2, INT: 3, SAB: 2, VON: 2, CAR: 2, EMP: 2, SOC: 2 })
  })
  it('caudato, xamanista e draconiano ganham a cauda (fora do dado de localização)', () => {
    const d = calcular(aerthe, base({ especie: 'draconiano' }))
    expect(d.saude.find((m) => m.id === 'cauda')!.base).toBe(3 * 50)
    expect(d.anatomia!.membros.find((m) => m.id === 'cauda')!.localizacao).toEqual([])
    const e = calcular(aerthe, base({ especie: 'elfo', subespecie: 'elfo_floresta', variante: 'caudato' }))
    expect(e.saude.find((m) => m.id === 'cauda')!.base).toBe(1 * 35)
    const x = calcular(aerthe, base({ especie: 'orc', subespecie: 'orc_xamanista' }))
    expect(x.saude.find((m) => m.id === 'cauda')!.base).toBe(1 * 35)
    const dr = calcular(aerthe, base({ especie: 'draconiano', variante: 'cauda_espinhos' }))
    expect(dr.origem.tracos.map((t) => t.traco.id)).toEqual(expect.arrayContaining(['resistencia_mineral', 'cauda_espinhos']))
    expect(dr.pericias.find((p) => p.id === 'conviccao')!.condicionais?.map((c) => c.nome)).toEqual(['Resistência mineral'])
  })
  it('pontos de perícia: limite, fora da lista e pontos livres', () => {
    const passou = calcular(aerthe, base({ cultura: 'goblin' }, {}, { cultura: { comercio: 15, malandragem: 10 } }))
    expect(passou.origem.pools[0]).toMatchObject({ gastos: 25, restantes: -5, erro: 'Passou de 20 pontos' })
    const fora = calcular(aerthe, base({ cultura: 'goblin' }, {}, { cultura: { combate: 5 } }))
    expect(fora.origem.pools[0].erro).toBe('Pontos em perícia fora da lista')
    // Novândala: até 5 dos 20 em qualquer perícia
    const nov = calcular(aerthe, base({ cultura: 'novandala' }, {}, { cultura: { combate: 5, medicina: 15 } }))
    expect(nov.origem.pools[0]).toMatchObject({ gastos: 20, fora: 5, erro: undefined })
    expect(nov.pericias.find((p) => p.id === 'combate')!.total).toBe(6)
  })
  it('origem e adoção: um trait da cultura de origem', () => {
    const c = calcular(aerthe, base({ especie: 'elfo', subespecie: 'elfo_floresta', cultura: 'novandala', cultura_origem: 'elfos_floresta' },
      { 'origem/heranca': ['traco:tronco_rios'] }))
    expect(c.erros).toEqual([])
    expect(c.origem.tracos.map((t) => t.traco.id)).toEqual(expect.arrayContaining(['tronco_rios', 'cidadao']))
    expect(c.origem.pools.map((p) => p.fonte)).toEqual(['Novândala'])
  })
})

describe('Cor das escamas (draconianos)', () => {
  const drac = (cores: string[], intoxicacao?: { fonte: string; permanente?: boolean }[]): Ficha => ({
    ficha: { sistema: 'aerthe', nome: 'D', especie: 'draconiano', anatomia: 'humanoide', cores },
    atributos: {}, pericias: { conviccao: 9 }, ...(intoxicacao ? { estado: { intoxicacao } } : {}),
  })
  it('só os draconianos têm o campo; sem escolha, a cor da dieta comum', () => {
    expect(calcular(aerthe, { ficha: { sistema: 'aerthe', nome: 'E', especie: 'elfo' }, atributos: {} }).cores).toBeUndefined()
    expect(calcular(aerthe, drac([])).cores?.descricao).toMatch(/dieta comum/)
  })
  it('uma fonte dá a cor; duas ou mais, multicor', () => {
    expect(calcular(aerthe, drac(['ouro_coloidal'])).cores?.descricao).toBe('vermelho-rubi')
    expect(calcular(aerthe, drac(['cobre_malaquita', 'ferro_magnetita', 'mica'])).cores?.descricao)
      .toBe('multicor: verde, preto-ferro e brilho perolado')
  })
  it('a Resistência mineral baixa a toxicidade um nível e soma +5 no teste', () => {
    const c = calcular(aerthe, drac(['mercurio_cinabrio', 'chumbo_galena', 'cobre_metal', 'ouro_folha'])).cores!
    const f = (id: string) => c.fontes.find((x) => x.fonte.id === id)!
    expect(f('mercurio_cinabrio')).toMatchObject({ nivel: 'alta', teste: { grau: 'moderado', nivel: 1 + 9 + 5 } })
    expect(f('chumbo_galena')).toMatchObject({ nivel: 'moderada', teste: { grau: 'parcial' } })
    expect(f('cobre_metal')).toMatchObject({ nivel: 'baixa' })
    expect(f('cobre_metal').teste).toBeUndefined()
    expect(f('ouro_folha').nivel).toBe('nenhuma')
  })
  it('efeitos colaterais anotados no estado', () => {
    const c = calcular(aerthe, drac(['chumbo_alvaiade'], [{ fonte: 'chumbo_alvaiade' }, { fonte: 'mercurio_metal', permanente: true }])).cores!
    expect(c.efeitos.map((e) => [e.fonte.id, e.permanente])).toEqual([['chumbo_alvaiade', false], ['mercurio_metal', true]])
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
    const f: Ficha = structuredClone(exemplo)
    const antes = calcular(aerthe, f)
    expect(antes.carga.limite).toBe(90)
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
  it('arma e armadura guardadas saem do combate e da Fadiga', () => {
    const f: Ficha = structuredClone(exemplo)
    for (const e of f.equipamento!) e.guardado = true
    const c = calcular(aerthe, f)
    expect(c.armas).toEqual([])
    expect(c.armaduras).toEqual([])
    expect(c.fadiga.valor).toBe(0)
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
    expect(f.equipamento).toEqual([{ item: 'armadura_couro_fervido', equipado: true }, { item: 'espada_curva_curta', equipado: true }])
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
  it('braço de 630 que leva 730: inoperante e base cai para 530', () => {
    const f = aplicarDano(aerthe, exemplo, 'braco_esquerdo', 730)
    const m = calcular(aerthe, f).saude.find((x) => x.id === 'braco_esquerdo')!
    expect(m).toMatchObject({ base: 530, atual: 0, agravado: 100, estado: 'zerado' })
  })
  it('agravado igual à saúde base original destrói o membro', () => {
    const f = aplicarDano(aerthe, exemplo, 'cabeca', 700)
    expect(calcular(aerthe, f).saude[0].estado).toBe('destruido')
  })
})

// ---------------------------------------------------------------------
import { chamar, planejar, type FichaLocal } from '../sync'
describe('Sincronização (a versão mais nova vence)', () => {
  const f = (id: string, atualizada: number, nome = id, pendente = false): FichaLocal =>
    ({ id, atualizada, pendente, dados: { ficha: { sistema: 'aerthe', nome }, atributos: {} } })
  const r = (id: string, atualizada: number, nome = id, apagada = false) =>
    ({ id, atualizada, apagada, dados: apagada ? null : f(id, atualizada, nome).dados })

  it('o aviso de que o Mestre mudou a ficha vem da nuvem e fica até o dono ver', () => {
    const doMestre = { ...r('a', 30, 'Mara Lobo'), mestreEm: 30 }
    const p = planejar([f('a', 10, 'Mara')], [], [doMestre])
    expect(p.fichas[0]).toMatchObject({ atualizada: 30, mestreEm: 30 })
    expect(p.fichas[0].dados.ficha.nome).toBe('Mara Lobo')
    // o dono viu e depois gravou por cima (a nuvem perde a marca): o aviso não volta
    const vista: FichaLocal = { ...p.fichas[0], mestreVisto: 30, atualizada: 40, pendente: true }
    const p2 = planejar([vista], [], [{ ...r('a', 30, 'Mara Lobo') }])
    expect(p2.enviar[0]).toMatchObject({ mestreEm: 30, mestreVisto: 30 })
    // o Mestre muda de novo: aviso novo
    const p3 = planejar([{ ...vista, pendente: false }], [], [{ ...r('a', 50, 'Mara L.'), mestreEm: 50 }])
    expect(p3.fichas[0]).toMatchObject({ mestreEm: 50, mestreVisto: 30 })
  })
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

describe('Conta de servidor antigo', () => {
  it('o SARP fica na nuvem: a conta antiga é recusada e pede para entrar de novo', async () => {
    await expect(chamar('http://192.168.0.10:2277', 'GET', '/api/fichas')).rejects.toMatchObject({ status: 401 })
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
    expect(c.tracosComprados).toMatchObject({ gastos: 5, ganhos: 2, disponiveis: 9 })   // 7 de Qualidades + 2 do Defeito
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

describe('Poderes com caminhos, teto e regras por nível (Campos arcanos)', () => {
  // O Aerthe de teste ganha a magia como a frente do Aerthe pediu
  const base = structuredClone(aerthe)
  const magia: typeof aerthe = {
    ...base,
    regras_poderes: {
      nome: 'Campos arcanos',
      nivel_maximo: 'arred_baixo(conviccao / 10)',
      caminhos: [{ id: 'dom', nome: 'Dom', pericia: 'conviccao' }, { id: 'estudo', nome: 'Estudo', pericia: 'arcanismo' }],
      niveis: [
        { energia: 4, grau_minimo: 'parcial' }, { energia: 6, grau_minimo: 'moderado' }, { energia: 8, grau_minimo: 'moderado' },
        { energia: 10, grau_minimo: 'sucesso' },
        { energia: 12, grau_minimo: 'excepcional', teste_extra: { pericia: 'conviccao', falha: 'Dano agravado à cabeça: {VIDA * 5}' } },
      ],
    },
    // mantém os campos do Aerthe (as culturas citam esses poderes) e troca a Simpatia pela de teste
    poderes: [
      ...(base.poderes ?? []).filter((p) => p.id !== 'simpatia'),
      { id: 'fogo', nome: 'Fogo', bonus_por_nivel: 0, niveis: [1, 2, 3, 4, 5].map((n) => ({ nivel: n, nome: `Fogo ${n}` })) },
      { id: 'simpatia', nome: 'Simpatia', caminhos: ['estudo'], bonus_por_nivel: 0,
        niveis: [1, 2, 3, 4, 5].map((n) => ({ nivel: n, nome: `Simpatia ${n}`, ...(n === 1 ? { energia: 3 } : {}) })) },
    ],
    tracos: [...(base.tracos ?? []).filter((t) => !['dom_arcano', 'estudo_arcano'].includes(t.id)),
      { id: 'dom_arcano', nome: 'Dom arcano' }, { id: 'estudo_arcano', nome: 'Estudo arcano' }],
    posicoes: base.posicoes?.map((p) => p.id !== 'guerreiro' ? p : {
      ...p, escolhas: [...(p.escolhas ?? []),
        { id: 'arcano', nome: 'Magia no lugar do traço', tipo: 'traco', opcoes: ['dom_arcano', 'estudo_arcano'], substitui: ['disciplina_fileira'], opcional: true }],
    }),
  }
  const ficha = (poderes: Ficha['poderes'], extra: Partial<Ficha> = {}): Ficha =>
    ({ ...structuredClone(exemplo), pericias: { combate: 14, conviccao: 29, arcanismo: 10 }, poderes, ...extra })

  it('o pacote de teste valida', () => {
    expect(validar(magia).erros).toEqual([])
  })
  it('a perícia do teste vem do caminho; bonus_por_nivel 0 não soma nada', () => {
    const c = calcular(magia, ficha({ fogo: { nivel: 2, caminho: 'dom' }, simpatia: { nivel: 1, caminho: 'estudo' } }))
    const per = (id: string) => c.pericias.find((l) => l.id === id)!.total
    const fogo = c.poderes.find((p) => p.poder.id === 'fogo')!
    expect(fogo.caminho?.id).toBe('dom')
    expect(fogo.pericia).toBe('conviccao')
    expect(per('conviccao')).toBe(30)     // 1 + 29, sem bônus do poder
    expect(c.poderes.find((p) => p.poder.id === 'simpatia')!.pericia).toBe('arcanismo')
  })
  it('as regras do nível entram em cada nível, e o próprio nível vence', () => {
    const c = calcular(magia, ficha({ simpatia: { nivel: 2, caminho: 'estudo' } }))
    const p = c.poderes[0]
    expect(p.niveis.map((n) => [n.energia, n.grau_minimo])).toEqual([[3, 'parcial'], [6, 'moderado']])
  })
  it('teto por fórmula: floor(Convicção ÷ 10), com aviso acima dele', () => {
    const c = calcular(magia, ficha({ fogo: { nivel: 4, caminho: 'dom' } }))
    expect(c.poderes[0].teto).toBe(3)
    expect(c.poderes[0].aviso).toContain('Acima do nível máximo (3)')
    const ok = calcular(magia, ficha({ fogo: { nivel: 3, caminho: 'dom' } }))
    expect(ok.poderes[0].aviso ?? '').not.toContain('Acima')
  })
  it('caminho que falta ou que o campo não aceita vira aviso', () => {
    const c = calcular(magia, ficha({ fogo: 1, simpatia: { nivel: 1, caminho: 'dom' } }))
    expect(c.poderes.find((p) => p.poder.id === 'fogo')!.aviso).toContain('Escolha o caminho')
    expect(c.poderes.find((p) => p.poder.id === 'simpatia')!.aviso).toContain('não aceita')
  })
  it('o teste extra do nível 5 traz o lembrete com a conta feita', () => {
    const c = calcular(magia, ficha({ fogo: { nivel: 5, caminho: 'dom' } }, { pericias: { combate: 14, conviccao: 60 } }))
    const vida = c.totais.CON
    expect(c.poderes[0].atual?.teste_extra).toEqual({ pericia: 'conviccao', falha: `Dano agravado à cabeça: ${vida * 5}` })
  })
  it('a escolha com substitui tira o traço do antecedente; é opcional', () => {
    const sem = calcular(magia, ficha({}))
    expect(sem.origem.tracos.map((t) => t.traco.id)).toContain('disciplina_fileira')
    const com = calcular(magia, ficha({}, { escolhas: { ...exemplo.escolhas, 'posicao/arcano': ['dom_arcano'] } }))
    const ids = com.origem.tracos.map((t) => t.traco.id)
    expect(ids).toContain('dom_arcano')
    expect(ids).not.toContain('disciplina_fileira')
    expect(sem.pendentes).toBe(com.pendentes)   // deixar a opcional em branco não conta como pendente
  })
})

describe('Caminhos que exigem traço e Dom restrito à origem', () => {
  const base = structuredClone(aerthe)
  const rp = base.regras_poderes!
  const sis: typeof aerthe = {
    ...base,
    regras_poderes: { ...rp, caminhos: rp.caminhos!.map((c) =>
      c.id === 'dom' ? { ...c, exige_traco: ['dom_arcano'], restrito: true } : { ...c, exige_traco: ['estudo_arcano'] }) },
    culturas: base.culturas!.map((c) => c.id === 'orc_estepes' ? { ...c, poderes_caminho: { dom: ['zourgia', 'fitourgia'] } } : c),
    tracos: [...(base.tracos ?? []), { id: 'familia_arcana', nome: 'Família arcana', poderes_caminho: { dom: ['*'] } }],
  }
  const ficha = (poderes: Ficha['poderes'], escolha?: string, extra: Partial<Ficha> = {}): Ficha => ({
    ...structuredClone(exemplo), pericias: { combate: 14, conviccao: 29, arcanismo: 10 }, poderes,
    escolhas: { ...exemplo.escolhas, ...(escolha ? { 'posicao/arcano': [escolha] } : {}) }, ...extra })
  const aviso = (c: ReturnType<typeof calcular>, id: string) => c.poderes.find((p) => p.poder.id === id)?.aviso ?? ''

  it('o pacote de teste valida', () => {
    expect(validar(sis).erros).toEqual([])
  })
  it('sem o traço do caminho, aviso', () => {
    const c = calcular(sis, ficha({ zourgia: { nivel: 1, caminho: 'dom' }, simpatia: { nivel: 1, caminho: 'estudo' } }))
    expect(aviso(c, 'zourgia')).toContain('exige o traço Dom arcano')
    expect(aviso(c, 'simpatia')).toContain('exige o traço Estudo arcano')
  })
  it('com o traço (da escolha do antecedente) e o campo da cultura, sem aviso', () => {
    const c = calcular(sis, ficha({ zourgia: { nivel: 1, caminho: 'dom' } }, 'dom_arcano'))
    expect(aviso(c, 'zourgia')).toBe('')
    expect(c.origem.poderesCaminho.dom.map((x) => x.poder)).toEqual(['zourgia', 'fitourgia'])
  })
  it('pelo Dom, campo fora da lista da origem vira aviso; pelo Estudo, não', () => {
    const c = calcular(sis, ficha({ piriurgia: { nivel: 1, caminho: 'dom' } }, 'dom_arcano'))
    expect(aviso(c, 'piriurgia')).toMatch(/sua origem não dá Piriurgia \(dá Zourgia, Fitourgia\)/)
    const e = calcular(sis, ficha({ piriurgia: { nivel: 1, caminho: 'estudo' } }, 'estudo_arcano'))
    expect(aviso(e, 'piriurgia')).toBe('')
  })
  it('as camadas somam, e "*" libera qualquer campo', () => {
    const c = calcular(sis, ficha({ piriurgia: { nivel: 1, caminho: 'dom' } }, 'dom_arcano', { tracos_comprados: { familia_arcana: 0 } }))
    expect(aviso(c, 'piriurgia')).toBe('')
  })
  it('o validar acusa traço, caminho e poder que não existem', () => {
    const ruim: typeof aerthe = {
      ...sis,
      regras_poderes: { ...sis.regras_poderes, caminhos: sis.regras_poderes!.caminhos!.map((c) => ({ ...c, exige_traco: ['nada'] })) },
      culturas: sis.culturas!.map((c) => c.id === 'orc_estepes' ? { ...c, poderes_caminho: { sonho: ['zourgia'], dom: ['voo'] } } : c),
    }
    const e = validar(ruim).erros.join('\n')
    expect(e).toContain("exige o traço 'nada'")
    expect(e).toContain("caminho 'sonho'")
    expect(e).toContain("poder 'voo'")
  })
})

describe('Implantes: seção própria, marcas e contador preso', () => {
  // O pacote ainda não traz a regra: o teste a acrescenta como a frente do Cybervamp vai acrescentar.
  const vampiros = ['casa_drakul', 'linhagem_karnstein', 'os_orlok', 'os_varcolac', 'casa_mammon', 'os_sem_reflexo', 'os_letargicos']
  const cv: typeof cyber = {
    ...cyber,
    implantes: { de: vampiros, contador: 'vontade', custo: 1, marca_antes: 'Antes do Abraço', para: 'para_no_abraco' },
    tracos: (cyber.tracos ?? []).map((t) =>
      t.id === 'implante_ancorado' ? { ...t, implantes: { ancorados: 1 } }
      : t.id === 'rejeicao_violenta' ? { ...t, implantes: { custo: 2 } } : t),
  }
  const com = (equip: Ficha['equipamento'], extra: Partial<Ficha> = {}, base: Ficha = mara): Ficha =>
    ({ ...structuredClone(base), equipamento: [...(base.equipamento ?? []), ...(equip ?? [])], ...extra })
  const vontade = (f: Ficha, s = cv) => calcular(s, f).contadores.find((c) => c.contador.id === 'vontade')!
  const maxBase = vontade(mara).max

  it('o pacote com a regra valida, e o validar acusa a regra errada', () => {
    expect(validar(cv).erros).toEqual([])
    const ruim: typeof cyber = { ...cv, implantes: { contador: 'nada', custo: -1 },
      tracos: [{ id: 'x', nome: 'X', implantes: { custo: 'dois' as never, outro: 1 } as never }] }
    const e = validar(ruim).erros.join('\n')
    for (const trecho of ["implantes.contador cita 'nada'", 'implantes.custo precisa', "diga em 'de'", 'implantes.custo precisa ser', 'implantes.outro não existe'])
      expect(e).toContain(trecho)
  })
  it('lista os implantes à parte, com o lugar do corpo', () => {
    const c = calcular(cv, com([{ item: 'olhos_ciberneticos', equipado: true }, { item: 'pernas_ciberneticas', equipado: true }]))
    expect(c.implantes.lista.map((i) => [i.item.id, i.onde])).toEqual([['olhos_ciberneticos', 'Cabeça'], ['pernas_ciberneticas', 'Pernas']])
  })
  it('num vampiro, cada implante depois do Abraço prende 1 de Vontade; antes do Abraço, não', () => {
    const f = com([{ item: 'olhos_ciberneticos', equipado: true }, { item: 'interface_neural', equipado: true, antes: true }])
    const c = calcular(cv, f)
    expect(c.implantes).toMatchObject({ marcas: true, presos: 1, custo: 1 })
    expect(vontade(f)).toMatchObject({ max: maxBase - 1, preso: 1 })
    // o pacote real do Cybervamp já tem a regra; sem ela (numa cópia), nada fica preso
    expect(calcular(cyber, f).implantes).toMatchObject({ marcas: true, presos: 1 })
    const semRegra = { ...structuredClone(cyber), implantes: undefined }
    expect(calcular(semRegra, f).implantes).toMatchObject({ marcas: false, presos: 0 })
    expect(vontade(f, semRegra).max).toBe(maxBase)
  })
  it('mortais e cyberdroids não prendem Vontade nem têm as marcas', () => {
    const m: Ficha = { ...com([{ item: 'olhos_ciberneticos', equipado: true, antes: true }]), poderes: {},
      ficha: { ...mara.ficha, especie: 'mortal', subespecie: 'comum' } }
    const c = calcular(cv, m)
    expect(c.implantes).toMatchObject({ marcas: false, presos: 0 })
    expect(c.implantes.lista[0]).toMatchObject({ antes: false, funciona: true })
  })
  it('Implante Ancorado zera um implante; o segundo ancorado dá aviso e prende', () => {
    const dois = [{ item: 'olhos_ciberneticos', equipado: true, ancorado: true }, { item: 'smartlink', equipado: true, ancorado: true }]
    const sem = calcular(cv, com(dois))
    expect(sem.implantes).toMatchObject({ ancorados: 0, presos: 2 })
    expect(sem.implantes.avisos).toHaveLength(2)
    const f = com(dois, { tracos_comprados: { ...mara.tracos_comprados, implante_ancorado: 3 } })
    const c = calcular(cv, f)
    expect(c.implantes).toMatchObject({ ancorados: 1, presos: 1 })
    expect(c.implantes.avisos).toEqual(['Smartlink: marcado como ancorado, mas os traços só ancoram 1'])
    // comprado duas vezes (custo 6): ancora os dois
    expect(calcular(cv, com(dois, { tracos_comprados: { ...mara.tracos_comprados, implante_ancorado: 6 } })).implantes.presos).toBe(0)
  })
  it('Rejeição Violenta dobra o custo', () => {
    const f = com([{ item: 'olhos_ciberneticos', equipado: true }, { item: 'smartlink', equipado: true }],
      { tracos_comprados: { ...mara.tracos_comprados, rejeicao_violenta: -2 } })
    expect(calcular(cv, f).implantes).toMatchObject({ custo: 2, presos: 4 })
    expect(vontade(f).max).toBe(Math.max(0, maxBase - 4))
  })
  it('para_no_abraco: parado num vampiro, salvo reativado; parado não soma o MP', () => {
    const braco = { id: 'proprio-braco', nome: 'Braço vivo', tipo: 'implante', onde: 'Braço', para_no_abraco: true, mp_bonus: 1, sem_fadiga: true }
    const f = com([{ item: 'bomba_de_adrenalina', equipado: true }, { item: 'proprio-braco', equipado: true }], { itens_proprios: [braco] })
    const c = calcular(cv, f)
    expect(c.implantes.lista.map((i) => [i.item.id, i.para, i.funciona])).toEqual([['bomba_de_adrenalina', true, false], ['proprio-braco', true, false]])
    const ligado = structuredClone(f)
    ligado.equipamento!.at(-1)!.funcionando = true
    expect(calcular(cv, ligado).mp).toBeCloseTo(c.mp + 1)
  })
  it('a Vontade presa não passa do mínimo', () => {
    const muitos = Array.from({ length: 40 }, () => ({ item: 'radio_subvocal', equipado: true }))
    expect(vontade(com(muitos))).toMatchObject({ max: 0, atual: 0 })
  })
})

describe('Recursos do Cybervamp: origens, grupos de traços, testes e estados', () => {
  // O pacote do Cybervamp já traz a origem Mortal (Comum, Caçador, Carniçal), os contadores e as
  // Disciplinas só para vampiros, o grupo de Antecedentes e o Teste contra a Besta.
  const cv: typeof cyber = cyber
  const mortal = (sub: string, extra: Partial<Ficha> = {}): Ficha =>
    ({ ...structuredClone(mara), ficha: { ...mara.ficha, especie: 'mortal', subespecie: sub }, ...extra })

  it('o pacote de teste valida', () => {
    expect(validar(cv).erros).toEqual([])
  })
  it('o validar acusa origens, estados, testes e grupos errados', () => {
    const ruim: typeof cyber = { ...cv,
      contadores: [{ id: 'x', nome: 'X', de: ['ninguem'], estados: { 1: { efeito: 'sem nome' } as never } }],
      testes: [{ id: 't', nome: 'T', nivel: 'NADA + 1', falha_se: 'FOME >=', texto_falha: '{ZZ}' }],
      regras_tracos: { grupos: [{ id: 'g', nome: 'G', categorias: ['Antecedentes'], pontos: 5 }, { id: 'h', nome: 'H', categorias: ['Antecedentes'], pontos: 5 }] },
    }
    const e = validar(ruim).erros.join('\n')
    for (const trecho of ["origem 'ninguem'", 'estado 1: falta o nome', 'Teste t, nivel', 'Teste t, falha_se', 'Teste t, texto_falha', "categoria 'Antecedentes' já está"])
      expect(e).toContain(trecho)
  })
  it('comparações nas fórmulas dão 1 ou 0', () => {
    expect(avaliar('FOME >= 4', { FOME: 4 })).toBe(1)
    expect(avaliar('FOME >= 4', { FOME: 3 })).toBe(0)
    expect(avaliar('(A > 1) + (A != 2)', { A: 3 })).toBe(2)
  })
  it('contador de outra origem some e vale 0 nas fórmulas', () => {
    const v = calcular(cv, mara)
    expect(v.contadores.map((c) => c.contador.id)).toContain('fome')
    const m = calcular(cv, mortal('comum', { poderes: {} }))
    expect(m.contadores.map((c) => c.contador.id)).toEqual(['vontade', 'atencao', 'xp'])
    expect(m.erros).toEqual([])
  })
  it('poderes: mortal não tem Disciplinas; o carniçal pode ter Potência', () => {
    const m = calcular(cv, mortal('comum'))
    expect(m.poderes.find((p) => p.poder.id === 'furia')!.aviso).toContain('Sua origem não pode ter Fúria')
    const c = calcular(cv, mortal('carnical', { poderes: { potencia: 1, furia: 1 } }))
    expect(c.poderes.find((p) => p.poder.id === 'potencia')!.aviso ?? '').not.toContain('origem')
    expect(c.poderes.find((p) => p.poder.id === 'furia')!.aviso).toContain('Sua origem não pode')
    expect(calcular(cv, mara).poderes.every((p) => !(p.aviso ?? '').includes('Sua origem'))).toBe(true)
  })
  it('Antecedentes têm total próprio; pontos_tracos da origem somam ao geral', () => {
    // a ficha de exemplo já gasta os 7 de Antecedentes: aqui, só Aliados 3 e Contatos 2
    const semAntecedentes = Object.fromEntries(Object.entries(mara.tracos_comprados ?? {})
      .filter(([id]) => !['aliados', 'contatos', 'fama', 'influencia', 'lacaios', 'mentor', 'rebanho', 'recursos', 'refugio'].includes(id)))
    const f: Ficha = { ...structuredClone(mara), tracos_comprados: { ...semAntecedentes, aliados: 3, contatos: 2 } }
    const c = calcular(cv, f)
    expect(c.tracosComprados).toMatchObject({ gastos: 5, disponiveis: 9, passou: false })   // 7 + 2 do Defeito
    expect(c.tracosComprados.grupos).toEqual([{ id: 'antecedentes', nome: 'Antecedentes', gastos: 5, ganhos: 0, disponiveis: 7, passou: false }])
    expect(calcular(cv, mortal('comum')).tracosComprados.disponiveis).toBe(16)   // 7 + 7 do Comum + 2 do Defeito
    expect(calcular(cv, mortal('cacador')).tracosComprados.disponiveis).toBe(13)   // 7 + 4 do Caçador + 2
    const muito = calcular(cv, { ...f, tracos_comprados: { aliados: 5, contatos: 5, fama: 5, influencia: 1 } })
    expect(muito.tracosComprados.grupos[0].passou).toBe(true)
  })
  it('estado do contador com efeito e limite de nível dos poderes', () => {
    const c3 = calcular(cv, mara)   // Fome 3
    expect(c3.contadores.find((c) => c.contador.id === 'fome')).toMatchObject({ estado: 'Faminto', efeito: 'Desvantagem em testes sociais com mortais' })
    expect(c3.limitePoderes).toBeUndefined()
    const c5 = calcular(cv, { ...structuredClone(mara), estado: { ...mara.estado, contadores: { fome: 3 } } })
    expect(c5.limitePoderes).toEqual({ nivel: 2, motivo: 'Fome 5 (Voraz)' })
    expect(calcular(cyber, mara).contadores.find((c) => c.contador.id === 'fome')!.estado).toMatch(/^Faminto/)   // formato antigo
  })
  it('cyberdroid jogável: bônus, traços da origem e nada de Fome', () => {
    const f: Ficha = { ...structuredClone(mara), poderes: {}, ficha: { ...mara.ficha, especie: 'cyberdroid', subespecie: 'mecanica' } }
    const c = calcular(cv, f)
    expect(c.erros).toEqual([])
    expect(c.totais).toMatchObject({ FOR: 16, INT: 10, CAR: 7 })          // +2 FOR, +2 INT, −2 CAR
    expect(c.origem.tracos.map((t) => t.traco.id)).toEqual(expect.arrayContaining(['hackeavel', 'numero_de_serie', 'corpo_sintetico']))
    expect(c.contadores.map((x) => x.contador.id)).toEqual(['vontade', 'atencao', 'xp'])
    expect(c.testes).toEqual([])
  })
  it('teste contra a Besta: nível por fórmula e texto só quando falha_se é verdadeiro', () => {
    const c3 = calcular(cv, mara)
    const virtude = c3.contadores.find((c) => c.contador.id === 'virtude')!.atual
    expect(c3.testes).toEqual([expect.objectContaining({ nivel: virtude, textoFalha: undefined })])
    const c4 = calcular(cv, { ...structuredClone(mara), estado: { ...mara.estado, contadores: { fome: 2, macula: 2 } } })
    expect(c4.testes[0]).toMatchObject({ nivel: virtude - 10 })
    expect(c4.testes[0].textoFalha).toMatch(/^Frenesi de fome/)
    expect(calcular(cv, mortal('comum')).testes).toEqual([])
  })
})

describe('Geração, mínimos de traço pela origem e custos por nível', () => {
  const base = structuredClone(cyber)
  const G = (valor: number, a: number, ma: number, p: number, mp: number, q: number, an: number, nv: number) =>
    ({ valor, nome: `${valor}ª`, pontos_atributos: a, maximo_atributo: ma, pontos_pericias: p, maximo_pericia: mp,
       pontos_tracos: q, grupos: { antecedentes: an }, niveis_poderes: nv })
  const cv: typeof cyber = {
    ...base,
    geracoes: { rotulo: 'Geração', padrao: 7, niveis: [G(7, 40, 25, 120, 25, 7, 7, 0), G(6, 45, 29, 150, 30, 9, 9, 1), G(1, 70, 50, 350, 75, 21, 21, 6)] },
    // só as gerações 7, 6 e 1 existem aqui: as listas de geração do pacote real (ex.: cyberdroid 5 a 7) saem
    especies: base.especies!.map((e) => e.id === 'mortal' ? { ...e, geracoes: [7] } : { ...e, geracoes: undefined }),
    posicoes: base.posicoes!.map((p) => p.id === 'alto_executivo' ? { ...p, tracos_minimos: { recursos: 3 } } : p),
    tracos: base.tracos!.map((t) => t.categoria === 'Antecedentes' ? { ...t, custos_por_nivel: [1, 2, 3, 4, 6] } : t),
  }
  const ficha = (cab: Partial<Ficha['ficha']>, extra: Partial<Ficha> = {}): Ficha =>
    ({ ...structuredClone(mara), ...extra, ficha: { ...mara.ficha, ...cab } })
  const forca = (c: ReturnType<typeof calcular>) => c.atributos.find((l) => l.id === 'FOR')!

  it('o pacote de teste valida', () => {
    expect(validar(cv).erros).toEqual([])
  })
  it('máximo de atributo pela geração vale para a caixa (base + pontos), sem o bônus da origem', () => {
    const f50 = ficha({ geracao: 1 }, { atributos: { ...mara.atributos, FOR: 50 } })   // 1ª: até 50
    expect(forca(calcular(cv, f50))).toMatchObject({ valor: 50, total: 52, aviso: undefined })
    const f25 = ficha({}, { atributos: { ...mara.atributos, FOR: 25 } })               // 7ª: 25 na caixa, 27 com o clã
    expect(forca(calcular(cv, f25))).toMatchObject({ valor: 25, total: 27, aviso: undefined })
    const f26 = ficha({}, { atributos: { ...mara.atributos, FOR: 26 } })
    expect(forca(calcular(cv, f26)).aviso).toBe('Acima do máximo (25)')
  })
  it('compra: os pontos gastos são o que passa da base em cada atributo', () => {
    const base = Object.fromEntries(cv.atributos.map((a) => [a.sigla, 5]))
    const c = calcular(cv, ficha({}, { atributos: { ...base, FOR: 15, AGI: 12 } }))
    expect(c.criacao.compra).toEqual({ base: 5, pontos: 40, gastos: 17 })
    expect(c.atributos.find((a) => a.id === 'AGI')?.valor).toBe(12)
  })
  it('a geração troca os pontos de criação, de traços e de grupos', () => {
    const c = calcular(cv, ficha({ geracao: 6 }))
    expect(c.criacao).toMatchObject({ pontosAtributos: 45, pontosPericias: 150, maximoPericia: 30, maximoAtributo: 29 })
    expect(c.criacao.niveisPoderes).toEqual({ gratis: 1, usados: 1 })   // Fúria 2: 1 nível acima do inicial
    expect(c.tracosComprados.disponiveis).toBe(9 + Math.min(c.tracosComprados.ganhos, 7))
    expect(c.tracosComprados.grupos[0].disponiveis).toBe(9)
    expect(calcular(cv, ficha({})).criacao.geracao?.valor).toBe(7)
  })
  it('mortal da 6ª geração recebe aviso; da 7ª, não', () => {
    expect(calcular(cv, ficha({ especie: 'mortal', geracao: 6 })).criacao.avisos.join()).toContain('só pode ser da Geração 7')
    expect(calcular(cv, ficha({ especie: 'mortal', geracao: 7 })).criacao.avisos.join()).not.toContain('só pode')
  })
  it('o máximo de perícia vale para o valor (a base 1 mais os pontos): 24 pontos dão 25, 25 pontos passam', () => {
    expect(calcular(cv, ficha({}, { pericias: { ...mara.pericias, combate: 24 } })).criacao.avisos).toEqual([])
    const c = calcular(cv, ficha({}, { pericias: { ...mara.pericias, combate: 25 } }))
    expect(c.criacao.avisos).toContain('Combate: 26, máximo 25 na criação')
    expect(c.pericias.find((p) => p.id === 'combate')?.valor).toBe(26)
    expect(calcular(cv, ficha({ geracao: 6 }, { pericias: { ...mara.pericias, combate: 26 } })).criacao.avisos).toEqual([])
  })
  it('perícias: os pontos gastos são a soma do que passa da base', () => {
    const c = calcular(cv, ficha({}, { pericias: { combate: 10, mira: 5 } }))
    expect(c.criacao.periciasGastos).toBe(15)
  })
  it('Alto executivo sem Recursos recebe aviso; com Recursos 3 (custo 3), não', () => {
    const sem = calcular(cv, ficha({ posicao: 'alto_executivo' }, { tracos_comprados: {} }))
    expect(sem.tracosComprados.avisos).toEqual(['Alto executivo pede Recursos 3 ou mais'])
    const com = calcular(cv, ficha({ posicao: 'alto_executivo' }, { tracos_comprados: { recursos: 3 } }))
    expect(com.tracosComprados.avisos).toEqual([])
  })
  it('Antecedente com custo 5 recebe aviso; com 6, é o nível 5', () => {
    const c5 = calcular(cv, ficha({}, { tracos_comprados: { aliados: 5 } }))
    expect(c5.tracosComprados.avisos).toEqual(['Aliados: o custo 5 não é um nível (1, 2, 3, 4, 6)'])
    const c6 = calcular(cv, ficha({}, { tracos_comprados: { aliados: 6 } }))
    expect(c6.tracosComprados.avisos).toEqual([])
    expect(nivelDoTraco(cv.tracos!.find((t) => t.id === 'aliados'), 6)).toBe(5)
    expect(c6.tracosComprados.grupos[0].gastos).toBe(6)
  })
  it('o validar acusa geração, grupo, custos e mínimos errados', () => {
    const ruim: typeof cyber = { ...cv,
      geracoes: { padrao: 9, niveis: [G(7, 40, 25, 120, 25, 7, 7, 0), { valor: 7, nome: 'de novo', grupos: { nada: 1 } }] },
      especies: cv.especies!.map((e) => e.id === 'mortal' ? { ...e, geracoes: [3] } : e),
      tracos: cv.tracos!.map((t) => t.id === 'aliados' ? { ...t, custos_por_nivel: [1, 3, 2] } : t),
      posicoes: cv.posicoes!.map((p) => p.id === 'elite' ? { ...p, tracos_minimos: { recursos: 9, nao_existe: 1 } } : p),
    }
    const e = validar(ruim).erros.join('\n')
    for (const t of ['Geração 7: repetida', "grupo de traços 'nada'", 'a padrão (9)', 'a geração 3 não existe',
                     'custos_por_nivel precisa crescer', 'pede Recursos 9, mas ele só vai até 5', "traço 'nao_existe'"])
      expect(e).toContain(t)
  })
})

describe('Teto de perícia pelo atributo', () => {
  const comTeto = <T extends typeof cyber>(s: T): T => ({ ...s, criacao: { ...s.criacao, pericias: { ...s.criacao.pericias, teto_atributo: 5 } } })
  // o pacote do Cybervamp já liga o teto (5) e Combate = FOR/AGI; semTeto é uma cópia sem o campo
  const cv = comTeto({ ...structuredClone(cyber),
    pericias: cyber.pericias.map((p) => p.id === 'combate' ? { ...p, atributos: ['FOR', 'AGI'] } : p) })
  const semTeto: typeof cyber = { ...structuredClone(cyber),
    criacao: { ...cyber.criacao, pericias: { ...cyber.criacao.pericias, teto_atributo: undefined } } }
  const per = (c: ReturnType<typeof calcular>, id: string) => c.pericias.find((l) => l.id === id)!

  it('sem teto_atributo no pacote, não há teto', () => {
    expect(per(calcular(semTeto, mara), 'combate').teto).toBeUndefined()
  })
  it('as fichas de exemplo ficam dentro do teto', () => {
    expect(calcular(cv, mara).pericias.filter((l) => l.aviso)).toEqual([])
    expect(calcular(comTeto(structuredClone(aerthe)), exemplo).pericias.filter((l) => l.aviso)).toEqual([])
  })
  it('teto = maior atributo ligado × 5; os pontos e a origem contam', () => {
    const c = calcular(cv, mara)
    const int = c.atributos.find((l) => l.id === 'INT')!.total
    expect(per(c, 'investigacao').teto).toBe(int * 5)
    const f = { ...structuredClone(mara), pericias: { ...mara.pericias, investigacao: int * 5 } }   // 1 + pontos = teto + 1
    expect(per(calcular(cv, f), 'investigacao').aviso).toBe(`Acima do teto (${int * 5})`)
    const forAgi = Math.max(...['FOR', 'AGI'].map((a) => c.atributos.find((l) => l.id === a)!.total))
    expect(per(c, 'combate').teto).toBe(forAgi * 5)
  })
  it('o bônus de poder não conta contra o teto, e o teto para no nível máximo', () => {
    const c = calcular(cv, { ...structuredClone(mara), poderes: { furia: 5 } })   // Fúria soma em Combate
    expect(per(c, 'combate').aviso).toBeUndefined()
    const forte = calcular(cv, { ...structuredClone(mara), atributos: { ...mara.atributos, FOR: 23, AGI: 23 } })
    expect(per(forte, 'combate').teto).toBe(100)
  })
  it('o validar recusa teto_atributo que não é número positivo', () => {
    const ruim = { ...cv, criacao: { ...cv.criacao, pericias: { ...cv.criacao.pericias, teto_atributo: 0 } } }
    expect(validar(ruim).erros).toContain('criacao.pericias.teto_atributo precisa ser um número maior que 0')
  })
})

describe('Descanso', () => {
  it('um traço soma contadores aos da origem ao despertar (Sede Constante: Fome +2)', () => {
    const cv = structuredClone(cyber)
    cv.tracos!.find((t) => t.id === 'sede_constante')!.descanso = { contadores: { fome: 1 } }
    const f = structuredClone(mara)
    delete f.tracos_comprados!.sede_de_inocencia
    f.tracos_comprados!.sede_constante = -2
    expect(validar(cv).erros).toEqual([])
    const fome = calcular(cv, f).contadores.find((c) => c.contador.id === 'fome')!
    const r = descansar(cv, f, { horas: 8, condicao: true })
    expect(r.contadores.fome).toBe(Math.min(fome.max, fome.atual + 2))
    expect(r.multiplicador).toBe(1)
    // sem o traço, só o +1 da origem
    expect(descansar(cv, mara, { horas: 8, condicao: true }).contadores.fome).toBe(Math.min(fome.max, fome.atual + 1))
  })
  it('a validação do descanso de um traço: contador que existe, número, e multiplicador ou contadores', () => {
    const cv = structuredClone(cyber)
    const t = cv.tracos!.find((x) => x.id === 'sede_constante')!
    t.descanso = { contadores: { sangue: 1 } }
    expect(validar(cv).erros).toContain("Traço sede_constante: descanso.contadores cita 'sangue', que não é um contador")
    t.descanso = {} as never
    expect(validar(cv).erros).toContain('Traço sede_constante: descanso precisa de multiplicador ou de contadores')
    t.descanso = { multiplicador: -1 }
    expect(validar(cv).erros).toContain('Traço sede_constante: descanso.multiplicador precisa ser um número de 0 para cima')
  })

  const comDano = (extra: Partial<Ficha> = {}): Ficha => ({ ...structuredClone(mara), ...extra,
    estado: { dano: { tronco: 300, cabeca: 40 }, agravado: { braco_e: 100 }, energia_gasta: 0 } })
  const vigor = calcular(cyber, mara).totais.VIG

  it('sem regra da origem vale a do Core: VIDA por hora em cada parte; o agravado não sara', () => {
    // o Cybervamp tem regra própria para os vampiros (completo, no sepulcro); aqui, uma cópia com a do Core
    expect(regraDescanso(cyber, mara)?.regra.modo).toBe('completo')
    const nucleo = { ...structuredClone(cyber), descanso: { modo: 'por_hora' as const, formula: 'VIDA' } }
    expect(regraDescanso(nucleo, mara)?.regra.modo).toBe('por_hora')
    const r = descansar(nucleo, comDano(), { horas: 2 })
    expect(r.curado).toEqual({ tronco: Math.min(300, vigor * 2), cabeca: Math.min(40, vigor * 2) })
    expect(r.ficha.estado?.agravado).toEqual({ braco_e: 100 })
    expect(r.ficha.estado?.dano?.tronco ?? 0).toBe(Math.max(0, 300 - vigor * 2))
    expect(descansar(nucleo, { ...comDano(), estado: { ...comDano().estado, energia_gasta: 12 } }, { horas: 1 }).ficha.estado?.energia_gasta).toBe(0)
  })

  it('completo com condição: sem marcar não cura; marcando, cura todo o dano comum e a Fome sobe ao despertar', () => {
    const cv = structuredClone(cyber)
    const esp = cv.especies!.find((e) => e.id === mara.ficha.especie)!
    esp.descanso = { modo: 'completo', condicao: 'Dormiu no sepulcro', contadores: { fome: 1 } }
    const sem = descansar(cv, comDano(), { horas: 8 })
    expect(sem.curado).toEqual({})
    const com = descansar(cv, comDano(), { horas: 8, condicao: true })
    expect(com.curado).toEqual({ tronco: 300, cabeca: 40 })
    expect(com.ficha.estado?.dano).toEqual({})
    const fome = calcular(cv, comDano()).contadores.find((c) => c.contador.id === 'fome')!
    expect(com.contadores.fome).toBe(Math.min(fome.max, fome.atual + 1))
    expect(calcular(cv, com.ficha).contadores.find((c) => c.contador.id === 'fome')!.atual).toBe(com.contadores.fome)
  })

  it('recarga não cura; traços cortam pela metade ou zeram, salvo a ressalva marcada', () => {
    const cv = structuredClone(cyber)
    const esp = cv.especies!.find((e) => e.id === mara.ficha.especie)!
    esp.descanso = { modo: 'recarga' }
    expect(descansar(cv, comDano(), { horas: 8 }).curado).toEqual({})

    esp.descanso = { modo: 'completo' }
    const traco = mara.tracos_comprados ? Object.keys(mara.tracos_comprados)[0] : undefined
    expect(traco).toBeDefined()
    const t = cv.tracos!.find((x) => x.id === traco)!
    t.descanso = { multiplicador: 0.5 }
    expect(descansar(cv, comDano(), { horas: 8 }).curado).toEqual({ tronco: 150, cabeca: 20 })
    t.descanso = { multiplicador: 0, salvo_se: 'Terra natal no sepulcro' }
    expect(descansar(cv, comDano(), { horas: 8 }).curado).toEqual({})
    expect(descansar(cv, comDano(), { horas: 8, ressalvas: [t.id] }).curado).toEqual({ tronco: 300, cabeca: 40 })
  })
})

describe('Assets: NPCs do cenário', () => {
  it('o Core traz o NPC de exemplo, marcado com a origem; os cenários que herdam não', () => {
    const core = resolver('sarp-core', catalogo)
    expect(core.assets?.npcs?.map((n) => [n.id, n.origem])).toEqual([['exemplo_guarda_veterano', 'sarp-core']])
    // o Aerthe tem NPCs próprios: nenhum vem do Core
    expect((aerthe.assets?.npcs ?? []).filter((n) => n.origem !== 'aerthe')).toEqual([])
    expect((aerthe.assets?.npcs ?? []).length).toBeGreaterThan(0)
    // o Cybervamp também tem os seus: nenhum vem do Core
    expect((cyber.assets?.npcs ?? []).filter((n) => n.origem !== 'cybervamp-2277')).toEqual([])
    expect((cyber.assets?.npcs ?? []).length).toBeGreaterThan(0)
  })
  it('os módulos do pacote somam os NPCs deles; o pacote pode mudar um NPC do módulo pelo id', () => {
    const npc = (id: string, nome: string, extra = {}) => ({ id, grupo: 'Vila', ficha: { ficha: { nome }, atributos: {} }, ...extra })
    const cat = new Map(catalogo)
    cat.set('mod-vila', { pacote: { id: 'mod-vila', nome: 'Vila', tipo: 'modulo', requer: 'sarp-core' },
      assets: { npcs: [npc('ferreiro', 'Ferreiro'), npc('padre', 'Padre')] } } as unknown as Pacote)
    cat.set('cen-teste', { pacote: { id: 'cen-teste', nome: 'Teste', tipo: 'cenario', herda: 'sarp-core', modulos: ['mod-vila'] },
      assets: { npcs: [npc('padre', 'Padre Anselmo', { papel: 'O padre da vila' }), npc('rei', 'Rei')] } } as unknown as Pacote)
    const s = resolver('cen-teste', cat)
    expect(s.assets?.npcs?.map((n) => [n.id, n.ficha.ficha.nome, n.origem])).toEqual([
      ['ferreiro', 'Ferreiro', 'mod-vila'], ['padre', 'Padre Anselmo', 'cen-teste'], ['rei', 'Rei', 'cen-teste'],
    ])
  })
  it('a validação confere as referências da ficha', () => {
    const core = resolver('sarp-core', catalogo)
    const ruim = { ...core, assets: { npcs: [
      { id: 'a', ficha: { ficha: { nome: 'A', sistema: 'outro', especie: 'dragao' }, atributos: { XYZ: 3 }, pericias: { voar: 5 },
        equipamento: [{ item: 'espada_magica' }] } },
      { id: 'a', ficha: { ficha: { nome: 'A de novo' }, atributos: {} } },
      { id: 'b', ficha: { ficha: {}, atributos: {} } },
    ] } } as unknown as typeof core
    const { erros, avisos } = validar(ruim)
    expect(erros).toEqual(expect.arrayContaining([
      "NPC do cenário a: espécie 'dragao' não existe",
      "NPC do cenário a: atributo 'XYZ' não existe",
      "NPC do cenário a: perícia 'voar' não existe",
      "NPC do cenário a: item 'espada_magica' não existe",
      'NPC do cenário a: id repetido',
      "NPC do cenário b: a ficha precisa de 'ficha: {nome: …}'",
    ]))
    expect(avisos).toContain("NPC do cenário a: 'sistema' na ficha é ignorado (vale o da mesa)")
    expect(validar(core).erros).toEqual([])
  })
  it('a ficha do NPC calcula como a de qualquer personagem', () => {
    const core = resolver('sarp-core', catalogo)
    const n = core.assets!.npcs![0]
    const c = calcular(core, { ...n.ficha, ficha: { ...n.ficha.ficha, sistema: 'sarp-core' } } as Ficha)
    expect(c.pericias.find((p) => p.id === 'combate')?.total).toBe(20)
  })
})

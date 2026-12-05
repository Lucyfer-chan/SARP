import { describe, expect, it } from 'vitest'
import { centroDaCasa, mapaNovo, type Mapa, type Parede, type Token } from './geometria'
import { acharCaminho, planejarMovimento, prepararTerreno, segmentosSeTocam, vizinhas } from './movimento'

const parede = (a: [number, number], b: [number, number], extra: Partial<Parede> = {}): Parede =>
  ({ id: `${a}-${b}`, a, b, tipo: 'parede', espessura: 2, ...extra })
const token = (x: number, y: number, extra: Partial<Token> = {}): Token =>
  ({ id: 't1', x, y, nome: 'Mara', cor: '#c33', tamanho: 1, npc: false, ...extra })
const quadrado = (extra: Partial<Mapa> = {}): Mapa => ({ ...mapaNovo('Teste', { tipo: 'quadrado', colunas: 10, linhas: 10 }), ...extra })

describe('segmentos', () => {
  it('cruzam, encostam ou não', () => {
    expect(segmentosSeTocam([0, 0], [2, 2], [0, 2], [2, 0])).toBe(true)
    expect(segmentosSeTocam([0, 0], [1, 1], [1, 1], [3, 1])).toBe(true)      // encosta na ponta
    expect(segmentosSeTocam([0, 0], [1, 0], [0, 1], [1, 1])).toBe(false)     // paralelos
    expect(segmentosSeTocam([0, 0], [1, 0], [2, 0], [3, 0])).toBe(false)     // na mesma reta, sem encostar
  })
})

describe('vizinhas', () => {
  it('8 nos quadrados, 6 nos hexágonos, só dentro do mapa', () => {
    expect(vizinhas({ tipo: 'quadrado', colunas: 10, linhas: 10 }, [5, 5])).toHaveLength(8)
    expect(vizinhas({ tipo: 'quadrado', colunas: 10, linhas: 10 }, [0, 0])).toHaveLength(3)
    expect(vizinhas({ tipo: 'hex', colunas: 10, linhas: 10 }, [5, 5])).toHaveLength(6)
    expect(vizinhas({ tipo: 'hex', colunas: 10, linhas: 10 }, [5, 4])).toHaveLength(6)
  })
})

describe('caminho nos quadrados', () => {
  it('sem nada no caminho: a diagonal conta 1 casa', () => {
    const t = prepararTerreno(quadrado())
    expect(acharCaminho(t, [0, 0], [3, 3])).toHaveLength(4)
    expect(acharCaminho(t, [0, 0], [5, 2])).toHaveLength(6)
  })
  it('contorna uma parede', () => {
    // parede vertical em x = 3, de y = 0 a y = 8: para ir de (1,1) a (5,1) é preciso descer até a linha 8
    const t = prepararTerreno(quadrado({ paredes: [parede([3, 0], [3, 8])] }))
    const c = acharCaminho(t, [1, 1], [5, 1])!
    expect(c).not.toBeNull()
    expect(c.length - 1).toBeGreaterThan(4)
    expect(c.some(([, l]) => l >= 8)).toBe(true)
  })
  it('não corta a quina de uma parede na diagonal', () => {
    // parede em L fechando a casa (1,1) por cima e pela direita
    const t = prepararTerreno(quadrado({ paredes: [parede([1, 1], [2, 1]), parede([2, 1], [2, 2])] }))
    expect(acharCaminho(t, [1, 1], [2, 0])!.length - 1).toBeGreaterThan(1)
  })
  it('porta fechada bloqueia; aberta deixa passar', () => {
    const fechada = [parede([3, 0], [3, 4]), parede([3, 4], [3, 5], { tipo: 'porta', estado: 'fechada' }), parede([3, 5], [3, 10])]
    expect(acharCaminho(prepararTerreno(quadrado({ paredes: fechada })), [1, 4], [5, 4])).toBeNull()
    const aberta = fechada.map((w) => (w.tipo === 'porta' ? { ...w, estado: 'aberta' as const } : w))
    expect(acharCaminho(prepararTerreno(quadrado({ paredes: aberta })), [1, 4], [5, 4])).toHaveLength(5)
  })
  it('forma que não deixa passar: contorna; não para em cima; casa ocupada também não', () => {
    const rocha = { id: 'r', tipo: 'retangulo' as const, pontos: [3, 0, 4, 9], cor: '#000', opacidade: 1, bloqueia: true }
    const t = prepararTerreno(quadrado({ formas: [rocha] }))
    expect(acharCaminho(t, [1, 0], [3, 0])).toBeNull()
    expect(acharCaminho(t, [1, 0], [5, 0])!.some(([, l]) => l === 9)).toBe(true)
    expect(acharCaminho(prepararTerreno(quadrado()), [0, 0], [2, 0], new Set(['2,0']))).toBeNull()
  })
})

describe('caminho nos hexágonos', () => {
  it('distância em linha reta e parede no meio', () => {
    const g = { tipo: 'hex' as const, colunas: 10, linhas: 10 }
    const livre = prepararTerreno(mapaNovo('H', g))
    expect(acharCaminho(livre, [1, 2], [6, 2])).toHaveLength(6)
    // uma parede pelos cantos entre as colunas 3 e 4 da linha 2 obriga a desviar
    const a = centroDaCasa(g, [3, 2]), b = centroDaCasa(g, [4, 2])
    const meio: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    const w = parede([meio[0], meio[1] - 0.29], [meio[0], meio[1] + 0.29])
    const t = prepararTerreno({ ...mapaNovo('H', g), paredes: [w] })
    expect(acharCaminho(t, [3, 2], [4, 2])!.length - 1).toBe(2)
  })
})

describe('planejar o movimento', () => {
  const t = prepararTerreno(quadrado())
  it('fora de combate é livre', () => {
    const p = planejarMovimento(t, token(0.5, 0.5), [3.5, 0.5], [], null)
    expect(p).toMatchObject({ ok: true, casas: 3, custo: null })
  })
  it('em combate custa 2 de Energia por casa e para quando falta Energia', () => {
    expect(planejarMovimento(t, token(0.5, 0.5), [3.5, 0.5], [], { restante: 10, porCasa: 2 })).toMatchObject({ ok: true, casas: 3, custo: 6 })
    const sem = planejarMovimento(t, token(0.5, 0.5), [6.5, 0.5], [], { restante: 10, porCasa: 2 })
    expect(sem).toMatchObject({ ok: false, custo: 12 })
    expect(sem.motivo).toContain('12')
  })
  it('não termina em cima de outro token visível', () => {
    const outro = token(3.5, 0.5, { id: 't2' })
    expect(planejarMovimento(t, token(0.5, 0.5), [3.5, 0.5], [outro], null).motivo).toBe('Já tem alguém nessa casa.')
    // escondido: o jogador não sabe que está ali (o Mestre resolve)
    expect(planejarMovimento(t, token(0.5, 0.5), [3.5, 0.5], [{ ...outro, oculto: true }], null).ok).toBe(true)
  })
})

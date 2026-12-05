import { describe, expect, it } from 'vitest'
import { mapaNovo, type Mapa, type Parede, type Token } from './geometria'
import {
  calcularVisao, caminhoReveladas, casaRevelada, contornoReveladas, dentroDoPoligono, gravarRevelado, lerRevelado, pintarCasas,
  poligonoDeVisao, pontoVisivel, prepararVisao, preencherCasas,
} from './visao'

const parede = (a: [number, number], b: [number, number], extra: Partial<Parede> = {}): Parede =>
  ({ id: `${a}-${b}`, a, b, tipo: 'parede', espessura: 2, ...extra })
const token = (x: number, y: number): Token => ({ id: 't', x, y, nome: 'Mara', cor: '#c33', tamanho: 1, npc: false })
const sala = (extra: Partial<Mapa> = {}): Mapa => ({ ...mapaNovo('Sala', { tipo: 'quadrado', colunas: 10, linhas: 10 }), ...extra })

describe('linha de visão', () => {
  it('sem paredes, vê o mapa inteiro', () => {
    const v = calcularVisao(sala(), [token(1.5, 1.5)])
    expect(pontoVisivel(v, [9.5, 9.5])).toBe(true)
    expect(pontoVisivel(v, [0.2, 9.8])).toBe(true)
  })
  it('a parede esconde o outro lado; a janela deixa ver; a porta aberta também', () => {
    const muro = (tipo: Parede['tipo'], estado?: Parede['estado']) => sala({ paredes: [parede([5, 0], [5, 10], { tipo, estado })] })
    expect(pontoVisivel(calcularVisao(muro('parede'), [token(2.5, 5.5)]), [7.5, 5.5])).toBe(false)
    expect(pontoVisivel(calcularVisao(muro('porta', 'fechada'), [token(2.5, 5.5)]), [7.5, 5.5])).toBe(false)
    expect(pontoVisivel(calcularVisao(muro('porta', 'aberta'), [token(2.5, 5.5)]), [7.5, 5.5])).toBe(true)
    expect(pontoVisivel(calcularVisao(muro('janela', 'fechada'), [token(2.5, 5.5)]), [7.5, 5.5])).toBe(true)
  })
  it('pela fresta de uma porta aberta, vê um cone, não a sala toda', () => {
    const m = sala({ paredes: [parede([5, 0], [5, 5]), parede([5, 5], [5, 6], { tipo: 'porta', estado: 'aberta' }), parede([5, 6], [5, 10])] })
    const v = calcularVisao(m, [token(2.5, 5.5)])
    expect(pontoVisivel(v, [8.5, 5.5])).toBe(true)     // em frente à porta
    expect(pontoVisivel(v, [8.5, 0.5])).toBe(false)    // canto da outra sala
  })
  it('o polígono contorna a quina de uma parede', () => {
    const pol = poligonoDeVisao([5, 2], prepararVisao(sala({ paredes: [parede([4, 4], [6, 4])] })))
    expect(dentroDoPoligono([5, 6], pol)).toBe(false)  // logo atrás da parede
    expect(dentroDoPoligono([2, 6], pol)).toBe(true)   // vê por fora da ponta
  })
  it('parede que passa da borda ou cruza outra não esconde o que está à vista', () => {
    // a parede vai além da borda de baixo; o canto de baixo, do mesmo lado do token, continua à vista
    const v = calcularVisao(sala({ paredes: [parede([6, 0], [6, 14])] }), [token(2.5, 2.5)])
    expect(pontoVisivel(v, [5.5, 9.7])).toBe(true)
    expect(pontoVisivel(v, [6.5, 9.7])).toBe(false)
    // duas paredes em X: dá para ver até o ponto em que elas se cruzam
    const x = calcularVisao(sala({ paredes: [parede([3, 3], [7, 7]), parede([3, 7], [7, 3])] }), [token(5, 1.5)])
    expect(pontoVisivel(x, [5, 4.6])).toBe(true)    // a ponta de cima do X, até o cruzamento
    expect(pontoVisivel(x, [5, 6])).toBe(false)
  })
  it('hexágonos: a borda do mapa limita', () => {
    const m = mapaNovo('H', { tipo: 'hex', colunas: 6, linhas: 6 })
    const v = calcularVisao(m, [token(1, 1)])
    expect(pontoVisivel(v, [5, 4])).toBe(true)
    expect(pontoVisivel(v, [50, 4])).toBe(false)
  })
})

describe('casas reveladas', () => {
  const g = { tipo: 'quadrado' as const, colunas: 10, linhas: 10 }
  it('pinta, grava e lê de volta', () => {
    const bits = lerRevelado(g, null)
    pintarCasas(g, bits, [5, 5], 1, true)
    const r = gravarRevelado(g, bits)!
    const de = lerRevelado(g, r)
    expect(casaRevelada(g, de, [5, 5])).toBe(true)
    expect(casaRevelada(g, de, [4, 4])).toBe(true)
    expect(casaRevelada(g, de, [3, 5])).toBe(false)
    pintarCasas(g, de, [5, 5], 0, false)
    expect(casaRevelada(g, de, [5, 5])).toBe(false)
    expect(casaRevelada(g, de, [4, 4])).toBe(true)
  })
  it('nada revelado é null; tudo revelado cabe no documento', () => {
    expect(gravarRevelado(g, lerRevelado(g, null))).toBeNull()
    const grande = { tipo: 'quadrado' as const, colunas: 120, linhas: 120 }
    expect(preencherCasas(grande, true)!.bits.length).toBeLessThanOrEqual(2400)
  })
  it('mudar o tamanho do grid mantém as casas no lugar', () => {
    const bits = lerRevelado(g, null)
    pintarCasas(g, bits, [2, 3], 0, true)
    const maior = { ...g, colunas: 15 }
    expect(casaRevelada(maior, lerRevelado(maior, gravarRevelado(g, bits)), [2, 3])).toBe(true)
  })
  it('revelada à vista mesmo atrás de parede; o caminho junta casas seguidas', () => {
    const bits = lerRevelado(g, null)
    pintarCasas(g, bits, [8, 5], 0, true)
    pintarCasas(g, bits, [7, 5], 0, true)
    const m = sala({ paredes: [parede([5, 0], [5, 10])], revelado: gravarRevelado(g, bits) })
    const v = calcularVisao(m, [token(2.5, 5.5)])
    expect(pontoVisivel(v, [8.5, 5.5])).toBe(true)
    expect(pontoVisivel(v, [8.5, 6.5])).toBe(false)
    expect(caminhoReveladas(g, bits)).toBe('M7 5h2v1h-2Z')
  })
  it('o contorno pega só a borda da área revelada', () => {
    const bits = lerRevelado(g, null)
    pintarCasas(g, bits, [7, 5], 0, true)
    pintarCasas(g, bits, [8, 5], 0, true)
    // 2 casas lado a lado: 6 lados de fora (o do meio não entra)
    expect(contornoReveladas(g, bits).match(/M/g)).toHaveLength(6)
    const h = { tipo: 'hex' as const, colunas: 6, linhas: 6 }
    const hb = lerRevelado(h, null)
    pintarCasas(h, hb, [2, 2], 1, true)   // um hexágono e os 6 vizinhos: 18 lados de fora
    expect(contornoReveladas(h, hb).match(/M/g)).toHaveLength(18)
  })
})

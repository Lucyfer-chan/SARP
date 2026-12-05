import { describe, expect, it } from 'vitest'
import {
  cantosHex, casaDoPonto, centroDaCasa, centroHex, distanciaAoSegmento, distanciaCasas, encaixarParede,
  encaixarToken, hexDoPonto, pontoNaForma, tamanhoDoMapa, type Grade,
} from './geometria'

const Q: Grade = { tipo: 'quadrado', colunas: 10, linhas: 8 }
const H: Grade = { tipo: 'hex', colunas: 10, linhas: 8 }

describe('grid de quadrados', () => {
  it('casa, centro e encaixe', () => {
    expect(casaDoPonto(Q, [3.7, 2.1])).toEqual([3, 2])
    expect(centroDaCasa(Q, [3, 2])).toEqual([3.5, 2.5])
    expect(encaixarToken(Q, [3.7, 2.1])).toEqual([3.5, 2.5])
    expect(encaixarToken(Q, [3.7, 2.1], 2)).toEqual([4, 2])       // 2×2: no canto
    expect(encaixarParede(Q, [3.4, 2.6])).toEqual([3, 3])
    expect(tamanhoDoMapa(Q)).toEqual({ largura: 10, altura: 8 })
  })
  it('a diagonal conta uma casa', () => {
    expect(distanciaCasas(Q, [0, 0], [3, 2])).toBe(3)
  })
})

describe('grid de hexágonos', () => {
  it('vizinhos ficam a 1 de distância, centro a centro', () => {
    const [x0, y0] = centroHex(2, 2)
    for (const v of [[3, 2], [1, 2], [1, 1], [2, 1], [1, 3], [2, 3]] as [number, number][]) {
      const [x, y] = centroHex(...v)
      expect(Math.hypot(x - x0, y - y0)).toBeCloseTo(1, 6)
      expect(distanciaCasas(H, [2, 2], v)).toBe(1)
    }
    expect(distanciaCasas(H, [0, 0], [3, 3])).toBe(5)   // 3 passos em diagonal e 2 de lado
  })
  it('o ponto cai no hexágono certo, inclusive perto da borda', () => {
    for (let l = 0; l < 6; l++)
      for (let c = 0; c < 6; c++) {
        const [x, y] = centroHex(c, l)
        expect(hexDoPonto([x, y])).toEqual([c, l])
        expect(hexDoPonto([x + 0.4, y + 0.1])).toEqual([c, l])
      }
  })
  it('paredes encaixam nos cantos', () => {
    const k = cantosHex(4, 3)
    expect(encaixarParede(H, [k[2][0] + 0.03, k[2][1] - 0.02])).toEqual([+k[2][0].toFixed(4), +k[2][1].toFixed(4)])
  })
  it('tamanho do mapa', () => {
    const t = tamanhoDoMapa(H)
    expect(t.largura).toBe(10.5)
    expect(t.altura).toBeCloseTo(2 / Math.sqrt(3) + 7 * 1.5 / Math.sqrt(3), 6)
  })
})

describe('seleção', () => {
  it('distância ao segmento', () => {
    expect(distanciaAoSegmento([1, 1], [0, 0], [2, 0])).toBe(1)
    expect(distanciaAoSegmento([3, 0], [0, 0], [2, 0])).toBe(1)
  })
  it('ponto dentro das formas', () => {
    expect(pontoNaForma([1, 1], { id: 'r', tipo: 'retangulo', pontos: [0, 0, 2, 2], cor: '#000', opacidade: 1 })).toBe(true)
    expect(pontoNaForma([3, 3], { id: 'c', tipo: 'circulo', pontos: [0, 0, 2], cor: '#000', opacidade: 1 })).toBe(false)
    const tri = { id: 'p', tipo: 'poligono' as const, pontos: [0, 0, 4, 0, 0, 4], cor: '#000', opacidade: 1 }
    expect(pontoNaForma([1, 1], tri)).toBe(true)
    expect(pontoNaForma([3, 3], tri)).toBe(false)
  })
})

import { describe, expect, it } from 'vitest'
import { aproximar, centralizar, escalaMinima, limitar, recorteDe } from './imagem'

describe('enquadrar a imagem', () => {
  const V = 300
  it('começa cobrindo o quadro, centrada', () => {
    const e = centralizar(1200, 800, V)          // paisagem: a altura encosta
    expect(e.s).toBeCloseTo(300 / 800)
    expect(e.y).toBeCloseTo(0)
    expect(e.x).toBeCloseTo((300 - 1200 * e.s) / 2)
    expect(recorteDe(e, V)).toEqual({ sx: 200, sy: 0, lado: 800 })  // o quadrado do meio
  })
  it('não deixa borda vazia nem afastar além do mínimo, nem aproximar além de 4×', () => {
    const w = 1200, h = 800
    expect(limitar({ s: 0.1, x: 50, y: 50 }, w, h, V)).toEqual({ s: escalaMinima(w, h, V), x: 0, y: 0 })
    const muito = limitar({ s: 10, x: -99999, y: -99999 }, w, h, V)
    expect(muito.s).toBeCloseTo(escalaMinima(w, h, V) * 4)
    expect(muito.x).toBeCloseTo(V - w * muito.s)       // encostou na borda direita, sem vazio
    expect(muito.y).toBeCloseTo(V - h * muito.s)
  })
  it('aproximar mantém parado o ponto do quadro', () => {
    const w = 1000, h = 1000
    const e = centralizar(w, h, V)
    const z = aproximar(e, e.s * 2, 150, 150, w, h, V)  // pelo centro
    expect(recorteDe(z, V)).toEqual({ sx: 250, sy: 250, lado: 500 })
    // pelo canto de cima à esquerda: o canto continua no canto
    const c = aproximar(e, e.s * 2, 0, 0, w, h, V)
    expect(recorteDe(c, V)).toEqual({ sx: 0, sy: 0, lado: 500 })
  })
})

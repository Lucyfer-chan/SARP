import { describe, expect, it } from 'vitest'
import { detalhe, ErroFormula, FORMULA_ATRIBUTO, lerFormula, rolarTexto, somarDado } from './dados'

/** Um "dado" que devolve os valores da lista, em ordem. */
const fixo = (...v: number[]) => { let i = 0; return () => v[i++] }

describe('lerFormula', () => {
  it('lê dados, números e sinais', () => {
    const f = lerFormula(' 2D6 + 3 - d4 ')
    expect(f.texto).toBe('2d6 + 3 − d4')
    expect(f.termos.map((t) => t.sinal)).toEqual([1, 1, -1])
  })
  it('d% é d100', () => {
    const f = lerFormula('d%')
    expect(f.termos[0]).toMatchObject({ tipo: 'dado', n: 1, faces: 100 })
  })
  it('aceita o sinal − do teclado do celular', () => {
    expect(lerFormula('1d20−2').texto).toBe('d20 − 2'.replace('d20', '1d20'))
  })
  it('recusa o que não entende, sem dado ou grande demais', () => {
    for (const e of ['', 'abc', '2d', '3', 'd1', '101d6', 'd1001', '2d6 3', '4d6kh0', '4d6kh5'])
      expect(() => lerFormula(e), e).toThrow(ErroFormula)
  })
})

describe('rolarTexto', () => {
  it('soma os dados e os números', () => {
    const r = rolarTexto('2d6+3', fixo(4, 5))
    expect(r.total).toBe(12)
    expect(detalhe(r)).toBe('2d6 [4, 5] + 3')
  })
  it('subtrai termos com sinal −', () => {
    expect(rolarTexto('d20-d4', fixo(15, 3)).total).toBe(12)
  })
  it('kh fica com os maiores, kl com os menores', () => {
    expect(rolarTexto('4d6kh3', fixo(2, 6, 1, 5)).total).toBe(13)
    expect(rolarTexto('2d20kl1', fixo(17, 8)).total).toBe(8)
  })
  it('dl e dh tiram os menores e os maiores; no empate, sai o último', () => {
    const r = rolarTexto('4d6dl1', fixo(3, 1, 4, 1))
    expect(r.total).toBe(8)
    expect(detalhe(r)).toBe('4d6dl1 [3, 1, 4, (1)]')
    expect(rolarTexto('3d6dh1', fixo(6, 2, 3)).total).toBe(5)
  })
  it('a rolagem de atributo do Core: 6d4, tira o menor, −1', () => {
    const r = rolarTexto(FORMULA_ATRIBUTO, fixo(3, 1, 4, 2, 4, 3))
    expect(r.total).toBe(3 + 4 + 2 + 4 + 3 - 1)
    expect(detalhe(r)).toBe('6d4dl1 [3, (1), 4, 2, 4, 3] − 1')
  })
  it('com o dado de verdade, fica entre o mínimo e o máximo', () => {
    for (let i = 0; i < 200; i++) {
      const t = rolarTexto('3d6+1').total
      expect(t).toBeGreaterThanOrEqual(4)
      expect(t).toBeLessThanOrEqual(19)
    }
  })
})

describe('somarDado', () => {
  it('começa, soma e junta dados', () => {
    expect(somarDado('', 6)).toBe('d6')
    expect(somarDado('d6', 6)).toBe('2d6')
    expect(somarDado('2d6+1', 6)).toBe('3d6+1')
    expect(somarDado('2d6', 8)).toBe('2d6+d8')
    expect(somarDado('d10', 100)).toBe('d10+d100')
    expect(somarDado('d%', 100)).toBe('2d100')
  })
  it('não mexe num dado com kh/dl nem confunde d1 com d12', () => {
    expect(somarDado('4d6kh3', 6)).toBe('4d6kh3+d6')
    expect(somarDado('d12', 10)).toBe('d12+d10')
    expect(somarDado('d10', 10)).toBe('2d10')
  })
})

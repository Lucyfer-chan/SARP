import { describe, expect, it } from 'vitest'
import { dataDaSessao, emDias, momento, paraCampo, sugestao } from './agenda'

const em = (a: number, m: number, d: number, h = 0, min = 0) => new Date(a, m - 1, d, h, min).getTime()
const s = (quando: number) => ({ id: 1, quando, nota: '' })

describe('agenda da mesa', () => {
  const agora = em(2026, 12, 26, 18)
  it('a data em palavras, por dia do calendário', () => {
    expect(dataDaSessao(em(2026, 12, 26, 20), agora)).toBe('hoje às 20:00')
    expect(dataDaSessao(em(2026, 12, 27, 0, 30), agora)).toBe('amanhã às 00:30')
    expect(dataDaSessao(em(2026, 12, 29, 19), agora)).toMatch(/^terça, 29 de dez\. às 19:00$/)
    expect(dataDaSessao(em(2027, 1, 2, 20), agora)).toMatch(/^sábado, 2 de jan\. de 2027 às 20:00$/)
    expect(emDias(em(2026, 12, 25, 23, 59), agora)).toBe(-1)
  })
  it('futura, agora (até 6 horas depois de começar) e passou', () => {
    expect([1, -1, -7].map((h) => momento(s(agora + h * 3600_000), agora))).toEqual(['futura', 'agora', 'passou'])
  })
  it('sugere a semana seguinte, no mesmo horário; sem sessão antes, o próximo sábado às 20h', () => {
    expect(sugestao(s(em(2026, 12, 11, 19, 30)), agora)).toBe(em(2027, 1, 1, 19, 30))
    expect(sugestao(null, agora)).toBe(em(2026, 12, 26, 20))            // hoje é sábado, ainda dá
    expect(sugestao(null, em(2026, 12, 26, 21))).toBe(em(2027, 1, 2, 20))
    expect(paraCampo(em(2027, 1, 2, 8, 5))).toBe('2027-01-02T08:05')
  })
})

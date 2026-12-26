import { describe, expect, it } from 'vitest'
import { bytesDeBase64, conferirAnexo, diasRestantes, dividir, imagensDaMensagem, MAX_BYTES, PEDACO, reduzir } from './anexos'

const b64 = (bytes: number) => Buffer.alloc(bytes, 7).toString('base64')

describe('anexos do chat', () => {
  it('conta os bytes do base64', () => {
    for (const n of [1, 2, 3, 4, 1000, 1001, 1002]) expect(bytesDeBase64(b64(n))).toBe(n)
  })
  it('divide em pedaços de 900.000 caracteres e junta de volta', () => {
    const s = b64(MAX_BYTES)
    const p = dividir(s)
    expect(p).toHaveLength(4)
    expect(p.every((x) => x.length <= PEDACO)).toBe(true)
    expect(p.join('')).toBe(s)
    expect(dividir(b64(10))).toHaveLength(1)
  })
  it('confere tipo, tamanho e medidas', () => {
    const bom = { tipo: 'image/gif', dados: b64(1000), largura: 480, altura: 270 }
    expect(conferirAnexo(bom)).toBeNull()
    expect(conferirAnexo({ ...bom, dados: b64(MAX_BYTES) })).toBeNull()
    expect(conferirAnexo({ ...bom, dados: b64(MAX_BYTES + 1) })).toMatch(/2,5 MB/)
    expect(conferirAnexo({ ...bom, tipo: 'image/svg+xml' })).toMatch(/Só imagens/)
    expect(conferirAnexo({ ...bom, tipo: 'text/html' })).toMatch(/Só imagens/)
    expect(conferirAnexo({ ...bom, dados: 'não é base64!' })).toMatch(/corrompida/)
    expect(conferirAnexo({ ...bom, largura: 0 })).toMatch(/tamanho/)
  })
  it('limpa a lista de imagens que vem da nuvem', () => {
    expect(imagensDaMensagem(undefined)).toEqual([])
    expect(imagensDaMensagem([{ id: '1-0', tipo: 'image/gif', largura: 480, altura: 270 },
      { id: '../x', tipo: 'image/gif' }, { id: 'a', tipo: 'text/html' }, 'lixo',
      { id: 'b', tipo: 'image/png', largura: -3 }])).toEqual([
      { id: '1-0', tipo: 'image/gif', largura: 480, altura: 270 }, { id: 'b', tipo: 'image/png', largura: 1, altura: 1 }])
    expect(imagensDaMensagem(Array.from({ length: 9 }, (_, i) => ({ id: `i${i}`, tipo: 'image/png', largura: 1, altura: 1 })))).toHaveLength(4)
  })
  it('reduz pelo lado maior, sem aumentar', () => {
    expect(reduzir(4000, 3000)).toEqual({ largura: 1600, altura: 1200 })
    expect(reduzir(1000, 3200)).toEqual({ largura: 500, altura: 1600 })
    expect(reduzir(800, 600)).toEqual({ largura: 800, altura: 600 })
  })
})

describe('validade das imagens do chat', () => {
  const DIA = 24 * 60 * 60 * 1000
  it('conta os dias que faltam para os 30, arredondando para cima, sem passar de zero', () => {
    const agora = Date.UTC(2027, 0, 31)
    expect(diasRestantes(agora, agora)).toBe(30)
    expect(diasRestantes(agora - 29.5 * DIA, agora)).toBe(1)
    expect(diasRestantes(agora - 30 * DIA, agora)).toBe(0)
    expect(diasRestantes(agora - 90 * DIA, agora)).toBe(0)
  })
})

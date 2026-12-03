import { describe, expect, it } from 'vitest'
import { deFirestore, paraFirestore } from './codec'

describe('codec da nuvem', () => {
  it('lista dentro de lista vai e volta', () => {
    const v = { a: [[1, 2], [3, [4]]], b: [{ c: [[5]] }], d: 'x', e: null }
    const f = paraFirestore(v) as { a: unknown[] }
    expect(f.a[0]).toEqual({ $lista: [1, 2] })
    expect(deFirestore(f)).toEqual(v)
  })
  it('chave vazia vai e volta; undefined some', () => {
    const v = { '': 1, x: undefined, y: { '': [] } }
    expect(paraFirestore(v)).toEqual({ $vazia: 1, y: { $vazia: [] } })
    expect(deFirestore(paraFirestore(v))).toEqual({ '': 1, y: { '': [] } })
  })
  it('uma ficha comum passa igual (as regras leem dados.ficha.sistema)', () => {
    const ficha = { ficha: { sistema: 'aerthe', nome: 'Ana' }, atributos: { forca: 3 }, proficiencias: ['a'] }
    expect(paraFirestore(ficha)).toEqual(ficha)
  })
})

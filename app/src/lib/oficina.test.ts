// Ajudantes da Oficina no app (a API tem testes em lib/nuvem/oficina.emulador.test.ts).
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import type { Ficha } from './motor/tipos'
import { fichaParaPublicar, lerFicha, lerPacote } from './oficina'

describe('Oficina (app)', () => {
  it('a ficha publicada vai sem mesa, dano e vínculo', () => {
    const f: Ficha = {
      ficha: { sistema: 'aerthe', nome: 'Dany', mesa: 'm1', publicada: 'abc' },
      atributos: { AGI: 10 }, estado: { dano: { tronco: 300 }, agravado: { cabeca: 10 }, energia_gasta: 7 },
    }
    const y = fichaParaPublicar(f)
    const d = parse(y) as Ficha
    expect(d.ficha).toEqual({ sistema: 'aerthe', nome: 'Dany' })
    expect(d.estado).toEqual({ dano: {}, agravado: {}, energia_gasta: 0 })
    expect(f.ficha.mesa).toBe('m1')   // a original não muda
    expect(lerFicha(y).ficha.nome).toBe('Dany')
  })
  it('recusa conteúdo que não é do tipo certo', () => {
    expect(() => lerFicha('pacote: {id: x}')).toThrow()
    expect(() => lerPacote('ficha: {sistema: aerthe}')).toThrow()
    expect(lerPacote('pacote: {id: x, nome: X, tipo: cenario}').pacote.id).toBe('x')
  })
})

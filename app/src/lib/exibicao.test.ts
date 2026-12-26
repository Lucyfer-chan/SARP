import { describe, expect, it } from 'vitest'
import { lerExibicao, PADRAO } from './exibicao.svelte'

describe('exibição em lista ou grade', () => {
  it('cada tela começa como era', () => {
    expect(lerExibicao(null)).toEqual(PADRAO)
    expect(PADRAO).toEqual({ fichas: 'lista', mesas: 'lista', oficina: 'grade' })
  })
  it('lê a escolha guardada e ignora o que não vale', () => {
    expect(lerExibicao('{"fichas":"grade","mesas":"mosaico","outra":"grade"}')).toEqual({ fichas: 'grade', mesas: 'lista', oficina: 'grade' })
    expect(lerExibicao('não é json')).toEqual(PADRAO)
  })
})

import { describe, expect, it } from 'vitest'
import { contarCaracteres, ligarDestaque, limparBio, limparDestaques, limparPronomes } from './perfil'

describe('perfil', () => {
  it('conta emojis como um caractere', () => {
    expect(contarCaracteres('oi 🎲')).toBe(4)
    expect(contarCaracteres('👩‍👩‍👧')).toBe(1)
    expect(contarCaracteres('🇧🇷')).toBe(1)
  })

  it('pronomes: da lista ou personalizados, até 30', () => {
    expect(limparPronomes('  ela/dela ')).toBe('ela/dela')
    expect(limparPronomes('xe / xer')).toBe('xe / xer')
    expect(limparPronomes(null)).toBe('')
    expect(() => limparPronomes('a'.repeat(31))).toThrow(/30/)
  })

  it('bio: aceita emojis e quebras de linha, até 250', () => {
    expect(limparBio('Mestra de terror 🧛\r\n\r\n\r\n\r\nJogo aos sábados  \n')).toBe('Mestra de terror 🧛\n\nJogo aos sábados')
    expect(limparBio('🎲'.repeat(250))).toHaveLength(500)
    expect(() => limparBio('🎲'.repeat(251))).toThrow(/250/)
  })

  it('destaques: até 3, sem repetir, com o link da Oficina quando houver', () => {
    const d = (origem: string, extra = {}) => ({ tipo: 'personagem', titulo: 'Mara', detalhe: 'Cybervamp', origem, oficina: null, ...extra })
    expect(limparDestaques([d('ficha:1', { oficina: 'abc', lixo: 1 })])).toEqual([d('ficha:1', { oficina: 'abc', imagem: null })])
    const foto = 'data:image/webp;base64,UklGRg=='
    expect(limparDestaques([d('ficha:1', { imagem: foto })])[0].imagem).toBe(foto)
    expect(limparDestaques([d('ficha:1', { imagem: 'javascript:alert(1)' })])[0].imagem).toBeNull()
    expect(limparDestaques([d('ficha:1', { imagem: 'data:image/png;base64,' + 'A'.repeat(20_000) })])[0].imagem).toBeNull()
    expect(limparDestaques([d('ficha:1', { oficina: '../x' })])[0].oficina).toBeNull()
    expect(() => limparDestaques([d('ficha:1'), d('ficha:2'), d('ficha:3'), d('ficha:4')])).toThrow(/até 3/)
    expect(() => limparDestaques([d('ficha:1'), d('ficha:1')])).toThrow(/duas vezes/)
    expect(() => limparDestaques([d('ficha:1', { tipo: 'npc' })])).toThrow(/Tipo/)
    expect(() => limparDestaques([d('outra:1')])).toThrow(/origem/)
  })

  it('ligar o destaque ao item publicado', () => {
    const lista = limparDestaques([{ tipo: 'mapa', titulo: 'Cripta', origem: 'mapa:9' }])
    expect(ligarDestaque(lista, 'mapa:9', 'of1')?.[0].oficina).toBe('of1')
    expect(ligarDestaque(lista, 'mapa:8', 'of1')).toBeNull()
  })
})

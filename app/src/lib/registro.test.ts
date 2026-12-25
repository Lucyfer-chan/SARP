import { describe, expect, it } from 'vitest'
import type { Mensagem, Rolagem } from './estado.svelte'
import { LIMITE_TEXTO, linhaDaRolagem, montarRegistro } from './registro'

const T = new Date(2027, 0, 30, 21, 5).getTime()
const nome = (u: string) => ({ caio: 'Caio', bia: 'Bia' }[u] ?? u)
const rol = (x: Partial<Rolagem>): Rolagem => ({ personagem: 'Mara', teste: 'Atletismo', nivel: 15, dados: [12], escolhido: 12,
  grau: 'sucesso', grauNome: 'Sucesso', modo: 'normal', usuario: 'caio', quando: T, ...x })
const msg = (x: Partial<Mensagem>): Mensagem => ({ id: 1, canal: 'mesa', texto: 'A porta range.', quando: T, usuario: 'bia', minha: false, ...x })

describe('registro da sessão', () => {
  it('escreve cada tipo de rolagem como no chat', () => {
    expect(linhaDaRolagem(rol({}), nome)).toBe('Mara (Caio) rolou Atletismo (nível 15): 12, Sucesso')
    expect(linhaDaRolagem(rol({ modo: 'vantagem', dados: [12, 5] }), nome)).toBe('Mara (Caio) rolou Atletismo (nível 15, com vantagem): 12 (12 e 5), Sucesso')
    expect(linhaDaRolagem(rol({ modo: 'livre', personagem: '', teste: '2d6+3', escolhido: 11, detalhe: '4 + 4 + 3' }), nome)).toBe('Caio rolou 2d6+3: 11 (4 + 4 + 3)')
    expect(linhaDaRolagem(rol({ modo: 'local', grauNome: 'Braço esquerdo', secreta: true }), nome)).toBe('[secreta] Mara (Caio) rolou o local do golpe: Braço esquerdo')
  })
  it('junta tudo em ordem de hora, sem as secretas e sem o off topic, a menos que peça', () => {
    const r = [rol({ quando: T + 60_000 }), rol({ quando: T + 120_000, secreta: true, usuario: 'bia', personagem: 'Lobo' })]
    const m = [msg({}), msg({ id: 2, canal: 'off', texto: 'pizza?', quando: T + 30_000 }), msg({ id: 3, texto: '', imagens: [{ id: 'a', tipo: 'image/png', largura: 1, altura: 1 }], quando: T + 90_000 })]
    const so = montarRegistro(r, m, { nome, secretas: false, offTopic: false })
    expect(so.itens).toBe(3)
    expect(so.texto.split('\n')).toEqual(['— 30/01/2027 —', '21:05  Bia: A porta range.', '21:06  Mara (Caio) rolou Atletismo (nível 15): 12, Sucesso', '21:06  Bia: [1 imagem]'])
    const tudo = montarRegistro(r, m, { nome, secretas: true, offTopic: true })
    expect(tudo.itens).toBe(5)
    expect(tudo.texto).toContain('(off) Bia: pizza?')
    expect(tudo.texto).toContain('[secreta] Lobo (Bia)')
  })
  it('separa os dias e corta no tamanho de uma nota', () => {
    const doisDias = montarRegistro([], [msg({ quando: T }), msg({ id: 2, quando: T + 4 * 3600_000 })], { nome, secretas: false, offTopic: false })
    expect(doisDias.texto).toContain('— 31/01/2027 —')
    const muitas = Array.from({ length: 900 }, (_, i) => msg({ id: i, quando: T + i * 1000, texto: 'x'.repeat(80) }))
    const r = montarRegistro([], muitas, { nome, secretas: false, offTopic: false })
    expect(r.cortado).toBe(true)
    expect(r.texto.length).toBeLessThanOrEqual(LIMITE_TEXTO)
    expect(montarRegistro([], [], { nome, secretas: false, offTopic: false })).toEqual({ texto: '', itens: 0, cortado: false })
  })
})

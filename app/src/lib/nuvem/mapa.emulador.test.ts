// Mapas da mesa contra os emuladores do Firebase (regras de verdade).
// Roda com: cd firebase && npm run test:app
import { describe, expect, it } from 'vitest'
import { criar, erro, nuvem, usarEmuladores } from './emulador'
import { ativarMapa, criarMapa, gravarFundo, gravarToken, ouvirMapa, ouvirMapaAtivo, salvarMapa } from './mapa'
import type { Mapa, Token } from '../mapa/geometria'

usarEmuladores()

const como = async (email: string) => {
  await nuvem('POST', '/api/sair', {})
  await nuvem('POST', '/api/entrar', { usuario: email, senha: 'segredo1' })
}
/** Espera o primeiro valor que passa no teste. */
function esperar<T>(assinar: (cb: (v: T) => void) => () => void, ok: (v: T) => boolean): Promise<T> {
  return new Promise((pronto, falha) => {
    const t = setTimeout(() => falha(new Error('o valor esperado não chegou')), 8000)
    const parar = assinar((v) => { if (ok(v)) { clearTimeout(t); setTimeout(() => parar(), 0); pronto(v) } })
  })
}

describe('mapas da mesa', () => {
  it('o Mestre cria, desenha, põe token e fundo e mostra; o jogador vê ao vivo e não grava', async () => {
    await criar('Caio', 'caio@exemplo.com')
    await nuvem('POST', '/api/sair', {})
    await criar('Bia', 'bia@exemplo.com')
    const m = await nuvem<{ id: string; convite: string }>('POST', '/api/mesas', { nome: 'Mesa' })
    const id = await criarMapa(m.id, 'Taverna', { tipo: 'hex', colunas: 12, linhas: 8 })
    const mapa: Mapa = { nome: 'Taverna', grade: { tipo: 'hex', colunas: 12, linhas: 8 }, criado: 1, atualizado: 1,
      paredes: [{ id: 'p1', a: [0, 0], b: [3, 0], tipo: 'porta', espessura: 2, estado: 'fechada' }],
      formas: [{ id: 'f1', tipo: 'poligono', pontos: [0, 0, 1, 0, 1, 1], cor: '#000', opacidade: 0.5 }],
      itens: [{ id: 'i1', x: 1, y: 1, nome: 'Baú', icone: '★', cor: '#b8860b', descricao: 'Velho', interacao: '30 moedas' }],
      fundo: { x: 0, y: 0, largura: 12.5, altura: 8, versao: 1 } }
    await salvarMapa(m.id, id, mapa)
    const token: Token = { id: 't1', x: 1.5, y: 0.5774, nome: 'Mara', cor: '#2f5d8c', tamanho: 1, npc: false, ficha: null }
    await gravarToken(m.id, id, token)
    await gravarFundo(m.id, id, 'data:image/webp;base64,AAAA')
    await ativarMapa(m.id, id)

    await como('caio@exemplo.com')
    await nuvem('POST', '/api/mesas/entrar', { convite: m.convite })
    expect(await esperar<string | null>((cb) => ouvirMapaAtivo(m.id, cb), (v) => v === id)).toBe(id)
    const visto = await new Promise<{ mapa: Mapa | null; tokens: Token[]; fundo: unknown }>((ok) => {
      const r: { mapa?: Mapa | null; tokens?: Token[]; fundo?: unknown } = {}
      const parar = ouvirMapa(m.id, id, {
        mapa: (x) => { r.mapa = x; fim() }, tokens: (x) => { r.tokens = x; fim() }, fundo: (x) => { r.fundo = x; fim() },
      })
      function fim() { if ('mapa' in r && 'tokens' in r && 'fundo' in r) { setTimeout(parar, 0); ok(r as never) } }
    })
    expect(visto.mapa?.paredes[0]).toMatchObject({ tipo: 'porta', a: [0, 0], b: [3, 0] })
    expect(visto.mapa?.itens[0].interacao).toBe('30 moedas')
    expect(visto.tokens.map((t) => t.nome)).toEqual(['Mara'])
    expect(visto.fundo).toMatchObject({ tipo: 'image/webp' })

    expect((await erro(salvarMapa(m.id, id, { ...mapa, nome: 'Meu' })))?.status).toBe(403)
    expect((await erro(gravarToken(m.id, id, { ...token, x: 5.5 })))?.status).toBe(403)

    // o Mestre apaga a mesa: os mapas (com tokens e fundo) vão junto
    await como('bia@exemplo.com')
    await nuvem('DELETE', `/api/mesas/${m.id}`)
    expect(await nuvem('GET', '/api/mesas')).toEqual({ mesas: [] })
  })
})

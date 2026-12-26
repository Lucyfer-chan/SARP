import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { limparEncontro, lugaresLivres, montarEncontro, tokensDoEncontro, type Encontro } from './encontros'
import { modelosNpc } from './motor/npc'
import { resolver } from './motor/pacotes'
import type { Ficha, Pacote } from './motor/tipos'

const RAIZ = join(__dirname, '../../..')
const catalogo = new Map<string, Pacote>(readdirSync(join(RAIZ, 'pacotes')).filter((f) => f.endsWith('.yaml')).map((f) => {
  const p = parse(readFileSync(join(RAIZ, 'pacotes', f), 'utf8')) as Pacote
  return [p.pacote.id, p]
}))
const cyber = resolver('cybervamp-2277', catalogo)
const modelo = modelosNpc(cyber)[0], pronto = cyber.assets!.npcs![0]
const minha: Ficha = { ficha: { sistema: 'cybervamp-2277', nome: 'Chefe', publicada: 'x' }, atributos: { FOR: 20 }, estado: { dano: { tronco: 40 } } }
const e: Encontro = { id: 'e1', nome: 'Cais', nota: '', mapa: 'm', criado: 1, atualizado: 1, grupos: [
  { tipo: 'modelo', sistema: 'cybervamp-2277', origem: modelo.id, nome: 'Capanga', qtd: 3, nivel: 'fraco', especie: '' },
  { tipo: 'cenario', sistema: 'cybervamp-2277', origem: pronto.id, nome: pronto.ficha.ficha.nome, qtd: 1 },
  { tipo: 'ficha', sistema: 'cybervamp-2277', origem: 'f9', nome: 'Chefe', qtd: 1 },
  { tipo: 'oficina', sistema: 'cybervamp-2277', origem: 'sumiu', nome: 'Drone', qtd: 2 },
] }
const fontes = { sistema: (id: string) => (id === 'cybervamp-2277' ? cyber : undefined), oficina: () => undefined, ficha: (id: string) => (id === 'f9' ? minha : undefined) }

describe('encontros preparados', () => {
  it('monta as fichas, sem repetir nomes, limpas e marcadas com a mesa e o encontro; diz o que não achou', () => {
    const r = montarEncontro(e, 'mesa1', ['Capanga', 'Capanga 3'], fontes)
    expect(r.fichas.map((f) => f.ficha.nome)).toEqual(['Capanga 2', 'Capanga 4', 'Capanga 5', pronto.ficha.ficha.nome, 'Chefe'])
    expect(r.faltou).toEqual(['Drone'])
    for (const f of r.fichas) expect(f.ficha).toMatchObject({ mesa: 'mesa1', encontro: 'e1', sistema: 'cybervamp-2277' })
    expect(r.fichas[4]).toMatchObject({ atributos: { FOR: 20 }, estado: { dano: {} } })
    expect(r.fichas[4].ficha.publicada).toBeUndefined()
    expect(minha.estado!.dano).toEqual({ tronco: 40 })              // a ficha original não muda
  })
  it('os tokens entram em casas livres e diferentes, perto do meio', () => {
    const grade = { tipo: 'quadrado' as const, colunas: 10, linhas: 10 }
    const npcs = montarEncontro(e, 'mesa1', [], fontes).fichas.map((ficha, i) => ({ id: `n${i}`, dono: 'Bia', ficha }))
    const meio = { id: 't', x: 5.5, y: 5.5, nome: 'Mara', cor: '#000', tamanho: 1 as const, npc: false }
    const ts = tokensDoEncontro({ grade }, [meio], npcs, true)
    expect(new Set([meio, ...ts].map((t) => `${t.x},${t.y}`)).size).toBe(npcs.length + 1)
    for (const t of ts) { expect(Math.hypot(t.x - 5.5, t.y - 5.5)).toBeLessThan(2); expect(t).toMatchObject({ oculto: true, npc: true, tamanho: 1 }) }
    expect(ts[0].ficha).toEqual({ dono: 'Bia', id: 'n0' })
    expect(lugaresLivres({ tipo: 'hex', colunas: 2, linhas: 2 }, new Set(), 6)).toHaveLength(6)    // mapa pequeno demais: empilha
  })
  it('limites: nome, pelo menos um NPC, no máximo 40', () => {
    expect(limparEncontro({ ...e, nome: ' ' }).erro).toMatch(/nome/)
    expect(limparEncontro({ ...e, grupos: [] }).erro).toMatch(/pelo menos um/)
    expect(limparEncontro({ ...e, grupos: [20, 20, 1].map((qtd) => ({ ...e.grupos[0], qtd })) }).erro).toMatch(/40/)
    expect(limparEncontro({ ...e, grupos: [{ ...e.grupos[0], qtd: 99 }] }).encontro!.grupos[0].qtd).toBe(20)
  })
})

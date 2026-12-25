import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { calcular } from './motor/ficha'
import { resolver } from './motor/pacotes'
import type { Ficha, Pacote } from './motor/tipos'
import { PASSOS, passoDaRota, pendencias } from './guia'

const RAIZ = join(__dirname, '../../..')
const catalogo = new Map<string, Pacote>(readdirSync(join(RAIZ, 'pacotes')).filter((f) => f.endsWith('.yaml'))
  .map((f) => { const p = parse(readFileSync(join(RAIZ, 'pacotes', f), 'utf8')) as Pacote; return [p.pacote.id, p] }))

describe('guia de criação', () => {
  const s = resolver('cybervamp-2277', catalogo)
  it('uma ficha nova tem pendências na origem, nos atributos e nas perícias; o passo final junta tudo', () => {
    const f: Ficha = { ficha: { sistema: 'cybervamp-2277', nome: '', anatomia: 'humanoide' }, atributos: {}, pericias: {}, bonus: [] } as unknown as Ficha
    const c = calcular(s, f)
    expect(pendencias('personagem', s, f, c)).toContain('Falta o nome.')
    expect(pendencias('pericias', s, f, c).some((p) => /^Faltam \d+ pontos de perícia\.$/.test(p))).toBe(true)
    const tudo = pendencias('pronto', s, f, c)
    expect(tudo.length).toBeGreaterThanOrEqual(pendencias('personagem', s, f, c).length + pendencias('pericias', s, f, c).length)
    expect(pendencias('itens', s, f, c)).toEqual([])
  })
  it('a ficha de exemplo do Cybervamp não tem pendência de nome nem de origem', () => {
    const f = parse(readFileSync(join(RAIZ, 'fichas/exemplo-cybervamp.yaml'), 'utf8')) as Ficha
    const p = pendencias('personagem', s, f, calcular(s, f))
    expect(p.filter((x) => /nome|escolher a origem/.test(x))).toEqual([])
  })
  it('a rota guia-N vira o passo N; fora do intervalo, o primeiro', () => {
    expect(passoDaRota('guia-3')).toBe(3)
    expect(passoDaRota('guia-9')).toBe(1)
    expect(passoDaRota('atributos')).toBeNull()
    expect(PASSOS.map((p) => p.aba)).toEqual(['personagem', 'atributos', 'pericias', 'itens', 'pronto'])
  })
})

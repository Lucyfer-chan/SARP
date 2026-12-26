import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { gerarFichaPdf, paraPdf } from './fichaPdf'
import { calcular } from './motor/ficha'
import { gerarNpc } from './motor/npc'
import { resolver } from './motor/pacotes'
import type { Ficha, Pacote } from './motor/tipos'

const RAIZ = join(__dirname, '../../..')
const catalogo = new Map<string, Pacote>(readdirSync(join(RAIZ, 'pacotes')).filter((f) => f.endsWith('.yaml')).map((f) => {
  const p = parse(readFileSync(join(RAIZ, 'pacotes', f), 'utf8')) as Pacote
  return [p.pacote.id, p]
}))
const paginas = (b: ArrayBuffer) => (Buffer.from(b).toString('latin1').match(/\/Type \/Page\b/g) ?? []).length

describe('ficha em PDF', () => {
  it('sai para cada ficha de exemplo e para NPCs dos cenários, com ou sem descrições', async () => {
    for (const arq of readdirSync(join(RAIZ, 'fichas')).filter((f) => f.endsWith('.yaml'))) {
      const f = parse(readFileSync(join(RAIZ, 'fichas', arq), 'utf8')) as Ficha
      const s = resolver(f.ficha.sistema, catalogo)
      const c = calcular(s, f)
      const cheio = await gerarFichaPdf(s, f, c, { jogador: 'Bia' }), curto = await gerarFichaPdf(s, f, c, { descricoes: false })
      expect(Buffer.from(cheio).subarray(0, 5).toString()).toBe('%PDF-')
      expect(paginas(curto)).toBeLessThanOrEqual(paginas(cheio))
      expect(paginas(curto)).toBeLessThanOrEqual(2)
      if (process.env.SARP_PDF) { writeFileSync(join(process.env.SARP_PDF, arq + '.pdf'), Buffer.from(cheio)); writeFileSync(join(process.env.SARP_PDF, arq + '-curto.pdf'), Buffer.from(curto)) }
    }
    // um personagem do Aerthe, com espécie sorteada e anotações compridas
    const a = resolver('aerthe', catalogo)
    const orc = gerarNpc(a, { nome: 'Brakka, a que voltou das estepes com o nome trocado', modelo: (a.modelos_npc as { id: string }[])[0].id, especie: 'orc', rng: () => 0.4 })
    orc.anotacoes = 'Uma história longa. '.repeat(400)
    const pdf = await gerarFichaPdf(a, orc, calcular(a, orc))
    expect(paginas(pdf)).toBeGreaterThan(2)
    if (process.env.SARP_PDF) writeFileSync(join(process.env.SARP_PDF, 'aerthe.pdf'), Buffer.from(pdf))
    const s = resolver('sarp-core', catalogo)
    expect(paginas(await gerarFichaPdf(s, gerarNpc(s, { nome: '' }), calcular(s, gerarNpc(s, { nome: '' }))))).toBeGreaterThan(0)
  }, 30_000)
  it('troca o que as fontes do PDF não têm', () => {
    expect(paraPdf('−5 → 10 ≥ 3 🎲 “sim” Γ4 ação…')).toBe('-5 -> 10 >= 3  “sim” Gama 4 ação…')
  })
})

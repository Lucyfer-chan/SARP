import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { compararVersoes, emHtml, lerNovidades, novidades } from './novidades.svelte'

describe('Novidades', () => {
  it('lê versões, data, resumo e itens (inclusive item quebrado em duas linhas)', () => {
    const v = lerNovidades(`# Título\n<!-- ## 9.9.9 — comentário não conta -->\n\n## 1.2.0 — 24/12/2026\nResumo da versão.\n\n- **Chat:** imagens\n  e GIFs.\n- Outro item.\n\n## 1.1.0\n- Só item.\n`)
    expect(v).toEqual([
      { versao: '1.2.0', data: '24/12/2026', resumo: 'Resumo da versão.', itens: ['**Chat:** imagens e GIFs.', 'Outro item.'] },
      { versao: '1.1.0', data: '', resumo: '', itens: ['Só item.'] },
    ])
  })
  it('o HTML escapa tudo e só põe negrito e código', () => {
    expect(emHtml('**Dados:** `2d6+3` <script>x</script> & "aspas"'))
      .toBe('<strong>Dados:</strong> <code>2d6+3</code> &lt;script&gt;x&lt;/script&gt; &amp; &quot;aspas&quot;')
  })
  it('compara versões pelos números', () => {
    expect(compararVersoes('0.14.0', '0.9.0')).toBeGreaterThan(0)
    expect(compararVersoes('0.12.1', '0.12.1')).toBe(0)
    expect(compararVersoes('1.0.0', '1.0.1')).toBeLessThan(0)
  })
  it('o NOVIDADES.md começa pela versão do package.json e vai da mais nova para a mais velha', () => {
    const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string }
    expect(novidades[0].versao, 'ponha a versão nova no topo do app/NOVIDADES.md').toBe(pkg.version)
    for (let i = 1; i < novidades.length; i++) expect(compararVersoes(novidades[i - 1].versao, novidades[i].versao)).toBeGreaterThan(0)
    for (const v of novidades) {
      expect(v.data, `data da ${v.versao}`).toMatch(/^\d{2}\/\d{2}\/\d{4}$/)
      expect(v.itens.length, `itens da ${v.versao}`).toBeGreaterThan(0)
    }
  })
})

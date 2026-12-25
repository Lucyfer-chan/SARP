import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { livroDoSistema, mdParaHtml, normalizar, secao, verbete } from './livros'

const livro = (n: string) => readFileSync(new URL(`../../../livros/${n}.md`, import.meta.url), 'utf8')

describe('livros: seções', () => {
  const md = `# Livro\n\nIntro.\n\n## Criação de personagem\n\nVisão geral.\n\n### 1. O conceito\n\nQuem é.\n\n### 3. Atributos\n\nRole 6d4.\n\n#### Detalhe\n\nMais.\n\n## Perícias\n\nOutra coisa.\n\n### Atributos\n\nNão é este.\n`
  it('normaliza número, acento e pontuação', () => {
    expect(normalizar('3. Atributos')).toBe('atributos')
    expect(normalizar('Qualidades, Defeitos e Antecedentes')).toBe('qualidades defeitos e antecedentes')
    expect(normalizar('Criação de personagem')).toBe('criacao de personagem')
  })
  it('acha a seção pelo caminho, com as subseções, até o próximo título do mesmo nível', () => {
    const s = secao(md, 'Criação de personagem>Atributos')!
    expect(s.titulo).toBe('Atributos')
    expect(s.md).toBe('Role 6d4.\n\n#### Detalhe\n\nMais.')
    expect(secao(md, 'Perícias>Atributos')!.md).toBe('Não é este.')
    expect(secao(md, 'Criação de personagem>Equipamento')).toBeNull()
    expect(secao(md, 'Criação de personagem')!.md).toContain('Quem é.')
    expect(secao(md, 'Criação de personagem')!.md).not.toContain('Outra coisa.')
  })
  it('os livros de verdade têm as seções que o guia procura', () => {
    expect(secao(livro('manuel-do-jogador'), 'Preenchendo a ficha de personagem>Atributos')!.md).toMatch(/6d4/)
    expect(secao(livro('manuel-do-jogador'), 'A origem, em camadas')).not.toBeNull()
    expect(secao(livro('cybervamp-2277-livro-do-jogador'), 'Criação de personagem>Atributos')).not.toBeNull()
    expect(secao(livro('aerthe-livro-do-jogador'), 'Criação de personagem>Perícias')).not.toBeNull()
  })
  it('cada sistema acha o seu livro; o Core usa o Manuel', () => {
    expect(livroDoSistema('sarp-core', 'core')).toBe('manuel-do-jogador')
    expect(livroDoSistema('cybervamp-2277')).toBe('cybervamp-2277-livro-do-jogador')
    expect(livroDoSistema('aerthe')).toBe('aerthe-livro-do-jogador')
    expect(livroDoSistema('nao-existe')).toBeNull()
  })
})

describe('livros: Markdown em HTML', () => {
  it('escapa o HTML e monta negrito, itálico, código, listas e tabelas', () => {
    const h = mdParaHtml('Texto **forte** e *leve* com `cod` <script>x</script>.\n\n- um\n- dois\n\n| A | B |\n| --- | --- |\n| 1 | 2 |')
    expect(h).toContain('<p>Texto <strong>forte</strong> e <em>leve</em> com <code>cod</code> &lt;script&gt;x&lt;/script&gt;.</p>')
    expect(h).toContain('<ul><li>um</li><li>dois</li></ul>')
    expect(h).toContain('<th>A</th>')
    expect(h).toContain('<td>2</td>')
    expect(h).not.toContain('<script>')
  })
  it('títulos descem de nível, imagens viram só a descrição e links só o texto', () => {
    expect(mdParaHtml('#### Detalhe')).toBe('<h4>Detalhe</h4>')
    expect(mdParaHtml('![Mapa da cidade](imagens/x.svg)')).toBe('<p><em>[Mapa da cidade]</em></p>')
    expect(mdParaHtml('Veja [o site](https://x.y).')).toBe('<p>Veja o site.</p>')
  })
  it('lista numerada, citação e linha quebrada no parágrafo', () => {
    expect(mdParaHtml('1. primeiro\n2. segundo')).toBe('<ol><li>primeiro</li><li>segundo</li></ol>')
    expect(mdParaHtml('> Cuidado.')).toBe('<blockquote><p>Cuidado.</p></blockquote>')
    expect(mdParaHtml('uma\nlinha')).toBe('<p>uma linha</p>')
  })
  it('converte o Manuel inteiro sem quebrar', () => {
    const h = mdParaHtml(livro('manuel-do-jogador'))
    expect(h.length).toBeGreaterThan(20000)
    expect(h).not.toMatch(/<script/i)
  })
})

describe('livros: verbetes', () => {
  const md = `## Perícias\n\n| Perícia | Grupo | Atributos |\n| --- | --- | --- |\n| Acrobacia | Física | AGI |\n| Conhecimento\\* | Mental | INT |\n\n## Traços\n\n- **Visão no escuro:** enxerga sem luz até 18 m.\n  continua aqui.\n- **Outro:** nada.\n\n### Morrendo\n\nO personagem perde 1 PV por turno.\n`
  it('acha a linha da tabela e mostra as colunas como lista', () => {
    const v = verbete(md, 'Acrobacia')!
    expect(v.titulo).toBe('Acrobacia (Perícias)')
    expect(v.md).toBe('- **Grupo:** Física\n- **Atributos:** AGI')
    expect(verbete(md, 'Conhecimento')!.md).toContain('INT')
  })
  it('acha o item em negrito e o título igual ao nome', () => {
    expect(verbete(md, 'Visão no escuro')!.md).toBe('**Visão no escuro:** enxerga sem luz até 18 m. continua aqui.')
    expect(verbete(md, 'Morrendo')!.md).toBe('O personagem perde 1 PV por turno.')
    expect(verbete(md, 'Perícia')).toBeNull()               // o cabeçalho da tabela não é verbete
    expect(verbete(md, 'Inexistente')).toBeNull()
  })
  it('acha perícias e qualidades nos livros de verdade', () => {
    expect(verbete(livro('cybervamp-2277-livro-do-jogador'), 'Hacking')).not.toBeNull()
    expect(verbete(livro('cybervamp-2277-livro-do-jogador'), 'Ambidestro')!.md).toMatch(/Desvantagem/)
    expect(verbete(livro('aerthe-livro-do-jogador'), 'Furtividade')).not.toBeNull()
  })
})

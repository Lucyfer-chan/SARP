// Os livros de regras dentro do app: acha uma seção pelo título e a mostra em HTML.
//
// Os livros são o Markdown da pasta livros/ (a versão oficial das regras). Cada sistema usa o
// livro de mesmo nome (livros/<id do pacote>-livro-do-jogador.md); o Core usa o Manuel do
// Jogador. Os livros só são carregados quando alguém abre um trecho.

const arquivos = import.meta.glob('../../../livros/*.md', { query: '?raw', import: 'default' }) as Record<string, () => Promise<string>>
const carregados = new Map<string, Promise<string>>()

export const MANUEL = 'manuel-do-jogador'

/** O nome do livro de um sistema, ou null se não há livro para ele. O Core usa o Manuel. */
export function livroDoSistema(id: string, tipo?: string): string | null {
  if (tipo === 'core' || id === 'sarp-core') return MANUEL
  const nome = `${id}-livro-do-jogador`
  return `../../../livros/${nome}.md` in arquivos ? nome : null
}

export function carregarLivro(nome: string): Promise<string> {
  const caminho = `../../../livros/${nome}.md`
  if (!arquivos[caminho]) return Promise.reject(new Error(`Livro não encontrado: ${nome}`))
  let p = carregados.get(nome)
  if (!p) { p = arquivos[caminho](); carregados.set(nome, p) }
  return p
}

/** "3. Atributos" e "atributos" ficam iguais: sem número na frente, sem acento, sem pontuação. */
export function normalizar(t: string): string {
  return t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/^\s*\d+[a-z]?\.\s*/, '').replace(/[*_`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
}

interface Titulo { linha: number; nivel: number; texto: string }
function titulos(linhas: string[]): Titulo[] {
  const r: Titulo[] = []
  let cerca = false
  linhas.forEach((l, i) => {
    if (/^```/.test(l)) cerca = !cerca
    const m = !cerca && /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(l)
    if (m) r.push({ linha: i, nivel: m[1].length, texto: m[2] })
  })
  return r
}

export interface Secao { titulo: string; nivel: number; md: string }

/**
 * Acha uma seção pelo caminho de títulos, separados por ">": "Criação de personagem>Atributos" é o
 * "Atributos" de dentro do "Criação de personagem". O título casa se começar igual (sem acento,
 * número ou pontuação). Devolve o Markdown da seção, sem o título, até o próximo título do mesmo
 * nível ou de um nível acima.
 */
export function secao(md: string, caminho: string): Secao | null {
  const linhas = md.split(/\r?\n/)
  const ts = titulos(linhas)
  let ini = 0, fim = linhas.length, achado: Titulo | null = null
  for (const parte of caminho.split('>').map(normalizar)) {
    const t = ts.find((t) => t.linha >= ini && t.linha < fim && t.linha !== achado?.linha
      && (achado ? t.nivel > achado.nivel : true) && normalizar(t.texto).startsWith(parte))
    if (!t) return null
    achado = t
    ini = t.linha + 1
    const prox = ts.find((x) => x.linha > t.linha && x.nivel <= t.nivel)
    fim = Math.min(fim, prox ? prox.linha : linhas.length)
  }
  if (!achado) return null
  return { titulo: achado.texto.replace(/^\s*\d+[a-z]?\.\s*/, ''), nivel: achado.nivel, md: linhas.slice(ini, fim).join('\n').trim() }
}

// ---------------- Markdown -> HTML (o que os livros usam) ----------------
const escapar = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function emLinha(s: string): string {
  return escapar(s)
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '<em>[$1]</em>')                 // imagem: só a descrição
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')                              // link: só o texto
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?=[^*\w]|$)/g, '$1<em>$2</em>')
    .replace(/(^|[^\w])_([^_\s][^_]*?)_(?=[^\w]|$)/g, '$1<em>$2</em>')
}

const celulas = (l: string) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim())

/** Markdown em HTML seguro: escapa tudo e só monta títulos, parágrafos, listas, tabelas e citações. */
export function mdParaHtml(md: string, nivelBase = 3): string {
  const linhas = md.split(/\r?\n/)
  const out: string[] = []
  let i = 0
  while (i < linhas.length) {
    const l = linhas[i]
    if (!l.trim()) { i++; continue }
    const h = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(l)
    if (h) {
      const n = Math.min(6, Math.max(nivelBase + 1, h[1].length))
      out.push(`<h${n}>${emLinha(h[2])}</h${n}>`); i++; continue
    }
    if (/^```/.test(l)) {
      const bloco: string[] = []
      for (i++; i < linhas.length && !/^```/.test(linhas[i]); i++) bloco.push(linhas[i])
      i++
      out.push(`<pre><code>${escapar(bloco.join('\n'))}</code></pre>`); continue
    }
    if (/^\s*\|/.test(l) && i + 1 < linhas.length && /^\s*\|?\s*:?-{2,}/.test(linhas[i + 1])) {
      const cab = celulas(l)
      const corpo: string[][] = []
      for (i += 2; i < linhas.length && /^\s*\|/.test(linhas[i]); i++) corpo.push(celulas(linhas[i]))
      out.push(`<div class="tabela"><table><thead><tr>${cab.map((c) => `<th>${emLinha(c)}</th>`).join('')}</tr></thead><tbody>${
        corpo.map((r) => `<tr>${r.map((c) => `<td>${emLinha(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`)
      continue
    }
    if (/^\s*>/.test(l)) {
      const bloco: string[] = []
      for (; i < linhas.length && /^\s*>/.test(linhas[i]); i++) bloco.push(linhas[i].replace(/^\s*>\s?/, ''))
      out.push(`<blockquote>${mdParaHtml(bloco.join('\n'), nivelBase)}</blockquote>`); continue
    }
    const lista = /^(\s*)([-*+]|\d+\.)\s+/.exec(l)
    if (lista) {
      const ordenada = /\d/.test(lista[2])
      const itens: string[] = []
      for (; i < linhas.length; i++) {
        const m = /^(\s*)([-*+]|\d+\.)\s+(.*)$/.exec(linhas[i])
        if (m && m[1].length <= lista[1].length) itens.push(m[3])
        else if (linhas[i].trim() && /^\s{2,}/.test(linhas[i]) && itens.length) itens[itens.length - 1] += '\n' + linhas[i].replace(/^\s{2,4}/, '')
        else break
      }
      const tag = ordenada ? 'ol' : 'ul'
      out.push(`<${tag}>${itens.map((t) => {
        const [primeira, ...resto] = t.split('\n')
        return `<li>${emLinha(primeira)}${resto.length ? mdParaHtml(resto.join('\n'), nivelBase) : ''}</li>`
      }).join('')}</${tag}>`)
      continue
    }
    const par: string[] = []
    for (; i < linhas.length && linhas[i].trim() && !/^(#{1,6}\s|```|\s*>|\s*([-*+]|\d+\.)\s)/.test(linhas[i])
      && !(/^\s*\|/.test(linhas[i]) && /^\s*\|?\s*:?-{2,}/.test(linhas[i + 1] ?? '')); i++) par.push(linhas[i].trim())
    out.push(`<p>${emLinha(par.join(' '))}</p>`)
  }
  return out.join('\n')
}

/**
 * Os trechos para um assunto: procura cada caminho no livro do sistema e, se nenhum existir lá,
 * no Manuel. Devolve as seções achadas (sem repetir), com o nome do livro de onde vieram.
 */
export async function trechos(sistemaId: string, tipo: string | undefined, noCenario: string[], noManuel: string[]): Promise<(Secao & { livro: string })[]> {
  const proprio = livroDoSistema(sistemaId, tipo)
  const achar = async (livro: string, caminhos: string[]) => {
    const md = await carregarLivro(livro)
    const vistas = new Set<string>()
    const r: (Secao & { livro: string })[] = []
    for (const c of caminhos) {
      const s = secao(md, c)
      if (s && !vistas.has(s.md)) { vistas.add(s.md); r.push({ ...s, livro }) }
    }
    return r
  }
  if (proprio && proprio !== MANUEL) {
    const r = await achar(proprio, noCenario)
    if (r.length) return r
  }
  return achar(MANUEL, noManuel)
}

/** Uma linha de tabela vira uma lista "Coluna: valor" (fica legível sozinha, fora da tabela). */
function linhaEmLista(cab: string[], linha: string[]): string {
  return cab.map((c, i) => (i === 0 || !linha[i] || linha[i] === '—' ? '' : `- **${c}:** ${linha[i]}`)).filter(Boolean).join('\n')
}

/**
 * O verbete de um nome (uma perícia, um traço, uma condição) num livro. Procura, nesta ordem:
 * um título igual ao nome; a linha de uma tabela que começa com ele; um parágrafo ou item de
 * lista que começa com ele em negrito. O título do verbete diz em que seção ele está.
 */
export function verbete(md: string, nome: string): Secao | null {
  const alvo = normalizar(nome)
  if (!alvo) return null
  const linhas = md.split(/\r?\n/)
  const ts = titulos(linhas)
  const t = ts.find((x) => normalizar(x.texto) === alvo)
  if (t) {
    const prox = ts.find((x) => x.linha > t.linha && x.nivel <= t.nivel)
    return { titulo: t.texto.replace(/^\s*\d+[a-z]?\.\s*/, ''), nivel: t.nivel, md: linhas.slice(t.linha + 1, prox ? prox.linha : linhas.length).join('\n').trim() }
  }
  const secaoDe = (i: number) => [...ts].reverse().find((x) => x.linha < i)?.texto.replace(/^\s*\d+[a-z]?\.\s*/, '')
  for (let i = 0; i < linhas.length; i++) {
    const l = linhas[i]
    if (/^\s*\|/.test(l) && !/^\s*\|?\s*:?-{2,}/.test(l)) {
      const cel = celulas(l)
      if (normalizar(cel[0].replace(/\\\*/g, '')) !== alvo) continue
      let k = i
      while (k > 0 && /^\s*\|/.test(linhas[k - 1])) k--
      const cab = celulas(linhas[k])
      if (k === i) continue                                  // é o cabeçalho, não uma linha
      const de = secaoDe(i)
      return { titulo: `${cel[0].replace(/\*\*/g, '')}${de ? ` (${de})` : ''}`, nivel: 6, md: linhaEmLista(cab, cel) }
    }
    const m = /^\s*(?:[-*+]\s+)?\*\*([^*]+?)[:.]?\*\*/.exec(l)
    if (m && normalizar(m[1]) === alvo) {
      const bloco = [l.replace(/^\s*[-*+]\s+/, '')]
      for (let k = i + 1; k < linhas.length && linhas[k].trim() && !/^\s*([-*+]\s|#|\|)/.test(linhas[k]); k++) bloco.push(linhas[k].trim())
      const de = secaoDe(i)
      return { titulo: `${m[1]}${de ? ` (${de})` : ''}`, nivel: 6, md: bloco.join(' ') }
    }
  }
  return null
}

/** O verbete no livro do sistema e, se não houver, no Manuel. */
export async function procurarVerbete(sistemaId: string, tipo: string | undefined, nome: string): Promise<(Secao & { livro: string }) | null> {
  const proprio = livroDoSistema(sistemaId, tipo)
  for (const livro of [...new Set([proprio, MANUEL].filter(Boolean) as string[])]) {
    const v = verbete(await carregarLivro(livro), nome)
    if (v) return { ...v, livro }
  }
  return null
}

export const NOME_LIVRO: Record<string, string> = {
  [MANUEL]: 'Manuel do Jogador',
  'aerthe-livro-do-jogador': 'Livro do Jogador do Aerthe',
  'cybervamp-2277-livro-do-jogador': 'Livro do Jogador do Cybervamp 2277',
}
export const nomeLivro = (l: string) => NOME_LIVRO[l] ?? l.replace(/-/g, ' ')

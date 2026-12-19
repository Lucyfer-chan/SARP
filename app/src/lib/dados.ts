// Rolador livre: lê fórmulas de dados (2d6+3, 6d4kh5-1, d%) e rola.
//
// Gramática: termos separados por + ou −. Um termo é um número ou [N]dM, com M um número
// ou % (= 100). Depois do dado, opcional: kh K (fica com os K maiores; k K é o mesmo),
// kl K (fica com os K menores), dl K (tira os K menores), dh K (tira os K maiores).
// Ex.: a rolagem de atributo do Core (6d4, tira o menor, −1) é 6d4dl1-1 ou 6d4kh5-1.

export const LIMITE_DADOS = 100   // dados num termo
export const LIMITE_FACES = 1000
export const LIMITE_TERMOS = 20

export type Manter = { tipo: 'kh' | 'kl'; n: number } | null

export interface TermoDado { tipo: 'dado'; sinal: 1 | -1; n: number; faces: number; manter: Manter; texto: string }
export interface TermoNumero { tipo: 'numero'; sinal: 1 | -1; valor: number; texto: string }
export type Termo = TermoDado | TermoNumero

export interface Formula { termos: Termo[]; texto: string }

export interface ResultadoTermo {
  termo: Termo
  dados: number[]          // todos os dados rolados, na ordem
  mantidos: boolean[]      // quais entram na soma (os outros foram descartados)
  valor: number            // com o sinal
}
export interface ResultadoFormula { formula: string; total: number; termos: ResultadoTermo[] }

export class ErroFormula extends Error {}

/** Lê uma fórmula. Lança ErroFormula com uma mensagem para o jogador. */
export function lerFormula(entrada: string): Formula {
  // espaço entre dois pedaços sem + ou − ("2d6 3") seria lido junto ("2d63"): recusa
  if (/[\dd%]\s+[\dd]/i.test(entrada.trim())) throw new ErroFormula('Separe as partes com + ou −, como 2d6+3.')
  const s = entrada.replace(/\s+/g, '').replace(/−/g, '-').toLowerCase()
  if (!s) throw new ErroFormula('Escreva uma fórmula, como 2d6+3.')
  const termos: Termo[] = []
  let i = 0
  while (i < s.length) {
    let sinal: 1 | -1 = 1
    if (s[i] === '+' || s[i] === '-') { sinal = s[i] === '-' ? -1 : 1; i++ }
    else if (termos.length) throw new ErroFormula(`Esperava + ou − antes de "${s.slice(i)}".`)
    const m = /^(\d*)d(\d+|%)((?:kh|kl|dh|dl|k)(\d+))?|^(\d+)/.exec(s.slice(i))
    if (!m) throw new ErroFormula(`Não entendi "${s.slice(i) || s}". Use algo como 2d6+3.`)
    i += m[0].length
    if (m[5] !== undefined) {
      termos.push({ tipo: 'numero', sinal, valor: Number(m[5]), texto: m[5] })
    } else {
      const n = m[1] === '' ? 1 : Number(m[1])
      const faces = m[2] === '%' ? 100 : Number(m[2])
      if (n < 1) throw new ErroFormula('Role pelo menos 1 dado.')
      if (n > LIMITE_DADOS) throw new ErroFormula(`No máximo ${LIMITE_DADOS} dados de uma vez.`)
      if (faces < 2 || faces > LIMITE_FACES) throw new ErroFormula(`Um dado tem de 2 a ${LIMITE_FACES} faces.`)
      let manter: Manter = null
      if (m[3]) {
        const op = m[3].replace(/\d+$/, '')
        const k = Number(m[4])
        if (op === 'k' || op === 'kh') manter = { tipo: 'kh', n: k }
        else if (op === 'kl') manter = { tipo: 'kl', n: k }
        else if (op === 'dl') manter = { tipo: 'kh', n: n - k }
        else manter = { tipo: 'kl', n: n - k }   // dh
        if (manter.n < 1 || manter.n > n) throw new ErroFormula(`Em ${m[0]}, sobra de 1 a ${n} dados.`)
        if (manter.n === n) manter = null
      }
      termos.push({ tipo: 'dado', sinal, n, faces, manter, texto: m[0] })
    }
    if (termos.length > LIMITE_TERMOS) throw new ErroFormula(`No máximo ${LIMITE_TERMOS} partes numa fórmula.`)
  }
  if (!termos.some((t) => t.tipo === 'dado')) throw new ErroFormula('A fórmula precisa de pelo menos um dado, como d20.')
  return { termos, texto: textoFormula(termos) }
}

/** A fórmula escrita do jeito padrão: 2d6 + 3, 6d4kh5 − 1. */
export function textoFormula(termos: Termo[]): string {
  return termos.map((t, i) => (i === 0 ? (t.sinal < 0 ? '−' : '') : t.sinal < 0 ? ' − ' : ' + ') + t.texto).join('')
}

/** Um inteiro de 1 a faces. Usa o gerador do navegador quando há. */
export function dadoAleatorio(faces: number): number {
  const c = globalThis.crypto
  if (c?.getRandomValues) {
    // descarta o resto que deixaria a distribuição torta
    const limite = Math.floor(0x100000000 / faces) * faces
    const b = new Uint32Array(1)
    do c.getRandomValues(b); while (b[0] >= limite)
    return (b[0] % faces) + 1
  }
  return 1 + Math.floor(Math.random() * faces)
}

/** Rola uma fórmula já lida. `dado` permite testar com valores fixos. */
export function rolarFormula(f: Formula, dado: (faces: number) => number = dadoAleatorio): ResultadoFormula {
  let total = 0
  const termos: ResultadoTermo[] = f.termos.map((t) => {
    if (t.tipo === 'numero') { total += t.sinal * t.valor; return { termo: t, dados: [], mantidos: [], valor: t.sinal * t.valor } }
    const dados = Array.from({ length: t.n }, () => dado(t.faces))
    const mantidos = dados.map(() => true)
    if (t.manter) {
      // ordena os índices; no empate, descarta o que veio depois
      const ordem = dados.map((v, i) => i).sort((a, b) => (t.manter!.tipo === 'kh' ? dados[b] - dados[a] : dados[a] - dados[b]) || a - b)
      for (const i of ordem.slice(t.manter.n)) mantidos[i] = false
    }
    const soma = dados.reduce((s, v, i) => s + (mantidos[i] ? v : 0), 0)
    total += t.sinal * soma
    return { termo: t, dados, mantidos, valor: t.sinal * soma }
  })
  return { formula: f.texto, total, termos }
}

/** Lê e rola de uma vez. */
export function rolarTexto(entrada: string, dado?: (faces: number) => number): ResultadoFormula {
  return rolarFormula(lerFormula(entrada), dado)
}

/** O detalhe para o histórico e o chat: 6d4kh5 [3, (1), 4, 2, 4, 3] − 1. Descartados entre parênteses. */
export function detalhe(r: ResultadoFormula): string {
  return r.termos.map((t, i) => {
    const s = i === 0 ? (t.termo.sinal < 0 ? '−' : '') : t.termo.sinal < 0 ? ' − ' : ' + '
    if (t.termo.tipo === 'numero') return s + t.termo.valor
    const lista = t.dados.map((v, j) => (t.mantidos[j] ? String(v) : `(${v})`)).join(', ')
    return `${s}${t.termo.texto} [${lista}]`
  }).join('')
}

/** Junta um dado à fórmula: d6 em "2d6+1" vira "3d6+1"; um dado novo entra no fim. */
export function somarDado(formula: string, faces: number): string {
  const f = formula.trim()
  const nome = faces === 100 ? '(?:100|%)' : String(faces)
  const re = new RegExp(`(^|[+\\-−]\\s*)(\\d*)d${nome}(?![\\dkhld%])`, 'i')
  const m = re.exec(f)
  if (m) {
    const n = (m[2] === '' ? 1 : Number(m[2])) + 1
    return f.slice(0, m.index) + m[1] + `${n}d${faces}` + f.slice(m.index + m[0].length)
  }
  return f ? `${f}+d${faces}` : `d${faces}`
}

/** A rolagem de atributos do Core: 6d4, tira o menor, −1. */
export const FORMULA_ATRIBUTO = '6d4dl1-1'

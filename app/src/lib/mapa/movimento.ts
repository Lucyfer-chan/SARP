// Movimento no mapa: o caminho mais curto de uma casa a outra, desviando do que bloqueia.
//
// Bloqueiam a passagem:
//  - paredes; portas e janelas fechadas ou trancadas (abertas deixam passar);
//  - formas marcadas "não deixa passar" (a casa cujo centro cai dentro delas);
//  - a borda do mapa.
// Um passo liga o centro de uma casa ao de uma vizinha (8 nos quadrados, 6 nos hexágonos) e
// não pode cruzar nem encostar numa parede: nos quadrados, isso também impede cortar a quina
// de uma parede na diagonal. Cada passo é 1 casa (1,5 m), na diagonal também, como em
// distanciaCasas.
import {
  casaDoPonto, centroDaCasa, dentroDoMapa, pontoNaForma, type Grade, type Mapa, type Parede, type Ponto, type Token,
} from './geometria'

export type Casa = [number, number]

/** As paredes que bloqueiam o movimento agora. */
export function paredesQueBloqueiam(paredes: Parede[]): Parede[] {
  return paredes.filter((w) => w.tipo === 'parede' || w.estado !== 'aberta')
}

/** As casas vizinhas de uma casa (dentro do mapa). */
export function vizinhas(g: Grade, [c, l]: Casa): Casa[] {
  const passos: Casa[] = g.tipo === 'quadrado'
    ? [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
    : l & 1
      ? [[1, 0], [-1, 0], [0, -1], [1, -1], [0, 1], [1, 1]]
      : [[1, 0], [-1, 0], [-1, -1], [0, -1], [-1, 1], [0, 1]]
  return passos.map(([dc, dl]) => [c + dc, l + dl] as Casa).filter((x) => dentroDoMapa(g, x))
}

const EPS = 1e-9
const lado = (a: Ponto, b: Ponto, p: Ponto) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
const noSegmento = (a: Ponto, b: Ponto, p: Ponto) =>
  Math.min(a[0], b[0]) - EPS <= p[0] && p[0] <= Math.max(a[0], b[0]) + EPS &&
  Math.min(a[1], b[1]) - EPS <= p[1] && p[1] <= Math.max(a[1], b[1]) + EPS

/** Os segmentos a–b e c–d se cruzam ou se encostam? */
export function segmentosSeTocam(a: Ponto, b: Ponto, c: Ponto, d: Ponto): boolean {
  const d1 = lado(c, d, a), d2 = lado(c, d, b), d3 = lado(a, b, c), d4 = lado(a, b, d)
  if (((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS))) return true
  return (Math.abs(d1) <= EPS && noSegmento(c, d, a)) || (Math.abs(d2) <= EPS && noSegmento(c, d, b))
    || (Math.abs(d3) <= EPS && noSegmento(a, b, c)) || (Math.abs(d4) <= EPS && noSegmento(a, b, d))
}

/**
 * O terreno do mapa preparado para procurar caminhos: as casas que não se pode pisar e as
 * paredes separadas por casa (para não testar todas as paredes em cada passo).
 */
export interface Terreno {
  grade: Grade
  bloqueadas: Set<string>
  paredesPorCasa: Map<string, Parede[]>
}
const chave = ([c, l]: Casa) => `${c},${l}`

export function prepararTerreno(mapa: Mapa): Terreno {
  const g = mapa.grade
  const bloqueadas = new Set<string>()
  const formas = mapa.formas.filter((f) => f.bloqueia)
  if (formas.length)
    for (let l = 0; l < g.linhas; l++)
      for (let c = 0; c < g.colunas; c++) {
        const centro = centroDaCasa(g, [c, l])
        if (formas.some((f) => pontoNaForma(centro, f))) bloqueadas.add(chave([c, l]))
      }
  // Cada parede entra nas casas que a caixa dela (com folga de uma casa) cobre.
  const paredesPorCasa = new Map<string, Parede[]>()
  for (const w of paredesQueBloqueiam(mapa.paredes)) {
    const [c1, l1] = casaDoPonto(g, [Math.min(w.a[0], w.b[0]), Math.min(w.a[1], w.b[1])])
    const [c2, l2] = casaDoPonto(g, [Math.max(w.a[0], w.b[0]), Math.max(w.a[1], w.b[1])])
    for (let l = Math.max(0, l1 - 1); l <= Math.min(g.linhas - 1, l2 + 1); l++)
      for (let c = Math.max(0, c1 - 1); c <= Math.min(g.colunas - 1, c2 + 1); c++) {
        const k = chave([c, l])
        const lista = paredesPorCasa.get(k)
        if (lista) lista.push(w)
        else paredesPorCasa.set(k, [w])
      }
  }
  return { grade: g, bloqueadas, paredesPorCasa }
}

/** Dá para dar um passo de uma casa a uma vizinha? */
export function passoLivre(t: Terreno, de: Casa, para: Casa): boolean {
  if (t.bloqueadas.has(chave(para))) return false
  const a = centroDaCasa(t.grade, de), b = centroDaCasa(t.grade, para)
  const vistas = new Set<Parede>()
  for (const k of [chave(de), chave(para)])
    for (const w of t.paredesPorCasa.get(k) ?? []) {
      if (vistas.has(w)) continue
      vistas.add(w)
      if (segmentosSeTocam(a, b, w.a, w.b)) return false
    }
  return true
}

/**
 * O caminho mais curto (lista de casas, da origem ao destino, as duas incluídas), ou null se
 * não há caminho. `ocupadas`: casas onde não se pode terminar (outros tokens); passar por elas pode.
 */
export function acharCaminho(t: Terreno, de: Casa, para: Casa, ocupadas: Set<string> = new Set()): Casa[] | null {
  if (!dentroDoMapa(t.grade, para) || t.bloqueadas.has(chave(para)) || ocupadas.has(chave(para))) return null
  if (de[0] === para[0] && de[1] === para[1]) return [de]
  const veio = new Map<string, Casa | null>([[chave(de), null]])
  let fila: Casa[] = [de]
  while (fila.length) {
    const proxima: Casa[] = []
    for (const atual of fila)
      for (const v of vizinhas(t.grade, atual)) {
        const kv = chave(v)
        if (veio.has(kv) || !passoLivre(t, atual, v)) continue
        veio.set(kv, atual)
        if (v[0] === para[0] && v[1] === para[1]) {
          const caminho: Casa[] = [v]
          for (let p = veio.get(kv); p; p = veio.get(chave(p))!) caminho.push(p)
          return caminho.reverse()
        }
        proxima.push(v)
      }
    fila = proxima
  }
  return null
}

/**
 * A casa que o token ocupa para o caminho: a do centro dele. Um token de 2 casas, nos
 * quadrados, fica no canto entre 4 casas: conta a de cima à esquerda.
 */
export function casaDoToken(g: Grade, x: number, y: number, tamanho = 1): Casa {
  if (g.tipo === 'quadrado' && tamanho % 2 === 0) return casaDoPonto(g, [x - 0.5, y - 0.5])
  return casaDoPonto(g, [x, y])
}

/** As casas onde há outros tokens (visíveis para quem move), para não terminar em cima deles. */
export function casasOcupadas(g: Grade, tokens: Token[], menos: string, verOcultos: boolean): Set<string> {
  const r = new Set<string>()
  for (const t of tokens) {
    if (t.id === menos || (t.oculto && !verOcultos)) continue
    r.add(chave(casaDoToken(g, t.x, t.y, t.tamanho)))
  }
  return r
}

/** O plano de um movimento, para mostrar enquanto arrasta e para conferir ao soltar. */
export interface Plano {
  caminho: Ponto[]          // os centros das casas, do começo ao fim (para desenhar)
  casas: number             // quantos passos
  custo: number | null      // Energia; null fora de combate (mover é livre)
  ok: boolean
  motivo?: string           // por que não dá
}

/**
 * Planeja mover um token até um ponto (o destino já encaixado no grid).
 * `energia`: null fora de combate; senão, o que resta e quanto custa cada casa.
 */
export function planejarMovimento(t: Terreno, token: Token, destino: Ponto, tokens: Token[],
  energia: { restante: number; porCasa: number } | null, verOcultos = false): Plano {
  const de = casaDoToken(t.grade, token.x, token.y, token.tamanho)
  const para = casaDoToken(t.grade, destino[0], destino[1], token.tamanho)
  const ocupadas = casasOcupadas(t.grade, tokens, token.id, verOcultos)
  const caminho = acharCaminho(t, de, para, ocupadas)
  if (!caminho) {
    const motivo = !dentroDoMapa(t.grade, para) ? 'Fora do mapa.'
      : t.bloqueadas.has(chave(para)) ? 'Não dá para parar aí.'
      : ocupadas.has(chave(para)) ? 'Já tem alguém nessa casa.'
      : 'Não há caminho até aí.'
    return { caminho: [[token.x, token.y], destino], casas: 0, custo: null, ok: false, motivo }
  }
  const casas = caminho.length - 1
  const pontos = caminho.map((c) => centroDaCasa(t.grade, c))
  // o desenho começa e termina onde o token está e vai ficar (tokens de 2 casas ficam nos cantos)
  pontos[0] = [token.x, token.y]
  pontos[pontos.length - 1] = destino
  if (!energia) return { caminho: pontos, casas, custo: null, ok: true }
  const custo = casas * energia.porCasa
  if (custo > energia.restante)
    return { caminho: pontos, casas, custo, ok: false, motivo: `Precisa de ${custo} de Energia; você tem ${energia.restante}.` }
  return { caminho: pontos, casas, custo, ok: true }
}

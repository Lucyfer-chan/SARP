// Névoa de guerra: o que cada um enxerga no mapa.
//
// Com a névoa ligada, o jogador vê:
//  - o que os tokens dele enxergam: tudo o que uma linha reta a partir do centro do token
//    alcança sem passar por uma parede ou por uma porta fechada (janelas deixam ver);
//  - as casas que o Mestre revelou com o pincel.
// O resto do mapa fica coberto, e os tokens e itens cobertos não aparecem para ele.
// O Mestre vê tudo, com a névoa meio transparente por cima do que os jogadores não veem.
import {
  distanciaCasas, cantosHex, dentroDoMapa, tamanhoDoMapa, arred,
  type Grade, type Mapa, type Parede, type Ponto, type Revelado, type Token,
} from './geometria'
import { casaDoToken, segmentosSeTocam, type Casa } from './movimento'

// ---------------------------------------------------------------------------
// Linha de visão
// ---------------------------------------------------------------------------
type Segmento = [Ponto, Ponto]

/** Paredes e portas fechadas bloqueiam a visão; janelas e portas abertas, não. */
export function paredesQueBloqueiamVisao(paredes: Parede[]): Parede[] {
  return paredes.filter((w) => w.tipo === 'parede' || (w.tipo === 'porta' && w.estado !== 'aberta'))
}

/** Os segmentos que param a visão: as paredes que bloqueiam e a borda do mapa. */
export function segmentosDeVisao(mapa: Mapa): Segmento[] {
  const { largura, altura } = tamanhoDoMapa(mapa.grade)
  const borda: Segmento[] = [
    [[0, 0], [largura, 0]], [[largura, 0], [largura, altura]],
    [[largura, altura], [0, altura]], [[0, altura], [0, 0]],
  ]
  return [...paredesQueBloqueiamVisao(mapa.paredes).map((w) => [w.a, w.b] as Segmento), ...borda]
}

/**
 * As paredes separadas por casa (de 1 × 1), para que cada raio teste só as paredes das casas por
 * onde passa, e só até a primeira que encontra.
 */
interface Indice { colunas: number; linhas: number; casas: Segmento[][] }

function indexar(segmentos: Segmento[], largura: number, altura: number): Indice {
  const colunas = Math.ceil(largura) + 1, linhas = Math.ceil(altura) + 1
  const casas: Segmento[][] = Array.from({ length: colunas * linhas }, () => [])
  const prender = (v: number, max: number) => Math.max(0, Math.min(max - 1, Math.floor(v)))
  for (const s of segmentos) {
    const [a, b] = s
    for (let y = prender(Math.min(a[1], b[1]), linhas); y <= prender(Math.max(a[1], b[1]), linhas); y++)
      for (let x = prender(Math.min(a[0], b[0]), colunas); x <= prender(Math.max(a[0], b[0]), colunas); x++)
        casas[y * colunas + x].push(s)
  }
  return { colunas, linhas, casas }
}

/** A distância ao longo do raio (o, d) até o segmento, ou Infinity. */
function distanciaAte(o: Ponto, dx: number, dy: number, [a, b]: Segmento): number {
  const sx = b[0] - a[0], sy = b[1] - a[1]
  const den = dx * sy - dy * sx
  if (Math.abs(den) < 1e-12) return Infinity            // paralelo
  const ax = a[0] - o[0], ay = a[1] - o[1]
  const t = (ax * sy - ay * sx) / den                   // ao longo do raio
  const u = (ax * dy - ay * dx) / den                   // ao longo do segmento
  return t > 1e-9 && u >= -1e-9 && u <= 1 + 1e-9 ? t : Infinity
}

/** Onde o raio que sai de o, na direção (dx, dy), bate primeiro: anda de casa em casa (DDA). */
function bater(o: Ponto, dx: number, dy: number, ind: Indice): number {
  let cx = Math.max(0, Math.min(ind.colunas - 1, Math.floor(o[0])))
  let cy = Math.max(0, Math.min(ind.linhas - 1, Math.floor(o[1])))
  const passoX = dx > 0 ? 1 : -1, passoY = dy > 0 ? 1 : -1
  const deltaX = dx ? Math.abs(1 / dx) : Infinity, deltaY = dy ? Math.abs(1 / dy) : Infinity
  let maxX = dx ? ((dx > 0 ? cx + 1 : cx) - o[0]) / dx : Infinity
  let maxY = dy ? ((dy > 0 ? cy + 1 : cy) - o[1]) / dy : Infinity
  let melhor = Infinity
  const testados = new Set<Segmento>()
  for (;;) {
    for (const s of ind.casas[cy * ind.colunas + cx]) {
      if (testados.has(s)) continue
      testados.add(s)
      const t = distanciaAte(o, dx, dy, s)
      if (t < melhor) melhor = t
    }
    // a parede mais perto já está antes da saída desta casa: nenhuma outra casa tem uma mais perto
    if (melhor <= Math.min(maxX, maxY) + 1e-9) return melhor
    if (maxX < maxY) { cx += passoX; maxX += deltaX } else { cy += passoY; maxY += deltaY }
    if (cx < 0 || cy < 0 || cx >= ind.colunas || cy >= ind.linhas) return melhor
  }
}

/** Onde dois segmentos se cruzam (fora das pontas), ou null. */
function cruzamento([a, b]: Segmento, [c, d]: Segmento): Ponto | null {
  const rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1]
  const den = rx * sy - ry * sx
  if (Math.abs(den) < 1e-12) return null
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den
  const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den
  if (t <= 1e-9 || t >= 1 - 1e-9 || u <= 1e-9 || u >= 1 - 1e-9) return null
  return [a[0] + t * rx, a[1] + t * ry]
}

/**
 * Os cantos que podem mudar a borda do que se vê: as pontas das paredes e os pontos onde uma
 * parede cruza outra ou a borda do mapa (só se testam pares de paredes que dividem uma casa).
 */
function cantosDe(segmentos: Segmento[], ind: Indice): Ponto[] {
  const cantos: Ponto[] = segmentos.flat()
  const pares = new Set<string>()
  const id = new Map(segmentos.map((s, i) => [s, i]))
  for (const lista of ind.casas)
    for (let i = 0; i < lista.length; i++)
      for (let j = i + 1; j < lista.length; j++) {
        const a = id.get(lista[i])!, b = id.get(lista[j])!
        const k = a < b ? `${a},${b}` : `${b},${a}`
        if (pares.has(k)) continue
        pares.add(k)
        const x = cruzamento(lista[i], lista[j])
        if (x) cantos.push(x)
      }
  return cantos
}

/** Os segmentos do mapa já preparados para os raios (prepare uma vez, use para todos os tokens). */
export interface Paredes { indice: Indice; cantos: Ponto[] }
export function prepararVisao(mapa: Mapa): Paredes {
  const segmentos = segmentosDeVisao(mapa)
  const { largura, altura } = tamanhoDoMapa(mapa.grade)
  const indice = indexar(segmentos, largura, altura)
  return { indice, cantos: cantosDe(segmentos, indice) }
}

/**
 * O polígono do que se enxerga a partir de um ponto: um raio para cada canto (e um pouco para
 * cada lado, para passar pelas quinas), ordenados pelo ângulo.
 */
export function poligonoDeVisao(o: Ponto, p: Paredes): Ponto[] {
  const angulos: number[] = []
  const vistos = new Set<string>()
  for (const c of p.cantos) {
    const k = `${c[0]},${c[1]}`
    if (vistos.has(k)) continue
    vistos.add(k)
    const a = Math.atan2(c[1] - o[1], c[0] - o[0])
    angulos.push(a - 1e-5, a, a + 1e-5)
  }
  angulos.sort((x, y) => x - y)
  const pontos: Ponto[] = []
  for (const a of angulos) {
    const dx = Math.cos(a), dy = Math.sin(a)
    const t = bater(o, dx, dy, p.indice)
    if (Number.isFinite(t)) pontos.push([o[0] + dx * t, o[1] + dy * t])
  }
  return pontos
}

/** Dá para ver (e atirar) em linha reta de a até b? Paredes e portas fechadas no meio impedem. */
export function linhaDeVisao(mapa: Mapa, a: Ponto, b: Ponto): boolean {
  return !paredesQueBloqueiamVisao(mapa.paredes).some((w) => segmentosSeTocam(a, b, w.a, w.b))
}

/** O ponto está dentro do polígono? (par-ímpar) */
export function dentroDoPoligono(p: Ponto, v: Ponto[]): boolean {
  let dentro = false
  for (let i = 0, j = v.length - 1; i < v.length; j = i++) {
    const [xi, yi] = v[i], [xj, yj] = v[j]
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) dentro = !dentro
  }
  return dentro
}

// ---------------------------------------------------------------------------
// Casas reveladas pelo Mestre (um bit por casa, em base64, com o tamanho do grid em que foram
// pintadas: se o Mestre muda o grid, as casas continuam no mesmo lugar)
// ---------------------------------------------------------------------------

export function lerRevelado(g: Grade, r: Revelado | null | undefined): Uint8Array {
  const bits = new Uint8Array(Math.ceil((g.colunas * g.linhas) / 8))
  if (!r?.bits) return bits
  let bruto: string
  try { bruto = atob(r.bits) } catch { return bits }
  for (let l = 0; l < Math.min(r.linhas, g.linhas); l++)
    for (let c = 0; c < Math.min(r.colunas, g.colunas); c++) {
      const i = l * r.colunas + c
      if ((bruto.charCodeAt(i >> 3) >> (i & 7)) & 1) {
        const j = l * g.colunas + c
        bits[j >> 3] |= 1 << (j & 7)
      }
    }
  return bits
}

export function gravarRevelado(g: Grade, bits: Uint8Array): Revelado | null {
  if (!bits.some((b) => b)) return null
  let bruto = ''
  for (const b of bits) bruto += String.fromCharCode(b)
  return { colunas: g.colunas, linhas: g.linhas, bits: btoa(bruto) }
}

export const casaRevelada = (g: Grade, bits: Uint8Array, [c, l]: Casa) => {
  const i = l * g.colunas + c
  return dentroDoMapa(g, [c, l]) && ((bits[i >> 3] >> (i & 7)) & 1) === 1
}

/** Marca (ou desmarca) as casas a até `raio` casas do centro. */
export function pintarCasas(g: Grade, bits: Uint8Array, centro: Casa, raio: number, revelar: boolean) {
  for (let l = centro[1] - raio - 1; l <= centro[1] + raio + 1; l++)
    for (let c = centro[0] - raio - 1; c <= centro[0] + raio + 1; c++) {
      if (!dentroDoMapa(g, [c, l]) || distanciaCasas(g, centro, [c, l]) > raio) continue
      const i = l * g.colunas + c
      if (revelar) bits[i >> 3] |= 1 << (i & 7)
      else bits[i >> 3] &= ~(1 << (i & 7))
    }
}

/** Todas as casas reveladas (ou nenhuma). */
export function preencherCasas(g: Grade, revelar: boolean): Revelado | null {
  const bits = new Uint8Array(Math.ceil((g.colunas * g.linhas) / 8))
  if (revelar) for (let i = 0; i < g.colunas * g.linhas; i++) bits[i >> 3] |= 1 << (i & 7)
  return gravarRevelado(g, bits)
}

/** Um caminho SVG com as casas reveladas (nos quadrados, as casas seguidas de uma linha viram um retângulo só). */
export function caminhoReveladas(g: Grade, bits: Uint8Array): string {
  const partes: string[] = []
  for (let l = 0; l < g.linhas; l++) {
    if (g.tipo === 'quadrado') {
      for (let c = 0; c < g.colunas; c++) {
        if (!casaRevelada(g, bits, [c, l])) continue
        let fim = c
        while (fim + 1 < g.colunas && casaRevelada(g, bits, [fim + 1, l])) fim++
        partes.push(`M${c} ${l}h${fim - c + 1}v1h${-(fim - c + 1)}Z`)
        c = fim
      }
    } else {
      for (let c = 0; c < g.colunas; c++)
        if (casaRevelada(g, bits, [c, l]))
          partes.push('M' + cantosHex(c, l).map(([x, y]) => `${arred(x)} ${arred(y)}`).join('L') + 'Z')
    }
  }
  return partes.join('')
}

/** Só a borda da área revelada (os lados de casa revelada que dão para casa não revelada), para o Mestre. */
export function contornoReveladas(g: Grade, bits: Uint8Array): string {
  const partes: string[] = []
  const r = (c: number, l: number) => casaRevelada(g, bits, [c, l])
  for (let l = 0; l < g.linhas; l++)
    for (let c = 0; c < g.colunas; c++) {
      if (!r(c, l)) continue
      if (g.tipo === 'quadrado') {
        if (!r(c, l - 1)) partes.push(`M${c} ${l}h1`)
        if (!r(c + 1, l)) partes.push(`M${c + 1} ${l}v1`)
        if (!r(c, l + 1)) partes.push(`M${c} ${l + 1}h1`)
        if (!r(c - 1, l)) partes.push(`M${c} ${l}v1`)
      } else {
        // lados a partir do canto de cima, no sentido horário: NE, L, SE, SO, O, NO
        const impar = l & 1
        const viz: [number, number][] = [
          [c + impar, l - 1], [c + 1, l], [c + impar, l + 1], [c - 1 + impar, l + 1], [c - 1, l], [c - 1 + impar, l - 1],
        ]
        const k = cantosHex(c, l)
        viz.forEach(([vc, vl], i) => {
          if (r(vc, vl)) return
          const [a1, a2] = k[i], [b1, b2] = k[(i + 1) % 6]
          partes.push(`M${arred(a1)} ${arred(a2)}L${arred(b1)} ${arred(b2)}`)
        })
      }
    }
  return partes.join('')
}

// ---------------------------------------------------------------------------
// O que alguém vê
// ---------------------------------------------------------------------------
export interface Visao {
  /** um polígono para cada token de quem vê */
  poligonos: Ponto[][]
  /** as casas reveladas pelo Mestre */
  bits: Uint8Array
  grade: Grade
}

/** A visão a partir de alguns tokens (os do jogador, ou os de todos os jogadores, para o Mestre). */
export function calcularVisao(mapa: Mapa, olhos: Token[]): Visao {
  const paredes = prepararVisao(mapa)
  return {
    poligonos: olhos.map((t) => poligonoDeVisao([t.x, t.y], paredes)),
    bits: lerRevelado(mapa.grade, mapa.revelado),
    grade: mapa.grade,
  }
}

/** Um ponto do mapa está à vista? */
export function pontoVisivel(v: Visao, p: Ponto, tamanho = 1): boolean {
  if (casaRevelada(v.grade, v.bits, casaDoToken(v.grade, p[0], p[1], tamanho))) return true
  return v.poligonos.some((pol) => dentroDoPoligono(p, pol))
}

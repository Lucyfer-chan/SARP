// Mapa da mesa: tipos e contas do grid.
//
// Coordenadas "do mundo" em casas: uma casa (ou a distância entre os centros de dois hexágonos
// vizinhos) vale 1, que no jogo são 1,5 m (Manuel: mover 1,5 m custa 2 de Energia).
//  - Quadrados: a casa (c, l) ocupa [c, c+1] × [l, l+1]; as paredes ligam cantos de casas.
//  - Hexágonos "de ponta para cima", com as linhas ímpares deslocadas meia casa para a direita
//    (offset "odd-r"). As paredes ligam cantos de hexágonos.

export type TipoGrade = 'quadrado' | 'hex'
export interface Grade { tipo: TipoGrade; colunas: number; linhas: number }

export type TipoParede = 'parede' | 'porta' | 'janela'
export type EstadoPorta = 'aberta' | 'fechada' | 'trancada'
export interface Parede {
  id: string
  a: [number, number]; b: [number, number]
  tipo: TipoParede
  /** 1 fina, 2 média, 3 grossa (só o desenho; toda parede bloqueia igual) */
  espessura: 1 | 2 | 3
  /** só portas e janelas: aberta deixa passar; trancada só o Mestre (ou um teste) abre */
  estado?: EstadoPorta
}

export type TipoForma = 'retangulo' | 'circulo' | 'poligono'
export interface Forma {
  id: string; tipo: TipoForma
  /** retângulo: [x1, y1, x2, y2]; círculo: [cx, cy, raio]; polígono: [x1, y1, x2, y2, …] */
  pontos: number[]
  cor: string; opacidade: number
  /** terreno que não deixa passar (uma rocha, um rio fundo) */
  bloqueia?: boolean
  nome?: string
}

export interface ItemMapa {
  id: string; x: number; y: number
  nome: string; icone: string; cor: string
  descricao: string
  /** o que acontece quando um jogador interage (o Mestre escreve; aparece para quem interagir) */
  interacao?: string
}

export interface FundoMapa { x: number; y: number; largura: number; altura: number; versao: number }

/** Casas que o Mestre revelou na névoa: um bit por casa, em base64, no grid em que foram pintadas. */
export interface Revelado { colunas: number; linhas: number; bits: string }

export interface Mapa {
  nome: string
  grade: Grade
  paredes: Parede[]
  formas: Forma[]
  itens: ItemMapa[]
  fundo: FundoMapa | null
  /** névoa de guerra ligada (os jogadores só veem o que os tokens deles enxergam e o revelado) */
  nevoa?: boolean
  /** os jogadores enxergam também pelos tokens dos outros jogadores */
  visaoCompartilhada?: boolean
  revelado?: Revelado | null
  /** o grau que um tiro precisa alcançar neste mapa (a Dificuldade do Manuel); sem nada, Sucesso Parcial */
  dificuldadeTiro?: 'parcial' | 'moderado' | 'sucesso' | 'excepcional'
  criado: number; atualizado: number
}

export interface Token {
  id: string
  x: number; y: number
  nome: string; cor: string
  /** em casas: 1 (gente), 2 (grande), 3 (enorme) */
  tamanho: 1 | 2 | 3
  /** a ficha que o token representa, se houver: usuário do dono e id da ficha */
  ficha?: { dono: string; id: string } | null
  npc: boolean
  /** escondido dos jogadores pelo Mestre */
  oculto?: boolean
  /** o retrato da ficha (copiado dela pelo app do Mestre; os jogadores não leem a ficha dos outros) */
  imagem?: string | null
  /** marca da imagem original (sem recorte), guardada à parte em originais/{token}: muda quando ela muda */
  original?: string | null
}

/** A marca de uma imagem original: o tamanho e o fim do texto (o bastante para saber se ela mudou). */
export const marcaOriginal = (dataUrl: string) => `${dataUrl.length}:${dataUrl.slice(-40)}`

export type Ponto = [number, number]

// ---------------------------------------------------------------------------
// Hexágonos (de ponta para cima, distância entre centros vizinhos = 1)
// ---------------------------------------------------------------------------
export const HEX_RAIO = 1 / Math.sqrt(3)          // do centro a um canto
export const HEX_LARGURA = 1                       // de um lado reto ao outro
export const HEX_PASSO_Y = 1.5 * HEX_RAIO          // distância vertical entre linhas

/** Centro do hexágono da coluna c, linha l. */
export function centroHex(c: number, l: number): Ponto {
  return [HEX_LARGURA / 2 + HEX_LARGURA * (c + 0.5 * (l & 1)), HEX_RAIO + HEX_PASSO_Y * l]
}

/** Os 6 cantos de um hexágono, a partir do de cima, no sentido horário. */
export function cantosHex(c: number, l: number): Ponto[] {
  const [cx, cy] = centroHex(c, l)
  return Array.from({ length: 6 }, (_, i) => {
    const ang = (Math.PI / 180) * (60 * i - 90)
    return [cx + HEX_RAIO * Math.cos(ang), cy + HEX_RAIO * Math.sin(ang)] as Ponto
  })
}

/** Em que hexágono (coluna, linha) cai o ponto. */
export function hexDoPonto([x, y]: Ponto): [number, number] {
  const px = x - HEX_LARGURA / 2, py = y - HEX_RAIO
  const q = (Math.sqrt(3) / 3 * px - py / 3) / HEX_RAIO
  const r = (2 / 3 * py) / HEX_RAIO
  // arredondamento em coordenadas cúbicas
  let rx = Math.round(q), rz = Math.round(r)
  const ry = Math.round(-q - r)
  const dx = Math.abs(rx - q), dy = Math.abs(ry - (-q - r)), dz = Math.abs(rz - r)
  if (dx > dy && dx > dz) rx = -ry - rz
  else if (!(dy > dz)) rz = -rx - ry
  const l = rz
  return [rx + (l - (l & 1)) / 2, l]
}

/** Coordenadas cúbicas de uma casa hexagonal (para contar a distância). */
function cubo(c: number, l: number): [number, number, number] {
  const q = c - (l - (l & 1)) / 2
  return [q, l, -q - l]
}
export function distanciaHex(a: [number, number], b: [number, number]): number {
  const [x1, y1, z1] = cubo(...a), [x2, y2, z2] = cubo(...b)
  return Math.max(Math.abs(x1 - x2), Math.abs(y1 - y2), Math.abs(z1 - z2))
}

// ---------------------------------------------------------------------------
// Casas, centros e encaixe
// ---------------------------------------------------------------------------
/** Largura e altura do mapa, em unidades do mundo. */
export function tamanhoDoMapa(g: Grade): { largura: number; altura: number } {
  if (g.tipo === 'quadrado') return { largura: g.colunas, altura: g.linhas }
  return { largura: g.colunas * HEX_LARGURA + HEX_LARGURA / 2, altura: 2 * HEX_RAIO + (g.linhas - 1) * HEX_PASSO_Y }
}

/** A casa onde o ponto cai. */
export function casaDoPonto(g: Grade, p: Ponto): [number, number] {
  return g.tipo === 'quadrado' ? [Math.floor(p[0]), Math.floor(p[1])] : hexDoPonto(p)
}

/** O centro de uma casa. */
export function centroDaCasa(g: Grade, [c, l]: [number, number]): Ponto {
  return g.tipo === 'quadrado' ? [c + 0.5, l + 0.5] : centroHex(c, l)
}

export function dentroDoMapa(g: Grade, [c, l]: [number, number]): boolean {
  return c >= 0 && l >= 0 && c < g.colunas && l < g.linhas
}

/**
 * Onde um token de tamanho n fica quando solto num ponto. Tamanho ímpar: no centro da casa;
 * tamanho par (só nos quadrados): no canto mais perto, para ocupar 2×2 casas.
 */
export function encaixarToken(g: Grade, p: Ponto, tamanho = 1): Ponto {
  if (g.tipo === 'quadrado' && tamanho % 2 === 0) return [Math.round(p[0]), Math.round(p[1])]
  const [x, y] = centroDaCasa(g, casaDoPonto(g, p))
  return [arred(x), arred(y)]
}

/** Onde a ponta de uma parede encaixa: no canto de casa mais perto. */
export function encaixarParede(g: Grade, p: Ponto): Ponto {
  if (g.tipo === 'quadrado') return [Math.round(p[0]), Math.round(p[1])]
  const [c, l] = hexDoPonto(p)
  let melhor: Ponto = p, d = Infinity
  for (const k of cantosHex(c, l)) {
    const dk = (k[0] - p[0]) ** 2 + (k[1] - p[1]) ** 2
    if (dk < d) { d = dk; melhor = k }
  }
  return [arred(melhor[0]), arred(melhor[1])]
}
/** Arredonda para 4 casas decimais (evita 0.30000000000000004 nos documentos). */
export const arred = (n: number) => Math.round(n * 10000) / 10000

/** Distância em casas entre duas casas (quadrados: diagonal conta 1, como no tabuleiro). */
export function distanciaCasas(g: Grade, a: [number, number], b: [number, number]): number {
  if (g.tipo === 'hex') return distanciaHex(a, b)
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]))
}

// ---------------------------------------------------------------------------
// Desenho do grid
// ---------------------------------------------------------------------------
/** Um caminho SVG com todos os hexágonos do mapa (as bordas compartilhadas saem duas vezes; tudo bem). */
export function caminhoHexagonos(g: Grade): string {
  const partes: string[] = []
  for (let l = 0; l < g.linhas; l++)
    for (let c = 0; c < g.colunas; c++) {
      const k = cantosHex(c, l)
      partes.push('M' + k.map(([x, y]) => `${arred(x)} ${arred(y)}`).join('L') + 'Z')
    }
  return partes.join('')
}

// ---------------------------------------------------------------------------
// Seleção (perto de quê o ponteiro está)
// ---------------------------------------------------------------------------
/** Distância de um ponto a um segmento. */
export function distanciaAoSegmento(p: Ponto, a: Ponto, b: Ponto): number {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const t = dx || dy ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy))) : 0
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))
}

export function pontoNaForma(p: Ponto, f: Forma): boolean {
  const v = f.pontos
  if (f.tipo === 'retangulo') {
    const [x1, y1, x2, y2] = v
    return p[0] >= Math.min(x1, x2) && p[0] <= Math.max(x1, x2) && p[1] >= Math.min(y1, y2) && p[1] <= Math.max(y1, y2)
  }
  if (f.tipo === 'circulo') return Math.hypot(p[0] - v[0], p[1] - v[1]) <= v[2]
  // polígono: par-ímpar
  let dentro = false
  for (let i = 0, j = v.length - 2; i < v.length; j = i, i += 2) {
    const [xi, yi, xj, yj] = [v[i], v[i + 1], v[j], v[j + 1]]
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) dentro = !dentro
  }
  return dentro
}

/** Um id curto para paredes, formas, itens e tokens. */
export function novoIdMapa(): string {
  const l = 'abcdefghjkmnpqrstuvwxyz23456789'
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => l[b % l.length]).join('')
}

/** Um mapa vazio. */
export function mapaNovo(nome: string, grade: Grade): Mapa {
  const agora = Date.now()
  return { nome, grade, paredes: [], formas: [], itens: [], fundo: null, criado: agora, atualizado: agora }
}

export const LIMITES = { colunas: 120, linhas: 120, paredes: 2000, formas: 300, itens: 300 } as const

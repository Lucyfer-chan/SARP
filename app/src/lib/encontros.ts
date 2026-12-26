// Encontros preparados: o mestre monta antes da sessão um grupo de NPCs (com quantidade e, se
// quiser, um mapa da mesa) e traz tudo com um toque. Esta parte é pura; a nuvem fica em
// nuvem/encontros.ts e a tela em componentes/Encontros.svelte.
import { casasOcupadas } from './mapa/movimento'
import { centroDaCasa, dentroDoMapa, marcaOriginal, novoIdMapa, type Grade, type Mapa, type Token } from './mapa/geometria'
import { gerarNpc, modelosNpc, nomesEmGrupo } from './motor/npc'
import type { Ficha, Sistema } from './motor/tipos'

/** Um grupo de NPCs iguais: de onde vem a ficha e quantos são. */
export interface GrupoEncontro {
  tipo: 'modelo' | 'cenario' | 'oficina' | 'ficha'
  sistema: string
  /** id do modelo, do NPC do cenário, da inscrição na Oficina ou da ficha do mestre */
  origem: string
  nome: string
  qtd: number
  /** só modelos: nível (NIVEIS_NPC) e espécie ('' nenhuma, '*' sorteada) */
  nivel?: string
  especie?: string
}
export interface Encontro {
  id: string; nome: string; nota: string
  /** mapa da mesa onde os tokens entram (ou null: só as fichas) */
  mapa: string | null
  grupos: GrupoEncontro[]
  criado: number; atualizado: number
}
export const MAX_GRUPOS = 12
export const MAX_NPCS = 40
export const totalDeNpcs = (e: Pick<Encontro, 'grupos'>) => e.grupos.reduce((a, g) => a + g.qtd, 0)

/** Arruma o que a tela mandou; devolve o problema, em palavras, se houver. */
export function limparEncontro(e: Pick<Encontro, 'nome' | 'nota' | 'mapa' | 'grupos'>): { encontro?: Pick<Encontro, 'nome' | 'nota' | 'mapa' | 'grupos'>; erro?: string } {
  const nome = e.nome.trim().slice(0, 80)
  if (!nome) return { erro: 'Dê um nome ao encontro.' }
  if (!e.grupos.length) return { erro: 'Escolha pelo menos um NPC.' }
  if (e.grupos.length > MAX_GRUPOS) return { erro: `No máximo ${MAX_GRUPOS} tipos de NPC por encontro.` }
  const grupos = e.grupos.map((g): GrupoEncontro => ({
    tipo: g.tipo, sistema: g.sistema, origem: g.origem, nome: g.nome.trim().slice(0, 60) || 'NPC',
    qtd: Math.max(1, Math.min(20, Math.trunc(g.qtd) || 1)),
    ...(g.tipo === 'modelo' ? { nivel: g.nivel || 'comum', especie: g.especie ?? '' } : {}),
  }))
  if (totalDeNpcs({ grupos }) > MAX_NPCS) return { erro: `No máximo ${MAX_NPCS} NPCs por encontro.` }
  return { encontro: { nome, nota: e.nota.trim().slice(0, 1000), mapa: e.mapa || null, grupos } }
}

export interface Fontes {
  sistema: (id: string) => Sistema | undefined
  /** a ficha de uma inscrição da Oficina */
  oficina: (id: string) => Ficha | undefined
  /** uma ficha do mestre */
  ficha: (id: string) => Ficha | undefined
}

/** Monta as fichas do encontro, com nomes que não repetem os da mesa. O que não achou volta em "faltou". */
export function montarEncontro(e: Encontro, mesa: string, usados: string[], fontes: Fontes, rng: () => number = Math.random): { fichas: Ficha[]; faltou: string[] } {
  const fichas: Ficha[] = [], faltou: string[] = []
  const nomes = [...usados]
  for (const g of e.grupos) {
    const s = fontes.sistema(g.sistema)
    const molde = g.tipo === 'cenario' ? s?.assets?.npcs?.find((n) => n.id === g.origem)?.ficha as Ficha | undefined
      : g.tipo === 'oficina' ? fontes.oficina(g.origem) : g.tipo === 'ficha' ? fontes.ficha(g.origem) : undefined
    if (!s || (g.tipo === 'modelo' ? !modelosNpc(s).some((m) => m.id === g.origem) : !molde)) { faltou.push(g.nome); continue }
    for (const nome of nomesEmGrupo(g.nome, g.qtd, nomes)) {
      nomes.push(nome)
      let f: Ficha
      if (molde) {
        f = structuredClone(molde)
        f.ficha = { ...f.ficha, sistema: g.sistema, nome }
        delete f.ficha.publicada
        f.atributos ??= {}
        f.estado = { dano: {}, agravado: {}, energia_gasta: 0 }
      } else f = gerarNpc(s, { nome, modelo: g.origem, nivel: g.nivel, especie: g.especie, rng })
      f.ficha.mesa = mesa
      f.ficha.encontro = e.id
      fichas.push(f)
    }
  }
  return { fichas, faltou }
}

/** As casas livres mais perto do meio do mapa, para pôr n tokens sem empilhar. */
export function lugaresLivres(g: Grade, ocupadas: Set<string>, n: number): [number, number][] {
  const meio: [number, number] = [Math.floor(g.colunas / 2), Math.floor(g.linhas / 2)]
  const [mx, my] = centroDaCasa(g, meio)
  const casas: { casa: [number, number]; d: number }[] = []
  for (let l = 0; l < g.linhas; l++) for (let c = 0; c < g.colunas; c++) {
    if (!dentroDoMapa(g, [c, l]) || ocupadas.has(`${c},${l}`)) continue
    const [x, y] = centroDaCasa(g, [c, l])
    casas.push({ casa: [c, l], d: Math.hypot(x - mx, y - my) })
  }
  const livres = casas.sort((a, b) => a.d - b.d).slice(0, n).map((x) => x.casa)
  // mapa cheio: os que sobram ficam no meio (o mestre arrasta)
  while (livres.length < n) livres.push(meio)
  return livres
}

/** Os tokens dos NPCs que entram, em casas livres do mapa. */
export function tokensDoEncontro(m: Pick<Mapa, 'grade'>, jaEstao: Token[], npcs: { id: string; dono: string; ficha: Ficha }[], oculto: boolean): Token[] {
  const lugares = lugaresLivres(m.grade, casasOcupadas(m.grade, jaEstao, '', true), npcs.length)
  return npcs.map((n, i) => {
    const [x, y] = centroDaCasa(m.grade, lugares[i])
    return { id: novoIdMapa(), x, y, nome: n.ficha.ficha.nome.slice(0, 80), cor: '#7a2e2e', tamanho: 1, npc: true,
             ficha: { dono: n.dono, id: n.id }, imagem: n.ficha.ficha.retrato ?? null,
             original: n.ficha.ficha.retrato_original ? marcaOriginal(n.ficha.ficha.retrato_original) : null, ...(oculto ? { oculto: true } : {}) }
  })
}

// Mapas da mesa na nuvem.
//
// Diferente do resto do app (que pergunta pelas rotas /api/... de tempos em tempos), o mapa é
// ao vivo: a tela assina o mapa, os tokens e o fundo, e o Firestore manda só o que muda.
//   mesas/{mesa}                    mapaAtivo: o mapa que os jogadores veem
//   mesas/{mesa}/mapas/{mapa}       grade, paredes, formas, itens, fundo (posição)
//   mesas/{mesa}/mapas/{mapa}/tokens/{token}
//   mesas/{mesa}/mapas/{mapa}/fundo/imagem   a imagem de fundo (base64)
//   mesas/{mesa}/combate/atual      de quem é a vez (para o movimento em combate)
// As regras (firebase/firestore.rules) deixam só o Mestre desenhar; o jogador move o token da
// própria ficha (em combate, só na vez dela).
import {
  collection, deleteDoc, doc, getDocs, onSnapshot, setDoc, updateDoc, writeBatch,
} from 'firebase/firestore'
import { comPrazo, db, iniciar, traduzirErro, usuarioAtual } from './base'
import { mapaNovo, novoIdMapa, type Grade, type Mapa, type Token } from '../mapa/geometria'

export interface ResumoMapa { id: string; nome: string; grade: Grade; atualizado: number }
export interface Fundo { tipo: string; dados: string }

async function pronto() {
  iniciar()
  await usuarioAtual()
}
const caminhoMapa = (mesa: string, mapa: string) => doc(db, 'mesas', mesa, 'mapas', mapa)
const avisarErro = (aoErro?: (m: string) => void) => (e: unknown) => aoErro?.(traduzirErro(e).message)

/** Qual mapa os jogadores estão vendo (o Mestre escolhe). */
export function ouvirMapaAtivo(mesa: string, aoMudar: (id: string | null) => void, aoErro?: (m: string) => void) {
  let parar = () => {}
  let parado = false
  pronto().then(() => {
    if (parado) return
    parar = onSnapshot(doc(db, 'mesas', mesa), (d) => aoMudar((d.data()?.mapaAtivo as string | undefined) ?? null), avisarErro(aoErro))
  }, avisarErro(aoErro))
  return () => { parado = true; parar() }
}

/** Os mapas da mesa (para o Mestre escolher e organizar). */
export function ouvirMapas(mesa: string, aoMudar: (lista: ResumoMapa[]) => void, aoErro?: (m: string) => void) {
  let parar = () => {}
  let parado = false
  pronto().then(() => {
    if (parado) return
    parar = onSnapshot(collection(db, 'mesas', mesa, 'mapas'), (r) => {
      aoMudar(r.docs.map((d) => {
        const m = d.data() as Mapa
        return { id: d.id, nome: m.nome, grade: m.grade, atualizado: m.atualizado }
      }).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true })))
    }, avisarErro(aoErro))
  }, avisarErro(aoErro))
  return () => { parado = true; parar() }
}

/** Um mapa ao vivo: o desenho, os tokens e a imagem de fundo. */
export function ouvirMapa(mesa: string, mapa: string, ao: {
  mapa: (m: Mapa | null) => void; tokens: (t: Token[]) => void; fundo: (f: Fundo | null) => void; erro?: (m: string) => void
}) {
  const paradas: (() => void)[] = []
  let parado = false
  pronto().then(() => {
    if (parado) return
    const erro = avisarErro(ao.erro)
    paradas.push(
      onSnapshot(caminhoMapa(mesa, mapa), (d) => ao.mapa(d.exists() ? (d.data() as Mapa) : null), erro),
      onSnapshot(collection(db, 'mesas', mesa, 'mapas', mapa, 'tokens'),
        (r) => ao.tokens(r.docs.map((d) => ({ ...(d.data() as Omit<Token, 'id'>), id: d.id }))), erro),
      onSnapshot(doc(db, 'mesas', mesa, 'mapas', mapa, 'fundo', 'imagem'),
        (d) => ao.fundo(d.exists() ? (d.data() as Fundo) : null), erro),
    )
  }, avisarErro(ao.erro))
  return () => { parado = true; for (const p of paradas) p() }
}

export interface CombateNoMapa { rodada: number; vez: number; ordem: { chave: string; nome: string }[] }

/** O combate da mesa, ao vivo (null quando não há). */
export function ouvirCombate(mesa: string, aoMudar: (c: CombateNoMapa | null) => void, aoErro?: (m: string) => void) {
  let parar = () => {}
  let parado = false
  pronto().then(() => {
    if (parado) return
    parar = onSnapshot(doc(db, 'mesas', mesa, 'combate', 'atual'),
      (d) => aoMudar(d.exists() ? (d.data() as CombateNoMapa) : null), avisarErro(aoErro))
  }, avisarErro(aoErro))
  return () => { parado = true; parar() }
}

// ---------------------------------------------------------------------------
// Gravação (o desenho, só o Mestre)
// ---------------------------------------------------------------------------
async function gravar<T>(p: () => Promise<T>): Promise<T> {
  await pronto()
  try { return await comPrazo(p()) } catch (e) { throw traduzirErro(e) }
}

export function criarMapa(mesa: string, nome: string, grade: Grade): Promise<string> {
  return gravar(async () => {
    const id = novoIdMapa()
    await setDoc(caminhoMapa(mesa, id), mapaNovo(nome, grade))
    return id
  })
}

/** Grava o mapa inteiro (o desenho é pequeno: algumas centenas de paredes cabem folgado). */
export function salvarMapa(mesa: string, id: string, m: Mapa) {
  return gravar(() => setDoc(caminhoMapa(mesa, id), { ...m, atualizado: Date.now() }))
}

export function ativarMapa(mesa: string, id: string | null) {
  return gravar(() => updateDoc(doc(db, 'mesas', mesa), { mapaAtivo: id }))
}

export function gravarToken(mesa: string, mapa: string, t: Token) {
  const { id, ...dados } = t
  return gravar(() => setDoc(doc(db, 'mesas', mesa, 'mapas', mapa, 'tokens', id), dados))
}
/** Move um token (o jogador só pode mover o da própria ficha). */
export function moverToken(mesa: string, mapa: string, id: string, x: number, y: number) {
  return gravar(() => updateDoc(doc(db, 'mesas', mesa, 'mapas', mapa, 'tokens', id), { x, y }))
}
export function apagarToken(mesa: string, mapa: string, id: string) {
  return gravar(() => deleteDoc(doc(db, 'mesas', mesa, 'mapas', mapa, 'tokens', id)))
}

/** Grava (ou tira, com null) a imagem de fundo: "data:image/webp;base64,…". */
export function gravarFundo(mesa: string, mapa: string, dataUrl: string | null) {
  const ref = doc(db, 'mesas', mesa, 'mapas', mapa, 'fundo', 'imagem')
  return gravar(async () => {
    if (!dataUrl) return deleteDoc(ref)
    const m = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(dataUrl)
    if (!m) throw new Error('A imagem precisa ser PNG, JPEG ou WebP.')
    if (m[2].length > 1_000_000) throw new Error('A imagem ficou grande demais (mais de ~700 KB).')
    return setDoc(ref, { tipo: m[1], dados: m[2] })
  })
}

/** Apaga o mapa com os tokens e o fundo (e tira dos jogadores, se era o mapa ativo). */
export async function apagarMapa(mesa: string, id: string, eraAtivo: boolean) {
  await gravar(async () => {
    const tokens = await getDocs(collection(db, 'mesas', mesa, 'mapas', id, 'tokens'))
    const lote = writeBatch(db)
    for (const t of tokens.docs.slice(0, 450)) lote.delete(t.ref)
    lote.delete(doc(db, 'mesas', mesa, 'mapas', id, 'fundo', 'imagem'))
    lote.delete(caminhoMapa(mesa, id))
    if (eraAtivo) lote.update(doc(db, 'mesas', mesa), { mapaAtivo: null })
    await lote.commit()
  })
}

/** Ao apagar a mesa: os mapas dela, com tokens e fundo (usado por mesa.ts). */
export async function apagarMapasDaMesa(mesa: string) {
  const mapas = await getDocs(collection(db, 'mesas', mesa, 'mapas'))
  for (const m of mapas.docs) {
    const tokens = await getDocs(collection(m.ref, 'tokens'))
    const lote = writeBatch(db)
    for (const t of tokens.docs.slice(0, 450)) lote.delete(t.ref)
    lote.delete(doc(m.ref, 'fundo', 'imagem'))
    lote.delete(m.ref)
    await comPrazo(lote.commit())
  }
}

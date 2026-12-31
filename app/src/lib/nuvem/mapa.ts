// Mapas da mesa na nuvem.
//
// Diferente do resto do app (que pergunta pelas rotas /api/... de tempos em tempos), o mapa é
// ao vivo: a tela assina o mapa, os tokens e o fundo, e o Firestore manda só o que muda.
//   mesas/{mesa}                    mapaAtivo: o mapa que os jogadores veem
//   mesas/{mesa}/mapas/{mapa}       grade, paredes, formas, itens, fundo (posição)
//   mesas/{mesa}/mapas/{mapa}/tokens/{token}
//   mesas/{mesa}/mapas/{mapa}/fundo/imagem   a imagem de fundo (base64)
//   mesas/{mesa}/combate/atual      de quem é a vez (para o movimento em combate)
//   mesas/{mesa}/acoes/{acao}       ataques e interações pedidos no mapa; o app do Mestre resolve
//                                   (só ele pode mudar a ficha do alvo e o desenho do mapa)
// As regras (firebase/firestore.rules) deixam só o Mestre desenhar; o jogador move o token da
// própria ficha (em combate, só na vez dela).
import {
  collection, deleteDoc, doc, getDoc, getDocs, limit, onSnapshot, orderBy, query, runTransaction, setDoc, updateDoc, where, writeBatch,
} from 'firebase/firestore'
import { comPrazo, db, iniciar, traduzirErro, usuarioAtual } from './base'
import { mapaNovo, novoIdMapa, type Grade, type Mapa, type Token } from '../mapa/geometria'
import type { DadosDoAtaque } from '../motor/ataque'
import type { MapaExportado } from '../mapa/exportar'
export type { MapaExportado } from '../mapa/exportar'

export interface ResumoMapa { id: string; nome: string; grade: Grade; atualizado: number; oficina?: string | null; paredes?: number }
export interface Fundo { tipo: string; dados: string }

async function pronto() {
  iniciar()
  await usuarioAtual()
}
/**
 * Onde ficam os mapas: o id de uma mesa (mesas/{id}) ou um caminho já pronto, como o de
 * "Meus mapas" (mapasPessoais/{uid}, ver lugarPessoal). As funções abaixo servem aos dois.
 */
const raiz = (lugar: string) => (lugar.includes('/') ? lugar : `mesas/${lugar}`)

/** O lugar dos mapas pessoais da conta aberta ("Meus mapas"). */
export async function lugarPessoal(): Promise<string> {
  await pronto()
  const u = await usuarioAtual()
  if (!u) throw new Error('Entre na sua conta para usar Meus mapas.')
  return `mapasPessoais/${u.uid}`
}

const caminhoMapa = (mesa: string, mapa: string) => doc(db, raiz(mesa), 'mapas', mapa)
const avisarErro = (aoErro?: (m: string) => void) => (e: unknown) => aoErro?.(traduzirErro(e).message)

/** Qual mapa os jogadores estão vendo (o Mestre escolhe). */
export function ouvirMapaAtivo(mesa: string, aoMudar: (id: string | null) => void, aoErro?: (m: string) => void) {
  let parar = () => {}
  let parado = false
  pronto().then(() => {
    if (parado) return
    parar = onSnapshot(doc(db, raiz(mesa)), (d) => aoMudar((d.data()?.mapaAtivo as string | undefined) ?? null), avisarErro(aoErro))
  }, avisarErro(aoErro))
  return () => { parado = true; parar() }
}

/** Os mapas da mesa (para o Mestre escolher e organizar). */
export function ouvirMapas(mesa: string, aoMudar: (lista: ResumoMapa[]) => void, aoErro?: (m: string) => void) {
  let parar = () => {}
  let parado = false
  pronto().then(() => {
    if (parado) return
    parar = onSnapshot(collection(db, raiz(mesa), 'mapas'), (r) => {
      aoMudar(r.docs.map((d) => {
        const m = d.data() as Mapa & { oficina?: string | null }
        return { id: d.id, nome: m.nome, grade: m.grade, atualizado: m.atualizado, oficina: m.oficina ?? null, paredes: m.paredes?.length ?? 0 }
      }).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true })))
    }, avisarErro(aoErro))
  }, avisarErro(aoErro))
  return () => { parado = true; parar() }
}

/** Um mapa ao vivo: o desenho, os tokens e a imagem de fundo. */
export function ouvirMapa(mesa: string, mapa: string, ao: {
  mapa: (m: Mapa | null) => void; tokens: (t: Token[]) => void; fundo?: (f: Fundo | null) => void; erro?: (m: string) => void
}) {
  const paradas: (() => void)[] = []
  let parado = false
  pronto().then(() => {
    if (parado) return
    const erro = avisarErro(ao.erro)
    paradas.push(
      onSnapshot(caminhoMapa(mesa, mapa), (d) => ao.mapa(d.exists() ? (d.data() as Mapa) : null), erro),
      onSnapshot(collection(db, raiz(mesa), 'mapas', mapa, 'tokens'),
        (r) => ao.tokens(r.docs.map((d) => ({ ...(d.data() as Omit<Token, 'id'>), id: d.id }))), erro),
    )
    // sem quem mostre a imagem de fundo (a faixa "Na mesa"), ela nem é baixada
    if (ao.fundo) paradas.push(onSnapshot(doc(db, raiz(mesa), 'mapas', mapa, 'fundo', 'imagem'),
      (d) => ao.fundo!(d.exists() ? (d.data() as Fundo) : null), erro))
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
    parar = onSnapshot(doc(db, raiz(mesa), 'combate', 'atual'),
      (d) => aoMudar(d.exists() ? (d.data() as CombateNoMapa) : null), avisarErro(aoErro))
  }, avisarErro(aoErro))
  return () => { parado = true; parar() }
}

// ---------------------------------------------------------------------------
// Ações no mapa: ataques, portas e itens
// ---------------------------------------------------------------------------
export type TipoAcao = 'ataque' | 'porta' | 'item'
export type EstadoAcao = 'pendente' | 'resolvendo' | 'feito' | 'recusado'
export interface AcaoMapa {
  id: string
  tipo: TipoAcao
  autor: string          // uid de quem pediu
  quem: string           // usuário de quem pediu
  criado: number
  mapa: string
  ator: { token: string; nome: string }
  alvo: { nome: string; token?: string; ficha?: { dono: string; id: string } | null; parede?: string; item?: string }
  /** só nos ataques: o que quem atacou rolou */
  ataque?: DadosDoAtaque & { pericia: string; nivel: number; dados: number[]; escolhido: number; modo: string; emCombate: boolean }
  estado: EstadoAcao
  resultado?: string
}

/** As últimas ações da mesa, ao vivo (a mais nova primeiro). */
export function ouvirAcoes(mesa: string, aoMudar: (l: AcaoMapa[]) => void, aoErro?: (m: string) => void) {
  let parar = () => {}
  let parado = false
  pronto().then(() => {
    if (parado) return
    parar = onSnapshot(query(collection(db, raiz(mesa), 'acoes'), orderBy('criado', 'desc'), limit(20)),
      (r) => aoMudar(r.docs.map((d) => ({ ...(d.data() as Omit<AcaoMapa, 'id'>), id: d.id }))), avisarErro(aoErro))
  }, avisarErro(aoErro))
  return () => { parado = true; parar() }
}

/** Pede uma ação (o Mestre resolve). Itens já vão feitos: só entram no registro. */
export async function pedirAcao(mesa: string, a: Omit<AcaoMapa, 'id' | 'autor' | 'criado' | 'estado'>, estado: 'pendente' | 'feito' = 'pendente') {
  const u = await usuarioAtual()
  if (!u) throw new Error('Entre na sua conta para agir no mapa.')
  const id = `${Date.now()}-${novoIdMapa()}`
  const limpo = JSON.parse(JSON.stringify(a)) as typeof a   // tira os undefined
  return gravar(() => setDoc(doc(db, raiz(mesa), 'acoes', id), { ...limpo, autor: u.uid, criado: Date.now(), estado }))
}

/** O Mestre pega uma ação pendente para resolver (null se outro aparelho dele já pegou). */
export function pegarAcao(mesa: string, id: string): Promise<AcaoMapa | null> {
  return gravar(() => runTransaction(db, async (t) => {
    const ref = doc(db, raiz(mesa), 'acoes', id)
    const d = await t.get(ref)
    if (!d.exists() || d.data().estado !== 'pendente') return null
    t.update(ref, { estado: 'resolvendo' })
    return { ...(d.data() as Omit<AcaoMapa, 'id'>), id }
  }))
}

export function concluirAcao(mesa: string, id: string, estado: 'feito' | 'recusado' | 'pendente', resultado: string) {
  return gravar(() => updateDoc(doc(db, raiz(mesa), 'acoes', id), { estado, resultado: resultado.slice(0, 500) }))
}

/** Apaga o registro de ações da mesa (o Mestre). */
export async function limparAcoes(mesa: string) {
  await gravar(async () => {
    const r = await getDocs(collection(db, raiz(mesa), 'acoes'))
    for (let i = 0; i < r.docs.length; i += 450) {
      const lote = writeBatch(db)
      for (const d of r.docs.slice(i, i + 450)) lote.delete(d.ref)
      await lote.commit()
    }
  })
}

/** O Mestre abre ou fecha uma porta ou janela direto no mapa (quando a tela do mapa não está aberta). */
export function trocarPorta(mesa: string, mapa: string, parede: string): Promise<'aberta' | 'fechada' | 'trancada' | null> {
  return gravar(() => runTransaction(db, async (t) => {
    const ref = caminhoMapa(mesa, mapa)
    const d = await t.get(ref)
    const m = d.data() as Mapa | undefined
    const w = m?.paredes.find((x) => x.id === parede)
    if (!m || !w || w.tipo === 'parede') return null
    if (w.estado === 'trancada') return 'trancada'
    const novo = w.estado === 'aberta' ? 'fechada' : 'aberta'
    t.update(ref, { paredes: m.paredes.map((x) => (x.id === parede ? { ...x, estado: novo } : x)), atualizado: Date.now() })
    return novo
  }))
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
  return gravar(() => updateDoc(doc(db, raiz(mesa)), { mapaAtivo: id }))
}

export function gravarToken(mesa: string, mapa: string, t: Token) {
  const { id, ...dados } = t
  return gravar(() => setDoc(doc(db, raiz(mesa), 'mapas', mapa, 'tokens', id), dados))
}
/** Move um token (o jogador só pode mover o da própria ficha). */
export function moverToken(mesa: string, mapa: string, id: string, x: number, y: number) {
  return gravar(() => updateDoc(doc(db, raiz(mesa), 'mapas', mapa, 'tokens', id), { x, y }))
}
export function apagarToken(mesa: string, mapa: string, id: string) {
  return gravar(async () => {
    const lote = writeBatch(db)
    lote.delete(doc(db, raiz(mesa), 'mapas', mapa, 'tokens', id))
    if (!mesa.includes('/')) lote.delete(doc(db, raiz(mesa), 'mapas', mapa, 'originais', id))   // a original vai junto
    await lote.commit()
  })
}

/** Grava (ou tira, com null) a imagem original do retrato de um token (só nos mapas das mesas). */
/** Tira de todos os mapas da mesa os tokens de uma ficha (quando ela sai da mesa). */
export async function tirarTokensDaFicha(mesa: string, dono: string, ficha: string) {
  const mapas = await getDocs(collection(db, 'mesas', mesa, 'mapas'))
  for (const m of mapas.docs) {
    const t = await getDocs(query(collection(m.ref, 'tokens'), where('ficha.id', '==', ficha)))
    for (const d of t.docs) if (d.data().ficha?.dono === dono) await apagarToken(mesa, m.id, d.id)
  }
}
export function gravarOriginal(mesa: string, mapa: string, token: string, dataUrl: string | null) {
  const ref = doc(db, raiz(mesa), 'mapas', mapa, 'originais', token)
  return gravar(() => (dataUrl ? setDoc(ref, { dados: dataUrl }) : deleteDoc(ref)))
}
/** A imagem original do retrato de um token, lida só quando alguém toca nele. */
export async function lerOriginal(mesa: string, mapa: string, token: string): Promise<string | null> {
  await pronto()
  const d = await comPrazo(getDoc(doc(db, raiz(mesa), 'mapas', mapa, 'originais', token)), 20000)
  return d.exists() ? String(d.data().dados ?? '') || null : null
}

/** Grava (ou tira, com null) a imagem de fundo: "data:image/webp;base64,…". */
export function gravarFundo(mesa: string, mapa: string, dataUrl: string | null) {
  const ref = doc(db, raiz(mesa), 'mapas', mapa, 'fundo', 'imagem')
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
    const tokens = await getDocs(collection(db, raiz(mesa), 'mapas', id, 'tokens'))
    // as originais dos retratos (só os mapas das mesas têm)
    const originais = mesa.includes('/') ? [] : (await getDocs(collection(db, raiz(mesa), 'mapas', id, 'originais'))).docs
    const lote = writeBatch(db)
    for (const t of [...tokens.docs, ...originais].slice(0, 450)) lote.delete(t.ref)
    lote.delete(doc(db, raiz(mesa), 'mapas', id, 'fundo', 'imagem'))
    lote.delete(caminhoMapa(mesa, id))
    if (eraAtivo) lote.update(doc(db, raiz(mesa)), { mapaAtivo: null })
    await lote.commit()
  })
}

/** Ao apagar a mesa: os mapas dela, com tokens e fundo (usado por mesa.ts). */
export async function apagarMapasDaMesa(mesa: string) {
  const mapas = await getDocs(collection(db, raiz(mesa), 'mapas'))
  for (const m of mapas.docs) {
    const tokens = await getDocs(collection(m.ref, 'tokens'))
    const originais = await getDocs(collection(m.ref, 'originais'))
    const lote = writeBatch(db)
    for (const t of [...tokens.docs, ...originais.docs].slice(0, 450)) lote.delete(t.ref)
    lote.delete(doc(m.ref, 'fundo', 'imagem'))
    lote.delete(m.ref)
    await comPrazo(lote.commit())
  }
}

// ---------------------------------------------------------------------------
// Copiar mapas entre lugares (mesa <-> Meus mapas) e para a Oficina
// ---------------------------------------------------------------------------
/** Lê um mapa e a imagem de fundo dele, sem os tokens nem o vínculo com a Oficina. */
export async function exportarMapa(lugar: string, id: string): Promise<MapaExportado> {
  await pronto()
  const [m, f] = await Promise.all([getDoc(caminhoMapa(lugar, id)), getDoc(doc(db, raiz(lugar), 'mapas', id, 'fundo', 'imagem'))])
  if (!m.exists()) throw new Error('Mapa não encontrado.')
  const { oficina: _o, ...mapa } = m.data() as Mapa & { oficina?: string }
  const fd = f.exists() ? (f.data() as { tipo: string; dados: string }) : null
  return { formato: 'sarp-mapa', versao: 1, mapa: mapa as Mapa, fundo: fd ? { tipo: fd.tipo, dados: fd.dados } : null }
}

/** Grava um mapa exportado como um mapa novo no lugar; devolve o id. */
export async function importarMapa(lugar: string, e: MapaExportado, nome?: string, oficina?: string): Promise<string> {
  await pronto()
  const id = novoIdMapa()
  const t = Date.now()
  const mapa = { ...mapaNovo(nome || e.mapa.nome, e.mapa.grade), ...e.mapa, nome: (nome || e.mapa.nome).slice(0, 80), criado: t, atualizado: t,
                 ...(oficina ? { oficina } : {}) }
  const lote = writeBatch(db)
  lote.set(caminhoMapa(lugar, id), mapa)
  if (e.fundo) lote.set(doc(db, raiz(lugar), 'mapas', id, 'fundo', 'imagem'), { tipo: e.fundo.tipo, dados: e.fundo.dados })
  await gravar(() => lote.commit())
  return id
}

/** Copia um mapa de um lugar para outro (sem os tokens); devolve o id da cópia. */
export async function copiarMapa(de: string, id: string, para: string, nome?: string): Promise<string> {
  return importarMapa(para, await exportarMapa(de, id), nome)
}

/** O item da Oficina em que o mapa pessoal foi publicado (ou null). */
export async function oficinaDoMapa(lugar: string, id: string): Promise<string | null> {
  await pronto()
  const d = await getDoc(caminhoMapa(lugar, id))
  return (d.data()?.oficina as string | undefined) ?? null
}

/** Marca o mapa pessoal com o item da Oficina em que foi publicado. */
export function vincularOficina(lugar: string, id: string, oficina: string | null) {
  return gravar(() => updateDoc(caminhoMapa(lugar, id), { oficina }))
}

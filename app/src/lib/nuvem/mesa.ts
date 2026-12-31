// Mesas no SARP na nuvem: as mesmas rotas /api/mesas/... do servidor antigo.
//
// Leitura: tudo vem de vigias (listeners) que ficam ligados enquanto o app usa a mesa, para não
// gastar a cota de leituras do plano grátis com a tela da mesa perguntando a cada 3 s.
//  - minhas mesas: os documentos "membros" com o meu uid (consulta em todas as mesas);
//  - cada mesa: o documento da mesa, os membros e os pacotes;
//  - perfis de quem está nas mesas (nome, cor, foto);
//  - a "sala" (só enquanto a tela da mesa ou o diário estão abertos): rolagens, chat, combate, notas
//    e, para o Mestre, as fichas da mesa. Desliga sozinha 60 s depois da última pergunta.
// Gravação: direto no Firestore; as regras (firebase/firestore.rules) dizem quem pode o quê.
import { MODOS_RESUMO, type ModoResumo } from '../resumos'
import {
  collection, collectionGroup, deleteDoc, deleteField, doc, getDoc, getDocs, limit, orderBy, query, runTransaction, setDoc, updateDoc,
  writeBatch, where, type DocumentData, type DocumentSnapshot, type QuerySnapshot, type WriteBatch,
} from 'firebase/firestore'
import { deFirestore, paraFirestore } from './codec'
import { comPrazo, db, ErroNuvem, ID_VALIDO, iniciar, traduzirErro, usuarioAtual, type Corpo, type PerfilDoc } from './base'
import { Vigia } from './vigia'
import { mesclarEstado, mesclarCriticos, mesclarEvolucao } from '../sync'
import type { Ficha } from '../motor/tipos'
import { MAX_NOTA_SESSAO, RESPOSTAS, type Resposta, type Sessao } from '../agenda'
import { apagarMapasDaMesa } from './mapa'
import { apagarPublicacao, atualizarNomeNoAnuncio } from './mesasPublicas'
import { conferirAnexo, dividir, imagensDaMensagem, MAX_IMAGENS, VALIDADE_DIAS, type ImagemMensagem, type TipoImagem } from '../anexos'

const LETRAS_CONVITE = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // sem 0/O, 1/I/L
const DIA = 24 * 60 * 60 * 1000

interface MesaDoc { nome: string; mestre: string; convite: string; criada: number; sessao?: Sessao | null; resumo?: ModoResumo }
/** presenca: a resposta desta pessoa para a sessão marcada (vale só para o id dela) */
interface MembroDoc { uid: string; usuario: string; presenca?: { sessao: number; resposta: Resposta } }
interface VigiasDaMesa { doc: Vigia<DocumentSnapshot>; membros: Vigia<QuerySnapshot>; pacotes: Vigia<QuerySnapshot> }
interface Sala {
  souMestre: boolean
  rolagens: Vigia<QuerySnapshot>; combate: Vigia<DocumentSnapshot>; notas: Vigia<QuerySnapshot>
  mensagens: Vigia<QuerySnapshot>
  fichas: Vigia<QuerySnapshot> | null
  timer: ReturnType<typeof setTimeout>
}

let meuUid: string | null = null
let minhasMesas: Vigia<QuerySnapshot> | null = null
const mesas = new Map<string, VigiasDaMesa>()
const perfis = new Map<string, Vigia<DocumentSnapshot>>()
const salas = new Map<string, Sala>()
/** uid → nome de usuário de quem já apareceu (membros, autores de notas). */
const usuarioPorUid = new Map<string, string>()

// ---------------------------------------------------------------------------
// Vigias
// ---------------------------------------------------------------------------
function pararMesa(id: string) {
  const m = mesas.get(id)
  if (m) { m.doc.parar(); m.membros.parar(); m.pacotes.parar(); mesas.delete(id) }
  pararSala(id)
}
function pararSala(id: string) {
  const s = salas.get(id)
  if (!s) return
  clearTimeout(s.timer)
  s.rolagens.parar(); s.combate.parar(); s.notas.parar(); s.mensagens.parar(); s.fichas?.parar()
  salas.delete(id)
}
// ---- aviso de vez: o combate das mesas onde a pessoa tem personagem, mesmo fora da tela da mesa ----
const combates = new Map<string, Vigia<DocumentSnapshot>>()
/**
 * Vigia o combate destas mesas (um documento por mesa: só lê quando ele muda) e avisa a cada
 * mudança. As mesas que saíram da lista param de ser vigiadas.
 */
export function vigiarCombates(ids: string[], aoMudar: (mesa: string, combate: { rodada: number; vez: number; ordem: { chave: string; nome: string; dono: string; npc: boolean }[] } | null) => void) {
  for (const [id, v] of combates) if (!ids.includes(id)) { v.parar(); combates.delete(id) }
  if (ids.length) iniciar()
  for (const id of ids) {
    if (combates.has(id)) continue
    const v = new Vigia<DocumentSnapshot>(doc(db, 'mesas', id, 'combate', 'atual'))
    v.aoMudar = () => {
      const f = v.atual
      if (!f || f.metadata.fromCache) return
      aoMudar(id, f.exists() ? (f.data() as never) : null)
    }
    combates.set(id, v)
  }
}

/** Desliga tudo (ao sair da conta). */
export function pararVigiasDaMesa() {
  for (const v of combates.values()) v.parar()
  combates.clear()
  for (const id of [...mesas.keys()]) pararMesa(id)
  for (const id of [...salas.keys()]) pararSala(id)
  for (const p of perfis.values()) p.parar()
  perfis.clear()
  minhasMesas?.parar()
  minhasMesas = null
  meuUid = null
  usuarioPorUid.clear()
}

async function ligar(): Promise<string> {
  const u = await usuarioAtual()
  if (meuUid !== u.uid) {
    pararVigiasDaMesa()
    meuUid = u.uid
    minhasMesas = new Vigia(query(collectionGroup(db, 'membros'), where('uid', '==', u.uid)))
  }
  return u.uid
}

/** Os ids das mesas de que participo; liga e desliga os vigias de cada uma. */
async function idsDasMinhasMesas(): Promise<string[]> {
  await ligar()
  const f = await minhasMesas!.pronto()
  const ids = f.docs.map((d) => d.ref.parent.parent!.id)
  for (const id of [...mesas.keys()]) if (!ids.includes(id)) pararMesa(id)
  for (const id of ids) if (!mesas.has(id)) mesas.set(id, {
    doc: new Vigia(doc(db, 'mesas', id)),
    membros: new Vigia(collection(db, 'mesas', id, 'membros')),
    pacotes: new Vigia(collection(db, 'mesas', id, 'pacotes')),
  })
  return ids
}

function perfil(uid: string): Vigia<DocumentSnapshot> {
  let p = perfis.get(uid)
  if (!p) { p = new Vigia(doc(db, 'perfis', uid)); perfis.set(uid, p) }
  return p
}

async function meuUsuario(): Promise<string> {
  const uid = await ligar()
  const p = await perfil(uid).pronto()
  const usuario = (p.data() as PerfilDoc | undefined)?.usuario
  if (!usuario) throw new ErroNuvem(401, 'Esta conta não terminou o cadastro. Crie a conta de novo.')
  usuarioPorUid.set(uid, usuario)
  return usuario
}

/** uid → usuário dos membros de uma mesa (da cópia que o vigia guarda). */
function membrosDe(id: string): Map<string, string> {
  const m = new Map<string, string>()
  for (const d of mesas.get(id)?.membros.atual?.docs ?? []) {
    const x = d.data() as MembroDoc
    m.set(x.uid, x.usuario)
    usuarioPorUid.set(x.uid, x.usuario)
  }
  return m
}

/** Nome de usuário de um uid; para quem já saiu da mesa, busca o perfil uma vez. */
async function usuarioDe(uid: string | null | undefined): Promise<string | null> {
  if (!uid) return null
  const conhecido = usuarioPorUid.get(uid)
  if (conhecido) return conhecido
  const p = await getDoc(doc(db, 'perfis', uid)).catch(() => null)
  const usuario = (p?.data() as PerfilDoc | undefined)?.usuario ?? null
  if (usuario) usuarioPorUid.set(uid, usuario)
  return usuario
}

/** A mesa, se eu participo dela. soMestre: só o Mestre pode. */
async function pegarMesa(id: string, soMestre: boolean): Promise<MesaDoc> {
  const ids = await idsDasMinhasMesas()
  if (!ids.includes(id)) throw new ErroNuvem(404, 'Mesa não encontrada.')
  let d: DocumentSnapshot
  try { d = await mesas.get(id)!.doc.pronto() } catch (e) {
    if ((e as ErroNuvem).status === 403) throw new ErroNuvem(404, 'Mesa não encontrada.')
    throw e
  }
  if (!d.exists()) throw new ErroNuvem(404, 'Mesa não encontrada.')
  const m = d.data() as MesaDoc
  if (soMestre && m.mestre !== meuUid) throw new ErroNuvem(403, 'Só o mestre da mesa pode fazer isso.')
  return m
}

async function pessoasDe(id: string) {
  const membros = membrosDe(id)
  const pessoas: Record<string, { nome: string; cor: string | null; avatar: number | null }> = {}
  await Promise.all([...membros].map(async ([uid, usuario]) => {
    const p = await perfil(uid).pronto().then((f) => f.data() as PerfilDoc | undefined).catch(() => undefined)
    pessoas[usuario] = { nome: p?.nome || usuario, cor: p?.cor ?? null, avatar: p?.avatar ?? null }
  }))
  return pessoas
}

/** A mesa no formato do servidor antigo; null se ela sumiu ou eu não estou mais nela. */
async function mesaParaCliente(id: string) {
  const m = mesas.get(id)
  if (!m) return null
  let d: DocumentSnapshot
  try { d = await m.doc.pronto(); await m.membros.pronto() } catch (e) {
    if ((e as ErroNuvem).status === 403) return null
    throw e
  }
  if (!d.exists()) return null
  const dados = d.data() as MesaDoc
  const membros = membrosDe(id)
  const souMestre = dados.mestre === meuUid
  return {
    id, nome: dados.nome, mestre: membros.get(dados.mestre) ?? (await usuarioDe(dados.mestre)) ?? '?', souMestre,
    convite: souMestre ? dados.convite : undefined,
    mapaAtivo: (dados as MesaDoc & { mapaAtivo?: string | null }).mapaAtivo ?? null,
    membros: [...membros.values()],
    resumo: dados.resumo ?? 'estado',
    sessao: dados.sessao ?? null, presencas: presencasDe(id, dados.sessao),
    pessoas: await pessoasDe(id),
  }
}
/** usuário → resposta, só das que são para a sessão marcada agora. */
function presencasDe(id: string, s: Sessao | null | undefined): Record<string, Resposta> {
  const r: Record<string, Resposta> = {}
  if (s) for (const d of mesas.get(id)?.membros.atual?.docs ?? []) {
    const x = d.data() as MembroDoc
    if (x.presenca?.sessao === s.id) r[x.usuario] = x.presenca.resposta
  }
  return r
}
async function mesaOuErro(id: string) {
  const m = await mesaParaCliente(id)
  if (!m) throw new ErroNuvem(404, 'Mesa não encontrada.')
  return m
}

/** A sala de uma mesa: rolagens, combate, notas e (Mestre) fichas, ao vivo. */
async function sala(id: string): Promise<Sala> {
  const m = await pegarMesa(id, false)
  const souMestre = m.mestre === meuUid
  let s = salas.get(id)
  if (s && s.souMestre !== souMestre) { pararSala(id); s = undefined }
  if (!s) {
    const rol = collection(db, 'mesas', id, 'rolagens')
    const notas = collection(db, 'mesas', id, 'notas')
    s = {
      souMestre,
      // quem não é Mestre só pode consultar as rolagens abertas (as secretas são só do Mestre)
      rolagens: new Vigia(souMestre ? query(rol, orderBy('id', 'desc'), limit(60))
                                    : query(rol, where('secreta', '==', false), orderBy('id', 'desc'), limit(60))),
      combate: new Vigia(doc(db, 'mesas', id, 'combate', 'atual')),
      // o chat: as últimas mensagens dos dois canais (mesa e off topic)
      mensagens: new Vigia(query(collection(db, 'mesas', id, 'mensagens'), orderBy('id', 'desc'), limit(MENSAGENS))),
      notas: new Vigia(souMestre ? notas : query(notas, where('privada', '==', false))),
      fichas: souMestre ? new Vigia(query(collectionGroup(db, 'lista'), where('mesa', '==', id))) : null,
      timer: setTimeout(() => {}, 0),
    }
    salas.set(id, s)
  }
  clearTimeout(s.timer)
  s.timer = setTimeout(() => pararSala(id), 60_000)
  return s
}

// ---------------------------------------------------------------------------
// Ajudantes de gravação
// ---------------------------------------------------------------------------
const novoCodigo = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => LETRAS_CONVITE[b % LETRAS_CONVITE.length]).join('')
const novoIdMesa = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('')
/** Id numérico (como os do servidor antigo), crescente com o tempo. */
const novoIdNumerico = (quando = Date.now()) => quando * 1000 + Math.floor(Math.random() * 1000)
function hash(texto: string) {
  let h = 0
  for (let i = 0; i < texto.length; i++) h = (h * 31 + texto.charCodeAt(i)) >>> 0
  return h
}

/** Grava em lotes de até 400 operações (o limite do Firestore é 500). */
async function emLotes<T>(itens: T[], fazer: (lote: WriteBatch, item: T) => void) {
  for (let i = 0; i < itens.length; i += 400) {
    const lote = writeBatch(db)
    for (const x of itens.slice(i, i + 400)) fazer(lote, x)
    await comPrazo(lote.commit())
  }
}

/** Tira da mesa as fichas que estão nela (de todos, ou só de um jogador). */
async function desligarFichas(id: string, soDoUid?: string) {
  const r = await getDocs(query(collectionGroup(db, 'lista'), where('mesa', '==', id)))
  const alvo = r.docs.filter((d) => !soDoUid || d.ref.parent.parent!.id === soDoUid)
  await emLotes(alvo, (lote, d) => lote.update(d.ref, { mesa: null }))
}

/** Soma dano, Energia e contadores (a mesma conta do servidor antigo). */
export function somarEstado(dados: { estado?: Record<string, unknown> }, delta: Record<string, unknown>) {
  const e = (dados.estado ??= {}) as Record<string, Record<string, number> | number>
  for (const campo of ['dano', 'agravado', 'desgaste', 'contadores']) {
    const d = delta[campo]
    if (!d || typeof d !== 'object') continue
    const atual = ((e[campo] as Record<string, number>) ??= {})
    for (const [membro, v] of Object.entries(d as Record<string, unknown>)) {
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(membro) || typeof v !== 'number' || !Number.isFinite(v)) continue
      const soma = (atual[membro] ?? 0) + v
      const novo = campo === 'contadores' ? soma : Math.max(0, soma)
      if (novo) atual[membro] = novo
      else delete atual[membro]
    }
  }
  if (typeof delta.energia_gasta === 'number' && Number.isFinite(delta.energia_gasta))
    e.energia_gasta = Math.max(0, ((e.energia_gasta as number) ?? 0) + delta.energia_gasta)
  return dados
}

// ---------------------------------------------------------------------------
// Rotas
// ---------------------------------------------------------------------------
async function listar() {
  const ids = await idsDasMinhasMesas()
  const lista = (await Promise.all(ids.map(mesaParaCliente))).filter((m) => m !== null)
  return { mesas: lista.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')) }
}

async function criar(corpo: Corpo) {
  const nome = String(corpo?.nome ?? '').trim().slice(0, 80)
  if (!nome) throw new ErroNuvem(400, 'Dê um nome para a mesa.')
  const usuario = await meuUsuario()
  const uid = meuUid!
  const id = novoIdMesa()
  for (let tentativa = 0; ; tentativa++) {
    const convite = novoCodigo()
    const lote = writeBatch(db)
    lote.set(doc(db, 'mesas', id), { nome, mestre: uid, convite, criada: Date.now() } satisfies MesaDoc)
    lote.set(doc(db, 'mesas', id, 'membros', uid), { uid, usuario } satisfies MembroDoc)
    lote.set(doc(db, 'convitesMesa', convite), { mesa: id })
    try { await comPrazo(lote.commit()); break } catch (e) {
      // código já usado por outra mesa: tenta outro
      if (traduzirErro(e).status !== 403 || tentativa >= 4) throw e
    }
  }
  await idsDasMinhasMesas()
  return mesaOuErro(id)
}

async function entrar(corpo: Corpo) {
  const codigo = String(corpo?.convite ?? '').trim().toUpperCase()
  const NAO_ACHEI = 'Nenhuma mesa com esse código. Confira com o mestre.'
  if (!/^[A-Z2-9]{6}$/.test(codigo)) throw new ErroNuvem(404, NAO_ACHEI)
  const usuario = await meuUsuario()
  const c = await getDoc(doc(db, 'convitesMesa', codigo))
  if (!c.exists()) throw new ErroNuvem(404, NAO_ACHEI)
  const id = c.data().mesa as string
  if (!(await idsDasMinhasMesas()).includes(id))
    await comPrazo(setDoc(doc(db, 'mesas', id, 'membros', meuUid!), { uid: meuUid!, usuario, convite: codigo }))
  await idsDasMinhasMesas()
  return mesaOuErro(id)
}

async function apagar(id: string) {
  const m = await pegarMesa(id, true)
  await apagarPublicacao(id)          // sai da vitrine e os pedidos para entrar somem
  await desligarFichas(id)
  // primeiro o que está dentro da mesa (as regras pedem a mesa ainda existindo)…
  await apagarMapasDaMesa(id)
  const dentro = (await Promise.all(['rolagens', 'notas', 'pacotes', 'combate', 'acoes', 'mensagens', 'encontros', 'resumos']
    .map((sub) => getDocs(collection(db, 'mesas', id, sub))))).flatMap((r) => r.docs)
  // as imagens do chat: os pedaços antes do cabeçalho (a regra dos pedaços olha o cabeçalho)
  const anexos = (await getDocs(collection(db, 'mesas', id, 'anexos'))).docs
  const pedacos = (await Promise.all(anexos.map((a) => getDocs(collection(a.ref, 'pedacos'))))).flatMap((r) => r.docs)
  await emLotes(pedacos, (lote, d) => lote.delete(d.ref))
  dentro.push(...anexos)
  const membros = await getDocs(collection(db, 'mesas', id, 'membros'))
  const outros = membros.docs.filter((d) => d.id !== meuUid)
  await emLotes([...dentro, ...outros], (lote, d) => lote.delete(d.ref))
  // …depois a mesa e o Mestre como membro, juntos; por fim o código
  const lote = writeBatch(db)
  lote.delete(doc(db, 'mesas', id, 'membros', meuUid!))
  lote.delete(doc(db, 'mesas', id))
  await comPrazo(lote.commit())
  await deleteDoc(doc(db, 'convitesMesa', m.convite)).catch(() => {})
  pararMesa(id)
  return { ok: true }
}

async function sair(id: string) {
  const m = await pegarMesa(id, false)
  if (m.mestre === meuUid) throw new ErroNuvem(400, 'O mestre não sai da mesa: apague a mesa se ela acabou.')
  await comPrazo(deleteDoc(doc(db, 'mesas', id, 'membros', meuUid!)))
  pararMesa(id)
  return { ok: true }
}

/** O mestre muda o nome da mesa (e o do anúncio na vitrine, se ela estiver publicada). */
async function renomear(id: string, corpo: Corpo) {
  await pegarMesa(id, true)
  const nome = String(corpo?.nome ?? '').trim().slice(0, 80)
  if (!nome) throw new ErroNuvem(400, 'Dê um nome à mesa.')
  await comPrazo(updateDoc(doc(db, 'mesas', id), { nome }), 10000)
  await atualizarNomeNoAnuncio(id, nome)
  return { ok: true, nome }
}

/**
 * O que os jogadores veem dos personagens uns dos outros. Esconder vale na hora: o que já estava na
 * nuvem e não pode mais aparecer sai aqui mesmo; o resto o app do Mestre completa com a mesa aberta.
 */
async function mudarResumo(id: string, corpo: Corpo) {
  await pegarMesa(id, true)
  const modo = corpo?.modo as ModoResumo
  if (!MODOS_RESUMO.some((x) => x.id === modo)) throw new ErroNuvem(400, 'Escolha inválida.')
  await comPrazo(updateDoc(doc(db, 'mesas', id), { resumo: modo }), 10000)
  if (modo !== 'numeros') {
    const de = (await getDocs(collection(db, 'mesas', id, 'resumos'))).docs.filter((d) => d.data().npc !== true)
    await emLotes(de, (lote, d) => (modo === 'nao' ? lote.delete(d.ref) : lote.update(d.ref, { saude: deleteField(), energia: deleteField() })))
  }
  return { ok: true }
}

/** O mestre marca a próxima sessão (ou muda). Mudar só o recado mantém as respostas. */
async function marcarSessao(id: string, corpo: Corpo) {
  const m = await pegarMesa(id, true)
  const quando = Number(corpo?.quando)
  if (!Number.isInteger(quando) || quando < Date.now() - 3600_000) throw new ErroNuvem(400, 'Escolha um dia e uma hora que ainda não passaram.')
  if (quando > Date.now() + 2 * 366 * DIA) throw new ErroNuvem(400, 'Essa data está longe demais.')
  const nota = String(corpo?.nota ?? '').trim().slice(0, MAX_NOTA_SESSAO)
  const sessao: Sessao = { id: m.sessao?.quando === quando ? m.sessao.id : Date.now(), quando, nota }
  await comPrazo(updateDoc(doc(db, 'mesas', id), { sessao }), 10000)
  return { sessao }
}
async function desmarcarSessao(id: string) {
  await pegarMesa(id, true)
  await comPrazo(updateDoc(doc(db, 'mesas', id), { sessao: null }), 10000)
  return { sessao: null }
}
async function responderSessao(id: string, corpo: Corpo) {
  const m = await pegarMesa(id, false)
  const resposta = corpo?.resposta as Resposta
  if (!RESPOSTAS.some((r) => r.id === resposta)) throw new ErroNuvem(400, 'Resposta inválida.')
  if (!m.sessao) throw new ErroNuvem(409, 'Não há sessão marcada nesta mesa.')
  await comPrazo(updateDoc(doc(db, 'mesas', id, 'membros', meuUid!), { presenca: { sessao: m.sessao.id, resposta } }), 10000)
  return { ok: true }
}

async function trocarConvite(id: string) {
  const m = await pegarMesa(id, true)
  for (let tentativa = 0; ; tentativa++) {
    const novo = novoCodigo()
    const lote = writeBatch(db)
    lote.update(doc(db, 'mesas', id), { convite: novo })
    lote.set(doc(db, 'convitesMesa', novo), { mesa: id })
    lote.delete(doc(db, 'convitesMesa', m.convite))
    try { await comPrazo(lote.commit()); break } catch (e) {
      if (traduzirErro(e).status !== 403 || tentativa >= 4) throw e
    }
  }
  return mesaOuErro(id)
}

async function removerMembro(id: string, usuario: string) {
  const m = await pegarMesa(id, true)
  const uid = [...membrosDe(id)].find(([, u]) => u.toLowerCase() === usuario.toLowerCase())?.[0]
  if (!uid) throw new ErroNuvem(404, 'Jogador não encontrado.')
  if (uid === m.mestre) throw new ErroNuvem(400, 'O mestre não pode ser removido.')
  await comPrazo(deleteDoc(doc(db, 'mesas', id, 'membros', uid)))
  await desligarFichas(id, uid)
  return mesaOuErro(id)
}

function mensagemParaCliente(d: DocumentData, membros: Map<string, string>) {
  const imagens = imagensDaMensagem(d.imagens)
  return { id: d.id as number, canal: d.canal as 'mesa' | 'off', texto: String(d.texto ?? ''), quando: d.quando as number,
           usuario: membros.get(d.autor) ?? usuarioPorUid.get(d.autor) ?? '?', minha: d.autor === meuUid,
           ...(imagens.length ? { imagens } : {}) }
}

function rolagemParaCliente(d: DocumentData, membros: Map<string, string>) {
  const { autor, ...resto } = d
  return { ...resto, usuario: membros.get(autor) ?? usuarioPorUid.get(autor) ?? '?', secreta: d.secreta === true }
}

async function fichasDaSala(id: string, s: Sala) {
  if (!s.fichas) throw new ErroNuvem(403, 'Só o mestre da mesa pode fazer isso.')
  const f = await s.fichas.pronto()
  const membros = membrosDe(id)
  return f.docs.filter((d) => d.data().apagada !== true && d.data().dados).map((d) => {
    const x = d.data()
    const dono = d.ref.parent.parent!.id
    return { id: d.id, dono: membros.get(dono) ?? usuarioPorUid.get(dono) ?? '?', atualizada: x.atualizada as number, dados: deFirestore(x.dados) }
  })
}

/**
 * Para o registro da sessão: as rolagens e as mensagens desde uma hora (até 1000 de cada). Os ids
 * nascem da hora (quando × 1000), então "id >= desde × 1000" é "desde aquela hora". Os jogadores
 * só recebem as rolagens abertas, como na tela da mesa.
 */
async function registroDaSessao(id: string, desde: number) {
  const m = await pegarMesa(id, false)
  if (!Number.isFinite(desde) || desde <= 0) throw new ErroNuvem(400, 'Período inválido.')
  const piso = Math.floor(desde) * 1000
  const rol = collection(db, 'mesas', id, 'rolagens')
  const qRol = m.mestre === meuUid
    ? query(rol, where('id', '>=', piso), orderBy('id', 'desc'), limit(1000))
    : query(rol, where('secreta', '==', false), where('id', '>=', piso), orderBy('id', 'desc'), limit(1000))
  const qMsg = query(collection(db, 'mesas', id, 'mensagens'), where('id', '>=', piso), orderBy('id', 'desc'), limit(1000))
  const [r, ms] = await Promise.all([comPrazo(getDocs(qRol), 30000), comPrazo(getDocs(qMsg), 30000)])
  const membros = membrosDe(id)
  return {
    rolagens: r.docs.map((d) => rolagemParaCliente(d.data(), membros)).reverse(),
    mensagens: ms.docs.map((d) => mensagemParaCliente(d.data(), membros)).reverse(),
  }
}

async function estadoDaMesa(id: string) {
  const s = await sala(id)
  const [rol, com, notas, msgs] = await Promise.all([s.rolagens.pronto(), s.combate.pronto(), s.notas.pronto(), s.mensagens.pronto()])
  const membros = membrosDe(id)
  // Vão todas as últimas 60 (não só as depois de "desde"): uma rolagem feita sem conexão chega
  // depois, com um id mais velho; a tela junta pelo id e não repete.
  const rolagens = rol.docs.map((d) => rolagemParaCliente(d.data(), membros))
  let ultima = 0
  for (const n of notas.docs) ultima = Math.max(ultima, (n.data().atualizada as number) ?? 0)
  return {
    agora: Date.now(), rolagens,
    mensagens: msgs.docs.map((d) => mensagemParaCliente(d.data(), membros)),
    combate: com.exists() ? com.data() : null,
    fichas: s.souMestre ? await fichasDaSala(id, s) : undefined,
    pessoas: await pessoasDe(id),
    notas: { quantas: notas.size, ultima },
  }
}

async function rolar(id: string, corpo: Corpo) {
  const m = await pegarMesa(id, false)
  const d = corpo ?? {}
  // A rolagem livre (do rolador de dados) vem com modo 'livre': a fórmula em teste, o total em
  // escolhido e o detalhe dos dados à parte. Vai no mesmo formato para os apps antigos mostrarem.
  const livre = d.modo === 'livre'
  const nums = (x: unknown) => Array.isArray(x) && x.length >= 1 && x.length <= 2 && x.every((n) => Number.isInteger(n) && n >= 1 && n <= 100)
  const totalOk = Number.isInteger(d.escolhido) && Math.abs(d.escolhido as number) <= 1_000_000
  if (livre ? !totalOk : !nums(d.dados) || !Number.isInteger(d.escolhido)) throw new ErroNuvem(400, 'Rolagem inválida.')
  const registro = {
    personagem: String(d.personagem ?? '').slice(0, 80), teste: String(d.teste ?? '').slice(0, 80),
    nivel: livre ? 0 : Number(d.nivel) || 0, dados: livre ? [] : d.dados as number[], escolhido: d.escolhido as number,
    grau: livre ? 'livre' : String(d.grau ?? '').slice(0, 40), grauNome: String(d.grauNome ?? '').slice(0, 40),
    modo: ['normal', 'vantagem', 'desvantagem', 'local', 'livre'].includes(d.modo as string) ? d.modo as string : 'normal',
    ...(!livre && d.dano ? { dano: String(d.dano).slice(0, 60) } : {}),
    ...(livre ? { detalhe: String(d.detalhe ?? '').slice(0, 400) } : {}),
  }
  const secreta = d.secreta === true && m.mestre === meuUid
  // rolagem feita sem conexão chega depois: guarda a hora em que foi rolada (até 7 dias atrás)
  const agora = Date.now()
  const q = d.quando
  const quando = typeof q === 'number' && Number.isInteger(q) && q <= agora && q > agora - 7 * DIA ? q : agora
  // O id sai da hora e do conteúdo: se a mesma rolagem for mandada de novo (fila sem conexão),
  // cai no mesmo documento, e as regras recusam a repetição.
  const rid = quando * 1000 + (hash(JSON.stringify(registro) + meuUid) % 1000)
  await comPrazo(setDoc(doc(db, 'mesas', id, 'rolagens', String(rid)),
    { ...registro, id: rid, autor: meuUid, quando, secreta }), 10000)
  return { id: rid }
}

// ---------------------------------------------------------------------------
// Chat: dois canais, o da mesa (junto com as rolagens, na tela) e o off topic
// ---------------------------------------------------------------------------
const MENSAGENS = 120
export const TEXTO_MENSAGEM = 1000

interface AnexoEntrada { tipo: string; dados: string; largura: number; altura: number }

async function enviarMensagem(id: string, corpo: Corpo) {
  await pegarMesa(id, false)
  const d = corpo ?? {}
  const canal = d.canal === 'off' ? 'off' : 'mesa'
  const texto = String(d.texto ?? '').replace(/\r\n/g, '\n').trim()
  const entrada = (Array.isArray(d.imagens) ? d.imagens : []) as AnexoEntrada[]
  if (!texto && !entrada.length) throw new ErroNuvem(400, 'Escreva alguma coisa ou anexe uma imagem.')
  if (texto.length > TEXTO_MENSAGEM) throw new ErroNuvem(400, `A mensagem passa de ${TEXTO_MENSAGEM} caracteres.`)
  if (entrada.length > MAX_IMAGENS) throw new ErroNuvem(400, `No máximo ${MAX_IMAGENS} imagens por mensagem.`)
  for (const a of entrada) {
    const problema = conferirAnexo(a)
    if (problema) throw new ErroNuvem(400, problema)
  }
  const quando = Date.now()
  const mid = novoIdNumerico(quando)
  // cada imagem: o cabeçalho e os pedaços num lote só (as regras dos pedaços conferem o cabeçalho)
  const imagens: ImagemMensagem[] = []
  try {
    for (const [i, a] of entrada.entries()) {
      const aid = `${mid}-${i}`
      const partes = dividir(a.dados)
      const lote = writeBatch(db)
      const ref = doc(db, 'mesas', id, 'anexos', aid)
      lote.set(ref, { id: aid, autor: meuUid, mensagem: mid, tipo: a.tipo, bytes: Math.floor(a.dados.length * 3 / 4) - (a.dados.endsWith('==') ? 2 : a.dados.endsWith('=') ? 1 : 0),
                      pedacos: partes.length, largura: Math.round(a.largura), altura: Math.round(a.altura), quando })
      partes.forEach((p, k) => lote.set(doc(ref, 'pedacos', String(k)), { dados: p }))
      await comPrazo(lote.commit(), 60000)
      imagens.push({ id: aid, tipo: a.tipo as TipoImagem, largura: Math.round(a.largura), altura: Math.round(a.altura) })
    }
    await comPrazo(setDoc(doc(db, 'mesas', id, 'mensagens', String(mid)),
      { id: mid, autor: meuUid, canal, texto, quando, ...(imagens.length ? { imagens } : {}) }), 10000)
  } catch (e) {
    // não deixa imagem sem mensagem: apaga o que já subiu
    await apagarAnexos(id, imagens.map((x) => x.id)).catch(() => {})
    throw e
  }
  return { id: mid }
}

/** Apaga os anexos (cabeçalho e pedaços juntos, num lote por anexo). */
async function apagarAnexos(id: string, aids: string[]) {
  for (const aid of aids) {
    const ref = doc(db, 'mesas', id, 'anexos', aid)
    const cab = await getDoc(ref)
    if (!cab.exists()) continue
    const lote = writeBatch(db)
    for (let k = 0; k < Number(cab.data().pedacos ?? 0); k++) lote.delete(doc(ref, 'pedacos', String(k)))
    lote.delete(ref)
    await comPrazo(lote.commit(), 20000)
  }
}

async function apagarMensagem(id: string, mid: string) {
  await pegarMesa(id, false)
  const ref = doc(db, 'mesas', id, 'mensagens', mid)
  const m = await getDoc(ref)
  // a imagem some junto com a mensagem
  const aids = imagensDaMensagem(m.data()?.imagens).map((x) => x.id)
  await apagarAnexos(id, aids)
  await comPrazo(deleteDoc(ref), 10000)
  return { ok: true }
}

/** Uma imagem do chat: junta os pedaços. O app guarda o resultado em memória (lib/estado). */
async function lerAnexo(id: string, aid: string) {
  await pegarMesa(id, false)
  const ref = doc(db, 'mesas', id, 'anexos', aid)
  const cab = await comPrazo(getDoc(ref), 20000)
  if (!cab.exists()) throw new ErroNuvem(404, `Imagem que não está mais guardada (as do chat ficam ${VALIDADE_DIAS} dias).`)
  const c = cab.data()
  const ps = await comPrazo(getDocs(collection(ref, 'pedacos')), 30000)
  const dados = ps.docs.sort((a, b) => Number(a.id) - Number(b.id)).map((p) => String(p.data().dados ?? '')).join('')
  return { tipo: String(c.tipo), dados, largura: Number(c.largura), altura: Number(c.altura), quando: Number(c.quando) || 0, fixa: c.fixa === true }
}

/** O Mestre fixa (a manutenção diária não apaga) ou desafixa uma imagem do chat. */
async function fixarAnexo(id: string, aid: string, corpo: Corpo) {
  await pegarMesa(id, true)
  await comPrazo(updateDoc(doc(db, 'mesas', id, 'anexos', aid), { fixa: corpo?.fixa === true }), 10000)
  return { ok: true }
}

async function mudarEstadoDaFicha(id: string, donoUsuario: string, fichaId: string, corpo: Corpo) {
  await pegarMesa(id, true)
  const NAO_ACHEI = 'Ficha não encontrada nesta mesa.'
  const dono = [...membrosDe(id)].find(([, u]) => u === donoUsuario)?.[0]
  if (!dono || !ID_VALIDO.test(fichaId)) throw new ErroNuvem(404, NAO_ACHEI)
  const ref = doc(db, 'fichas', dono, 'lista', fichaId)
  return comPrazo(runTransaction(db, async (t) => {
    const f = await t.get(ref)
    const x = f.data()
    if (!f.exists() || !x || x.mesa !== id || x.apagada === true || !x.dados) throw new ErroNuvem(404, NAO_ACHEI)
    const dados = somarEstado(deFirestore(x.dados) as { estado?: Record<string, unknown> }, (corpo?.delta ?? {}) as Record<string, unknown>)
    const atualizada = Math.max(Date.now(), (x.atualizada as number) + 1)
    t.update(ref, { 'dados.estado': paraFirestore(dados.estado), atualizada })
    return { atualizada, dados }
  }))
}

/**
 * O Mestre grava a ficha inteira de um jogador da mesa. O estado (dano, Energia, contadores) junta
 * as mudanças dos dois lados desde a versão que o Mestre abriu (corpo.base), como a sincronização;
 * o resto da ficha vem do Mestre. A ficha continua na mesa, e mestre_em avisa o app do jogador.
 */
async function gravarFichaPeloMestre(id: string, donoUsuario: string, fichaId: string, corpo: Corpo) {
  await pegarMesa(id, true)
  const NAO_ACHEI = 'Ficha não encontrada nesta mesa.'
  const dono = [...membrosDe(id)].find(([, u]) => u === donoUsuario)?.[0]
  if (!dono || !ID_VALIDO.test(fichaId)) throw new ErroNuvem(404, NAO_ACHEI)
  const nova = corpo?.dados as Ficha | undefined
  if (!nova || typeof nova !== 'object' || typeof nova.ficha?.sistema !== 'string')
    throw new ErroNuvem(400, 'A ficha precisa ter "ficha.sistema".')
  const base = (corpo?.base ?? {}) as { estado?: Ficha['estado']; evolucao?: Ficha['evolucao']; criticos?: Ficha['criticos'] }
  const ref = doc(db, 'fichas', dono, 'lista', fichaId)
  return comPrazo(runTransaction(db, async (t) => {
    const f = await t.get(ref)
    const x = f.data()
    if (!f.exists() || !x || x.mesa !== id || x.apagada === true || !x.dados) throw new ErroNuvem(404, NAO_ACHEI)
    const la = deFirestore(x.dados) as Ficha
    const dados: Ficha = { ...nova, ficha: { ...nova.ficha, mesa: id },
                           estado: mesclarEstado(base.estado, nova.estado, la.estado) }
    const evolucao = mesclarEvolucao(base.evolucao?.map((m) => m.id), nova.evolucao, la.evolucao)
    if (evolucao) dados.evolucao = evolucao; else delete dados.evolucao
    const criticos = mesclarCriticos(base.criticos?.map((m) => m.id), nova.criticos, la.criticos)
    if (criticos) dados.criticos = criticos; else delete dados.criticos
    const atualizada = Math.max(Date.now(), (x.atualizada as number) + 1)
    t.update(ref, { dados: paraFirestore(dados), atualizada, mestre_em: atualizada })
    return { atualizada, dados }
  }), 20000)
}

/**
 * O Mestre tira uma ficha da mesa. Ela continua com o dono (o jogador segue na mesa e pode pô-la de
 * volta); mestre_em avisa o app dele.
 */
async function tirarFichaDaMesa(id: string, donoUsuario: string, fichaId: string) {
  await pegarMesa(id, true)
  const NAO_ACHEI = 'Ficha não encontrada nesta mesa.'
  const dono = [...membrosDe(id)].find(([, u]) => u === donoUsuario)?.[0]
  if (!dono || !ID_VALIDO.test(fichaId)) throw new ErroNuvem(404, NAO_ACHEI)
  const ref = doc(db, 'fichas', dono, 'lista', fichaId)
  return comPrazo(runTransaction(db, async (t) => {
    const f = await t.get(ref)
    const x = f.data()
    if (!f.exists() || !x || x.mesa !== id || x.apagada === true || !x.dados) throw new ErroNuvem(404, NAO_ACHEI)
    const atualizada = Math.max(Date.now(), (x.atualizada as number) + 1)
    t.update(ref, { mesa: null, 'dados.ficha.mesa': deleteField(), 'dados.ficha.encontro': deleteField(), atualizada, mestre_em: atualizada })
    return { ok: true }
  }), 20000)
}

async function gravarCombate(id: string, metodo: string, corpo: Corpo) {
  await pegarMesa(id, true)
  const ref = doc(db, 'mesas', id, 'combate', 'atual')
  if (metodo === 'DELETE') { await comPrazo(deleteDoc(ref)); return { combate: null } }
  const c = corpo?.combate as { rodada?: unknown; vez?: unknown; ordem?: unknown } | undefined
  if (!c || !Array.isArray(c.ordem) || c.ordem.length > 100) throw new ErroNuvem(400, 'Combate inválido.')
  const limpo = {
    rodada: Math.max(1, Number(c.rodada) || 1), vez: Math.max(0, Number(c.vez) || 0),
    ordem: (c.ordem as Record<string, unknown>[]).map((x) => ({
      chave: String(x.chave ?? '').slice(0, 140), nome: String(x.nome ?? '').slice(0, 80),
      dono: String(x.dono ?? '').slice(0, 40), npc: !!x.npc,
      grau: String(x.grau ?? '').slice(0, 40), grauNome: String(x.grauNome ?? '').slice(0, 40),
      d20: Number(x.d20) || 0, nivel: Number(x.nivel) || 0,
    })),
  }
  await comPrazo(setDoc(ref, limpo))
  return { combate: limpo }
}

// ---- diário ----
interface NotaDoc { id: number; autor: string; titulo: string; texto: string; privada: boolean; fixada: boolean; criada: number; atualizada: number }
async function notaParaCliente(n: NotaDoc) {
  return { id: n.id, titulo: n.titulo, texto: n.texto, privada: n.privada === true, fixada: n.fixada === true,
           autor: await usuarioDe(n.autor), criada: n.criada, atualizada: n.atualizada }
}
function lerNota(mestre: boolean, d: Corpo, antiga: NotaDoc | null) {
  const titulo = String(d?.titulo ?? antiga?.titulo ?? '').trim().slice(0, 120)
  const texto = String(d?.texto ?? antiga?.texto ?? '').slice(0, 50_000)
  if (!titulo && !texto.trim()) throw new ErroNuvem(400, 'A nota está vazia.')
  const privada = d && 'privada' in d ? !!d.privada : !!antiga?.privada
  if (privada && !mestre) throw new ErroNuvem(403, 'Só o mestre escreve notas privadas.')
  const fixada = d && 'fixada' in d ? !!d.fixada : !!antiga?.fixada
  return { titulo: titulo || texto.trim().split('\n')[0].slice(0, 60), texto, privada, fixada }
}

async function listarNotas(id: string) {
  const s = await sala(id)
  membrosDe(id)
  const f = await s.notas.pronto()
  const notas = await Promise.all(f.docs.map((d) => notaParaCliente(d.data() as NotaDoc)))
  notas.sort((a, b) => Number(b.fixada) - Number(a.fixada) || b.atualizada - a.atualizada)
  return { notas }
}

async function criarNota(id: string, corpo: Corpo) {
  const m = await pegarMesa(id, false)
  const n = lerNota(m.mestre === meuUid, corpo, null)
  const agora = Date.now()
  const nota: NotaDoc = { id: novoIdNumerico(agora), autor: meuUid!, ...n, criada: agora, atualizada: agora }
  await comPrazo(setDoc(doc(db, 'mesas', id, 'notas', String(nota.id)), nota))
  return { nota: await notaParaCliente(nota) }
}

async function mudarNota(id: string, nid: string, metodo: string, corpo: Corpo) {
  const m = await pegarMesa(id, false)
  const mestre = m.mestre === meuUid
  const ref = doc(db, 'mesas', id, 'notas', nid)
  const NAO_ACHEI = new ErroNuvem(404, 'Nota não encontrada.')
  // Sem transação: a gravação comum já aparece na cópia ao vivo do diário na hora.
  let f: DocumentSnapshot
  try { f = await getDoc(ref) } catch (e) {
    if (traduzirErro(e).status === 403) throw NAO_ACHEI   // nota privada de outra pessoa
    throw e
  }
  const antiga = f.data() as NotaDoc | undefined
  if (!antiga || (antiga.privada && !mestre)) throw NAO_ACHEI
  if (!mestre && antiga.autor !== meuUid) throw new ErroNuvem(403, 'Só quem escreveu a nota ou o mestre pode mudar.')
  if (metodo === 'DELETE') { await comPrazo(deleteDoc(ref)); return { ok: true } }
  // alguém mudou a nota depois que esta pessoa abriu
  if (corpo?.base !== undefined && Number(corpo.base) !== antiga.atualizada)
    throw new ErroNuvem(409, 'Esta nota mudou enquanto você editava.')
  const r: NotaDoc = { ...antiga, ...lerNota(mestre, corpo, antiga), atualizada: Math.max(Date.now(), antiga.atualizada + 1) }
  await comPrazo(setDoc(ref, r))
  return { nota: await notaParaCliente(r) }
}

// ---- pacotes da mesa ----
async function listarPacotes(id: string) {
  await pegarMesa(id, false)
  const f = await mesas.get(id)!.pacotes.pronto()
  const pacotes = f.docs.map((d) => ({ id: d.id, nome: d.data().nome as string, texto: d.data().texto as string, atualizado: d.data().atualizado as number }))
  return { pacotes: pacotes.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')) }
}
async function gravarPacote(id: string, pid: string, metodo: string, corpo: Corpo) {
  await pegarMesa(id, true)
  if (!ID_VALIDO.test(pid)) throw new ErroNuvem(400, 'Identificador de pacote inválido.')
  const ref = doc(db, 'mesas', id, 'pacotes', pid)
  if (metodo === 'DELETE') { await comPrazo(deleteDoc(ref)); return { ok: true } }
  const texto = String(corpo?.texto ?? '')
  const nome = String(corpo?.nome ?? pid).slice(0, 80)
  if (!texto.trim()) throw new ErroNuvem(400, 'O pacote está vazio.')
  await comPrazo(setDoc(ref, { nome, texto, atualizado: Date.now() }))
  return listarPacotes(id)
}

/** Ao excluir a conta: sai das mesas e apaga as mesas de que é Mestre. */
export async function sairDeTodasAsMesas() {
  for (const id of await idsDasMinhasMesas()) {
    const m = await pegarMesa(id, false).catch(() => null)
    if (!m) continue
    if (m.mestre === meuUid) await apagar(id)
    else await sair(id)
  }
  pararVigiasDaMesa()
}

/** Atende /api/mesas/... ; devolve undefined se a rota não é de mesa. */
export async function rotaMesa(metodo: string, rota: string, corpo: Corpo): Promise<unknown> {
  if (rota === '/api/mesas') {
    if (metodo === 'GET') return listar()
    if (metodo === 'POST') return criar(corpo)
  }
  if (metodo === 'POST' && rota === '/api/mesas/entrar') return entrar(corpo)
  const mm = /^\/api\/mesas\/([A-Za-z0-9_-]{1,64})(\/.*)?$/.exec(rota)
  if (!mm) return undefined
  const [, id, resto = ''] = mm
  let r: RegExpExecArray | null
  if (metodo === 'DELETE' && resto === '') return apagar(id)
  if (metodo === 'POST' && resto === '/sair') return sair(id)
  if (metodo === 'POST' && resto === '/convite') return trocarConvite(id)
  if (metodo === 'PUT' && resto === '/nome') return renomear(id, corpo)
  if (metodo === 'PUT' && resto === '/resumo') return mudarResumo(id, corpo)
  if (metodo === 'PUT' && resto === '/sessao') return marcarSessao(id, corpo)
  if (metodo === 'DELETE' && resto === '/sessao') return desmarcarSessao(id)
  if (metodo === 'PUT' && resto === '/presenca') return responderSessao(id, corpo)
  if (metodo === 'GET' && resto === '/estado') return estadoDaMesa(id)
  if (metodo === 'POST' && resto === '/rolagens') return rolar(id, corpo)
  if (metodo === 'POST' && resto === '/mensagens') return enviarMensagem(id, corpo)
  if (metodo === 'DELETE' && (r = /^\/mensagens\/(\d+)$/.exec(resto))) return apagarMensagem(id, r[1])
  if (metodo === 'GET' && (r = /^\/anexos\/([\w-]{1,64})$/.exec(resto))) return lerAnexo(id, r[1])
  if (metodo === 'PUT' && (r = /^\/anexos\/([\w-]{1,64})$/.exec(resto))) return fixarAnexo(id, r[1], corpo)
  if (metodo === 'PUT' && (r = /^\/fichas\/([^/]+)\/([^/]+)$/.exec(resto)))
    return gravarFichaPeloMestre(id, decodeURIComponent(r[1]), decodeURIComponent(r[2]), corpo)
  if (metodo === 'DELETE' && (r = /^\/fichas\/([^/]+)\/([^/]+)$/.exec(resto)))
    return tirarFichaDaMesa(id, decodeURIComponent(r[1]), decodeURIComponent(r[2]))
  if (metodo === 'POST' && (r = /^\/fichas\/([^/]+)\/([^/]+)\/estado$/.exec(resto)))
    return mudarEstadoDaFicha(id, decodeURIComponent(r[1]), decodeURIComponent(r[2]), corpo)
  if (resto === '/combate' && (metodo === 'PUT' || metodo === 'DELETE')) return gravarCombate(id, metodo, corpo)
  if (metodo === 'DELETE' && (r = /^\/membros\/([^/]+)$/.exec(resto))) return removerMembro(id, decodeURIComponent(r[1]))
  if (metodo === 'GET' && resto === '/fichas') return { agora: Date.now(), fichas: await fichasDaSala(id, await sala(id)) }
  if (metodo === 'GET' && resto === '/notas') return listarNotas(id)
  if (metodo === 'GET' && (r = /^\/registro\/(\d{1,15})$/.exec(resto))) return registroDaSessao(id, Number(r[1]))
  if (metodo === 'POST' && resto === '/notas') return criarNota(id, corpo)
  if ((r = /^\/notas\/(\d+)$/.exec(resto)) && (metodo === 'PATCH' || metodo === 'DELETE')) return mudarNota(id, r[1], metodo, corpo)
  if (metodo === 'GET' && resto === '/pacotes') return listarPacotes(id)
  if ((r = /^\/pacotes\/([^/]+)$/.exec(resto)) && (metodo === 'PUT' || metodo === 'DELETE'))
    return gravarPacote(id, decodeURIComponent(r[1]), metodo, corpo)
  return undefined
}

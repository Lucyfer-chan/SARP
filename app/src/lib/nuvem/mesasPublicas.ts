// Vitrine de mesas: o mestre publica a mesa, e os outros jogadores a encontram e entram.
//
//   mesasPublicas/{mid}        o anúncio (nome, mestre, sistema, início, frequência, horário, como se entra)
//   mesas/{mid}/pedidos/{uid}  pedido para entrar (mesa "aberta para solicitação")
//
// Como se entra (ingresso):
//   convite  aparece na vitrine, mas só entra quem tem o código
//   amigos   os amigos do mestre entram direto; os outros, só com o código
//   pedido   quem quer entrar pede; o mestre aceita ou recusa
//   aberta   qualquer pessoa com conta entra direto
// As regras (firebase/firestore.rules) conferem cada caminho.
import {
  collection, collectionGroup, deleteDoc, doc, getDoc, getDocs, limit, orderBy, query, setDoc, where, writeBatch,
  type QuerySnapshot,
} from 'firebase/firestore'
import { UID, comPrazo, db, ErroNuvem, usuarioAtual, type Corpo, type PerfilDoc } from './base'
import { uidsDosAmigos } from './amigos'
import { Vigia } from './vigia'

export const INGRESSOS = ['convite', 'amigos', 'pedido', 'aberta'] as const
export const FREQUENCIAS = ['semanal', 'quinzenal', 'mensal', 'unica', 'combinar'] as const
export type Ingresso = typeof INGRESSOS[number]
export type Frequencia = typeof FREQUENCIAS[number]

export interface PublicacaoDoc {
  mestre: string; mestreUsuario: string; mestreNome: string
  nome: string; ingresso: Ingresso; sistema: string; sistemaNome: string
  descricao: string; inicio: string; frequencia: Frequencia; horario: string; atualizada: number
}

let meuUid = ''
let vitrine: Vigia<QuerySnapshot> | null = null
let meusPedidos: Vigia<QuerySnapshot> | null = null
let minhasMesas: Vigia<QuerySnapshot> | null = null

async function ligar() {
  const u = await usuarioAtual()
  if (meuUid !== u.uid) {
    pararVigiasDaVitrine()
    meuUid = u.uid
    vitrine = new Vigia(query(collection(db, 'mesasPublicas'), orderBy('atualizada', 'desc'), limit(300)))
    meusPedidos = new Vigia(query(collectionGroup(db, 'pedidos'), where('uid', '==', u.uid)))
    minhasMesas = new Vigia(query(collectionGroup(db, 'membros'), where('uid', '==', u.uid)))
  }
  return u.uid
}

export function pararVigiasDaVitrine() {
  vitrine?.parar(); meusPedidos?.parar(); minhasMesas?.parar()
  vitrine = meusPedidos = minhasMesas = null
  meuUid = ''
}

async function listarVitrine() {
  const uid = await ligar()
  const [v, p, m, amigos] = await Promise.all([vitrine!.pronto(), meusPedidos!.pronto(), minhasMesas!.pronto(),
    uidsDosAmigos().catch(() => new Set<string>())])
  const pedidas = new Set(p.docs.map((d) => d.ref.parent.parent!.id))
  const minhas = new Set(m.docs.map((d) => d.ref.parent.parent!.id))
  return {
    mesas: v.docs.map((d) => {
      const x = d.data() as PublicacaoDoc
      const souMembro = minhas.has(d.id)
      const amigo = amigos.has(x.mestre)
      return {
        id: d.id, nome: x.nome, mestre: x.mestreUsuario, mestreNome: x.mestreNome || x.mestreUsuario,
        sistema: x.sistema, sistemaNome: x.sistemaNome, descricao: x.descricao, inicio: x.inicio,
        frequencia: x.frequencia, horario: x.horario, ingresso: x.ingresso, atualizada: x.atualizada,
        souMestre: x.mestre === uid, souMembro, amigoDoMestre: amigo, pedidoEnviado: pedidas.has(d.id),
        /** entra com um toque, sem código nem pedido */
        entraDireto: !souMembro && (x.ingresso === 'aberta' || (x.ingresso === 'amigos' && amigo)),
      }
    }),
  }
}

async function minhaPublicacao(id: string) {
  await ligar()
  const d = await comPrazo(getDoc(doc(db, 'mesasPublicas', id)))
  return { publicacao: d.exists() ? (d.data() as PublicacaoDoc) : null }
}

async function publicar(id: string, c: Corpo) {
  const uid = await ligar()
  const mesa = await getDoc(doc(db, 'mesas', id))
  if (!mesa.exists() || mesa.data().mestre !== uid) throw new ErroNuvem(403, 'Só o mestre publica a mesa.')
  const perfil = (await getDoc(doc(db, 'perfis', uid))).data() as PerfilDoc | undefined
  if (!perfil) throw new ErroNuvem(404, 'Perfil não encontrado.')
  const ingresso = String(c?.ingresso ?? 'pedido') as Ingresso
  const frequencia = String(c?.frequencia ?? 'combinar') as Frequencia
  if (!INGRESSOS.includes(ingresso)) throw new ErroNuvem(400, 'Escolha como os jogadores entram.')
  if (!FREQUENCIAS.includes(frequencia)) throw new ErroNuvem(400, 'Escolha a frequência.')
  const inicio = String(c?.inicio ?? '')
  if (inicio && !/^\d{4}-\d{2}-\d{2}$/.test(inicio)) throw new ErroNuvem(400, 'Data de início inválida.')
  const sistema = String(c?.sistema ?? '').slice(0, 64)
  if (!sistema) throw new ErroNuvem(400, 'Escolha o sistema da mesa.')
  const p: PublicacaoDoc = {
    mestre: uid, mestreUsuario: perfil.usuario, mestreNome: (perfil.nome || perfil.usuario).slice(0, 60),
    nome: String(mesa.data().nome).slice(0, 80), ingresso, sistema, sistemaNome: String(c?.sistemaNome ?? sistema).slice(0, 80),
    descricao: String(c?.descricao ?? '').trim().slice(0, 600), inicio, frequencia,
    horario: String(c?.horario ?? '').trim().slice(0, 60), atualizada: Date.now(),
  }
  await comPrazo(setDoc(doc(db, 'mesasPublicas', id), p), 10000)
  return { publicacao: p }
}

async function despublicar(id: string) {
  await ligar()
  await comPrazo(deleteDoc(doc(db, 'mesasPublicas', id)), 10000)
  return { ok: true }
}

async function entrarDireto(id: string) {
  const uid = await ligar()
  const perfil = (await getDoc(doc(db, 'perfis', uid))).data() as PerfilDoc | undefined
  const pub = await getDoc(doc(db, 'mesasPublicas', id))
  if (!pub.exists()) throw new ErroNuvem(404, 'Esta mesa não está mais na vitrine.')
  const via = (pub.data() as PublicacaoDoc).ingresso
  await comPrazo(setDoc(doc(db, 'mesas', id, 'membros', uid), { uid, usuario: perfil!.usuario, via }), 10000).catch((e) => {
    if ((e as { code?: string })?.code === 'permission-denied')
      throw new ErroNuvem(403, via === 'amigos' ? 'Esta mesa é só para os amigos do mestre.' : 'Esta mesa não aceita entrada direta.')
    throw e
  })
  return { ok: true, id }
}

async function pedir(id: string, c: Corpo) {
  const uid = await ligar()
  const perfil = (await getDoc(doc(db, 'perfis', uid))).data() as PerfilDoc | undefined
  const pub = await getDoc(doc(db, 'mesasPublicas', id))
  if (!pub.exists()) throw new ErroNuvem(404, 'Esta mesa não está mais na vitrine.')
  await comPrazo(setDoc(doc(db, 'mesas', id, 'pedidos', uid), {
    uid, usuario: perfil!.usuario, mensagem: String(c?.mensagem ?? '').trim().slice(0, 300),
    mesaNome: String(pub.data().nome).slice(0, 80), quando: Date.now(),
  }), 10000)
  return { ok: true }
}

async function cancelarPedido(id: string) {
  const uid = await ligar()
  await comPrazo(deleteDoc(doc(db, 'mesas', id, 'pedidos', uid)), 10000)
  return { ok: true }
}

async function pedidosDaMesa(id: string) {
  await ligar()
  const r = await comPrazo(getDocs(collection(db, 'mesas', id, 'pedidos')))
  return {
    pedidos: r.docs.map((d) => ({ uid: d.id, usuario: d.data().usuario as string, mensagem: (d.data().mensagem as string) ?? '', quando: d.data().quando as number }))
      .sort((a, b) => a.quando - b.quando),
  }
}

async function responderPedido(id: string, outro: string, aceitar: boolean) {
  await ligar()
  const pedido = await getDoc(doc(db, 'mesas', id, 'pedidos', outro))
  if (!pedido.exists()) throw new ErroNuvem(404, 'Este pedido não existe mais.')
  const b = writeBatch(db)
  if (aceitar) b.set(doc(db, 'mesas', id, 'membros', outro), { uid: outro, usuario: pedido.data().usuario, via: 'pedido' })
  b.delete(pedido.ref)
  await comPrazo(b.commit(), 10000)
  return { ok: true }
}

/** Ao renomear a mesa: o anúncio na vitrine acompanha (se houver). */
export async function atualizarNomeNoAnuncio(id: string, nome: string) {
  const ref = doc(db, 'mesasPublicas', id)
  const d = await getDoc(ref).catch(() => null)
  if (d?.exists()) await setDoc(ref, { ...d.data(), nome, atualizada: Date.now() })
}

/** Ao apagar a mesa: tira da vitrine e apaga os pedidos. */
export async function apagarPublicacao(id: string) {
  const pedidos = await getDocs(collection(db, 'mesas', id, 'pedidos')).catch(() => null)
  const b = writeBatch(db)
  for (const p of pedidos?.docs ?? []) b.delete(p.ref)
  b.delete(doc(db, 'mesasPublicas', id))
  await b.commit().catch(() => { /* não estava publicada */ })
}

const ROTA = new RegExp(`^/api/mesas/([A-Za-z0-9_-]{1,64})/(publicacao|entrar-direto|pedidos)(?:/(${UID}))?(?:/(aceitar))?$`)

export async function rotaMesasPublicas(metodo: string, rota: string, c: Corpo): Promise<unknown | undefined> {
  if (metodo === 'GET' && rota === '/api/mesas/vitrine') return listarVitrine()
  const m = ROTA.exec(rota)
  if (!m) return undefined
  const [, id, parte, outro, aceitar] = m
  if (parte === 'publicacao') {
    if (metodo === 'GET') return minhaPublicacao(id)
    if (metodo === 'PUT') return publicar(id, c)
    if (metodo === 'DELETE') return despublicar(id)
  }
  if (parte === 'entrar-direto' && metodo === 'POST') return entrarDireto(id)
  if (parte === 'pedidos') {
    if (!outro && metodo === 'GET') return pedidosDaMesa(id)
    if (!outro && metodo === 'POST') return pedir(id, c)
    if (outro === 'meu' && metodo === 'DELETE') return cancelarPedido(id)
    if (outro && aceitar && metodo === 'POST') return responderPedido(id, outro, true)
    if (outro && !aceitar && metodo === 'DELETE') return responderPedido(id, outro, false)
  }
  return undefined
}

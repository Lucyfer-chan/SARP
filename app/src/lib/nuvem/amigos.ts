// Amigos e conversas privadas na nuvem.
//
//   amizades/{par}                 par = os dois uids em ordem, ligados por "_"
//     {uids, de, para, estado: 'pedido'|'aceita', usuarios: {uid: usuario}, criada, aceita?,
//      ultima?: {autor, quando, resumo}, lido: {uid: quando}}
//   conversas/{par}/mensagens/{id} {id, autor, quando, tipo, texto?, rolagem?, convite?, oficina?}
//   bloqueios/{quem}_{bloqueado}   {criado}: quem bloqueou não recebe mais pedidos dessa pessoa
//
// As regras (firebase/firestore.rules) conferem que só os dois leem a conversa, que só amigos
// escrevem e que um convite de mesa só sai do mestre dela, com o código de verdade.
import {
  collection, deleteDoc, doc, documentId, getDoc, getDocs, limit, orderBy, query, setDoc, updateDoc, where, writeBatch, type QuerySnapshot,
} from 'firebase/firestore'
import { comPrazo, db, ErroNuvem, iniciar, uidDe, usuarioAtual, type Corpo, type PerfilDoc } from './base'
import { Vigia } from './vigia'

export const MAX_TEXTO_DM = 2000
const MENSAGENS = 150

export const parDe = (a: string, b: string) => [a, b].sort().join('_')

let meuUid = ''
let amizades: Vigia<QuerySnapshot> | null = null
const conversas = new Map<string, Vigia<QuerySnapshot>>()
const perfis = new Map<string, Promise<PerfilDoc | null>>()

function perfil(uid: string) {
  let p = perfis.get(uid)
  if (!p) {
    p = getDoc(doc(db, 'perfis', uid)).then((d) => (d.exists() ? (d.data() as PerfilDoc) : null)).catch(() => null)
    perfis.set(uid, p)
  }
  return p
}

async function vigiaDasAmizades() {
  const u = await usuarioAtual()
  if (!amizades || meuUid !== u.uid) {
    amizades?.parar()
    meuUid = u.uid
    amizades = new Vigia<QuerySnapshot>(query(collection(db, 'amizades'), where('uids', 'array-contains', u.uid)))
  }
  return amizades
}

export function pararVigiasDosAmigos() {
  amizades?.parar(); amizades = null
  for (const v of conversas.values()) v.parar()
  conversas.clear()
  perfis.clear()
  meuUid = ''
}

/** Chamado a cada mudança nas amizades (para o contador de não lidas no menu). */
export async function quandoAmizadesMudarem(f: () => void) {
  iniciar()
  const v = await vigiaDasAmizades()
  v.aoMudar = f
  if (v.atual) f()
}

/** Os uids dos meus amigos (pedido aceito). */
export async function uidsDosAmigos(): Promise<Set<string>> {
  const foto = await (await vigiaDasAmizades()).pronto()
  return new Set(foto.docs.filter((d) => d.data().estado === 'aceita')
    .map((d) => (d.data().uids as string[]).find((x) => x !== meuUid)!))
}

async function listar() {
  const v = await vigiaDasAmizades()
  const foto = await v.pronto()
  const lista = await Promise.all(foto.docs.map(async (d) => {
    const a = d.data()
    const outro = (a.uids as string[]).find((x) => x !== meuUid)!
    const p = await perfil(outro)
    const ultima = a.ultima as { autor: string; quando: number; resumo: string } | undefined
    return {
      par: d.id,
      usuario: p?.usuario ?? a.usuarios?.[outro] ?? '?', nome: p?.nome || p?.usuario || a.usuarios?.[outro] || '?',
      cor: p?.cor ?? null, avatar: p?.avatar ?? null,
      estado: a.estado as 'pedido' | 'aceita',
      enviado: a.de === meuUid,
      criada: Number(a.criada) || 0,
      ultima: ultima ? { minha: ultima.autor === meuUid, quando: ultima.quando, resumo: ultima.resumo } : null,
      naoLida: !!ultima && ultima.autor !== meuUid && ultima.quando > (Number(a.lido?.[meuUid]) || 0),
    }
  }))
  return { amigos: lista }
}

async function pedir(c: Corpo) {
  const u = await usuarioAtual()
  const usuario = String(c?.usuario ?? '').trim().replace(/^@/, '')
  if (!usuario) throw new ErroNuvem(400, 'Escreva o nome de usuário da pessoa.')
  const outro = await uidDe(usuario)
  if (!outro) throw new ErroNuvem(404, `Ninguém usa o nome "${usuario}".`)
  if (outro === u.uid) throw new ErroNuvem(400, 'Esse é você.')
  const [meu, dele] = await Promise.all([perfil(u.uid), perfil(outro)])
  if (!meu || !dele) throw new ErroNuvem(404, 'Perfil não encontrado.')
  const par = parDe(u.uid, outro)
  const ref = doc(db, 'amizades', par)
  const ja = await comPrazo(getDoc(ref)).catch(() => null)
  if (ja?.exists()) {
    const a = ja.data()
    if (a.estado === 'aceita') throw new ErroNuvem(409, `Você e ${dele.usuario} já são amigos.`)
    if (a.de === u.uid) throw new ErroNuvem(409, `O pedido para ${dele.usuario} já foi enviado.`)
    return aceitar(par)                       // a outra pessoa já tinha pedido: aceita
  }
  await comPrazo(setDoc(ref, {
    uids: par.split('_'), de: u.uid, para: outro, estado: 'pedido',
    usuarios: { [u.uid]: meu.usuario, [outro]: dele.usuario },
    criada: Date.now(), lido: {},
  }), 10000).catch((e) => {
    if ((e as { code?: string })?.code === 'permission-denied') throw new ErroNuvem(403, 'Não deu para enviar o pedido a essa pessoa.')
    throw e
  })
  return { ok: true, par }
}

async function aceitar(par: string) {
  await usuarioAtual()
  await comPrazo(updateDoc(doc(db, 'amizades', par), { estado: 'aceita', aceita: Date.now() }), 10000)
  return { ok: true, par }
}

async function desfazer(par: string) {
  await usuarioAtual()
  await comPrazo(deleteDoc(doc(db, 'amizades', par)), 10000)
  return { ok: true }
}

async function bloquear(par: string) {
  const u = await usuarioAtual()
  const outro = par.split('_').find((x) => x !== u.uid)
  if (!outro) throw new ErroNuvem(400, 'Conversa inválida.')
  await comPrazo(setDoc(doc(db, 'bloqueios', `${u.uid}_${outro}`), { criado: Date.now() }), 10000)
  await deleteDoc(doc(db, 'amizades', par)).catch(() => { /* já não existia */ })
  return { ok: true }
}

async function mensagens(par: string) {
  const eu = (await usuarioAtual()).uid
  let v = conversas.get(par)
  if (!v) {
    v = new Vigia<QuerySnapshot>(query(collection(db, 'conversas', par, 'mensagens'), orderBy('id', 'desc'), limit(MENSAGENS)))
    conversas.set(par, v)
  }
  const foto = await v.pronto()
  return {
    mensagens: foto.docs.map((d) => {
      const m = d.data()
      return { ...m, minha: m.autor === eu } as Record<string, unknown>
    }).reverse(),
  }
}

/** Para a tela da conversa: avisa quando chega mensagem nova. */
export function quandoConversaMudar(par: string, f: () => void): () => void {
  const v = conversas.get(par)
  if (!v) return () => {}
  v.aoMudar = f
  return () => { if (v.aoMudar === f) v.aoMudar = null }
}

export function resumoDa(m: { tipo: string; texto?: string; rolagem?: { teste?: string; escolhido?: unknown }; convite?: { nome?: string }; oficina?: { titulo?: string } }): string {
  if (m.tipo === 'rolagem') return `🎲 ${m.rolagem?.teste ?? 'Rolagem'}: ${m.rolagem?.escolhido ?? ''}`.slice(0, 120)
  if (m.tipo === 'convite') return `Convite para a mesa ${m.convite?.nome ?? ''}`.slice(0, 120)
  if (m.tipo === 'oficina') return `Oficina: ${m.oficina?.titulo ?? ''}`.slice(0, 120)
  return String(m.texto ?? '').replace(/\s+/g, ' ').slice(0, 120)
}

async function enviar(par: string, c: Corpo) {
  const u = await usuarioAtual()
  const tipo = String(c?.tipo ?? 'texto')
  if (!['texto', 'rolagem', 'convite', 'oficina'].includes(tipo)) throw new ErroNuvem(400, 'Tipo de mensagem inválido.')
  const texto = String(c?.texto ?? '').trim()
  if (tipo === 'texto' && !texto) throw new ErroNuvem(400, 'Mensagem vazia.')
  if (texto.length > MAX_TEXTO_DM) throw new ErroNuvem(400, `A mensagem passa de ${MAX_TEXTO_DM} caracteres.`)
  const quando = Date.now()
  const id = quando * 1000 + Math.floor(Math.random() * 1000)
  const m: Record<string, unknown> = { id, autor: u.uid, quando, tipo }
  if (texto) m.texto = texto
  if (tipo === 'rolagem') m.rolagem = c?.rolagem
  if (tipo === 'convite') m.convite = c?.convite
  if (tipo === 'oficina') m.oficina = c?.oficina
  const b = writeBatch(db)
  b.set(doc(db, 'conversas', par, 'mensagens', String(id)), m)
  b.update(doc(db, 'amizades', par), {
    ultima: { autor: u.uid, quando, resumo: resumoDa(m as never) },
    [`lido.${u.uid}`]: quando,
  })
  await comPrazo(b.commit(), 10000)
  return { ok: true, id }
}

async function marcarLida(par: string) {
  const u = await usuarioAtual()
  await comPrazo(updateDoc(doc(db, 'amizades', par), { [`lido.${u.uid}`]: Date.now() }), 10000)
  return { ok: true }
}

/** Ao excluir a conta: desfaz as amizades e apaga os bloqueios desta pessoa. */
export async function apagarAmizades(uid: string) {
  const [as, bs] = await Promise.all([
    getDocs(query(collection(db, 'amizades'), where('uids', 'array-contains', uid))),
    getDocs(query(collection(db, 'bloqueios'), where(documentId(), '>=', `${uid}_`), where(documentId(), '<', `${uid}_\uf8ff`))).catch(() => null),
  ])
  const refs = [...as.docs.map((d) => d.ref), ...(bs?.docs.map((d) => d.ref) ?? [])]
  for (let i = 0; i < refs.length; i += 400) {
    const b = writeBatch(db)
    for (const r of refs.slice(i, i + 400)) b.delete(r)
    await b.commit()
  }
}

const PAR = '([A-Za-z0-9]{1,128}_[A-Za-z0-9]{1,128})'

export async function rotaAmigos(metodo: string, rota: string, c: Corpo): Promise<unknown | undefined> {
  let r: RegExpExecArray | null
  if (metodo === 'GET' && rota === '/api/amigos') return listar()
  if (metodo === 'POST' && rota === '/api/amigos') return pedir(c)
  if ((r = new RegExp(`^/api/amigos/${PAR}$`).exec(rota))) {
    if (metodo === 'PUT') return aceitar(r[1])
    if (metodo === 'DELETE') return desfazer(r[1])
  }
  if (metodo === 'POST' && (r = new RegExp(`^/api/amigos/${PAR}/bloquear$`).exec(rota))) return bloquear(r[1])
  if (metodo === 'PUT' && (r = new RegExp(`^/api/amigos/${PAR}/lido$`).exec(rota))) return marcarLida(r[1])
  if ((r = new RegExp(`^/api/amigos/${PAR}/mensagens$`).exec(rota))) {
    if (metodo === 'GET') return mensagens(r[1])
    if (metodo === 'POST') return enviar(r[1], c)
  }
  return undefined
}

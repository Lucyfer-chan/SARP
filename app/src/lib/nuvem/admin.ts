// Administração no SARP na nuvem: as rotas /api/admin/... do servidor antigo.
//
// O que muda em relação ao servidor próprio (o Firebase não deixa o app mexer no login dos outros):
//  - "redefinir senha" manda à pessoa o e-mail com o link de senha nova;
//  - "excluir conta" não existe aqui: bloqueie a conta e apague o login pelo console do Firebase;
//  - não há último acesso nem contagem de fichas (as fichas dos outros não podem ser lidas).
import { sendPasswordResetEmail } from 'firebase/auth'
import { collection, deleteDoc, doc, getCountFromServer, getDoc, getDocs, limit, orderBy, query, setDoc, updateDoc, where } from 'firebase/firestore'
import type { NovoRelato, Relato } from '../relatos.svelte'
import { auth, comPrazo, db, ErroNuvem, pessoaDe, souAdmin, uidDe, usuarioAtual, type Corpo, type PerfilDoc } from './base'

const LETRAS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const DIA = 24 * 60 * 60 * 1000

async function contaDe(usuario: string) {
  const uid = await uidDe(usuario)
  if (!uid) throw new ErroNuvem(404, 'Conta não encontrada.')
  const c = await getDoc(doc(db, 'contas', uid))
  if (!c.exists()) throw new ErroNuvem(404, 'Conta não encontrada.')
  return { uid, conta: c.data() as { email: string | null; admin: boolean; bloqueado: boolean; criada: number } }
}

async function usuarios() {
  const eu = (await usuarioAtual()).uid
  const [contas, perfis] = await Promise.all([getDocs(collection(db, 'contas')), getDocs(collection(db, 'perfis'))])
  const perfilDe = new Map(perfis.docs.map((p) => [p.id, p.data() as PerfilDoc]))
  const lista = contas.docs.map((c) => {
    const x = c.data()
    const p = perfilDe.get(c.id)
    return {
      usuario: p?.usuario ?? `(sem perfil: ${c.id.slice(0, 6)})`, nome: p?.nome || p?.usuario || '—',
      email: x.email ?? null, emailConfirmado: true, admin: x.admin === true, bloqueado: x.bloqueado === true,
      criado: x.criada ?? 0, ultimoAcesso: null, fichas: -1, eu: c.id === eu,
    }
  })
  return { usuarios: lista.sort((a, b) => a.usuario.localeCompare(b.usuario, 'pt-BR')) }
}

// ---- relatos de problema: relatos/{uid}-{hora}, escritos por qualquer conta, lidos pela administração ----
export async function relatar(corpo: Corpo) {
  const u = await usuarioAtual()
  const r = (corpo ?? {}) as unknown as NovoRelato
  const texto = String(r.texto ?? '').trim().slice(0, 1500)
  if (!texto) throw new ErroNuvem(400, 'Conte o que aconteceu.')
  const quando = Date.now()
  await comPrazo(setDoc(doc(db, 'relatos', `${u.uid}-${quando}`), {
    autor: u.uid, texto, versao: String(r.versao ?? '').slice(0, 20), aparelho: String(r.aparelho ?? '').slice(0, 200),
    tela: String(r.tela ?? '').slice(0, 100), erros: String(r.erros ?? '').slice(-4000), quando, resolvido: false }), 10000)
  return { ok: true }
}
async function relatos(): Promise<{ relatos: Relato[] }> {
  const r = await getDocs(query(collection(db, 'relatos'), orderBy('quando', 'desc'), limit(100)))
  return { relatos: await Promise.all(r.docs.map(async (d) => {
    const { autor, ...x } = d.data()
    return { ...x, id: d.id, usuario: (await pessoaDe(autor as string))?.usuario ?? '(conta apagada)' } as Relato
  })) }
}
/** Ao excluir a conta: os relatos dela vão junto. */
export async function apagarMeusRelatos(uid: string) {
  const r = await getDocs(query(collection(db, 'relatos'), where('autor', '==', uid)))
  await Promise.all(r.docs.map((d) => deleteDoc(d.ref)))
}

async function convites() {
  const r = await getDocs(collection(db, 'convites'))
  const lista = await Promise.all(r.docs.map(async (d) => {
    const x = d.data()
    return { codigo: d.id, criado: x.criado ?? 0, expira: x.expira ?? 0, nota: x.nota ?? null,
             usado_por: x.usadoPor ? (await pessoaDe(x.usadoPor))?.usuario ?? '?' : null }
  }))
  return { convites: lista.sort((a, b) => b.criado - a.criado) }
}

async function criarConvite(corpo: Corpo) {
  const dias = Math.min(90, Math.max(1, Math.floor(Number(corpo?.dias) || 7)))
  const nota = String(corpo?.nota ?? '').trim().slice(0, 80) || null
  const codigo = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => LETRAS[b % LETRAS.length]).join('')
  const criado = Date.now()
  const expira = criado + dias * DIA
  await comPrazo(setDoc(doc(db, 'convites', codigo), { criado, expira, nota, usadoPor: null }))
  return { codigo, expira }
}

/** Atende /api/admin/... ; devolve undefined se a rota não é da administração. */
export async function rotaAdmin(metodo: string, rota: string, corpo: Corpo): Promise<unknown> {
  if (!rota.startsWith('/api/admin/')) return undefined
  if (!(await souAdmin())) throw new ErroNuvem(403, 'Só a administração do SARP pode fazer isso.')
  if (metodo === 'GET' && rota === '/api/admin/usuarios') return usuarios()
  if (metodo === 'GET' && rota === '/api/admin/config') {
    const c = await getDoc(doc(db, 'config', 'geral'))
    return { cadastro: (c.data()?.cadastro as string) ?? 'aberto', emailDisponivel: true }
  }
  if (metodo === 'PUT' && rota === '/api/admin/config') {
    const cadastro = String(corpo?.cadastro ?? '')
    if (!['aberto', 'convite', 'fechado'].includes(cadastro)) throw new ErroNuvem(400, 'Modo de cadastro inválido.')
    await comPrazo(setDoc(doc(db, 'config', 'geral'), { cadastro }))
    return { ok: true }
  }
  if (metodo === 'GET' && rota === '/api/admin/uso') {
    // gravado pela manutenção diária (firebase/manutencao.mjs); null antes da primeira vez
    const u = await comPrazo(getDoc(doc(db, 'config', 'uso')))
    return { uso: u.exists() ? u.data() : null }
  }
  if (metodo === 'GET' && rota === '/api/admin/relatos') return relatos()
  if (metodo === 'GET' && rota === '/api/admin/relatos/abertos')
    return { abertos: (await comPrazo(getCountFromServer(query(collection(db, 'relatos'), where('resolvido', '==', false))))).data().count }
  const rel = /^\/api\/admin\/relatos\/([A-Za-z0-9-]{3,160})$/.exec(rota)
  if (rel && metodo === 'PUT') { await comPrazo(updateDoc(doc(db, 'relatos', rel[1]), { resolvido: corpo?.resolvido === true })); return { ok: true } }
  if (rel && metodo === 'DELETE') { await comPrazo(deleteDoc(doc(db, 'relatos', rel[1]))); return { ok: true } }
  if (metodo === 'GET' && rota === '/api/admin/convites') return convites()
  if (metodo === 'POST' && rota === '/api/admin/convites') return criarConvite(corpo)
  let m = /^\/api\/admin\/convites\/([A-Z0-9]{1,16})$/.exec(rota)
  if (metodo === 'DELETE' && m) { await comPrazo(deleteDoc(doc(db, 'convites', m[1]))); return { ok: true } }

  m = /^\/api\/admin\/usuarios\/([^/]+)(\/[a-z]+)?$/.exec(rota)
  if (!m) return undefined
  const { uid, conta } = await contaDe(decodeURIComponent(m[1]))
  const eu = uid === (await usuarioAtual()).uid
  const acao = m[2] ?? ''
  if (metodo === 'POST' && acao === '/senha') {
    if (!conta.email) throw new ErroNuvem(400, 'Esta conta não tem e-mail.')
    await sendPasswordResetEmail(auth, conta.email)
    return { ok: true }
  }
  if (eu && (acao === '/bloquear' || acao === '/admin' || metodo === 'DELETE'))
    throw new ErroNuvem(400, 'Isto não vale para a sua própria conta.')
  if (metodo === 'POST' && acao === '/bloquear') {
    await comPrazo(updateDoc(doc(db, 'contas', uid), { bloqueado: !!corpo?.bloqueado }))
    return { ok: true }
  }
  if (metodo === 'POST' && acao === '/admin') {
    await comPrazo(updateDoc(doc(db, 'contas', uid), { admin: !!corpo?.admin }))
    return { ok: true }
  }
  if (metodo === 'DELETE' && acao === '')
    throw new ErroNuvem(400, 'Na nuvem, bloqueie a conta aqui e apague o login pelo console do Firebase (Authentication).')
  return undefined
}

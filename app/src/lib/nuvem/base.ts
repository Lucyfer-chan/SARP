// Base do SARP na nuvem: o Firebase ligado, os erros no formato do servidor antigo
// e ajudantes usados por contas, fichas e mesas.
import { initializeApp, type FirebaseApp } from 'firebase/app'
import { browserLocalPersistence, browserSessionPersistence, connectAuthEmulator, indexedDBLocalPersistence, initializeAuth, type Auth, type User } from 'firebase/auth'
import { connectFirestoreEmulator, doc, getDoc, initializeFirestore, type Firestore } from 'firebase/firestore'
import { firebaseConfig } from './config'

/** Erro no mesmo formato do servidor antigo (status HTTP + mensagem). */
export class ErroNuvem extends Error {
  constructor(public status: number, message: string) { super(message) }
}

export const NUNCA = 8640000000000000 // a conta da nuvem não expira: quem cuida da sessão é o Firebase
export const OFFLINE = 'Sem conexão com a nuvem do SARP. As mudanças ficam guardadas aqui e sobem quando a internet voltar.'
export const NAO_DISPONIVEL = 'Isto não existe no SARP na nuvem.'

let app: FirebaseApp | null = null
export let auth: Auth
export let db: Firestore

/**
 * O login, sem a parte de entrar por janela ou redirecionamento (o SARP só usa e-mail e senha).
 * Com getAuth, no WebKit (o motor do programa no Linux), o Firebase abre antes de tudo uma página do
 * Google para essas janelas; no endereço tauri://localhost ela não responde, e o login não termina.
 */
const ligarAuth = (a: FirebaseApp) =>
  initializeAuth(a, { persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence] })

/** Liga o Firebase (uma vez). Os testes passam outro app, ligado aos emuladores. */
export function iniciar(outro?: { app: FirebaseApp; auth: Auth; db: Firestore }) {
  if (outro) { ({ app, auth, db } = outro); return }
  if (app) return
  if (import.meta.env.VITE_EMULADORES === '1') {
    // testes de tela (app/testes-tela): o app compilado fala com os emuladores do Firebase
    app = initializeApp({ apiKey: 'demo', projectId: 'demo-sarp', authDomain: 'demo-sarp.firebaseapp.com' })
    auth = ligarAuth(app)
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
    db = initializeFirestore(app, { ignoreUndefinedProperties: true })
    connectFirestoreEmulator(db, '127.0.0.1', 8080)
    return
  }
  app = initializeApp(firebaseConfig)
  auth = ligarAuth(app)
  db = initializeFirestore(app, { ignoreUndefinedProperties: true })
}

// ---------------------------------------------------------------------------
// Erros: traduz os códigos do Firebase para status e mensagens do servidor antigo
// ---------------------------------------------------------------------------
const MENSAGENS: Record<string, [number, string]> = {
  'auth/invalid-credential': [401, 'E-mail ou senha incorretos.'],
  'auth/wrong-password': [401, 'E-mail ou senha incorretos.'],
  'auth/user-not-found': [401, 'E-mail ou senha incorretos.'],
  'auth/invalid-email': [400, 'Esse e-mail não é válido.'],
  'auth/missing-email': [400, 'Escreva o e-mail da conta.'],
  'auth/email-already-in-use': [409, 'Já existe uma conta com esse e-mail.'],
  'auth/weak-password': [400, 'A senha precisa ter pelo menos 6 caracteres.'],
  'auth/missing-password': [400, 'Escreva a senha.'],
  'auth/too-many-requests': [429, 'Muitas tentativas. Espere um pouco e tente de novo.'],
  'auth/user-disabled': [403, 'Esta conta está desativada.'],
  'auth/requires-recent-login': [401, 'Por segurança, saia e entre de novo antes de fazer isso.'],
  'auth/user-token-expired': [401, 'A sessão expirou. Entre de novo.'],
  'auth/network-request-failed': [0, OFFLINE],
  'permission-denied': [403, 'Você não tem permissão para fazer isso.'],
  'unavailable': [0, OFFLINE],
  'deadline-exceeded': [0, OFFLINE],
  'resource-exhausted': [429, 'A nuvem do SARP atingiu o limite de uso de hoje. Tente de novo amanhã.'],
}

export function traduzirErro(e: unknown): ErroNuvem {
  if (e instanceof ErroNuvem) return e
  const codigo = (e as { code?: string })?.code ?? ''
  const conhecido = MENSAGENS[codigo]
  if (conhecido) return new ErroNuvem(conhecido[0], conhecido[1])
  const msg = (e as Error)?.message ?? String(e)
  if (/offline|network|fetch/i.test(msg)) return new ErroNuvem(0, OFFLINE)
  return new ErroNuvem(500, `Erro na nuvem do SARP: ${msg}`)
}

export type Corpo = Record<string, unknown> | undefined
export interface PerfilDoc { usuario: string; nome: string; cor: string | null; avatar: number | null
  pronomes?: string; bio?: string; destaques?: Destaque[] }
import type { Destaque } from '../perfil'
/** Um uid numa rota: letras, números e hífen (as contas vindas do servidor antigo são "sarp-12"). */
export const UID = '[A-Za-z0-9-]{1,128}'
export const ID_VALIDO = /^[A-Za-z0-9_-]{1,64}$/

export async function usuarioAtual(): Promise<User> {
  await auth.authStateReady()
  const u = auth.currentUser
  if (!u) throw new ErroNuvem(401, 'A sessão expirou. Entre de novo.')
  return u
}

/**
 * Sem internet, o Firestore guarda a gravação e espera a conexão voltar, sem dar erro.
 * O app tem a própria fila (fichas pendentes, rolagens): aqui, depois de um tempo, vira "sem conexão".
 */
export function comPrazo<T>(p: Promise<T>, ms = 15000): Promise<T> {
  return new Promise((ok, falha) => {
    const t = setTimeout(() => falha(new ErroNuvem(0, OFFLINE)), ms)
    p.then((v) => { clearTimeout(t); ok(v) }, (e) => { clearTimeout(t); falha(e) })
  })
}

/** uid de um nome de usuário (para avatares e, depois, mesas). */
export const uids = new Map<string, string | null>()
export async function uidDe(usuario: string): Promise<string | null> {
  const chave = usuario.toLowerCase()
  if (uids.has(chave)) return uids.get(chave)!
  const n = await getDoc(doc(db, 'nomes', chave))
  const uid = n.exists() ? (n.data().uid as string) : null
  uids.set(chave, uid)
  return uid
}


/** Usuário e nome de exibição de um uid (lidos uma vez por sessão). */
const pessoas = new Map<string, Promise<{ usuario: string; nome: string } | null>>()
export function pessoaDe(uid: string): Promise<{ usuario: string; nome: string } | null> {
  let p = pessoas.get(uid)
  if (!p) {
    p = getDoc(doc(db, 'perfis', uid))
      .then((d) => { const x = d.data() as PerfilDoc | undefined; return x ? { usuario: x.usuario, nome: x.nome || x.usuario } : null })
      .catch(() => { pessoas.delete(uid); return null })
    pessoas.set(uid, p)
  }
  return p
}
export function esquecerPessoas() { pessoas.clear() }

/** Esta conta é da administração? (lido uma vez por sessão) */
let admin: { uid: string; e: Promise<boolean> } | null = null
export async function souAdmin(): Promise<boolean> {
  const u = await usuarioAtual()
  if (admin?.uid !== u.uid)
    admin = { uid: u.uid, e: getDoc(doc(db, 'contas', u.uid)).then((c) => c.data()?.admin === true) }
  return admin.e.catch(() => { admin = null; return false })
}
export function esquecerAdmin() { admin = null }

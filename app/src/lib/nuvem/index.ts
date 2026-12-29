// SARP na nuvem: um "servidor dentro do app".
//
// O app inteiro fala com o servidor por uma função só, chamar(servidor, método, rota, corpo),
// em sync.ts. Quando a conta é da nuvem, chamar() manda a chamada para cá, e este arquivo
// atende as mesmas rotas do servidor antigo (servidor/servidor.js), com as mesmas respostas,
// lendo e gravando no Firestore. Assim o estado e as telas quase não mudam.
//
// Quem garante a segurança são as regras (firebase/firestore.rules), não este código: aqui
// só se monta a chamada certa. Este arquivo é carregado sob demanda (import dinâmico), para
// não pesar no app de quem usa servidor próprio.
import {
  browserLocalPersistence, browserSessionPersistence, createUserWithEmailAndPassword, deleteUser,
  EmailAuthProvider, reauthenticateWithCredential, sendEmailVerification, sendPasswordResetEmail,
  setPersistence, signInWithEmailAndPassword, signOut, updatePassword, verifyBeforeUpdateEmail,
  type User,
} from 'firebase/auth'
import {
  collection, deleteDoc, doc, getDoc, getDocs, runTransaction, updateDoc, writeBatch, type QuerySnapshot,
} from 'firebase/firestore'
import { deFirestore, paraFirestore } from './codec'
import {
  auth, comPrazo, esquecerAdmin, esquecerPessoas, db, ErroNuvem, ID_VALIDO, iniciar, NAO_DISPONIVEL, NUNCA, traduzirErro, uidDe, uids, usuarioAtual,
  type Corpo, type PerfilDoc,
} from './base'
import { apagarMeusRelatos, relatar, rotaAdmin } from './admin'
import { limparBio, limparDestaques, limparPronomes } from '../perfil'
import { pararVigiasDaMesa, rotaMesa, sairDeTodasAsMesas } from './mesa'
export { vigiarCombates } from './mesa'
export { quandoAmizadesMudarem, quandoConversaMudar } from './amigos'
import { apagarAmizades, pararVigiasDosAmigos, rotaAmigos } from './amigos'
import { pararVigiasDaVitrine, rotaMesasPublicas } from './mesasPublicas'
import { pararVigiasDaOficina, rotaOficina } from './oficina'
import { Vigia } from './vigia'

export { ErroNuvem, iniciar, traduzirErro, uidDe } from './base'

// ---------------------------------------------------------------------------
// Ajudantes
// ---------------------------------------------------------------------------
interface ContaDoc { email: string | null; admin: boolean; bloqueado: boolean; convite?: string; criada: number }

async function lerConta(uid: string): Promise<ContaDoc> {
  const c = await comPrazo(getDoc(doc(db, 'contas', uid)))
  if (!c.exists()) throw new ErroNuvem(401, 'Esta conta não terminou o cadastro. Crie a conta de novo.')
  const d = c.data() as ContaDoc
  if (d.bloqueado) throw new ErroNuvem(403, 'Esta conta está bloqueada. Fale com a administração do SARP.')
  return d
}

async function lerPerfil(uid: string): Promise<PerfilDoc> {
  const p = await getDoc(doc(db, 'perfis', uid))
  if (!p.exists()) throw new ErroNuvem(401, 'Esta conta não terminou o cadastro. Crie a conta de novo.')
  return p.data() as PerfilDoc
}

/** O perfil no formato que a tela de conta espera (o mesmo do GET /api/eu antigo). */
async function meuPerfil() {
  const u = await usuarioAtual()
  const [conta, perfil] = await Promise.all([lerConta(u.uid), lerPerfil(u.uid)])
  // o e-mail muda no Auth quando a pessoa clica no link; a cópia em contas acompanha
  if (u.email && conta.email !== u.email) await updateDoc(doc(db, 'contas', u.uid), { email: u.email }).catch(() => {})
  return {
    usuario: perfil.usuario, nome: perfil.nome || perfil.usuario, cor: perfil.cor ?? null,
    pronomes: perfil.pronomes ?? '', bio: perfil.bio ?? '', destaques: perfil.destaques ?? [],
    email: u.email, emailConfirmado: u.emailVerified, avatar: perfil.avatar ?? null,
    admin: conta.admin === true, emailDisponivel: true,
  }
}

async function reautenticar(u: User, senha: unknown) {
  if (typeof senha !== 'string' || !senha) throw new ErroNuvem(400, 'Escreva a sua senha.')
  try {
    await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email ?? '', senha))
  } catch (e) {
    const c = (e as { code?: string }).code
    if (c === 'auth/invalid-credential' || c === 'auth/wrong-password') throw new ErroNuvem(403, 'Senha incorreta.')
    throw e
  }
}

const NOME_USUARIO = /^[A-Za-z0-9_.-]{3,32}$/

// ---------------------------------------------------------------------------
// Rotas
// ---------------------------------------------------------------------------

/** "Continuar conectada": guarda a sessão no aparelho ou só até fechar o app. */
async function lembrarSessao(lembrar: boolean) {
  // fora do navegador (testes) não há onde guardar: fica na memória
  await comPrazo(setPersistence(auth, lembrar ? browserLocalPersistence : browserSessionPersistence)).catch(() => {})
}

async function saude() {
  const c = await comPrazo(getDoc(doc(db, 'config', 'geral'))).catch(() => null)
  const cadastro = (c?.exists() ? c.data().cadastro : null) ?? 'aberto'
  return { nome: 'SARP', nuvem: true, cadastro, emailDisponivel: true }
}

async function cadastrar(corpo: Corpo) {
  const usuario = String(corpo?.usuario ?? '').trim()
  const email = String(corpo?.email ?? '').trim()
  const senha = String(corpo?.senha ?? '')
  const convite = String(corpo?.convite ?? '').trim().toUpperCase()
  if (!NOME_USUARIO.test(usuario))
    throw new ErroNuvem(400, 'O nome de usuário precisa ter de 3 a 32 letras, números, ponto, traço ou sublinhado.')
  if (!email) throw new ErroNuvem(400, 'Na nuvem, a conta precisa de um e-mail.')
  const { cadastro } = await saude()
  if (cadastro === 'fechado') throw new ErroNuvem(403, 'O cadastro de contas novas está fechado.')
  if (cadastro === 'convite' && !convite) throw new ErroNuvem(403, 'O cadastro está aberto só por convite. Escreva o código do convite.')
  if ((await getDoc(doc(db, 'nomes', usuario.toLowerCase()))).exists())
    throw new ErroNuvem(409, 'Esse nome de usuário já está em uso.')

  await lembrarSessao(corpo?.lembrar !== false)
  const { user } = await comPrazo(createUserWithEmailAndPassword(auth, email, senha), 30000)
  try {
    const lote = writeBatch(db)
    const conta: ContaDoc = { email, admin: false, bloqueado: false, criada: Date.now() }
    if (cadastro === 'convite') {
      conta.convite = convite
      lote.update(doc(db, 'convites', convite), { usadoPor: user.uid })
    }
    lote.set(doc(db, 'contas', user.uid), conta)
    lote.set(doc(db, 'perfis', user.uid), { usuario, nome: usuario, cor: null, avatar: null } satisfies PerfilDoc)
    lote.set(doc(db, 'nomes', usuario.toLowerCase()), { uid: user.uid })
    await lote.commit()
  } catch (e) {
    // o cadastro não terminou: desfaz o login criado para não deixar conta pela metade
    await deleteUser(user).catch(() => signOut(auth))
    const err = traduzirErro(e)
    if (err.status === 403 && cadastro === 'convite') throw new ErroNuvem(403, 'Convite inválido, vencido ou já usado.')
    if (err.status === 403) throw new ErroNuvem(409, 'Esse nome de usuário já está em uso.')
    throw err
  }
  sendEmailVerification(user).catch(() => { /* dá para reenviar pela tela da conta */ })
  return { token: user.uid, usuario, expira: NUNCA }
}

async function entrar(corpo: Corpo) {
  const email = String(corpo?.usuario ?? '').trim()
  if (!email.includes('@')) throw new ErroNuvem(400, 'Na nuvem, entre com o e-mail da conta.')
  await lembrarSessao(corpo?.lembrar !== false)
  const { user } = await comPrazo(signInWithEmailAndPassword(auth, email, String(corpo?.senha ?? '')), 30000)
  try {
    await lerConta(user.uid)
    const perfil = await lerPerfil(user.uid)
    return { token: user.uid, usuario: perfil.usuario, expira: NUNCA }
  } catch (e) {
    await signOut(auth).catch(() => {})
    throw e
  }
}

async function esqueci(corpo: Corpo) {
  const email = String(corpo?.usuario ?? '').trim()
  if (!email.includes('@')) throw new ErroNuvem(400, 'Escreva o e-mail da conta.')
  try { await sendPasswordResetEmail(auth, email) } catch (e) {
    // não conta para quem pergunta se o e-mail existe
    if ((e as { code?: string }).code !== 'auth/user-not-found') throw e
  }
  return { ok: true, emailDisponivel: true }
}

// ---------------- fichas ----------------
interface FichaDoc { dados: unknown; atualizada: number; apagada: boolean; mesa: string | null; mestre_em?: number }
const formatarFicha = (id: string, d: FichaDoc) =>
  ({ id, atualizada: d.atualizada, apagada: d.apagada === true, dados: d.apagada ? null : deFirestore(d.dados),
     ...(typeof d.mestre_em === 'number' ? { mestreEm: d.mestre_em } : {}) })

// As minhas fichas ficam num vigia: a sincronização a cada 30 s não lê tudo de novo.
let vigiaFichas: { uid: string; v: Vigia<QuerySnapshot> } | null = null
let aoMudarFichas: (() => void) | null = null
/** O app avisa aqui o que fazer quando as fichas mudam na nuvem (sincronizar logo). */
export function quandoFichasMudarem(f: (() => void) | null) { aoMudarFichas = f }
// O que este aparelho acabou de gravar: a transação termina antes de o vigia receber a mudança,
// e uma leitura logo depois veria a versão velha. Some quando o vigia alcança.
const gravadas = new Map<string, ReturnType<typeof formatarFicha>>()
function pararVigias() {
  vigiaFichas?.v.parar()
  vigiaFichas = null
  gravadas.clear()
  pararVigiasDaOficina()
  esquecerAdmin()
  esquecerPessoas()
  pararVigiasDaMesa()
  pararVigiasDosAmigos()
  pararVigiasDaVitrine()
}

async function listarFichas() {
  const u = await usuarioAtual()
  if (vigiaFichas?.uid !== u.uid) {
    vigiaFichas?.v.parar()
    vigiaFichas = { uid: u.uid, v: new Vigia(collection(db, 'fichas', u.uid, 'lista')) }
    // uma mudança vinda de outro lugar (outro aparelho, o Mestre da mesa) chama a sincronização
    vigiaFichas.v.aoMudar = () => aoMudarFichas?.()
  }
  const r = await vigiaFichas.v.pronto()
  const fichas = new Map(r.docs.map((d) => [d.id, formatarFicha(d.id, d.data() as FichaDoc)]))
  for (const [id, g] of gravadas) {
    const lida = fichas.get(id)
    if (lida && lida.atualizada >= g.atualizada) gravadas.delete(id)
    else fichas.set(id, g)
  }
  return { agora: Date.now(), fichas: [...fichas.values()] }
}

/** A ficha só entra na mesa se o dono for membro dela (como no servidor antigo). */
async function mesaSeMembro(uid: string, mesa: unknown): Promise<string | null> {
  if (typeof mesa !== 'string' || !ID_VALIDO.test(mesa)) return null
  try { return (await getDoc(doc(db, 'mesas', mesa, 'membros', uid))).exists() ? mesa : null } catch { return null }
}

async function gravarFicha(id: string, corpo: Corpo, apagar: boolean) {
  const u = await usuarioAtual()
  if (!ID_VALIDO.test(id)) throw new ErroNuvem(400, 'Identificador de ficha inválido.')
  const atualizada = Number(corpo?.atualizada)
  if (!Number.isInteger(atualizada) || atualizada <= 0) throw new ErroNuvem(400, 'Falta a data "atualizada".')
  const dados = corpo?.dados as { ficha?: { sistema?: unknown; mesa?: unknown } } | undefined
  if (!apagar && (typeof dados !== 'object' || typeof dados?.ficha?.sistema !== 'string'))
    throw new ErroNuvem(400, 'A ficha precisa ter "ficha.sistema".')
  const mesa = apagar ? null : await mesaSeMembro(u.uid, dados!.ficha!.mesa)
  const ref = doc(db, 'fichas', u.uid, 'lista', id)
  return comPrazo(runTransaction(db, async (t) => {
    const atual = await t.get(ref)
    // a versão mais nova vence; uma mais velha não sobrescreve nada
    if (atual.exists() && (atual.data() as FichaDoc).atualizada > atualizada)
      return { aceita: false, ficha: formatarFicha(id, atual.data() as FichaDoc) }
    const novo: FichaDoc = apagar
      ? { dados: null, atualizada, apagada: true, mesa: null }
      : { dados: paraFirestore(dados), atualizada, apagada: false, mesa }
    t.set(ref, novo)
    return { aceita: true, ficha: formatarFicha(id, novo) }
  })).then((r) => { if (vigiaFichas?.uid === u.uid) gravadas.set(id, r.ficha); return r })
}

// ---------------- minha conta ----------------
async function mudarPerfil(corpo: Corpo) {
  const u = await usuarioAtual()
  const mudanca: Partial<PerfilDoc> = {}
  if (typeof corpo?.nome === 'string') {
    const nome = corpo.nome.trim()
    if (nome.length > 60) throw new ErroNuvem(400, 'O nome pode ter até 60 letras.')
    mudanca.nome = nome
  }
  if (corpo && 'cor' in corpo) {
    const cor = corpo.cor
    if (cor !== null && !(typeof cor === 'string' && /^#[0-9a-fA-F]{6}$/.test(cor))) throw new ErroNuvem(400, 'Cor inválida.')
    mudanca.cor = cor as string | null
  }
  try {
    if (corpo && 'pronomes' in corpo) mudanca.pronomes = limparPronomes(corpo.pronomes)
    if (corpo && 'bio' in corpo) mudanca.bio = limparBio(corpo.bio)
    if (corpo && 'destaques' in corpo) mudanca.destaques = limparDestaques(corpo.destaques)
  } catch (e) { throw new ErroNuvem(400, (e as Error).message) }
  if (Object.keys(mudanca).length) await updateDoc(doc(db, 'perfis', u.uid), mudanca)
  return meuPerfil()
}

async function mudarSenha(corpo: Corpo) {
  const u = await usuarioAtual()
  await reautenticar(u, corpo?.atual)
  await updatePassword(u, String(corpo?.nova ?? ''))
  return { ok: true }
}

async function mudarEmail(corpo: Corpo) {
  const u = await usuarioAtual()
  const email = String(corpo?.email ?? '').trim()
  if (!email.includes('@')) throw new ErroNuvem(400, 'Esse e-mail não é válido.')
  await reautenticar(u, corpo?.senha)
  // o e-mail só muda quando a pessoa clicar no link que chega no endereço novo
  await verifyBeforeUpdateEmail(u, email)
  return meuPerfil()
}

const TIPOS_IMAGEM = ['image/png', 'image/jpeg', 'image/webp']
async function mudarAvatar(corpo: Corpo) {
  const u = await usuarioAtual()
  const m = /^data:(image\/[a-z]+);base64,([A-Za-z0-9+/=]+)$/.exec(String(corpo?.imagem ?? ''))
  if (!m || !TIPOS_IMAGEM.includes(m[1])) throw new ErroNuvem(400, 'A foto precisa ser PNG, JPEG ou WebP.')
  if (m[2].length > 300000) throw new ErroNuvem(413, 'A foto é grande demais.')
  const lote = writeBatch(db)
  lote.set(doc(db, 'avatares', u.uid), { tipo: m[1], dados: m[2] })
  lote.update(doc(db, 'perfis', u.uid), { avatar: Date.now() })
  await lote.commit()
  avatares.delete(u.uid)
  return meuPerfil()
}

async function removerAvatar() {
  const u = await usuarioAtual()
  const lote = writeBatch(db)
  lote.delete(doc(db, 'avatares', u.uid))
  lote.update(doc(db, 'perfis', u.uid), { avatar: null })
  await lote.commit()
  avatares.delete(u.uid)
  return meuPerfil()
}

async function sessoes() {
  // o Firebase não lista os aparelhos conectados: mostra só este
  const u = await usuarioAtual()
  const criada = Date.parse(u.metadata.lastSignInTime ?? '') || Date.now()
  return { sessoes: [{ id: 'este', aparelho: 'Este aparelho', criada, ultimoUso: Date.now(), expira: NUNCA, atual: true }] }
}

async function dadosDaConta() {
  const u = await usuarioAtual()
  const [conta, perfil, fichas] = await Promise.all([lerConta(u.uid), lerPerfil(u.uid), listarFichas()])
  return {
    exportado: new Date().toISOString(),
    conta: { usuario: perfil.usuario, nome: perfil.nome, cor: perfil.cor, email: u.email, criada: conta.criada },
    fichas: fichas.fichas.filter((f) => !f.apagada),
  }
}

async function excluirConta(corpo: Corpo) {
  const u = await usuarioAtual()
  await reautenticar(u, corpo?.senha)
  const perfil = await lerPerfil(u.uid)
  pararVigias()
  // sai das mesas (e apaga as de que é Mestre) antes de tudo: as regras pedem a conta ativa
  await sairDeTodasAsMesas()
  // desfaz as amizades e os bloqueios (as mensagens já enviadas ficam com a outra pessoa)
  await apagarAmizades(u.uid)
  await apagarMeusRelatos(u.uid)
  // apaga os dados e, por último, o login
  const fichas = await getDocs(collection(db, 'fichas', u.uid, 'lista'))
  for (let i = 0; i < fichas.docs.length; i += 400) {
    const lote = writeBatch(db)
    for (const f of fichas.docs.slice(i, i + 400)) lote.delete(f.ref)
    await lote.commit()
  }
  const lote = writeBatch(db)
  lote.delete(doc(db, 'avatares', u.uid))
  lote.delete(doc(db, 'nomes', perfil.usuario.toLowerCase()))
  lote.delete(doc(db, 'perfis', u.uid))
  await lote.commit()
  await deleteDoc(doc(db, 'contas', u.uid))
  await deleteUser(u)
  uids.clear(); avatares.clear()
  return { ok: true }
}

// ---------------- avatares (para Avatar.svelte) ----------------
const avatares = new Map<string, Promise<string | null>>()
/** A foto de alguém como data URL, ou null. */
export async function avatarDe(usuario: string): Promise<string | null> {
  iniciar()
  await auth.authStateReady()
  if (!auth.currentUser) return null
  const uid = await uidDe(usuario)
  if (!uid) return null
  let p = avatares.get(uid)
  if (!p) {
    p = getDoc(doc(db, 'avatares', uid))
      .then((a) => (a.exists() ? `data:${a.data().tipo};base64,${a.data().dados}` : null))
      .catch(() => null)
    avatares.set(uid, p)
  }
  return p
}
/** Esquece a foto guardada de alguém (quando a versão do avatar muda). */
export function esquecerAvatar(usuario: string) {
  const uid = uids.get(usuario.toLowerCase())
  if (uid) avatares.delete(uid)
}

// ---------------------------------------------------------------------------
// Entrada: o mesmo papel do servidor antigo
// ---------------------------------------------------------------------------
/** O perfil que os outros veem (página Perfil): usuário, nome, cor e foto. */
async function perfilPublico(usuario: string) {
  await usuarioAtual()
  const uid = await uidDe(usuario)
  if (!uid) throw new ErroNuvem(404, `Ninguém usa o nome "${usuario}".`)
  const d = await comPrazo(getDoc(doc(db, 'perfis', uid)))
  if (!d.exists()) throw new ErroNuvem(404, 'Perfil não encontrado.')
  const p = d.data() as PerfilDoc
  return { usuario: p.usuario, nome: p.nome || p.usuario, cor: p.cor ?? null, avatar: p.avatar ?? null,
    pronomes: p.pronomes ?? '', bio: p.bio ?? '', destaques: p.destaques ?? [] }
}

export async function chamarNuvem<T>(metodo: string, caminho: string, corpo?: unknown): Promise<T> {
  iniciar()
  const c = corpo as Corpo
  const [rota] = caminho.split('?')
  const r = async (): Promise<unknown> => {
    let r0: RegExpExecArray | null
    if (metodo === 'GET' && rota === '/api/saude') return saude()
    if (metodo === 'POST' && rota === '/api/cadastro') return cadastrar(c)
    if (metodo === 'POST' && rota === '/api/entrar') return entrar(c)
    if (metodo === 'POST' && rota === '/api/sair') { pararVigias(); await signOut(auth); uids.clear(); avatares.clear(); return { ok: true } }
    if (metodo === 'POST' && rota === '/api/senha/esqueci') return esqueci(c)
    if (rota === '/api/senha/redefinir')
      throw new ErroNuvem(400, 'Na nuvem, a senha se redefine pelo link que chega no e-mail.')

    if (metodo === 'GET' && rota === '/api/fichas') return listarFichas()
    const f = /^\/api\/fichas\/([^/]+)$/.exec(rota)
    if (f && (metodo === 'PUT' || metodo === 'DELETE')) return gravarFicha(decodeURIComponent(f[1]), c, metodo === 'DELETE')

    if (metodo === 'GET' && rota === '/api/eu') return meuPerfil()
    if (metodo === 'PATCH' && rota === '/api/eu') return mudarPerfil(c)
    if (metodo === 'POST' && rota === '/api/eu/senha') return mudarSenha(c)
    if (metodo === 'POST' && rota === '/api/eu/email') return mudarEmail(c)
    if (metodo === 'POST' && rota === '/api/eu/email/reenviar') {
      const u = await usuarioAtual()
      await sendEmailVerification(u)
      return { ok: true }
    }
    if (metodo === 'POST' && rota === '/api/eu/email/confirmar') {
      // a confirmação é pelo link do e-mail; aqui só se confere se ela já aconteceu
      const u = await usuarioAtual()
      await u.reload()
      await u.getIdToken(true)
      return meuPerfil()
    }
    if (metodo === 'PUT' && rota === '/api/eu/avatar') return mudarAvatar(c)
    if (metodo === 'DELETE' && rota === '/api/eu/avatar') return removerAvatar()
    if (metodo === 'GET' && rota === '/api/eu/sessoes') return sessoes()
    if (rota.startsWith('/api/eu/sessoes'))
      throw new ErroNuvem(400, 'Na nuvem, para desconectar outro aparelho, mude a senha.')
    if (metodo === 'GET' && rota === '/api/eu/dados') return dadosDaConta()
    if (metodo === 'POST' && rota === '/api/eu/excluir') return excluirConta(c)

    if (rota.startsWith('/api/mesas')) {
      const p = await rotaMesasPublicas(metodo, rota, c)
      if (p !== undefined) return p
      const r = await rotaMesa(metodo, rota, c)
      if (r !== undefined) return r
    }

    if (caminho.startsWith('/api/oficina')) {
      const r = await rotaOficina(metodo, caminho, c)
      if (r !== undefined) return r
    }
    if (metodo === 'GET' && (r0 = /^\/api\/perfis\/([A-Za-z0-9_.-]{3,32})$/.exec(rota))) return perfilPublico(r0[1])
    if (rota.startsWith('/api/amigos')) {
      const r = await rotaAmigos(metodo, rota, c)
      if (r !== undefined) return r
    }
    if (metodo === 'POST' && rota === '/api/relatos') return relatar(c)
    if (rota.startsWith('/api/admin/')) {
      const r = await rotaAdmin(metodo, rota, c)
      if (r !== undefined) return r
    }

    throw new ErroNuvem(501, NAO_DISPONIVEL)
  }
  try { return (await r()) as T } catch (e) { throw traduzirErro(e) }
}

// Ajudantes dos testes contra os emuladores do Firebase (*.emulador.test.ts).
import { initializeApp } from 'firebase/app'
import { connectAuthEmulator, getAuth } from 'firebase/auth'
import { connectFirestoreEmulator, initializeFirestore } from 'firebase/firestore'
import { beforeAll, beforeEach, expect } from 'vitest'
import { chamarNuvem, ErroNuvem, iniciar } from './index'

export { ErroNuvem }

const PROJETO = 'demo-sarp'
const FS = 'http://127.0.0.1:8080'
const AUTH = 'http://127.0.0.1:9099'

/** Liga o app aos emuladores e limpa tudo antes de cada teste. */
export function usarEmuladores() {
  beforeAll(() => {
    const app = initializeApp({ apiKey: 'demo', projectId: PROJETO, authDomain: `${PROJETO}.firebaseapp.com` })
    const auth = getAuth(app)
    connectAuthEmulator(auth, AUTH, { disableWarnings: true })
    const db = initializeFirestore(app, { ignoreUndefinedProperties: true })
    connectFirestoreEmulator(db, '127.0.0.1', 8080)
    iniciar({ app, auth, db })
  })

  beforeEach(async () => {
    await chamarNuvem('POST', '/api/sair', {}).catch(() => {})
    await fetch(`${FS}/emulator/v1/projects/${PROJETO}/databases/(default)/documents`, { method: 'DELETE' })
    await fetch(`${AUTH}/emulator/v1/projects/${PROJETO}/accounts`, { method: 'DELETE' })
  })
}

/** Grava um documento passando por cima das regras (como a administração faria pelo console). */
export async function gravarComoDono(caminho: string, campos: Record<string, unknown>) {
  const valor = (v: unknown): unknown =>
    v === null ? { nullValue: null } : typeof v === 'boolean' ? { booleanValue: v }
      : typeof v === 'number' ? { integerValue: String(v) } : { stringValue: String(v) }
  const fields = Object.fromEntries(Object.entries(campos).map(([k, v]) => [k, valor(v)]))
  const r = await fetch(`${FS}/v1/projects/${PROJETO}/databases/(default)/documents/${caminho}`, {
    method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  })
  expect(r.ok).toBe(true)
}

export const nuvem = <T = Record<string, unknown>>(metodo: string, rota: string, corpo?: unknown) => chamarNuvem<T>(metodo, rota, corpo)
export const erro = (p: Promise<unknown>) => p.then(() => null, (e: ErroNuvem) => e)
export const criar = (usuario: string, email: string, extra: Record<string, unknown> = {}) =>
  nuvem<{ usuario: string; token: string }>('POST', '/api/cadastro', { usuario, email, senha: 'segredo1', lembrar: true, ...extra })

/** Uma conta como as que vieram do servidor antigo: o uid é "sarp-<número>", com hífen. */
export async function criarMigrada(numero: number, usuario: string, email: string) {
  const uid = `sarp-${numero}`
  const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJETO}/accounts`, {
    method: 'POST', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ localId: uid, email, password: 'segredo1' }),
  })
  expect(r.ok).toBe(true)
  await gravarComoDono(`contas/${uid}`, { email, admin: false, bloqueado: false, criada: 1 })
  await gravarComoDono(`perfis/${uid}`, { usuario, nome: usuario, cor: null, avatar: null })
  await gravarComoDono(`nomes/${usuario.toLowerCase()}`, { uid })
  return uid
}

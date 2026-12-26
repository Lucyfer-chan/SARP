// Ajudantes dos testes de tela com a nuvem: contas (novas e vindas do servidor antigo) nos emuladores.
import { expect, test, type Browser, type Page } from '@playwright/test'

const FS = 'http://127.0.0.1:8080'
const AUTH = 'http://127.0.0.1:9099'
const PROJETO = 'demo-sarp'

async function emuladoresLigados() {
  try { await fetch(FS, { signal: AbortSignal.timeout(2000) }); return true } catch { return false }
}

async function abrir(browser: Browser, usuario: string): Promise<Page> {
  const ctx = await browser.newContext()
  const page = await ctx.newPage()
  // o que o app escreve no console vai para o log do GitHub (ajuda quando o teste falha)
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(`[${usuario}] ${m.type()}: ${m.text()}`) })
  page.on('pageerror', (e) => console.log(`[${usuario}] erro na página: ${e.message}`))
  await page.goto('/#/conta')
  return page
}
/** Espera a primeira sincronização terminar: só então o app leva para Minha conta. */
async function sincronizada(page: Page) {
  await expect(page.getByRole('link', { name: 'Mesas' }).first()).toBeVisible()
  await expect(page.locator('.menu')).toContainText('Sincronizado')
  await page.waitForTimeout(500)
}

/** Cria uma conta nova pela tela. */
export async function novaPessoa(browser: Browser, usuario: string): Promise<Page> {
  const page = await abrir(browser, usuario)
  await page.getByRole('button', { name: 'Não tenho conta: criar uma' }).click()
  await page.getByRole('textbox', { name: /^Usuário/ }).fill(usuario)
  await page.getByRole('textbox', { name: /^E-mail/ }).fill(`${usuario.toLowerCase()}@exemplo.com`)
  await page.getByLabel('Senha', { exact: true }).fill('senha-de-teste')
  await page.getByRole('button', { name: 'Criar conta' }).click()
  await sincronizada(page)
  await expect(page).toHaveURL(/#\/conta$/)
  return page
}

/** Grava um documento por cima das regras, como a migração fez. */
async function gravar(caminho: string, campos: Record<string, unknown>) {
  const valor = (v: unknown) => v === null ? { nullValue: null } : typeof v === 'boolean' ? { booleanValue: v }
    : typeof v === 'number' ? { integerValue: String(v) } : { stringValue: String(v) }
  const r = await fetch(`${FS}/v1/projects/${PROJETO}/databases/(default)/documents/${caminho}`, {
    method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: Object.fromEntries(Object.entries(campos).map(([k, v]) => [k, valor(v)])) }),
  })
  expect(r.ok).toBe(true)
}

/**
 * Entra numa conta como as que vieram do servidor antigo: o uid é "sarp-<número>", com hífen. As
 * contas novas só têm letras e números, e já houve erro que só aparecia com as antigas.
 */
export async function pessoaAntiga(browser: Browser, usuario: string, numero: number, admin = false): Promise<Page> {
  const uid = `sarp-${numero}`, email = `${usuario.toLowerCase()}@exemplo.com`
  const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJETO}/accounts`, {
    method: 'POST', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ localId: uid, email, password: 'senha-de-teste' }),
  })
  expect(r.ok).toBe(true)
  await gravar(`contas/${uid}`, { email, admin, bloqueado: false, criada: 1 })
  await gravar(`perfis/${uid}`, { usuario, nome: usuario, cor: null, avatar: null })
  await gravar(`nomes/${usuario.toLowerCase()}`, { uid })
  const page = await abrir(browser, usuario)
  await page.getByRole('textbox', { name: /^E-mail/ }).fill(email)
  await page.getByLabel('Senha', { exact: true }).fill('senha-de-teste')
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await sincronizada(page)
  return page
}

/** Pula os testes se os emuladores estão desligados (no GitHub, falha) e começa com a nuvem vazia. */
export function comNuvemVazia() {
  test.beforeAll(async () => {
    const ligados = await emuladoresLigados()
    if (!ligados && process.env.SARP_EXIGIR_EMULADOR) throw new Error('Os emuladores do Firebase não estão ligados.')
    test.skip(!ligados, 'Emuladores do Firebase desligados: rode com firebase emulators:exec.')
    await fetch(`${FS}/emulator/v1/projects/${PROJETO}/databases/(default)/documents`, { method: 'DELETE' })
    await fetch(`${AUTH}/emulator/v1/projects/${PROJETO}/accounts`, { method: 'DELETE' })
  })
}

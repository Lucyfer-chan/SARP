// Teste de tela com a nuvem: duas pessoas criam conta, uma cria a mesa, a outra entra pelo
// código, e a mensagem do mestre chega ao jogador. Usa os emuladores do Firebase (Auth e
// Firestore). Sem eles ligados, o teste é pulado, menos no GitHub (SARP_EXIGIR_EMULADOR=1).
import { expect, test, type Browser, type Page } from '@playwright/test'

const FS = 'http://127.0.0.1:8080'
const AUTH = 'http://127.0.0.1:9099'
const PROJETO = 'demo-sarp'

async function emuladoresLigados() {
  try { await fetch(FS, { signal: AbortSignal.timeout(2000) }); return true } catch { return false }
}

async function novaPessoa(browser: Browser, usuario: string): Promise<Page> {
  const ctx = await browser.newContext()
  const page = await ctx.newPage()
  // o que o app escreve no console vai para o log do GitHub (ajuda quando o teste falha)
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(`[${usuario}] ${m.type()}: ${m.text()}`) })
  page.on('pageerror', (e) => console.log(`[${usuario}] erro na página: ${e.message}`))
  await page.goto('/#/conta')
  await page.getByRole('button', { name: 'Não tenho conta: criar uma' }).click()
  await page.getByRole('textbox', { name: /^Usuário/ }).fill(usuario)
  await page.getByRole('textbox', { name: /^E-mail/ }).fill(`${usuario.toLowerCase()}@exemplo.com`)
  await page.getByLabel('Senha', { exact: true }).fill('senha-de-teste')
  await page.getByRole('button', { name: 'Criar conta' }).click()
  await expect(page.getByRole('link', { name: 'Mesas' }).first()).toBeVisible()
  return page
}

test.beforeAll(async () => {
  const ligados = await emuladoresLigados()
  if (!ligados && process.env.SARP_EXIGIR_EMULADOR) throw new Error('Os emuladores do Firebase não estão ligados.')
  test.skip(!ligados, 'Emuladores do Firebase desligados: rode com firebase emulators:exec.')
  await fetch(`${FS}/emulator/v1/projects/${PROJETO}/databases/(default)/documents`, { method: 'DELETE' })
  await fetch(`${AUTH}/emulator/v1/projects/${PROJETO}/accounts`, { method: 'DELETE' })
})

test('o mestre cria a mesa, o jogador entra pelo código e vê a mensagem no chat', async ({ browser }) => {
  const mestre = await novaPessoa(browser, 'Bia')
  await mestre.goto('/#/mesas')
  await mestre.getByRole('textbox', { name: /^Nome da mesa/ }).fill('Mesa de teste')
  await mestre.getByRole('button', { name: 'Criar mesa' }).click()
  const codigo = mestre.locator('[id^="convite-"]').first()
  await expect(codigo).toHaveText(/^[A-Z2-9]{6}$/)
  const convite = (await codigo.textContent())!.trim()

  const jogador = await novaPessoa(browser, 'Caio')
  await jogador.goto('/#/mesas')
  const campo = jogador.getByRole('textbox', { name: /^Código de convite/ })
  await expect(campo).toBeVisible()
  // diagnóstico: quantas vezes o formulário é trocado em 2 segundos (deve ser 0)
  const trocas = await jogador.evaluate(() => new Promise<number>((ok) => {
    let n = 0
    const obs = new MutationObserver((ms) => { for (const m of ms) for (const r of m.removedNodes) if ((r as Element).querySelector?.('input.codigo')) n++ })
    obs.observe(document.body, { childList: true, subtree: true })
    setTimeout(() => { obs.disconnect(); ok(n) }, 2000)
  }))
  console.log(`[Caio] formulário trocado ${trocas} vez(es) em 2 s; conta: ${await jogador.evaluate(() => document.querySelector('.menu')?.textContent?.replace(/\s+/g, ' ').trim())}`)
  await campo.fill(convite)
  await campo.press('Enter')
  await expect(jogador.getByText('Você entrou em "Mesa de teste"')).toBeVisible()

  await mestre.reload()
  await mestre.getByRole('button', { name: 'Abrir painel do mestre' }).click()
  await mestre.getByRole('textbox', { name: 'Mensagem para a mesa' }).fill('A porta range.')
  await mestre.getByRole('button', { name: 'Enviar' }).click()

  await jogador.getByRole('button', { name: 'Abrir a mesa' }).click()
  await expect(jogador.getByText('A porta range.')).toBeVisible()
})

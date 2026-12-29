// Testes de tela sem conta: lista de fichas (em lista e em grade), ficha de exemplo, rolador de dados e Novidades.
import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'

const versao = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version as string

test('abre uma ficha de exemplo, e ela fica na lista de fichas @celular', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Fichas', level: 1 })).toBeVisible()
  const exemplo = page.getByRole('button', { name: /^Abrir a ficha de exemplo: / }).first()
  const nome = /^Abrir a ficha de exemplo: (.+?)(?: \(|$)/.exec((await exemplo.textContent())!.trim())![1]
  await exemplo.click()
  await expect(page).toHaveURL(/#\/ficha\/[^/]+\/atributos$/)
  await expect(page.getByText(nome).first()).toBeVisible()
  await page.goto('/#/')
  await expect(page.getByRole('heading', { name: 'Fichas', level: 1 })).toBeVisible()
  await expect(page.getByText(nome).first()).toBeVisible()
})

test('a lista de fichas vira grade, e a escolha fica guardada @celular', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Abrir a ficha de exemplo: / }).first().click()
  await page.goto('/#/')
  const grade = page.getByRole('radio', { name: /Grade/ })
  await expect(page.getByRole('radio', { name: /Lista/ })).toHaveAttribute('aria-checked', 'true')
  await grade.click()
  await expect(grade).toHaveAttribute('aria-checked', 'true')
  await expect(page.locator('ul.grade')).toBeVisible()
  await page.reload()
  await expect(page.locator('ul.grade')).toBeVisible()
})

test('baixa a ficha em PDF @celular', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Abrir a ficha de exemplo: / }).first().click()
  await page.getByRole('button', { name: 'PDF', exact: true }).click()
  const [arquivo] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Baixar PDF' }).click()])
  expect(arquivo.suggestedFilename()).toMatch(/\.pdf$/)
  expect(readFileSync(await arquivo.path()).subarray(0, 5).toString()).toBe('%PDF-')
})

test('um Crítico Natural soma +1 na ficha sozinho, e dá para desfazer @celular', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Abrir a ficha de exemplo: / }).first().click()
  await expect(page).toHaveURL(/\/atributos$/)
  await page.evaluate(() => { Math.random = () => 0.999 })             // todo d20 dá 20
  await page.getByRole('button', { name: /^Rolar / }).first().click()
  const janela = page.getByRole('dialog')
  await expect(janela.getByText(/Crítico Natural!.* ganhou \+1 na ficha/)).toBeVisible()
  await janela.getByRole('button', { name: 'Desfazer o +1' }).click()
  await expect(janela.getByText('O +1 foi desfeito.')).toBeVisible()
  await janela.getByRole('button', { name: 'Pôr +1 na ficha' }).click()
  await janela.getByRole('button', { name: 'Fechar' }).click()
  await page.goto(page.url().replace(/atributos$/, 'evolucao'))
  await expect(page.locator('.historico li')).toHaveCount(1)
  await expect(page.locator('.historico li')).toContainText('Crítico Natural')
})

test('atacar com uma arma ou desarmado mostra o dano do grau @celular', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Abrir a ficha de exemplo: Mara/ }).click()
  await expect(page).toHaveURL(/\/atributos$/)
  await page.goto(page.url().replace(/atributos$/, 'combate'))
  await page.evaluate(() => { Math.random = () => 0.999 })             // Sucesso Crítico
  const linha = (nome: string) => page.getByRole('row').filter({ hasText: nome })
  const janela = page.getByRole('dialog')
  await linha('Machado').getByRole('button', { name: 'Atacar' }).click()
  await expect(janela.getByText('1.600 de dano (cortante)')).toBeVisible()
  await expect(janela.getByText(/Se esquivar sem igualar/)).toBeVisible()
  await janela.getByRole('button', { name: 'Fechar' }).click()
  await linha('Desarmado').getByRole('button', { name: 'Atacar' }).click()
  await expect(janela.getByText('200 de dano (impacto)')).toBeVisible()
  await page.evaluate(() => { Math.random = () => 0 })                 // Falha Catastrófica
  await janela.getByRole('button', { name: /Rolar/ }).first().click()
  await expect(janela.getByText('Errou.')).toBeVisible()
})

test('rola uma fórmula no rolador de dados @celular', async ({ page }) => {
  await page.goto('/')
  await page.getByTitle('Rolar dados').click()
  const janela = page.getByRole('dialog')
  await expect(janela).toBeVisible()
  await janela.getByRole('textbox', { name: 'Fórmula' }).fill('2d6+3')
  await janela.getByRole('button', { name: 'Rolar', exact: true }).click()
  const valor = janela.locator('.historico li .valor').first()
  await expect(valor).toBeVisible()
  const n = Number((await valor.textContent())!.trim())
  expect(n).toBeGreaterThanOrEqual(5)
  expect(n).toBeLessThanOrEqual(15)
  // fórmula inválida avisa, sem rolar
  await janela.getByRole('textbox', { name: 'Fórmula' }).fill('2d6 3')
  await janela.getByRole('button', { name: 'Rolar', exact: true }).click()
  await expect(janela.getByRole('alert')).toBeVisible()
  await expect(janela.locator('.historico li')).toHaveCount(1)
})

test('o ícone do tema passa por automático, claro e escuro @celular', async ({ page }) => {
  await page.goto('/')
  const botao = page.getByRole('button', { name: /^Tema: / })
  await expect(botao).toHaveAccessibleName(/^Tema: automático/)
  await botao.click()
  await expect(page.locator('html')).toHaveAttribute('data-tema', 'claro')
  await botao.click()
  await expect(page.locator('html')).toHaveAttribute('data-tema', 'escuro')
  await page.reload()
  await expect(botao).toHaveAccessibleName(/^Tema: escuro/)
  await botao.click()
  await expect(botao).toHaveAccessibleName(/^Tema: automático/)
})

test('a página Novidades mostra a versão do app no topo', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: /ver as novidades/ }).click()
  await expect(page).toHaveURL(/#\/novidades$/)
  await expect(page.getByRole('heading', { name: new RegExp(versao.replace(/\./g, '\\.')) }).first()).toBeVisible()
})

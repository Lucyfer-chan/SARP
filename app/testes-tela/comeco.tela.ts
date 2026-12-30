// O começo do personagem (itens iniciais, dinheiro e kits), com um cenário de teste feito aqui.
import { expect, test } from '@playwright/test'

const PACOTE = `
pacote: {id: teste-comeco, nome: Teste do Começo, versao: '1', tipo: cenario, herda: cybervamp-2277}
moedas:
  nome: Créditos
  unidades: [Cr]
  revenda: {padrao: 0.4, raridades: {Ilegal: 0.25}}
  inicial: {dado: 1d10, formula: BASE + DADO * 1000 * RECURSOS, tracos: {recursos: [1, 5, 15, 50, 200, 800]}}
itens_iniciais:
- {item: roupa_reforcada, equipado: true}
- {item: terminal_pessoal}
- {um_de: [faca_ou_canivete, taco_ou_cano, porrete], equipado: true}
especies:
- {id: casa_drakul, itens: [{item: bolsa_de_sangue}]}          # troca a lista que o Cybervamp der ao clã
posicoes:
- {id: operario, dinheiro: 5000}
itens:
- {id: teste_corda, nome: Corda de teste, tipo: equipamento, raridade: Comum, preco: 1000, peso_kg: 1}
- {id: teste_presente, nome: Presente de teste, tipo: equipamento, raridade: Comum}
kits:
- {id: teste_caro, nome: Teste caro, preco: 20000, itens: [{item: revolver}, {item: kit_medico}]}
- {id: teste_barato, nome: Teste barato, preco: 6000, itens: [{item: kit_medico, quantidade: 2}]}
`

test('a ficha nova recebe os itens, o dinheiro do dado e compra um kit @celular', async ({ page }) => {
  await page.addInitScript((texto) => {
    if (!localStorage.getItem('sarp.pacotes.v1')) localStorage.setItem('sarp.pacotes.v1', JSON.stringify([{ texto, importado: 1 }]))
    localStorage.setItem('sarp-criar-com-guia', 'nao')
  }, PACOTE)
  await page.goto('/')
  await page.getByRole('button', { name: 'Nova ficha' }).click()
  await page.getByRole('button', { name: /Teste do Começo/ }).click()
  await expect(page).toHaveURL(/personagem$/)
  await page.getByRole('combobox', { name: 'Origem', exact: true }).selectOption('casa_drakul')
  await page.getByRole('combobox', { name: 'Classe', exact: true }).selectOption('operario')
  await page.goto(page.url().replace(/personagem$/, 'itens'))

  const linha = (nome: string) => page.getByRole('listitem').filter({ has: page.getByRole('button', { name: `Remover ${nome}` }) })
  for (const x of ['Roupa reforçada', 'Terminal pessoal', 'Faca ou canivete', 'Bolsa de sangue']) await expect(linha(x)).toHaveCount(1)
  await page.getByRole('combobox', { name: /^Item à escolha/ }).selectOption('porrete')
  await expect(linha('Porrete')).toHaveCount(1)
  await expect(linha('Faca ou canivete')).toHaveCount(0)

  const cr = page.getByRole('spinbutton', { name: 'Cr', exact: true })
  await expect(page.getByText('De 6.000 a 15.000 Cr.')).toBeVisible()
  await page.getByRole('spinbutton', { name: /digite o dado/ }).fill('4')
  await page.getByRole('button', { name: 'Usar' }).click()
  await expect(cr).toHaveValue('9000')

  await page.getByText(/^Kits prontos/).click()
  // nada passa da largura da tela
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  await expect(page.getByRole('button', { name: 'Comprar o kit Teste caro' })).toBeDisabled()
  await expect(page.getByRole('listitem').filter({ hasText: 'Teste caro' }).getByText('Faltam 11.000')).toBeVisible()
  const barato = page.getByRole('button', { name: 'Comprar o kit Teste barato' })
  await barato.evaluate((b) => b.scrollIntoView({ block: 'center' }))   // longe do botão flutuante Dados
  await barato.click()
  await expect(cr).toHaveValue('3000')
  await expect(linha('Kit médico')).toHaveCount(1)
  await page.getByRole('status').getByRole('button', { name: 'Desfazer' }).click()
  await expect(cr).toHaveValue('9000')
  await expect(linha('Kit médico')).toHaveCount(0)

  // comprar e vender um item; o que não tem preço só se adiciona
  const lista = page.getByRole('combobox', { name: 'Item do sistema para adicionar' })
  await lista.selectOption({ label: 'Presente de teste' })
  await expect(page.getByRole('button', { name: /^Comprar por/ })).toHaveCount(0)
  await lista.selectOption({ label: 'Corda de teste (1.000 Cr)' })
  await page.getByRole('button', { name: 'Comprar por 1.000 Cr' }).click()
  await expect(cr).toHaveValue('8000')
  await page.getByRole('button', { name: 'Vender Corda de teste por 400 Cr' }).click()
  await expect(cr).toHaveValue('8400')
  await expect(page.getByText('Corda de teste: vendido por 400 Cr.')).toBeInViewport()
  await expect(linha('Corda de teste')).toHaveCount(0)
  await page.getByRole('status').getByRole('button', { name: 'Desfazer' }).click()
  await expect(cr).toHaveValue('8000')
  await expect(linha('Corda de teste')).toHaveCount(1)
  await cr.fill('100')
  await cr.blur()
  await lista.selectOption({ label: 'Corda de teste (1.000 Cr)' })
  await expect(page.getByRole('button', { name: 'Comprar por 1.000 Cr' })).toBeDisabled()
  await expect(page.getByText('Faltam 900 Cr')).toBeVisible()
})

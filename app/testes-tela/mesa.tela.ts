// Teste de tela com a nuvem: duas pessoas criam conta, uma cria a mesa, a outra entra pelo
// código, e a mensagem do mestre chega ao jogador. Usa os emuladores do Firebase (Auth e
// Firestore). Sem eles ligados, o teste é pulado, menos no GitHub (SARP_EXIGIR_EMULADOR=1).
import { expect, test } from '@playwright/test'
import { comNuvemVazia, novaPessoa } from './pessoas'

comNuvemVazia()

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

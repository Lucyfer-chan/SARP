// Testes de tela com duas pessoas, uma delas com conta vinda do servidor antigo: amigos, vitrine,
// mesa (agenda, XP e encontros), Oficina e relatos de problema. Usa os emuladores do Firebase, como mesa.tela.ts.
import { expect, test, type Page } from '@playwright/test'
import { comNuvemVazia, novaPessoa, pessoaAntiga } from './pessoas'

comNuvemVazia()

/** Abre a ficha de exemplo do Cybervamp e volta com o endereço dela (sem a aba). */
async function fichaDeExemplo(page: Page): Promise<string> {
  await page.goto('/#/')
  await page.getByRole('button', { name: /^Abrir a ficha de exemplo: Mara Lobo/ }).click()
  await expect(page).toHaveURL(/#\/ficha\/[^/]+\/atributos$/)
  return page.url().replace(/^.*#/, '/#').replace(/\/atributos$/, '')
}

test('amigos: pedir, aceitar e conversar, com uma conta antiga', async ({ browser }) => {
  const caio = await novaPessoa(browser, 'Caio')
  const lia = await pessoaAntiga(browser, 'Lia', 1)
  await caio.goto('/#/amigos')
  await caio.getByRole('textbox', { name: /^Adicionar pelo nome/ }).fill('lia')
  await caio.getByRole('button', { name: 'Adicionar', exact: true }).click()
  await expect(caio.getByText('Pedido enviado para lia.')).toBeVisible()

  await lia.goto('/#/amigos')
  await lia.getByRole('button', { name: 'Aceitar' }).click()
  await expect(lia.getByText('Agora você e Caio são amigos.')).toBeVisible()
  await lia.locator('a.amigo', { hasText: 'Caio' }).click()
  await lia.getByRole('textbox', { name: /^Mensagem para/ }).fill('Bora jogar sábado?')
  await lia.getByRole('button', { name: 'Enviar', exact: true }).click()

  await caio.goto('/#/amigos/Lia')
  await expect(caio.getByText('Bora jogar sábado?').first()).toBeVisible()
  // o perfil leva os dois à conversa, e deixar de ser amigo vale para os dois
  caio.on('dialog', (d) => d.accept())
  await caio.goto('/#/perfil/Lia')
  await caio.getByRole('button', { name: 'Deixar de ser amigo' }).click()
  await expect(caio.getByRole('button', { name: 'Adicionar como amigo' })).toBeVisible()
})

test('mesa: vitrine, agenda, XP e encontros, com um jogador de conta antiga', async ({ browser }) => {
  test.setTimeout(240_000)
  const bia = await novaPessoa(browser, 'Beatriz')
  const nina = await pessoaAntiga(browser, 'Nina', 12)
  bia.on('dialog', (d) => d.accept())

  await test.step('o mestre publica por solicitação, e o jogador pede para entrar', async () => {
    await bia.goto('/#/mesas')
    await bia.getByRole('textbox', { name: /^Nome da mesa/ }).fill('Neo-Recife')
    await bia.getByRole('button', { name: 'Criar mesa' }).click()
    await bia.getByRole('link', { name: /Configurações/ }).first().click()
    await bia.getByRole('button', { name: 'Publicar na vitrine' }).click()
    await bia.getByRole('radio', { name: /Por solicitação/ }).check()
    await bia.getByRole('combobox', { name: 'Sistema' }).selectOption({ label: 'Cybervamp 2277' })
    await bia.getByRole('button', { name: 'Publicar', exact: true }).click()
    await expect(bia.getByRole('button', { name: 'Editar anúncio' })).toBeVisible()

    await nina.goto('/#/mesas/encontrar')
    await nina.getByRole('button', { name: 'Pedir para entrar' }).click()
    await nina.getByRole('button', { name: 'Enviar pedido' }).click()
    await expect(nina.getByRole('button', { name: 'Cancelar pedido' })).toBeVisible()

    await bia.reload()
    await bia.getByRole('button', { name: 'Aceitar', exact: true }).click()
    await expect(bia.getByText('Nina entrou na mesa.')).toBeVisible()
  })

  await test.step('o mestre marca a sessão, e o jogador responde que vai', async () => {
    await bia.goto('/#/mesas')
    await bia.getByRole('button', { name: 'Abrir painel do mestre' }).click()
    await bia.getByRole('button', { name: 'Marcar sessão' }).click()
    await bia.getByRole('button', { name: 'Marcar sessão' }).click()
    await expect(bia.getByText('Sem resposta: Nina')).toBeVisible()

    await nina.goto('/#/mesas')
    await nina.reload()
    await nina.getByRole('radio', { name: 'Vou', exact: true }).click()
    await expect(nina.getByRole('radio', { name: 'Vou', exact: true })).toHaveAttribute('aria-checked', 'true')
    await bia.reload()
    await expect(bia.locator('.sessao')).toContainText(/Vou:\s*Nina/)
  })

  await test.step('o mestre dá XP, o jogador compra, e o mestre desfaz', async () => {
    const ficha = await fichaDeExemplo(nina)
    await nina.goto(`${ficha}/personagem`)
    await nina.getByRole('combobox', { name: 'Mesa', exact: true }).selectOption({ label: 'Neo-Recife' })

    await bia.getByRole('button', { name: 'Dar XP' }).click({ timeout: 30_000 })
    await bia.getByRole('spinbutton', { name: 'XP para cada um' }).fill('5')
    await bia.locator('.dar-xp button[type=submit]').click()
    await expect(bia.getByText('+5 XP para Mara Lobo.', { exact: true })).toBeVisible()

    await nina.goto(`${ficha}/evolucao`)
    await expect(nina.locator('.saldo .num')).toContainText('5', { timeout: 40_000 })
    await nina.getByRole('button', { name: /^Comprar Hacking/ }).click()
    await expect(nina.locator('.saldo .num')).toContainText('4')
    await expect(nina.locator('.historico')).toContainText('Hacking +1')
    await expect(nina.locator('.menu')).toContainText('Sincronizado')

    await bia.getByRole('button', { name: 'Abrir ficha' }).click()
    await bia.getByRole('link', { name: 'Evolução' }).click()
    await bia.getByRole('button', { name: 'Desfazer Hacking +1' }).click({ timeout: 30_000 })
    await expect(bia.getByText('Salvo na ficha do jogador')).toBeVisible()
    await expect(nina.locator('.saldo .num')).toContainText('5', { timeout: 40_000 })
    await expect(nina.locator('.historico')).toHaveCount(0)
  })

  await test.step('o mestre prepara um encontro, traz à mesa e recolhe', async () => {
    await bia.goto('/#/mesas')
    await bia.getByRole('button', { name: 'Abrir painel do mestre' }).click()
    await bia.getByRole('button', { name: 'Encontros' }).click()
    await bia.getByRole('button', { name: 'Novo encontro' }).click()
    await bia.getByRole('textbox', { name: 'Nome do encontro' }).fill('Emboscada')
    await bia.getByRole('combobox', { name: 'Acrescentar NPC' }).selectOption({ index: 1 })
    await bia.getByRole('spinbutton', { name: /^Quantos / }).fill('2')
    await bia.getByRole('button', { name: 'Guardar encontro' }).click()
    await bia.locator('.encontros').getByRole('button', { name: 'Trazer à mesa' }).click()
    await expect(bia.getByText('2 NPCs entraram na mesa.')).toBeVisible()
    await bia.getByRole('button', { name: 'Recolher' }).click()
    await expect(bia.getByText('Emboscada saiu da mesa.')).toBeVisible()
  })

  await test.step('o jogador vê o resumo dos personagens, e só o NPC que o mestre mostrar', async () => {
    const mesa = bia.url().replace(/^.*#/, '/#')
    await nina.goto(mesa)
    const resumos = nina.getByRole('region', { name: 'Personagens da mesa' })
    await expect(resumos.getByText('Mara Lobo')).toBeVisible({ timeout: 30_000 })
    await expect(resumos.getByText('Ileso')).toBeVisible()

    const cartao = (nome: string) => bia.getByRole('article').filter({ hasText: nome })
    await cartao('Mara Lobo').getByRole('button', { name: /^Tronco/ }).click()
    await cartao('Mara Lobo').getByRole('spinbutton', { name: /^Dano ou cura/ }).fill('10')
    await cartao('Mara Lobo').getByRole('button', { name: 'Dano', exact: true }).click()
    await expect(resumos.getByText('Ferido')).toBeVisible({ timeout: 30_000 })
    await expect(resumos.getByText('Tronco')).toHaveCount(0)              // sem números

    await bia.getByRole('button', { name: 'Novo NPC' }).click()
    await bia.getByRole('textbox', { name: 'Nome do NPC' }).fill('Capanga Zé')
    await bia.getByRole('button', { name: 'Criar NPC' }).click()
    await bia.goto(mesa)
    await cartao('Capanga Zé').getByRole('checkbox', { name: /^Mostrar aos jogadores/ }).check({ timeout: 30_000 })
    await expect(resumos.getByText('Capanga Zé')).toBeVisible({ timeout: 30_000 })
    await cartao('Capanga Zé').getByRole('checkbox', { name: /^Mostrar aos jogadores/ }).uncheck()
    await expect(resumos.getByText('Capanga Zé')).toHaveCount(0, { timeout: 30_000 })

    await bia.goto(`${mesa.replace('/mesa/', '/mesas/')}/configuracoes`)
    await bia.getByRole('radio', { name: /^Estado e números/ }).check()
    await expect(bia.getByText('Salvo.')).toBeVisible()
    await bia.goto(mesa)
    await expect(resumos.getByText('Tronco')).toBeVisible({ timeout: 30_000 })
    await bia.goto(`${mesa.replace('/mesa/', '/mesas/')}/configuracoes`)
    await bia.getByRole('radio', { name: /^Não mostrar/ }).check()
    await expect(resumos).toHaveCount(0, { timeout: 30_000 })
  })
})

test('relatar um problema: o app junta o erro, e a administração vê e resolve', async ({ browser }) => {
  const rui = await pessoaAntiga(browser, 'Rui', 41)
  await rui.goto('/#/amigos')
  await rui.getByRole('textbox', { name: /^Adicionar pelo nome/ }).fill('ninguem')
  await rui.getByRole('button', { name: 'Adicionar', exact: true }).click()
  await expect(rui.getByText('Ninguém usa o nome "ninguem".')).toBeVisible()
  await rui.goto('/#/relatar')
  await expect(rui.getByText(/POST \/api\/amigos → 404/)).toBeVisible()
  await rui.getByRole('textbox', { name: 'O que aconteceu?' }).fill('Não acho minha amiga.')
  await rui.getByRole('button', { name: 'Enviar relato' }).click()
  await expect(rui.getByText('Relato enviado.')).toBeVisible()

  const ana = await pessoaAntiga(browser, 'Ana', 42, true)
  await ana.goto('/#/admin')
  await expect(ana.getByRole('heading', { name: 'Problemas relatados (1)' })).toBeVisible()
  await expect(ana.getByText('Não acho minha amiga.')).toBeVisible()
  await ana.getByRole('button', { name: 'Marcar como resolvido' }).click()
  await expect(ana.getByRole('heading', { name: 'Problemas relatados (0)' })).toBeVisible()
})

test('Oficina: uma conta antiga publica, e outra pessoa se inscreve e copia', async ({ browser }) => {
  const olga = await pessoaAntiga(browser, 'Olga', 30)
  await fichaDeExemplo(olga)
  await olga.getByRole('link', { name: 'Publicar', exact: true }).click()
  await olga.getByRole('textbox', { name: 'Título' }).fill('Caçadora da Raiz')
  await olga.getByRole('button', { name: 'Publicar', exact: true }).click()
  await expect(olga).toHaveURL(/#\/oficina\/item\//)

  const davi = await novaPessoa(browser, 'Davi')
  await davi.goto('/#/oficina')
  await davi.getByRole('link', { name: 'Caçadora da Raiz' }).first().click()
  await davi.getByRole('button', { name: 'Inscrever', exact: true }).click()
  await expect(davi.getByRole('button', { name: 'Cancelar inscrição' })).toBeVisible()
  await davi.getByRole('button', { name: 'Copiar para mim' }).click()
  await davi.goto('/#/')
  await expect(davi.locator('main li a strong, li a strong', { hasText: 'Mara Lobo' }).first()).toBeVisible()
})

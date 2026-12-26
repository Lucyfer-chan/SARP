// Vitrine de mesas no SARP na nuvem, contra os emuladores do Firebase (regras de verdade).
// Roda com: cd firebase && npm run test:app
import { describe, expect, it } from 'vitest'
import { criar, criarMigrada, erro, nuvem, usarEmuladores } from './emulador'

usarEmuladores()

interface MesaPublica { id: string; nome: string; mestre: string; sistemaNome: string; ingresso: string; inicio: string
  frequencia: string; souMestre: boolean; souMembro: boolean; pedidoEnviado: boolean; entraDireto: boolean }
const como = async (email: string) => {
  await nuvem('POST', '/api/sair', {})
  await nuvem('POST', '/api/entrar', { usuario: email, senha: 'segredo1' })
}
const vitrine = async () => (await nuvem<{ mesas: MesaPublica[] }>('GET', '/api/mesas/vitrine')).mesas
const minhas = async () => (await nuvem<{ mesas: { id: string }[] }>('GET', '/api/mesas')).mesas.map((m) => m.id)
const anuncio = (ingresso: string) => ({ ingresso, sistema: 'cybervamp-2277', sistemaNome: 'Cybervamp 2277',
  descricao: 'Vampiros em Neo-Recife.', inicio: '2027-02-06', frequencia: 'semanal', horario: 'sábados, 20h' })

/** Bia cria e publica a mesa; Caio tem conta. Termina logado como Caio. */
async function publicada(ingresso: string) {
  await criar('Caio', 'caio@exemplo.com')
  await nuvem('POST', '/api/sair', {})
  await criar('Bia', 'bia@exemplo.com')
  const m = await nuvem<{ id: string }>('POST', '/api/mesas', { nome: 'Noite em Neo-Recife' })
  await nuvem('PUT', `/api/mesas/${m.id}/publicacao`, anuncio(ingresso))
  await como('caio@exemplo.com')
  return m.id
}

describe('vitrine de mesas', () => {
  it('publicar: aparece para os outros, com mestre, sistema, início e frequência; tirar da vitrine', async () => {
    const id = await publicada('aberta')
    expect(await vitrine()).toMatchObject([{ id, nome: 'Noite em Neo-Recife', mestre: 'Bia', sistemaNome: 'Cybervamp 2277',
      ingresso: 'aberta', inicio: '2027-02-06', frequencia: 'semanal', souMestre: false, souMembro: false, entraDireto: true }])
    expect((await erro(nuvem('PUT', `/api/mesas/${id}/publicacao`, anuncio('aberta'))))?.status).toBe(403)   // o jogador não publica
    await como('bia@exemplo.com')
    expect((await vitrine())[0].souMestre).toBe(true)
    await nuvem('DELETE', `/api/mesas/${id}/publicacao`)
    expect(await vitrine()).toEqual([])
  })

  it('mesa aberta: entra direto, sem código', async () => {
    const id = await publicada('aberta')
    await nuvem('POST', `/api/mesas/${id}/entrar-direto`, {})
    expect(await minhas()).toEqual([id])
    expect((await vitrine())[0]).toMatchObject({ souMembro: true, entraDireto: false })
  })

  it('só por convite e só para amigos: quem não é amigo não entra direto', async () => {
    const id = await publicada('convite')
    expect((await erro(nuvem('POST', `/api/mesas/${id}/entrar-direto`, {})))?.status).toBe(403)
    await como('bia@exemplo.com')
    await nuvem('PUT', `/api/mesas/${id}/publicacao`, anuncio('amigos'))
    await como('caio@exemplo.com')
    expect((await vitrine())[0].entraDireto).toBe(false)
    expect((await erro(nuvem('POST', `/api/mesas/${id}/entrar-direto`, {})))?.status).toBe(403)
    // ficam amigos: agora entra
    await nuvem('POST', '/api/amigos', { usuario: 'bia' })
    const { amigos } = await nuvem<{ amigos: { par: string }[] }>('GET', '/api/amigos')
    await como('bia@exemplo.com')
    await nuvem('PUT', `/api/amigos/${amigos[0].par}`)
    await como('caio@exemplo.com')
    expect((await vitrine())[0].entraDireto).toBe(true)
    await nuvem('POST', `/api/mesas/${id}/entrar-direto`, {})
    expect(await minhas()).toEqual([id])
  })

  it('por solicitação, com uma conta vinda do servidor antigo (uid com hífen): o mestre aceita', async () => {
    const id = await publicada('pedido')
    await criarMigrada(7, 'Lia', 'lia@exemplo.com')
    await como('lia@exemplo.com')
    await nuvem('POST', `/api/mesas/${id}/pedidos`, { mensagem: '' })
    await como('bia@exemplo.com')
    await nuvem('POST', `/api/mesas/${id}/pedidos/sarp-7/aceitar`, {})
    await como('lia@exemplo.com')
    expect(await minhas()).toEqual([id])
  })

  it('por solicitação: o jogador pede, o mestre vê e aceita, e a mesa aparece para o jogador', async () => {
    const id = await publicada('pedido')
    expect((await erro(nuvem('POST', `/api/mesas/${id}/entrar-direto`, {})))?.status).toBe(403)
    await nuvem('POST', `/api/mesas/${id}/pedidos`, { mensagem: 'Quero jogar uma netrunner.' })
    expect((await vitrine())[0].pedidoEnviado).toBe(true)
    await como('bia@exemplo.com')
    const { pedidos } = await nuvem<{ pedidos: { uid: string; usuario: string; mensagem: string }[] }>('GET', `/api/mesas/${id}/pedidos`)
    expect(pedidos).toMatchObject([{ usuario: 'Caio', mensagem: 'Quero jogar uma netrunner.' }])
    await nuvem('POST', `/api/mesas/${id}/pedidos/${pedidos[0].uid}/aceitar`, {})
    expect((await nuvem<{ pedidos: unknown[] }>('GET', `/api/mesas/${id}/pedidos`)).pedidos).toEqual([])
    await como('caio@exemplo.com')
    expect(await minhas()).toEqual([id])
  })

  it('apagar a mesa tira da vitrine', async () => {
    const id = await publicada('pedido')
    await nuvem('POST', `/api/mesas/${id}/pedidos`, { mensagem: '' })
    await como('bia@exemplo.com')
    await nuvem('DELETE', `/api/mesas/${id}`)
    expect(await vitrine()).toEqual([])
  })
  it('configurações: o mestre renomeia a mesa e o anúncio acompanha; o jogador não renomeia', async () => {
    const id = await publicada('aberta')
    await nuvem('POST', `/api/mesas/${id}/entrar-direto`, {})
    expect((await erro(nuvem('PUT', `/api/mesas/${id}/nome`, { nome: 'Outro nome' })))?.status).toBe(403)
    await como('bia@exemplo.com')
    expect((await erro(nuvem('PUT', `/api/mesas/${id}/nome`, { nome: '   ' })))?.status).toBe(400)
    await nuvem('PUT', `/api/mesas/${id}/nome`, { nome: 'Neo-Recife, ano 2' })
    expect((await nuvem<{ mesas: { id: string; nome: string }[] }>('GET', '/api/mesas')).mesas.find((m) => m.id === id)?.nome).toBe('Neo-Recife, ano 2')
    expect((await vitrine())[0]).toMatchObject({ id, nome: 'Neo-Recife, ano 2' })
  })

  it('perfil público: nome e cor de outra pessoa pelo nome de usuário', async () => {
    await publicada('aberta')
    expect(await nuvem('GET', '/api/perfis/Bia')).toMatchObject({ usuario: 'Bia', nome: 'Bia', pronomes: '', bio: '', destaques: [] })
    const destaques = [{ tipo: 'personagem', titulo: 'Mara Lobo', detalhe: 'Cybervamp 2277', origem: 'ficha:f1', oficina: null }]
    await nuvem('PATCH', '/api/eu', { pronomes: 'ele/dele', bio: 'Jogo de tudo 🎲\nMenos terror.', destaques })
    expect((await erro(nuvem('PATCH', '/api/eu', { bio: '🎲'.repeat(251) })))?.status).toBe(400)
    await como('bia@exemplo.com')
    expect(await nuvem('GET', '/api/perfis/Caio')).toMatchObject({ pronomes: 'ele/dele', bio: 'Jogo de tudo 🎲\nMenos terror.', destaques })
    expect((await erro(nuvem('GET', '/api/perfis/ninguem')))?.status).toBe(404)
  })
})

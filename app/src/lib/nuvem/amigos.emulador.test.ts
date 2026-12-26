// Amigos e conversas privadas no SARP na nuvem, contra os emuladores do Firebase (regras de verdade).
// Roda com: cd firebase && npm run test:app
import { describe, expect, it } from 'vitest'
import { criar, criarMigrada, erro, nuvem, usarEmuladores } from './emulador'

usarEmuladores()

interface Amigo { par: string; usuario: string; estado: 'pedido' | 'aceita'; enviado: boolean; naoLida: boolean
  ultima: { minha: boolean; resumo: string } | null }
interface Msg { tipo: string; texto?: string; minha: boolean; rolagem?: { teste: string; escolhido: number }
  convite?: { mesa: string; codigo: string } }

const como = async (email: string) => {
  await nuvem('POST', '/api/sair', {})
  await nuvem('POST', '/api/entrar', { usuario: email, senha: 'segredo1' })
}
const lista = async () => (await nuvem<{ amigos: Amigo[] }>('GET', '/api/amigos')).amigos
const msgs = async (par: string) => (await nuvem<{ mensagens: Msg[] }>('GET', `/api/amigos/${par}/mensagens`)).mensagens

/** Caio pede, Bia aceita. Termina logado como Caio. */
async function amigos() {
  await criar('Bia', 'bia@exemplo.com')
  await nuvem('POST', '/api/sair', {})
  await criar('Caio', 'caio@exemplo.com')
  await nuvem('POST', '/api/amigos', { usuario: 'bia' })
  const [p] = await lista()
  await como('bia@exemplo.com')
  await nuvem('PUT', `/api/amigos/${p.par}`)
  await como('caio@exemplo.com')
  return p.par
}

describe('amigos', () => {
  it('pedir pelo nome de usuário, aceitar e aparecer como amigo para os dois', async () => {
    await criar('Bia', 'bia@exemplo.com')
    await nuvem('POST', '/api/sair', {})
    await criar('Caio', 'caio@exemplo.com')
    expect((await erro(nuvem('POST', '/api/amigos', { usuario: 'ninguem' })))?.status).toBe(404)
    expect((await erro(nuvem('POST', '/api/amigos', { usuario: 'Caio' })))?.status).toBe(400)
    await nuvem('POST', '/api/amigos', { usuario: '@bia' })
    expect(await lista()).toMatchObject([{ usuario: 'Bia', estado: 'pedido', enviado: true }])
    expect((await erro(nuvem('POST', '/api/amigos', { usuario: 'bia' })))?.status).toBe(409)
    await como('bia@exemplo.com')
    const [p] = await lista()
    expect(p).toMatchObject({ usuario: 'Caio', estado: 'pedido', enviado: false })
    await nuvem('PUT', `/api/amigos/${p.par}`)
    expect((await lista())[0].estado).toBe('aceita')
  })

  it('contas vindas do servidor antigo (uid com hífen): aceitar, conversar, recusar e bloquear', async () => {
    await criarMigrada(1, 'Lia', 'lia@exemplo.com')
    await criarMigrada(12, 'Rui', 'rui@exemplo.com')
    await criar('Caio', 'caio@exemplo.com')
    await nuvem('POST', '/api/amigos', { usuario: 'lia' })
    await como('rui@exemplo.com')
    await nuvem('POST', '/api/amigos', { usuario: 'lia' })
    await como('lia@exemplo.com')
    for (const p of await lista()) {
      await nuvem('PUT', `/api/amigos/${p.par}`)
      await nuvem('POST', `/api/amigos/${p.par}/mensagens`, { tipo: 'texto', texto: 'Oi!' })
      expect(await msgs(p.par)).toMatchObject([{ texto: 'Oi!', minha: true }])
      await nuvem('PUT', `/api/amigos/${p.par}/lido`)
    }
    const l = await lista()
    expect(l.map((a) => a.estado)).toEqual(['aceita', 'aceita'])
    await nuvem('DELETE', `/api/amigos/${l.find((a) => a.usuario === 'Caio')!.par}`)
    await nuvem('POST', `/api/amigos/${l.find((a) => a.usuario === 'Rui')!.par}/bloquear`, {})
    expect(await lista()).toEqual([])
  })

  it('conversa: texto e rolagem, não lida para quem recebe, e só os dois leem', async () => {
    const par = await amigos()
    await nuvem('POST', `/api/amigos/${par}/mensagens`, { tipo: 'texto', texto: 'Bora jogar sábado?' })
    await nuvem('POST', `/api/amigos/${par}/mensagens`, { tipo: 'rolagem', rolagem: { teste: '2d6+3', escolhido: 11 } })
    expect((await msgs(par)).map((m) => [m.tipo, m.minha])).toEqual([['texto', true], ['rolagem', true]])
    await como('bia@exemplo.com')
    const [a] = await lista()
    expect(a).toMatchObject({ naoLida: true, ultima: { minha: false, resumo: '🎲 2d6+3: 11' } })
    await nuvem('PUT', `/api/amigos/${par}/lido`)
    expect((await lista())[0].naoLida).toBe(false)
    expect((await msgs(par))[0]).toMatchObject({ texto: 'Bora jogar sábado?', minha: false })
    await nuvem('POST', '/api/sair', {})
    await criar('Davi', 'davi@exemplo.com')
    expect((await erro(msgs(par)))?.status).toBe(403)
  })

  it('convite de mesa: o mestre manda, o amigo entra com o código do cartão', async () => {
    const par = await amigos()
    await como('bia@exemplo.com')
    const m = await nuvem<{ id: string; nome: string; convite: string }>('POST', '/api/mesas', { nome: 'Noite em Neo-Recife' })
    await nuvem('POST', `/api/amigos/${par}/mensagens`, { tipo: 'convite', convite: { mesa: m.id, nome: m.nome, codigo: m.convite } })
    await como('caio@exemplo.com')
    const [c] = await msgs(par)
    expect(c.convite).toMatchObject({ mesa: m.id, codigo: m.convite })
    await nuvem('POST', '/api/mesas/entrar', { convite: c.convite!.codigo })
    // o jogador não manda convite de uma mesa que não é dele
    expect((await erro(nuvem('POST', `/api/amigos/${par}/mensagens`, { tipo: 'convite', convite: { mesa: m.id, nome: m.nome, codigo: m.convite } })))?.status).toBe(403)
  })

  it('desfazer e bloquear: sem amizade não há conversa nova, e o bloqueado não pede de novo', async () => {
    const par = await amigos()
    await como('bia@exemplo.com')
    await nuvem('POST', `/api/amigos/${par}/bloquear`)
    expect(await lista()).toEqual([])
    await como('caio@exemplo.com')
    expect(await lista()).toEqual([])
    expect((await erro(nuvem('POST', `/api/amigos/${par}/mensagens`, { tipo: 'texto', texto: 'oi?' })))?.status).toBe(403)
    expect((await erro(nuvem('POST', '/api/amigos', { usuario: 'bia' })))?.status).toBe(403)
  })
})

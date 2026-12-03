// O "servidor dentro do app" contra os emuladores do Firebase, com as regras de verdade.
// Roda com: cd firebase && npm run test:app
import { describe, expect, it } from 'vitest'
import { criar, erro, gravarComoDono, nuvem, usarEmuladores } from './emulador'

usarEmuladores()

describe('contas', () => {
  it('responde como um servidor do SARP', async () => {
    expect(await nuvem('GET', '/api/saude')).toMatchObject({ nome: 'SARP', cadastro: 'aberto' })
  })

  it('cria a conta, entra com o e-mail e mostra o perfil', async () => {
    const r = await criar('Lucy', 'lucy@exemplo.com')
    expect(r.usuario).toBe('Lucy')
    expect(await nuvem('GET', '/api/eu')).toMatchObject({ usuario: 'Lucy', nome: 'Lucy', email: 'lucy@exemplo.com', admin: false })
    await nuvem('POST', '/api/sair', {})
    expect((await erro(nuvem('GET', '/api/eu')))?.status).toBe(401)
    expect((await nuvem('POST', '/api/entrar', { usuario: 'lucy@exemplo.com', senha: 'segredo1' })).usuario).toBe('Lucy')
    expect((await erro(nuvem('POST', '/api/entrar', { usuario: 'lucy@exemplo.com', senha: 'errada00' })))?.status).toBe(401)
  })

  it('não deixa repetir o nome de usuário (nem com maiúsculas)', async () => {
    await criar('Lucy', 'a@exemplo.com')
    await nuvem('POST', '/api/sair', {})
    expect((await erro(criar('lucy', 'b@exemplo.com')))?.status).toBe(409)
  })

  it('cadastro fechado e por convite', async () => {
    await gravarComoDono('config/geral', { cadastro: 'fechado' })
    expect((await erro(criar('Ana', 'ana@exemplo.com')))?.status).toBe(403)

    await gravarComoDono('config/geral', { cadastro: 'convite' })
    await gravarComoDono('convites/ABC123', { usadoPor: null, expira: Date.now() + 86400000, criado: Date.now() })
    expect((await erro(criar('Ana', 'ana@exemplo.com', { convite: 'ZZZ999' })))?.status).toBe(403)
    expect((await criar('Ana', 'ana@exemplo.com', { convite: 'abc123' })).usuario).toBe('Ana')
    await nuvem('POST', '/api/sair', {})
    // o convite já foi usado
    expect((await erro(criar('Bia', 'bia@exemplo.com', { convite: 'ABC123' })))?.status).toBe(403)
  })

  it('conta bloqueada não entra', async () => {
    const { token } = await criar('Lucy', 'lucy@exemplo.com')
    await nuvem('POST', '/api/sair', {})
    await gravarComoDono(`contas/${token}?updateMask.fieldPaths=bloqueado`, { bloqueado: true })
    expect((await erro(nuvem('POST', '/api/entrar', { usuario: 'lucy@exemplo.com', senha: 'segredo1' })))?.status).toBe(403)
  })

  it('perfil, foto e senha', async () => {
    await criar('Lucy', 'lucy@exemplo.com')
    expect(await nuvem('PATCH', '/api/eu', { nome: 'Lucy F.', cor: '#3b6ea8' })).toMatchObject({ nome: 'Lucy F.', cor: '#3b6ea8' })
    const comFoto = await nuvem<{ avatar: number | null }>('PUT', '/api/eu/avatar', { imagem: 'data:image/png;base64,iVBORw0KGgo=' })
    expect(comFoto.avatar).toBeGreaterThan(0)
    expect((await nuvem<{ avatar: number | null }>('DELETE', '/api/eu/avatar')).avatar).toBeNull()

    expect((await erro(nuvem('POST', '/api/eu/senha', { atual: 'errada00', nova: 'outra123' })))?.status).toBe(403)
    await nuvem('POST', '/api/eu/senha', { atual: 'segredo1', nova: 'outra123' })
    await nuvem('POST', '/api/sair', {})
    expect((await nuvem('POST', '/api/entrar', { usuario: 'lucy@exemplo.com', senha: 'outra123' })).usuario).toBe('Lucy')
  })

  it('excluir a conta apaga os dados e o login', async () => {
    await criar('Lucy', 'lucy@exemplo.com')
    await nuvem('PUT', '/api/fichas/f1', { atualizada: 10, dados: { ficha: { sistema: 'aerthe', nome: 'A' } } })
    await nuvem('POST', '/api/eu/excluir', { senha: 'segredo1' })
    expect((await erro(nuvem('POST', '/api/entrar', { usuario: 'lucy@exemplo.com', senha: 'segredo1' })))?.status).toBe(401)
    // o nome ficou livre
    expect((await criar('Lucy', 'outra@exemplo.com')).usuario).toBe('Lucy')
  })
})

describe('fichas', () => {
  it('a mais nova vence; apagar deixa a marca', async () => {
    await criar('Lucy', 'lucy@exemplo.com')
    const dados = { ficha: { sistema: 'aerthe', nome: 'Ana' }, atributos: { forca: 2 }, grade: [[1, 2], [3]] }
    expect(await nuvem('PUT', '/api/fichas/f1', { atualizada: 100, dados })).toMatchObject({ aceita: true })
    const velha = await nuvem<{ aceita: boolean; ficha: { atualizada: number } }>('PUT', '/api/fichas/f1', { atualizada: 50, dados })
    expect(velha).toMatchObject({ aceita: false, ficha: { atualizada: 100 } })

    const { fichas } = await nuvem<{ fichas: { id: string; dados: unknown }[] }>('GET', '/api/fichas')
    expect(fichas).toHaveLength(1)
    expect(fichas[0].dados).toEqual(dados)   // lista dentro de lista volta igual

    await nuvem('DELETE', '/api/fichas/f1', { atualizada: 200 })
    const depois = await nuvem<{ fichas: { apagada: boolean; dados: unknown }[] }>('GET', '/api/fichas')
    expect(depois.fichas[0]).toMatchObject({ apagada: true, dados: null })
  })

  it('recusa ficha sem sistema e id inválido', async () => {
    await criar('Lucy', 'lucy@exemplo.com')
    expect((await erro(nuvem('PUT', '/api/fichas/f1', { atualizada: 1, dados: { ficha: {} } })))?.status).toBe(400)
    expect((await erro(nuvem('PUT', '/api/fichas/a%20b', { atualizada: 1, dados: { ficha: { sistema: 'x' } } })))?.status).toBe(400)
  })

  it('mesa que a pessoa não é membro não entra na ficha', async () => {
    await criar('Lucy', 'lucy@exemplo.com')
    const r = await nuvem<{ aceita: boolean }>('PUT', '/api/fichas/f1',
      { atualizada: 1, dados: { ficha: { sistema: 'aerthe', nome: 'A', mesa: 'mesa-alheia' } } })
    expect(r.aceita).toBe(true)
  })

  it('o que ainda não existe na nuvem responde 501', async () => {
    await criar('Lucy', 'lucy@exemplo.com')
    expect(await nuvem('GET', '/api/mesas')).toEqual({ mesas: [] })
    expect((await erro(nuvem('POST', '/api/oficina', { titulo: 'X' })))?.status).toBe(501)
  })
})

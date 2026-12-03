// A Oficina e a administração no SARP na nuvem, contra os emuladores do Firebase (regras de verdade).
// Roda com: cd firebase && npm run test:app
import { describe, expect, it } from 'vitest'
import { criar, erro, gravarComoDono, nuvem, usarEmuladores } from './emulador'

usarEmuladores()

interface Item { id: string; titulo: string; autor: string; meu: boolean; inscritos: number; inscrito: boolean
  versao: { numero: number; rotulo: string }; nota: { media: number | null; votos: number }; minhaNota: number | null
  oculto: boolean; motivoOculto?: string | null }

const como = async (email: string) => {
  await nuvem('POST', '/api/sair', {})
  await nuvem('POST', '/api/entrar', { usuario: email, senha: 'segredo1' })
}
const FICHA = 'ficha:\n  sistema: cybervamp-2277\n  nome: Mara\n'
const listar = async (q = '') => (await nuvem<{ itens: Item[] }>('GET', `/api/oficina${q}`)).itens
const publicar = (extra: Record<string, unknown> = {}) => nuvem<{ item: Item }>('POST', '/api/oficina',
  { tipo: 'personagem', titulo: 'Mara, a hacker', descricao: 'Netrunner de Neo-Recife', tags: 'hacker, Neo-Recife', conteudo: FICHA,
    rotulo: '1.0', notas: '', ...extra }).then((r) => r.item)

/** Ana (administração), Bia (publica) e Caio (joga). Termina logado como Bia. */
async function pessoas() {
  const { token: ana } = await criar('Ana', 'ana@exemplo.com')
  await gravarComoDono(`contas/${ana}?updateMask.fieldPaths=admin`, { admin: true })
  await nuvem('POST', '/api/sair', {})
  await criar('Caio', 'caio@exemplo.com')
  await nuvem('POST', '/api/sair', {})
  await criar('Bia', 'bia@exemplo.com')
}

describe('Oficina', () => {
  it('publicar, achar, inscrever-se e receber versão nova', async () => {
    await pessoas()
    const item = await publicar()
    expect(item).toMatchObject({ autor: 'Bia', meu: true, versao: { numero: 1, rotulo: '1.0' }, inscritos: 0 })
    await como('caio@exemplo.com')
    expect((await listar('?q=neo-recife')).map((i) => i.id)).toEqual([item.id])
    expect(await listar('?tipo=sistema')).toEqual([])
    const inscrito = (await nuvem<{ item: Item }>('POST', `/api/oficina/${item.id}/inscricao`)).item
    expect(inscrito).toMatchObject({ inscrito: true, inscritos: 1 })
    expect((await nuvem<{ conteudo: string }>('GET', `/api/oficina/${item.id}/conteudo`)).conteudo).toBe(FICHA)

    await como('bia@exemplo.com')
    await nuvem('POST', `/api/oficina/${item.id}/versoes`, { conteudo: FICHA + '  idade: "30"\n', rotulo: '1.1', notas: 'idade' })
    expect((await erro(nuvem('POST', `/api/oficina/${item.id}/versoes`, { conteudo: 'nada: 1' })))?.status).toBe(400)
    await como('caio@exemplo.com')
    const { itens } = await nuvem<{ itens: { id: string; versao: number; rotulo: string }[] }>('GET', '/api/oficina/inscricoes')
    expect(itens).toMatchObject([{ id: item.id, versao: 2, rotulo: '1.1' }])
    const detalhe = await nuvem<{ versoes: { numero: number }[] }>('GET', `/api/oficina/${item.id}`)
    expect(detalhe.versoes.map((v) => v.numero)).toEqual([2, 1])
    expect((await nuvem<{ item: Item }>('DELETE', `/api/oficina/${item.id}/inscricao`)).item).toMatchObject({ inscrito: false, inscritos: 0 })
  })

  it('avaliar: a média acompanha; quem publicou não se avalia', async () => {
    await pessoas()
    const item = await publicar()
    expect((await erro(nuvem('PUT', `/api/oficina/${item.id}/avaliacao`, { nota: 5 })))?.status).toBe(400)
    await como('caio@exemplo.com')
    expect((await nuvem<{ item: Item }>('PUT', `/api/oficina/${item.id}/avaliacao`, { nota: 4 })).item)
      .toMatchObject({ nota: { media: 4, votos: 1 }, minhaNota: 4 })
    expect((await nuvem<{ item: Item }>('PUT', `/api/oficina/${item.id}/avaliacao`, { nota: 2 })).item.nota).toEqual({ media: 2, votos: 1 })
    expect((await nuvem<{ item: Item }>('GET', `/api/oficina/${item.id}`)).item.minhaNota).toBe(2)
    expect((await nuvem<{ item: Item }>('DELETE', `/api/oficina/${item.id}/avaliacao`)).item.nota).toEqual({ media: null, votos: 0 })
  })

  it('o id de um pacote é de quem o publicou primeiro', async () => {
    await pessoas()
    await publicar({ tipo: 'sistema', titulo: 'Regras da casa', pacoteId: 'casa', conteudo: 'pacote:\n  id: casa\n' })
    await como('caio@exemplo.com')
    expect((await erro(publicar({ tipo: 'modulo', titulo: 'Outra', pacoteId: 'casa', conteudo: 'pacote:\n  id: casa\n' })))?.status).toBe(409)
    expect((await erro(publicar({ tipo: 'modulo', titulo: 'Errado', pacoteId: 'minha', conteudo: 'pacote:\n  id: outra\n' })))?.status).toBe(400)
  })

  it('comentário denunciado, moderação esconde; item escondido some para os outros', async () => {
    await pessoas()
    const item = await publicar()
    await como('caio@exemplo.com')
    await nuvem('POST', `/api/oficina/${item.id}/inscricao`)
    const { id: cid } = await nuvem<{ id: number }>('POST', `/api/oficina/${item.id}/comentarios`, { texto: 'spam spam' })
    await nuvem('POST', '/api/oficina/denuncias', { alvo: 'comentario', itemId: item.id, id: cid, motivo: 'é spam' })
    await nuvem('POST', '/api/oficina/denuncias', { alvo: 'comentario', itemId: item.id, id: cid, motivo: 'de novo' })   // não repete
    expect((await erro(nuvem('GET', '/api/oficina/moderacao/denuncias')))?.status).toBe(403)

    await como('ana@exemplo.com')
    const { denuncias } = await nuvem<{ denuncias: { id: string; alvo: string; por: string; comentario: string }[] }>('GET', '/api/oficina/moderacao/denuncias')
    expect(denuncias).toMatchObject([{ alvo: 'comentario', por: 'Caio', comentario: 'spam spam' }])
    await nuvem('POST', `/api/oficina/${item.id}/comentarios/${cid}/ocultar`, { oculto: true })
    expect((await nuvem<{ denuncias: unknown[] }>('GET', '/api/oficina/moderacao/denuncias')).denuncias).toEqual([])
    await nuvem('POST', `/api/oficina/${item.id}/ocultar`, { oculto: true, motivo: 'teste' })

    await como('caio@exemplo.com')
    expect(await listar()).toEqual([])
    expect((await erro(nuvem('GET', `/api/oficina/${item.id}`)))?.status).toBe(404)
    expect((await nuvem<{ itens: { id: string; oculto: boolean }[] }>('GET', '/api/oficina/inscricoes')).itens)
      .toMatchObject([{ id: item.id, oculto: true }])
    await como('bia@exemplo.com')
    const meu = await nuvem<{ item: Item; comentarios: unknown[] }>('GET', `/api/oficina/${item.id}`)
    expect(meu.item).toMatchObject({ oculto: true, motivoOculto: 'teste' })
    expect(meu.comentarios).toEqual([])          // o comentário escondido só a moderação vê
  })

  it('apagar o item: some das inscrições de quem tinha', async () => {
    await pessoas()
    const item = await publicar()
    await como('caio@exemplo.com')
    await nuvem('POST', `/api/oficina/${item.id}/inscricao`)
    expect((await erro(nuvem('DELETE', `/api/oficina/${item.id}`)))?.status).toBe(403)
    await como('bia@exemplo.com')
    await nuvem('DELETE', `/api/oficina/${item.id}`)
    await como('caio@exemplo.com')
    expect((await nuvem<{ itens: unknown[] }>('GET', '/api/oficina/inscricoes')).itens).toEqual([])
    expect((await erro(nuvem('GET', `/api/oficina/${item.id}`)))?.status).toBe(404)
  })
})

describe('administração', () => {
  it('só a administração entra; contas, cadastro e convites', async () => {
    await pessoas()
    expect((await erro(nuvem('GET', '/api/admin/usuarios')))?.status).toBe(403)
    await como('ana@exemplo.com')
    const { usuarios } = await nuvem<{ usuarios: { usuario: string; admin: boolean; eu: boolean; email: string }[] }>('GET', '/api/admin/usuarios')
    expect(usuarios.map((u) => [u.usuario, u.admin, u.eu])).toEqual([['Ana', true, true], ['Bia', false, false], ['Caio', false, false]])

    await nuvem('PUT', '/api/admin/config', { cadastro: 'convite' })
    expect(await nuvem('GET', '/api/admin/config')).toMatchObject({ cadastro: 'convite' })
    const { codigo } = await nuvem<{ codigo: string }>('POST', '/api/admin/convites', { dias: 7, nota: 'Davi' })
    await nuvem('POST', '/api/sair', {})
    await criar('Davi', 'davi@exemplo.com', { convite: codigo })
    await como('ana@exemplo.com')
    expect((await nuvem<{ convites: { codigo: string; usado_por: string | null }[] }>('GET', '/api/admin/convites')).convites)
      .toMatchObject([{ codigo, usado_por: 'Davi' }])
    await nuvem('DELETE', `/api/admin/convites/${codigo}`)
    expect((await nuvem<{ convites: unknown[] }>('GET', '/api/admin/convites')).convites).toEqual([])
  })

  it('bloquear, tornar administração, link de senha; excluir não', async () => {
    await pessoas()
    await como('ana@exemplo.com')
    await nuvem('POST', '/api/admin/usuarios/Caio/bloquear', { bloqueado: true })
    await nuvem('POST', '/api/admin/usuarios/Bia/admin', { admin: true })
    await nuvem('POST', '/api/admin/usuarios/Caio/senha', { nova: '' })
    expect((await erro(nuvem('DELETE', '/api/admin/usuarios/Caio')))?.status).toBe(400)
    expect((await erro(nuvem('POST', '/api/admin/usuarios/Ana/bloquear', { bloqueado: true })))?.status).toBe(400)
    await nuvem('POST', '/api/sair', {})
    expect((await erro(nuvem('POST', '/api/entrar', { usuario: 'caio@exemplo.com', senha: 'segredo1' })))?.status).toBe(403)
    await como('bia@exemplo.com')
    expect((await nuvem<{ usuarios: unknown[] }>('GET', '/api/admin/usuarios')).usuarios).toHaveLength(3)
  })
})

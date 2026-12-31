// A mesa no SARP na nuvem, contra os emuladores do Firebase (regras de verdade).
// Roda com: cd firebase && npm run test:app
import { describe, expect, it } from 'vitest'
import { criar, erro, nuvem, usarEmuladores } from './emulador'

usarEmuladores()

interface Mesa { id: string; nome: string; mestre: string; souMestre: boolean; convite?: string; membros: string[]
  pessoas: Record<string, { nome: string }> }
interface Estado { rolagens: { id: number; usuario: string; secreta: boolean; teste: string }[]
  combate: unknown; fichas?: { id: string; dono: string; dados: { estado?: { dano?: Record<string, number> } } }[]
  notas: { quantas: number } }

const como = async (email: string) => {
  await nuvem('POST', '/api/sair', {})
  await nuvem('POST', '/api/entrar', { usuario: email, senha: 'segredo1' })
}
const minhasMesas = async () => (await nuvem<{ mesas: Mesa[] }>('GET', '/api/mesas')).mesas
const fichaNa = (mesa: string | undefined, nome = 'Mara') =>
  ({ ficha: { sistema: 'cybervamp-2277', nome, ...(mesa ? { mesa } : {}) }, atributos: { FOR: 10 }, estado: {} })
const rolagem = (teste: string, extra = {}) =>
  ({ personagem: 'Mara', teste, nivel: 3, dados: [12], escolhido: 12, grau: 'sucesso', grauNome: 'Sucesso', modo: 'normal', ...extra })

/** Bia (Mestre) cria a mesa; Caio entra com o código. Termina logado como Caio. */
async function mesaPronta() {
  await criar('Caio', 'caio@exemplo.com')
  await nuvem('POST', '/api/sair', {})
  await criar('Bia', 'bia@exemplo.com')
  const m = await nuvem<Mesa>('POST', '/api/mesas', { nome: 'Noite em Neo-Recife' })
  await como('caio@exemplo.com')
  await nuvem('POST', '/api/mesas/entrar', { convite: m.convite!.toLowerCase() })
  return m
}

describe('mesa', () => {
  it('criar, entrar com o código e ver quem está', async () => {
    const m = await mesaPronta()
    expect(m).toMatchObject({ nome: 'Noite em Neo-Recife', mestre: 'Bia', souMestre: true, membros: ['Bia'] })
    expect(m.convite).toMatch(/^[A-Z2-9]{6}$/)
    const [vista] = await minhasMesas()
    expect(vista).toMatchObject({ id: m.id, mestre: 'Bia', souMestre: false, convite: undefined })
    expect(vista.membros.sort()).toEqual(['Bia', 'Caio'])
    expect(vista.pessoas.Bia.nome).toBe('Bia')
    expect((await erro(nuvem('POST', '/api/mesas/entrar', { convite: 'ZZZZZZ' })))?.status).toBe(404)
  })

  it('agenda: o mestre marca, o jogador responde, e mudar a data zera as respostas', async () => {
    const m = await mesaPronta()
    type ComSessao = Mesa & { sessao: { id: number; quando: number; nota: string } | null; presencas: Record<string, string> }
    const ver = async () => (await minhasMesas())[0] as ComSessao
    const amanha = Date.now() + 86400_000
    expect((await erro(nuvem('PUT', `/api/mesas/${m.id}/sessao`, { quando: amanha })))?.status).toBe(403)
    expect((await erro(nuvem('PUT', `/api/mesas/${m.id}/presenca`, { resposta: 'sim' })))?.status).toBe(409)
    await como('bia@exemplo.com')
    expect((await erro(nuvem('PUT', `/api/mesas/${m.id}/sessao`, { quando: 1000 })))?.status).toBe(400)
    await nuvem('PUT', `/api/mesas/${m.id}/sessao`, { quando: amanha, nota: 'Discord' })
    await como('caio@exemplo.com')
    expect((await ver()).sessao).toMatchObject({ quando: amanha, nota: 'Discord' })
    await nuvem('PUT', `/api/mesas/${m.id}/presenca`, { resposta: 'talvez' })
    expect((await ver()).presencas).toEqual({ Caio: 'talvez' })
    await como('bia@exemplo.com')
    await nuvem('PUT', `/api/mesas/${m.id}/sessao`, { quando: amanha, nota: 'Presencial' })       // só o recado: a resposta fica
    expect((await ver()).presencas).toEqual({ Caio: 'talvez' })
    await nuvem('PUT', `/api/mesas/${m.id}/sessao`, { quando: amanha + 86400_000, nota: '' })
    expect((await ver()).presencas).toEqual({})
    await nuvem('DELETE', `/api/mesas/${m.id}/sessao`)
    expect((await ver()).sessao).toBeNull()
  })

  it('rolagem livre do rolador de dados: fórmula, total e detalhe', async () => {
    const m = await mesaPronta()
    await nuvem('POST', `/api/mesas/${m.id}/rolagens`, { personagem: 'Caio', teste: '2d6 + 3', escolhido: 12,
      grauNome: 'Total 12', modo: 'livre', detalhe: '2d6 [4, 5] + 3', dados: [99, 99], nivel: 50, grau: 'critico' })
    const e = await nuvem<{ rolagens: Record<string, unknown>[] }>('GET', `/api/mesas/${m.id}/estado?desde=0`)
    expect(e.rolagens[0]).toMatchObject({ teste: '2d6 + 3', escolhido: 12, modo: 'livre', grau: 'livre',
      dados: [], nivel: 0, detalhe: '2d6 [4, 5] + 3', usuario: 'Caio' })
    expect((await erro(nuvem('POST', `/api/mesas/${m.id}/rolagens`, { teste: 'x', modo: 'livre', escolhido: 1.5 })))?.status).toBe(400)
  })

  it('rolagens: as secretas do Mestre não aparecem para o jogador', async () => {
    const m = await mesaPronta()
    await nuvem('POST', `/api/mesas/${m.id}/rolagens`, rolagem('Furtividade'))
    await como('bia@exemplo.com')
    await nuvem('POST', `/api/mesas/${m.id}/rolagens`, rolagem('Percepção do NPC', { secreta: true }))
    const doMestre = await nuvem<Estado>('GET', `/api/mesas/${m.id}/estado?desde=0`)
    expect(doMestre.rolagens.map((r) => r.teste).sort()).toEqual(['Furtividade', 'Percepção do NPC'])
    expect(doMestre.rolagens.find((r) => r.secreta)?.usuario).toBe('Bia')
    await como('caio@exemplo.com')
    const doJogador = await nuvem<Estado>('GET', `/api/mesas/${m.id}/estado?desde=0`)
    expect(doJogador.rolagens.map((r) => r.teste)).toEqual(['Furtividade'])
    expect(doJogador.rolagens[0].usuario).toBe('Caio')
    expect(doJogador.fichas).toBeUndefined()
    // a mesma rolagem mandada de novo (fila sem conexão) não se repete
    const r = rolagem('Atletismo', { quando: Date.now() - 1000 })
    await nuvem('POST', `/api/mesas/${m.id}/rolagens`, r)
    expect((await erro(nuvem('POST', `/api/mesas/${m.id}/rolagens`, r)))?.status).toBe(403)
  })

  it('registro da sessão: rolagens e mensagens desde uma hora; o jogador não recebe as secretas', async () => {
    type Registro = { rolagens: { teste: string; secreta: boolean }[]; mensagens: { texto: string; usuario: string }[] }
    const m = await mesaPronta()
    const antes = Date.now() - 2 * 3600_000
    await nuvem('POST', `/api/mesas/${m.id}/rolagens`, rolagem('Velha', { quando: antes }))          // fica de fora
    const inicio = Date.now() - 60_000
    await nuvem('POST', `/api/mesas/${m.id}/rolagens`, rolagem('Furtividade'))
    await nuvem('POST', `/api/mesas/${m.id}/mensagens`, { canal: 'mesa', texto: 'Entro devagar.' })
    await como('bia@exemplo.com')
    await nuvem('POST', `/api/mesas/${m.id}/rolagens`, rolagem('Percepção do NPC', { secreta: true }))
    const doMestre = await nuvem<Registro>('GET', `/api/mesas/${m.id}/registro/${inicio}`)
    expect(doMestre.rolagens.map((r) => r.teste)).toEqual(['Furtividade', 'Percepção do NPC'])
    expect(doMestre.mensagens.map((x) => [x.usuario, x.texto])).toEqual([['Caio', 'Entro devagar.']])
    await como('caio@exemplo.com')
    const doJogador = await nuvem<Registro>('GET', `/api/mesas/${m.id}/registro/${inicio}`)
    expect(doJogador.rolagens.map((r) => r.teste)).toEqual(['Furtividade'])
  })

  it('chat: dois canais; cada um apaga a sua; o Mestre apaga qualquer uma', async () => {
    type ComChat = { mensagens: { id: number; canal: string; texto: string; usuario: string; minha: boolean }[] }
    const m = await mesaPronta()
    await nuvem('POST', `/api/mesas/${m.id}/mensagens`, { canal: 'mesa', texto: '  Abro a porta devagar.  ' })
    await nuvem('POST', `/api/mesas/${m.id}/mensagens`, { canal: 'off', texto: 'Alguém pede pizza?' })
    expect((await erro(nuvem('POST', `/api/mesas/${m.id}/mensagens`, { canal: 'mesa', texto: '   ' })))?.status).toBe(400)
    expect((await erro(nuvem('POST', `/api/mesas/${m.id}/mensagens`, { canal: 'mesa', texto: 'a'.repeat(1001) })))?.status).toBe(400)
    await como('bia@exemplo.com')
    await nuvem('POST', `/api/mesas/${m.id}/mensagens`, { canal: 'mesa', texto: 'A porta range.' })
    const e = await nuvem<ComChat>('GET', `/api/mesas/${m.id}/estado?desde=0`)
    expect(e.mensagens.map((x) => [x.canal, x.texto, x.usuario, x.minha]).sort()).toEqual([
      ['mesa', 'A porta range.', 'Bia', true], ['mesa', 'Abro a porta devagar.', 'Caio', false], ['off', 'Alguém pede pizza?', 'Caio', false]])
    const pizza = e.mensagens.find((x) => x.canal === 'off')!
    await como('caio@exemplo.com')
    const daBia = (await nuvem<ComChat>('GET', `/api/mesas/${m.id}/estado?desde=0`)).mensagens.find((x) => x.usuario === 'Bia')!
    expect((await erro(nuvem('DELETE', `/api/mesas/${m.id}/mensagens/${daBia.id}`)))?.status).toBe(403)
    await como('bia@exemplo.com')
    await nuvem('DELETE', `/api/mesas/${m.id}/mensagens/${pizza.id}`)
    const depois = await nuvem<ComChat>('GET', `/api/mesas/${m.id}/estado?desde=0`)
    expect(depois.mensagens.map((x) => x.texto).sort()).toEqual(['A porta range.', 'Abro a porta devagar.'])
  })

  it('chat com imagens: GIF em pedaços, só texto ou só imagem; apagar leva a imagem junto', async () => {
    type ComChat = { mensagens: { id: number; texto: string; imagens?: { id: string; tipo: string; largura: number; altura: number }[] }[] }
    const m = await mesaPronta()
    // um "GIF" de 2 MB: vai em 3 pedaços de até 900.000 caracteres
    const gif = { tipo: 'image/gif', dados: Buffer.alloc(2 * 1024 * 1024, 71).toString('base64'), largura: 480, altura: 270 }
    const png = { tipo: 'image/png', dados: Buffer.from('png de teste').toString('base64'), largura: 10, altura: 10 }
    await nuvem('POST', `/api/mesas/${m.id}/mensagens`, { canal: 'off', texto: '', imagens: [gif] })
    await nuvem('POST', `/api/mesas/${m.id}/mensagens`, { canal: 'mesa', texto: 'Olha o mapa.', imagens: [png, png] })
    expect((await erro(nuvem('POST', `/api/mesas/${m.id}/mensagens`, { canal: 'mesa', texto: '', imagens: [] })))?.status).toBe(400)
    expect((await erro(nuvem('POST', `/api/mesas/${m.id}/mensagens`, { canal: 'mesa', imagens: [{ ...png, tipo: 'image/svg+xml' }] })))?.status).toBe(400)
    expect((await erro(nuvem('POST', `/api/mesas/${m.id}/mensagens`,
      { canal: 'mesa', imagens: [{ ...gif, dados: Buffer.alloc(2.5 * 1024 * 1024 + 1, 71).toString('base64') }] })))?.status).toBe(400)
    expect((await erro(nuvem('POST', `/api/mesas/${m.id}/mensagens`, { canal: 'mesa', imagens: [png, png, png, png, png] })))?.status).toBe(400)
    await como('bia@exemplo.com')
    const e = await nuvem<ComChat>('GET', `/api/mesas/${m.id}/estado?desde=0`)
    const soGif = e.mensagens.find((x) => x.texto === '')!
    expect(soGif.imagens).toEqual([{ id: `${soGif.id}-0`, tipo: 'image/gif', largura: 480, altura: 270 }])
    expect(e.mensagens.find((x) => x.texto === 'Olha o mapa.')!.imagens).toHaveLength(2)
    // a Mestre lê o GIF inteiro, juntado dos pedaços
    const lido = await nuvem<{ tipo: string; dados: string }>('GET', `/api/mesas/${m.id}/anexos/${soGif.imagens![0].id}`)
    expect(lido).toMatchObject({ tipo: 'image/gif', largura: 480, altura: 270 })
    expect(lido.dados).toBe(gif.dados)
    // fica 30 dias, a menos que a Mestre fixe
    expect(lido).toMatchObject({ fixa: false })
    expect((lido as unknown as { quando: number }).quando).toBeGreaterThan(0)
    const outra = e.mensagens.find((x) => x.texto === 'Olha o mapa.')!.imagens![0].id
    await nuvem('PUT', `/api/mesas/${m.id}/anexos/${outra}`, { fixa: true })
    expect(await nuvem('GET', `/api/mesas/${m.id}/anexos/${outra}`)).toMatchObject({ fixa: true })
    // a Mestre apaga a mensagem do Caio: a imagem some junto
    await nuvem('DELETE', `/api/mesas/${m.id}/mensagens/${soGif.id}`)
    expect((await erro(nuvem('GET', `/api/mesas/${m.id}/anexos/${soGif.imagens![0].id}`)))?.status).toBe(404)
    // e apagar a mesa leva as imagens que sobraram
    await nuvem('DELETE', `/api/mesas/${m.id}`)
    expect(await minhasMesas()).toEqual([])
  })

  it('o Mestre muda a ficha inteira do jogador; o dano dos dois lados soma; o jogador vê a marca', async () => {
    type Ficha = { ficha: { nome: string; mesa?: string; sistema: string }; atributos: Record<string, number>; estado?: { dano?: Record<string, number> } }
    const m = await mesaPronta()
    await nuvem('PUT', '/api/fichas/f1', { atualizada: 100, dados: { ...fichaNa(m.id), estado: { dano: { tronco: 100 } } } })
    await como('bia@exemplo.com')
    const aberta = (await nuvem<{ fichas: { id: string; dono: string; dados: Ficha }[] }>('GET', `/api/mesas/${m.id}/fichas`)).fichas[0]
    // enquanto a Mestre edita, o jogador leva mais 50 de dano
    await como('caio@exemplo.com')
    await nuvem('PUT', '/api/fichas/f1', { atualizada: 200, dados: { ...fichaNa(m.id), estado: { dano: { tronco: 150 } } } })
    await como('bia@exemplo.com')
    const nova = { ...aberta.dados, ficha: { ...aberta.dados.ficha, nome: 'Mara Lobo', mesa: 'outra' }, atributos: { FOR: 12 },
                   estado: { dano: { tronco: 400 } } }   // a Mestre deu +300 desde que abriu
    const r = await nuvem<{ atualizada: number; dados: Ficha }>('PUT', `/api/mesas/${m.id}/fichas/Caio/f1`, { dados: nova, base: aberta.dados })
    expect(r.dados.ficha).toMatchObject({ nome: 'Mara Lobo', mesa: m.id })          // continua na mesa
    expect(r.dados.estado?.dano?.tronco).toBe(450)                                  // 100 + 50 do jogador + 300 da Mestre
    await como('caio@exemplo.com')
    const minha = (await nuvem<{ fichas: { id: string; atualizada: number; mestreEm?: number; dados: Ficha }[] }>('GET', '/api/fichas')).fichas[0]
    expect(minha).toMatchObject({ atualizada: r.atualizada, mestreEm: r.atualizada })
    expect(minha.dados.atributos.FOR).toBe(12)
    // o jogador não grava a ficha de outro pela rota do Mestre
    expect((await erro(nuvem('PUT', `/api/mesas/${m.id}/fichas/Caio/f1`, { dados: nova, base: aberta.dados })))?.status).toBe(403)
  })

  it('o Mestre tira a ficha da mesa: ela fica com o jogador, que continua na mesa', async () => {
    const m = await mesaPronta()
    await nuvem('PUT', '/api/fichas/f1', { atualizada: 100, dados: fichaNa(m.id) })
    expect((await erro(nuvem('DELETE', `/api/mesas/${m.id}/fichas/Caio/f1`)))?.status).toBe(403)       // só o Mestre
    await como('bia@exemplo.com')
    await nuvem('DELETE', `/api/mesas/${m.id}/fichas/Caio/f1`)
    expect((await nuvem<{ fichas: unknown[] }>('GET', `/api/mesas/${m.id}/fichas`)).fichas).toEqual([])
    await como('caio@exemplo.com')
    const [f] = (await nuvem<{ fichas: { atualizada: number; mestreEm?: number; dados: { ficha: { mesa?: string; nome: string } } }[] }>('GET', '/api/fichas')).fichas
    expect(f.dados.ficha.mesa).toBeUndefined()
    expect(f.mestreEm).toBe(f.atualizada)
    expect((await minhasMesas()).length).toBe(1)
  })

  it('o Mestre vê as fichas da mesa e muda o dano', async () => {
    const m = await mesaPronta()
    await nuvem('PUT', '/api/fichas/f1', { atualizada: 100, dados: fichaNa(m.id) })
    await como('bia@exemplo.com')
    const e = await nuvem<Estado>('GET', `/api/mesas/${m.id}/estado?desde=0`)
    expect(e.fichas?.map((f) => [f.dono, f.id])).toEqual([['Caio', 'f1']])
    await nuvem('POST', `/api/mesas/${m.id}/fichas/Caio/f1/estado`, { delta: { dano: { tronco: 300 }, energia_gasta: 2 } })
    await como('caio@exemplo.com')
    const { fichas } = await nuvem<{ fichas: { id: string; atualizada: number; dados: { estado: Record<string, unknown> } }[] }>('GET', '/api/fichas')
    expect(fichas[0].dados.estado).toEqual({ dano: { tronco: 300 }, energia_gasta: 2 })
    expect(fichas[0].atualizada).toBeGreaterThan(100)
    // o jogador não mexe na ficha de ninguém pela mesa
    expect((await erro(nuvem('POST', `/api/mesas/${m.id}/fichas/Caio/f1/estado`, { delta: { dano: { tronco: 1 } } })))?.status).toBe(403)
  })

  it('combate e pacotes: o Mestre grava, todos veem', async () => {
    const m = await mesaPronta()
    expect((await erro(nuvem('PUT', `/api/mesas/${m.id}/combate`, { combate: { rodada: 1, vez: 0, ordem: [] } })))?.status).toBe(403)
    await como('bia@exemplo.com')
    await nuvem('PUT', `/api/mesas/${m.id}/combate`, { combate: { rodada: 2, vez: 1, ordem: [{ chave: 'Caio/f1', nome: 'Mara', d20: 15 }] } })
    await nuvem('PUT', `/api/mesas/${m.id}/pacotes/casa`, { nome: 'Regras da casa', texto: 'pacote: {id: casa}' })
    await como('caio@exemplo.com')
    const e = await nuvem<Estado>('GET', `/api/mesas/${m.id}/estado?desde=0`)
    expect(e.combate).toMatchObject({ rodada: 2, vez: 1, ordem: [{ nome: 'Mara', d20: 15, npc: false }] })
    expect((await nuvem<{ pacotes: { id: string; nome: string }[] }>('GET', `/api/mesas/${m.id}/pacotes`)).pacotes)
      .toMatchObject([{ id: 'casa', nome: 'Regras da casa' }])
  })

  it('diário: notas privadas do Mestre; conflito de edição dá 409', async () => {
    const m = await mesaPronta()
    const { nota } = await nuvem<{ nota: { id: number; atualizada: number; autor: string } }>('POST', `/api/mesas/${m.id}/notas`, { titulo: 'Pistas', texto: 'O bar' })
    expect(nota.autor).toBe('Caio')
    expect((await erro(nuvem('POST', `/api/mesas/${m.id}/notas`, { titulo: 'X', texto: 'y', privada: true })))?.status).toBe(403)
    await como('bia@exemplo.com')
    await nuvem('POST', `/api/mesas/${m.id}/notas`, { titulo: 'Segredo', texto: 'o vilão', privada: true })
    await nuvem('PATCH', `/api/mesas/${m.id}/notas/${nota.id}`, { texto: 'O bar do porto', base: nota.atualizada })
    expect((await nuvem<{ notas: unknown[] }>('GET', `/api/mesas/${m.id}/notas`)).notas).toHaveLength(2)
    await como('caio@exemplo.com')
    const { notas } = await nuvem<{ notas: { titulo: string; texto: string }[] }>('GET', `/api/mesas/${m.id}/notas`)
    expect(notas).toMatchObject([{ titulo: 'Pistas', texto: 'O bar do porto' }])
    expect((await erro(nuvem('PATCH', `/api/mesas/${m.id}/notas/${nota.id}`, { texto: 'velha', base: nota.atualizada })))?.status).toBe(409)
    expect((await nuvem<Estado>('GET', `/api/mesas/${m.id}/estado?desde=0`)).notas.quantas).toBe(1)
  })

  it('o Mestre tira o jogador e troca o código', async () => {
    const m = await mesaPronta()
    await nuvem('PUT', '/api/fichas/f1', { atualizada: 100, dados: fichaNa(m.id) })
    expect((await erro(nuvem('POST', `/api/mesas/${m.id}/convite`, {})))?.status).toBe(403)
    await como('bia@exemplo.com')
    const sem = await nuvem<Mesa>('DELETE', `/api/mesas/${m.id}/membros/Caio`)
    expect(sem.membros).toEqual(['Bia'])
    expect((await nuvem<Estado>('GET', `/api/mesas/${m.id}/estado?desde=0`)).fichas).toEqual([])
    const nova = await nuvem<Mesa>('POST', `/api/mesas/${m.id}/convite`, {})
    expect(nova.convite).not.toBe(m.convite)
    await como('caio@exemplo.com')
    expect(await minhasMesas()).toEqual([])
    expect((await erro(nuvem('POST', '/api/mesas/entrar', { convite: m.convite })))?.status).toBe(404)
    expect((await nuvem<Mesa>('POST', '/api/mesas/entrar', { convite: nova.convite })).membros.sort()).toEqual(['Bia', 'Caio'])
  })

  it('o jogador sai; o Mestre não sai, apaga', async () => {
    const m = await mesaPronta()
    await nuvem('PUT', '/api/fichas/f1', { atualizada: 100, dados: fichaNa(m.id) })
    await nuvem('POST', `/api/mesas/${m.id}/rolagens`, rolagem('Furtividade'))
    await nuvem('POST', `/api/mesas/${m.id}/sair`, {})
    expect(await minhasMesas()).toEqual([])
    await nuvem('POST', '/api/mesas/entrar', { convite: m.convite })
    await como('bia@exemplo.com')
    expect((await erro(nuvem('POST', `/api/mesas/${m.id}/sair`, {})))?.status).toBe(400)
    await nuvem('DELETE', `/api/mesas/${m.id}`)
    expect(await minhasMesas()).toEqual([])
    await como('caio@exemplo.com')
    expect(await minhasMesas()).toEqual([])
    expect((await erro(nuvem('POST', '/api/mesas/entrar', { convite: m.convite })))?.status).toBe(404)
  })

  it('excluir a conta do Mestre apaga a mesa dele', async () => {
    const m = await mesaPronta()
    await como('bia@exemplo.com')
    await nuvem('POST', '/api/eu/excluir', { senha: 'segredo1' })
    await nuvem('POST', '/api/entrar', { usuario: 'caio@exemplo.com', senha: 'segredo1' })
    expect(await minhasMesas()).toEqual([])
    expect((await erro(nuvem('GET', `/api/mesas/${m.id}/estado`)))?.status).toBe(404)
  })
})

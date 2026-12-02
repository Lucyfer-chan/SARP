// Testes do servidor: node --test   (ou npm test)
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { abrirBanco, criarServidor, ipDoCliente } from './servidor.js'

let srv, base
before(async () => {
  srv = criarServidor(abrirBanco(':memory:'), { cadastroAberto: true })
  await new Promise((ok) => srv.listen(0, ok))
  base = `http://localhost:${srv.address().port}`
})
after(() => srv.close())

async function chamar(metodo, caminho, corpo, token) {
  const r = await fetch(base + caminho, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  })
  return { status: r.status, corpo: await r.json() }
}
const ficha = (nome) => ({ ficha: { sistema: 'aerthe', nome }, atributos: { AGI: 10 } })

test('cadastro, login e senha errada', async () => {
  assert.equal((await chamar('POST', '/api/cadastro', { usuario: 'ab', senha: '123456' })).status, 400)
  assert.equal((await chamar('POST', '/api/cadastro', { usuario: 'doce', senha: '123' })).status, 400)
  const c = await chamar('POST', '/api/cadastro', { usuario: 'doce', senha: 'segredo1', lembrar: true })
  assert.equal(c.status, 201)
  assert.ok(c.corpo.token)
  assert.ok(c.corpo.expira - Date.now() > 80 * 24 * 3600 * 1000, 'lembrar = sessão longa')
  assert.equal((await chamar('POST', '/api/cadastro', { usuario: 'DOCE', senha: 'segredo1' })).status, 409)
  assert.equal((await chamar('POST', '/api/entrar', { usuario: 'doce', senha: 'errada' })).status, 401)
  const e = await chamar('POST', '/api/entrar', { usuario: 'Doce', senha: 'segredo1' })
  assert.equal(e.status, 200)
  assert.ok(e.corpo.expira - Date.now() < 13 * 3600 * 1000, 'sem lembrar = sessão curta')
})

test('fichas: só o dono vê, a mais nova vence, apagar', async () => {
  const a = (await chamar('POST', '/api/cadastro', { usuario: 'ana', senha: 'senha123' })).corpo.token
  const b = (await chamar('POST', '/api/cadastro', { usuario: 'bia', senha: 'senha123' })).corpo.token
  assert.equal((await chamar('GET', '/api/fichas')).status, 401)

  let r = await chamar('PUT', '/api/fichas/f1', { atualizada: 1000, dados: ficha('Vex') }, a)
  assert.equal(r.corpo.aceita, true)
  assert.equal((await chamar('GET', '/api/fichas', null, b)).corpo.fichas.length, 0, 'Bia não vê fichas da Ana')

  r = await chamar('PUT', '/api/fichas/f1', { atualizada: 500, dados: ficha('Antiga') }, a)
  assert.equal(r.corpo.aceita, false)
  assert.equal(r.corpo.ficha.dados.ficha.nome, 'Vex', 'versão mais velha não sobrescreve')

  r = await chamar('PUT', '/api/fichas/f1', { atualizada: 2000, dados: ficha('Vex 2') }, a)
  assert.equal(r.corpo.ficha.dados.ficha.nome, 'Vex 2')

  r = await chamar('DELETE', '/api/fichas/f1', { atualizada: 3000 }, a)
  assert.deepEqual([r.corpo.ficha.apagada, r.corpo.ficha.dados], [true, null])
  const lista = (await chamar('GET', '/api/fichas', null, a)).corpo.fichas
  assert.deepEqual(lista.map((f) => [f.id, f.apagada]), [['f1', true]])

  assert.equal((await chamar('PUT', '/api/fichas/f2', { atualizada: 1, dados: { x: 1 } }, a)).status, 400)
  assert.equal((await chamar('PUT', '/api/fichas/..%2Fx', { atualizada: 1, dados: ficha('x') }, a)).status, 400)
})

test('sair invalida a sessão', async () => {
  const t = (await chamar('POST', '/api/cadastro', { usuario: 'caio', senha: 'senha123' })).corpo.token
  assert.equal((await chamar('GET', '/api/eu', null, t)).corpo.usuario, 'caio')
  await chamar('POST', '/api/sair', {}, t)
  assert.equal((await chamar('GET', '/api/eu', null, t)).status, 401)
})

test('arquivos do app não escapam da pasta', async () => {
  const r = await fetch(base + '/..%2f..%2fservidor%2fservidor.js')
  const texto = await r.text()
  assert.ok(!texto.includes('abrirBanco'), 'não pode servir arquivos fora de app/dist')
})

test('mesas: convite, ficha na mesa, painel do mestre, pacotes', async () => {
  const mestre = (await chamar('POST', '/api/cadastro', { usuario: 'mestra', senha: 'senha123' })).corpo.token
  const jog = (await chamar('POST', '/api/cadastro', { usuario: 'jogador', senha: 'senha123' })).corpo.token
  const intruso = (await chamar('POST', '/api/cadastro', { usuario: 'intruso', senha: 'senha123' })).corpo.token

  const m = (await chamar('POST', '/api/mesas', { nome: 'Aerthe de sábado' }, mestre)).corpo
  assert.match(m.convite, /^[A-Z2-9]{6}$/)
  assert.equal(m.souMestre, true)

  assert.equal((await chamar('POST', '/api/mesas/entrar', { convite: 'XXXXXX' }, jog)).status, 404)
  const vista = (await chamar('POST', '/api/mesas/entrar', { convite: m.convite.toLowerCase() }, jog)).corpo
  assert.equal(vista.convite, undefined, 'jogador não vê o convite')
  assert.deepEqual(vista.membros, ['jogador', 'mestra'])

  // ficha do jogador ligada à mesa; ficha do intruso apontando para a mesa é ignorada
  const f = { ficha: { sistema: 'aerthe', nome: 'Vex', mesa: m.id }, atributos: {} }
  await chamar('PUT', '/api/fichas/v1', { atualizada: 10, dados: f }, jog)
  await chamar('PUT', '/api/fichas/x1', { atualizada: 10, dados: { ...f, ficha: { ...f.ficha, nome: 'Espião' } } }, intruso)
  await chamar('PUT', '/api/fichas/sem', { atualizada: 10, dados: { ficha: { sistema: 'aerthe', nome: 'Fora' }, atributos: {} } }, jog)

  let painel = await chamar('GET', `/api/mesas/${m.id}/fichas`, null, mestre)
  assert.deepEqual(painel.corpo.fichas.map((x) => [x.dono, x.dados.ficha.nome]), [['jogador', 'Vex']])
  assert.equal((await chamar('GET', `/api/mesas/${m.id}/fichas`, null, jog)).status, 403, 'só o mestre vê o painel')
  assert.equal((await chamar('GET', `/api/mesas/${m.id}/fichas`, null, intruso)).status, 404)

  // pacotes da mesa
  assert.equal((await chamar('PUT', `/api/mesas/${m.id}/pacotes/hb`, { nome: 'HB', texto: 'pacote: {id: hb}' }, jog)).status, 403)
  await chamar('PUT', `/api/mesas/${m.id}/pacotes/hb`, { nome: 'HB', texto: 'pacote: {id: hb}' }, mestre)
  assert.deepEqual((await chamar('GET', `/api/mesas/${m.id}/pacotes`, null, jog)).corpo.pacotes.map((p) => p.id), ['hb'])

  // novo convite invalida o antigo; remover jogador tira a ficha do painel
  const novo = (await chamar('POST', `/api/mesas/${m.id}/convite`, {}, mestre)).corpo.convite
  assert.notEqual(novo, m.convite)
  assert.equal((await chamar('POST', '/api/mesas/entrar', { convite: m.convite }, intruso)).status, 404)
  await chamar('DELETE', `/api/mesas/${m.id}/membros/jogador`, null, mestre)
  painel = await chamar('GET', `/api/mesas/${m.id}/fichas`, null, mestre)
  assert.equal(painel.corpo.fichas.length, 0)
  assert.equal((await chamar('GET', '/api/mesas', null, jog)).corpo.mesas.length, 0)

  assert.equal((await chamar('POST', `/api/mesas/${m.id}/sair`, {}, mestre)).status, 400)
  assert.equal((await chamar('DELETE', `/api/mesas/${m.id}`, null, mestre)).status, 200)
  assert.equal((await chamar('GET', '/api/mesas', null, mestre)).corpo.mesas.length, 0)
})

test('banco antigo ganha a coluna da mesa', async () => {
  const { DatabaseSync } = await import('node:sqlite')
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const arq = mkdtempSync(tmpdir() + '/sarp-') + '/velho.db'
  const velho = new DatabaseSync(arq)
  velho.exec(`CREATE TABLE fichas (usuario_id INTEGER, id TEXT, atualizada INTEGER, dados TEXT, apagada INTEGER DEFAULT 0, PRIMARY KEY (usuario_id, id));
              INSERT INTO fichas VALUES (1, 'a', 1, '{}', 0);`)
  velho.close()
  const db = abrirBanco(arq)
  assert.ok(db.prepare('PRAGMA table_info(fichas)').all().some((c) => c.name === 'mesa_id'))
  assert.equal(db.prepare('SELECT count(*) AS n FROM fichas').get().n, 1)
})

test('rolagens, dano do mestre por diferença e combate', async () => {
  const mestre = (await chamar('POST', '/api/cadastro', { usuario: 'mestre2', senha: 'senha123' })).corpo.token
  const jog = (await chamar('POST', '/api/cadastro', { usuario: 'jog2', senha: 'senha123' })).corpo.token
  const m = (await chamar('POST', '/api/mesas', { nome: 'Combate' }, mestre)).corpo
  await chamar('POST', '/api/mesas/entrar', { convite: m.convite }, jog)

  // rolagens: pública do jogador, secreta do mestre; jogador não pode marcar secreta
  const rol = (extra) => ({ personagem: 'Vex', teste: 'Mira', nivel: 40, dados: [12], escolhido: 12, grau: 'sucesso', modo: 'normal', ...extra })
  await chamar('POST', `/api/mesas/${m.id}/rolagens`, rol({ secreta: true }), jog)
  await chamar('POST', `/api/mesas/${m.id}/rolagens`, rol({ personagem: 'Orc', secreta: true }), mestre)
  assert.equal((await chamar('POST', `/api/mesas/${m.id}/rolagens`, rol({ dados: [0] }), jog)).status, 400)
  let ej = (await chamar('GET', `/api/mesas/${m.id}/estado`, null, jog)).corpo
  assert.deepEqual(ej.rolagens.map((r) => [r.personagem, r.secreta]), [['Vex', false]], 'jogador não vê a secreta do mestre')
  assert.equal(ej.fichas, undefined, 'jogador não recebe as fichas')
  let em = (await chamar('GET', `/api/mesas/${m.id}/estado`, null, mestre)).corpo
  assert.deepEqual(em.rolagens.map((r) => r.personagem), ['Orc', 'Vex'])
  const ultimo = em.rolagens[0].id
  assert.equal((await chamar('GET', `/api/mesas/${m.id}/estado?desde=${ultimo}`, null, mestre)).corpo.rolagens.length, 0)

  // dano do mestre: soma diferenças, nunca negativo, só o mestre
  const f = { ficha: { sistema: 'aerthe', nome: 'Vex', mesa: m.id }, atributos: {}, estado: { dano: { tronco: 100 }, energia_gasta: 5 } }
  await chamar('PUT', '/api/fichas/vex', { atualizada: 1000, dados: f }, jog)
  const url = `/api/mesas/${m.id}/fichas/jog2/vex/estado`
  assert.equal((await chamar('POST', url, { delta: { dano: { tronco: 50 } } }, jog)).status, 403)
  await chamar('POST', url, { delta: { dano: { tronco: 50 }, agravado: { cabeca: 10 } } }, mestre)
  const r2 = await chamar('POST', url, { delta: { dano: { tronco: -500 }, energia_gasta: 7 } }, mestre)
  assert.deepEqual(r2.corpo.dados.estado, { dano: {}, agravado: { cabeca: 10 }, energia_gasta: 12 })
  const naConta = (await chamar('GET', '/api/fichas', null, jog)).corpo.fichas[0]
  assert.ok(naConta.atualizada > 1000, 'a mudança do mestre fica mais nova')
  assert.deepEqual(naConta.dados.estado.agravado, { cabeca: 10 })

  // combate: só o mestre grava, todos leem
  const combate = { rodada: 1, vez: 0, ordem: [{ chave: 'jog2/vex', nome: 'Vex', dono: 'jog2', grau: 'sucesso', d20: 15, nivel: 20 }] }
  assert.equal((await chamar('PUT', `/api/mesas/${m.id}/combate`, { combate }, jog)).status, 403)
  await chamar('PUT', `/api/mesas/${m.id}/combate`, { combate }, mestre)
  ej = (await chamar('GET', `/api/mesas/${m.id}/estado`, null, jog)).corpo
  assert.equal(ej.combate.ordem[0].nome, 'Vex')
  await chamar('DELETE', `/api/mesas/${m.id}/combate`, null, mestre)
  assert.equal((await chamar('GET', `/api/mesas/${m.id}/estado`, null, jog)).corpo.combate, null)
})

test('diário da mesa: notas abertas, privadas do mestre, quem pode mudar', async () => {
  const m = (await chamar('POST', '/api/cadastro', { usuario: 'mestra_notas', senha: 'senha123' })).corpo.token
  const j = (await chamar('POST', '/api/cadastro', { usuario: 'jog_notas', senha: 'senha123' })).corpo.token
  const k = (await chamar('POST', '/api/cadastro', { usuario: 'outro_notas', senha: 'senha123' })).corpo.token
  const mesa = (await chamar('POST', '/api/mesas', { nome: 'Diário' }, m)).corpo
  await chamar('POST', '/api/mesas/entrar', { convite: mesa.convite }, j)
  await chamar('POST', '/api/mesas/entrar', { convite: mesa.convite }, k)
  const url = `/api/mesas/${mesa.id}/notas`

  assert.equal((await chamar('POST', url, { titulo: '', texto: '  ' }, j)).status, 400)
  assert.equal((await chamar('POST', url, { titulo: 'x', privada: true }, j)).status, 403, 'jogador não escreve privada')
  const aberta = (await chamar('POST', url, { titulo: 'Sessão 1', texto: 'Chegamos em Koronan.' }, j)).corpo.nota
  assert.equal(aberta.autor, 'jog_notas')
  const segredo = (await chamar('POST', url, { titulo: 'Plano do vilão', texto: 'Traição na ponte.', privada: true }, m)).corpo.nota

  assert.deepEqual((await chamar('GET', url, null, j)).corpo.notas.map((n) => n.titulo), ['Sessão 1'])
  assert.deepEqual((await chamar('GET', url, null, m)).corpo.notas.map((n) => n.titulo).sort(), ['Plano do vilão', 'Sessão 1'])
  const est = (await chamar('GET', `/api/mesas/${mesa.id}/estado`, null, j)).corpo
  assert.equal(est.notas.quantas, 1)

  assert.equal((await chamar('PATCH', `${url}/${segredo.id}`, { texto: 'x' }, j)).status, 404, 'privada nem existe para o jogador')
  assert.equal((await chamar('PATCH', `${url}/${aberta.id}`, { texto: 'mudei' }, k)).status, 403, 'outro jogador não muda')
  let r = await chamar('PATCH', `${url}/${aberta.id}`, { texto: 'Chegamos em Koronan à noite.', base: aberta.atualizada }, j)
  assert.equal(r.status, 200)
  assert.equal(r.corpo.nota.titulo, 'Sessão 1')
  r = await chamar('PATCH', `${url}/${aberta.id}`, { texto: 'versão velha', base: aberta.atualizada }, m)
  assert.equal(r.status, 409, 'editou em cima de versão antiga')
  assert.equal(r.corpo.nota.texto, 'Chegamos em Koronan à noite.')
  r = await chamar('PATCH', `${url}/${aberta.id}`, { fixada: true }, m)
  assert.equal(r.corpo.nota.fixada, true, 'mestre muda nota de jogador')

  assert.equal((await chamar('DELETE', `${url}/${aberta.id}`, null, k)).status, 403)
  assert.equal((await chamar('DELETE', `${url}/${aberta.id}`, null, j)).status, 200)
  assert.equal((await chamar('GET', url, null, j)).corpo.notas.length, 0)
})

test('IP do cliente: pelo túnel vale o CF-Connecting-IP; de fora, não', () => {
  const req = (remoto, cf) => ({ socket: { remoteAddress: remoto }, headers: cf ? { 'cf-connecting-ip': cf } : {} })
  assert.equal(ipDoCliente(req('127.0.0.1', '203.0.113.9')), '203.0.113.9')
  assert.equal(ipDoCliente(req('::1', '2001:db8::1')), '2001:db8::1')
  assert.equal(ipDoCliente(req('192.168.0.20', '203.0.113.9')), '192.168.0.20')   // da rede: ignora
  assert.equal(ipDoCliente(req('127.0.0.1')), '127.0.0.1')
})

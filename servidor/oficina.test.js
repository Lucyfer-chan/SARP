// Testes da Oficina: node --test
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { abrirBanco, criarServidor } from './servidor.js'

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
const conta = async (u) => (await chamar('POST', '/api/cadastro', { usuario: u, senha: 'senha123' })).corpo.token
const yamlFicha = (nome) => `ficha:\n  sistema: aerthe\n  nome: ${nome}\natributos: {AGI: 10}\n`
const yamlPacote = (id, v = '0.1.0') => `pacote:\n  id: ${id}\n  nome: Meu Mundo\n  versao: ${v}\n  tipo: cenario\n  herda: sarp-core\n`

let adm, ana, bia
test('publicar, explorar e buscar', async () => {
  adm = await conta('admin_of')   // primeira conta = administração
  ana = await conta('ana_of')
  bia = await conta('bia_of')

  assert.equal((await chamar('GET', '/api/oficina')).status, 401, 'precisa de conta')
  assert.equal((await chamar('POST', '/api/oficina', { tipo: 'ficha', titulo: 'x', conteudo: yamlFicha('x') }, ana)).status, 400)
  assert.equal((await chamar('POST', '/api/oficina', { tipo: 'npc', titulo: 'x', conteudo: 'nada: 1' }, ana)).status, 400, 'não é ficha')
  const goblin = (await chamar('POST', '/api/oficina', {
    tipo: 'npc', titulo: 'Bando de goblins', descricao: 'Cinco goblins da estrada.', tags: 'Goblin, emboscada, goblin',
    sistema: 'aerthe', conteudo: yamlFicha('Goblin'), rotulo: '1.0', notas: 'Primeira versão',
  }, ana))
  assert.equal(goblin.status, 201)
  assert.deepEqual(goblin.corpo.item.tags, ['goblin', 'emboscada'])
  assert.equal(goblin.corpo.item.versao.rotulo, '1.0')
  assert.equal(goblin.corpo.item.meu, true)

  assert.equal((await chamar('POST', '/api/oficina', { tipo: 'sistema', titulo: 'Mundo', pacoteId: 'meu-mundo', conteudo: yamlPacote('outro') }, ana)).status, 400, 'id do YAML diferente')
  const mundo = await chamar('POST', '/api/oficina', { tipo: 'sistema', titulo: 'Meu Mundo', pacoteId: 'meu-mundo', sistema: 'meu-mundo', conteudo: yamlPacote('meu-mundo') }, ana)
  assert.equal(mundo.status, 201)
  assert.equal((await chamar('POST', '/api/oficina', { tipo: 'sistema', titulo: 'Cópia', pacoteId: 'meu-mundo', conteudo: yamlPacote('meu-mundo') }, bia)).status, 409, 'id de pacote é de quem publicou primeiro')

  let l = (await chamar('GET', '/api/oficina?tipo=npc', null, bia)).corpo
  assert.deepEqual(l.itens.map((i) => i.titulo), ['Bando de goblins'])
  assert.equal(l.itens[0].meu, false)
  l = (await chamar('GET', '/api/oficina?q=estrada', null, bia)).corpo
  assert.equal(l.itens.length, 1)
  l = (await chamar('GET', '/api/oficina?q=100%25', null, bia)).corpo
  assert.equal(l.itens.length, 0, '% na busca é literal')
  l = (await chamar('GET', '/api/oficina?sistema=meu-mundo', null, bia)).corpo
  assert.deepEqual(l.itens.map((i) => i.tipo), ['sistema'])
})

test('inscrever, versões novas, avaliar e comentar', async () => {
  const id = (await chamar('GET', '/api/oficina?tipo=npc', null, bia)).corpo.itens[0].id
  let r = await chamar('POST', `/api/oficina/${id}/inscricao`, null, bia)
  assert.equal(r.corpo.item.inscrito, true)
  assert.equal(r.corpo.item.inscritos, 1)
  await chamar('POST', `/api/oficina/${id}/inscricao`, null, bia) // repetir não duplica
  let insc = (await chamar('GET', '/api/oficina/inscricoes', null, bia)).corpo.itens
  assert.deepEqual(insc.map((i) => [i.id, i.versao]), [[id, 1]])

  assert.equal((await chamar('POST', `/api/oficina/${id}/versoes`, { conteudo: yamlFicha('Goblin chefe') }, bia)).status, 403, 'só o autor lança versão')
  r = await chamar('POST', `/api/oficina/${id}/versoes`, { conteudo: yamlFicha('Goblin chefe'), rotulo: '1.1', notas: 'Agora com chefe.' }, ana)
  assert.equal(r.status, 201)
  assert.equal(r.corpo.item.versao.numero, 2)
  insc = (await chamar('GET', '/api/oficina/inscricoes', null, bia)).corpo.itens
  assert.equal(insc[0].versao, 2)
  const c = (await chamar('GET', `/api/oficina/${id}/conteudo`, null, bia)).corpo
  assert.match(c.conteudo, /Goblin chefe/)
  assert.match((await chamar('GET', `/api/oficina/${id}/conteudo?versao=1`, null, bia)).corpo.conteudo, /nome: Goblin\n/)
  const det = (await chamar('GET', `/api/oficina/${id}`, null, bia)).corpo
  assert.deepEqual(det.versoes.map((v) => v.rotulo), ['1.1', '1.0'])

  assert.equal((await chamar('PUT', `/api/oficina/${id}/avaliacao`, { nota: 5 }, ana)).status, 400, 'não avalia o próprio')
  assert.equal((await chamar('PUT', `/api/oficina/${id}/avaliacao`, { nota: 9 }, bia)).status, 400)
  await chamar('PUT', `/api/oficina/${id}/avaliacao`, { nota: 4 }, bia)
  r = await chamar('PUT', `/api/oficina/${id}/avaliacao`, { nota: 5 }, adm)
  assert.deepEqual(r.corpo.item.nota, { media: 4.5, votos: 2 })
  assert.equal(r.corpo.item.minhaNota, 5)

  const cid = (await chamar('POST', `/api/oficina/${id}/comentarios`, { texto: 'Muito bom!' }, bia)).corpo.id
  await chamar('POST', `/api/oficina/${id}/comentarios`, { texto: 'Spam spam' }, adm)
  const coms = (await chamar('GET', `/api/oficina/${id}`, null, ana)).corpo.comentarios
  assert.equal(coms.length, 2)
  assert.ok(coms.every((x) => x.podeApagar), 'o autor do item pode apagar comentários')
  assert.equal((await chamar('DELETE', `/api/oficina/${id}/comentarios/${cid}`, null, adm)).status, 200)

  r = await chamar('DELETE', `/api/oficina/${id}/inscricao`, null, bia)
  assert.equal(r.corpo.item.inscrito, false)
  assert.equal((await chamar('GET', '/api/oficina/inscricoes', null, bia)).corpo.itens.length, 0)
  await chamar('POST', `/api/oficina/${id}/inscricao`, null, bia)
})

test('denúncia, moderação e quem pode apagar', async () => {
  const id = (await chamar('GET', '/api/oficina?tipo=npc', null, bia)).corpo.itens[0].id
  assert.equal((await chamar('POST', '/api/oficina/denuncias', { alvo: 'item', itemId: id, motivo: '' }, bia)).status, 400)
  assert.equal((await chamar('POST', '/api/oficina/denuncias', { alvo: 'item', itemId: id, motivo: 'Conteúdo copiado' }, bia)).status, 201)
  assert.equal((await chamar('GET', '/api/oficina/moderacao/denuncias', null, bia)).status, 403)
  let den = (await chamar('GET', '/api/oficina/moderacao/denuncias', null, adm)).corpo.denuncias
  assert.equal(den.length, 1)
  assert.equal(den[0].titulo, 'Bando de goblins')

  assert.equal((await chamar('POST', `/api/oficina/${id}/ocultar`, { oculto: true }, ana)).status, 403)
  const r = await chamar('POST', `/api/oficina/${id}/ocultar`, { oculto: true, motivo: 'Em análise' }, adm)
  assert.equal(r.corpo.item.oculto, true)
  assert.equal((await chamar('GET', '/api/oficina/moderacao/denuncias', null, adm)).corpo.denuncias.length, 0, 'ocultar resolve a denúncia')
  assert.equal((await chamar('GET', `/api/oficina/${id}`, null, bia)).status, 404, 'oculto some para os outros')
  assert.equal((await chamar('GET', '/api/oficina?tipo=npc', null, bia)).corpo.itens.length, 0)
  const doAutor = (await chamar('GET', `/api/oficina/${id}`, null, ana)).corpo.item
  assert.equal(doAutor.motivoOculto, 'Em análise', 'o autor vê o motivo')
  const insc = (await chamar('GET', '/api/oficina/inscricoes', null, bia)).corpo.itens
  assert.equal(insc[0].oculto, true, 'quem está inscrito fica sabendo, e não recebe versões')
  await chamar('POST', `/api/oficina/${id}/ocultar`, { oculto: false }, adm)

  assert.equal((await chamar('DELETE', `/api/oficina/${id}`, null, bia)).status, 403)
  assert.equal((await chamar('DELETE', `/api/oficina/${id}`, null, ana)).status, 200)
  assert.equal((await chamar('GET', '/api/oficina/inscricoes', null, bia)).corpo.itens.length, 0, 'apagado sai das inscrições')
})

test('excluir a conta apaga o que ela publicou', async () => {
  const cris = await conta('cris_of')
  await chamar('POST', '/api/oficina', { tipo: 'personagem', titulo: 'Heroína', sistema: 'aerthe', conteudo: yamlFicha('Heroína') }, cris)
  assert.equal((await chamar('GET', '/api/oficina?autor=cris_of', null, ana)).corpo.itens.length, 1)
  const dados = (await chamar('GET', '/api/eu/dados', null, cris)).corpo
  assert.equal(dados.oficina.length, 1, 'aparece no "baixar meus dados"')
  await chamar('POST', '/api/eu/excluir', { senha: 'senha123' }, cris)
  assert.equal((await chamar('GET', '/api/oficina?autor=cris_of', null, ana)).corpo.itens.length, 0)
})

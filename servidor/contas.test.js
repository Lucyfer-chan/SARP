// Testes das contas: e-mail, perfil, senha, avatar, aparelhos, exclusão e administração.
import assert from 'node:assert/strict'
import { createServer as criarTcp } from 'node:net'
import { after, before, test } from 'node:test'
import { enviarEmail } from './email.js'
import { abrirBanco, criarServidor } from './servidor.js'

// ---------------------------------------------------------------------
// Servidor SMTP falso: grava o que recebe, sem TLS (só para teste)
// ---------------------------------------------------------------------
function smtpFalso() {
  const recebidos = []
  const srv = criarTcp((s) => {
    let dados = false, msg = '', buffer = ''
    s.write('220 falso ESMTP\r\n')
    s.on('data', (d) => {
      buffer += d.toString()
      let i
      while ((i = buffer.indexOf('\r\n')) >= 0) {
        const linha = buffer.slice(0, i); buffer = buffer.slice(i + 2)
        if (dados) {
          if (linha === '.') { dados = false; recebidos.push(msg); s.write('250 ok\r\n') } else msg += linha + '\n'
          continue
        }
        if (/^EHLO/i.test(linha)) s.write('250-falso\r\n250-AUTH PLAIN\r\n250 OK\r\n')
        else if (/^AUTH PLAIN/.test(linha)) {
          const [, u, p] = Buffer.from(linha.split(' ')[2], 'base64').toString().split('\0')
          s.write(u === 'eu@teste' && p === 'senha-app' ? '235 ok\r\n' : '535 credenciais\r\n')
        } else if (/^(MAIL|RCPT)/.test(linha)) s.write('250 ok\r\n')
        else if (linha === 'DATA') { dados = true; msg = ''; s.write('354 vai\r\n') }
        else if (linha === 'QUIT') { s.write('221 tchau\r\n'); s.end() }
      }
    })
  })
  return { srv, recebidos }
}

test('SMTP: manda a mensagem com assunto e corpo em UTF-8', async () => {
  const { srv, recebidos } = smtpFalso()
  await new Promise((ok) => srv.listen(0, ok))
  const cfg = { host: '127.0.0.1', porta: srv.address().port, semTls: true, usuario: 'eu@teste', senha: 'senha-app', remetente: 'SARP <eu@teste>' }
  await enviarEmail(cfg, { para: 'ana@teste', assunto: 'Código ção', texto: 'Seu código é 123456. Olá!' })
  await assert.rejects(enviarEmail({ ...cfg, senha: 'errada' }, { para: 'a@b.c', assunto: 'x', texto: 'y' }), /535/)
  srv.close()
  assert.equal(recebidos.length, 1)
  assert.match(recebidos[0], /Subject: =\?UTF-8\?B\?/)
  const corpo = recebidos[0].split('\n\n').slice(1).join('').replace(/\n/g, '')
  assert.equal(Buffer.from(corpo, 'base64').toString(), 'Seu código é 123456. Olá!')
})

// ---------------------------------------------------------------------
// Contas pela API, com e-mails capturados
// ---------------------------------------------------------------------
let srv, base
const caixa = [] // e-mails "enviados"
const codigoPara = (para) => /\b(\d{6})\b/.exec([...caixa].reverse().find((e) => e.para === para)?.texto ?? '')?.[1]

before(async () => {
  srv = criarServidor(abrirBanco(':memory:'), {
    cadastro: 'aberto', smtp: null,
    enviarEmail: async (para, assunto, texto) => { caixa.push({ para, assunto, texto }) },
  })
  await new Promise((ok) => srv.listen(0, ok))
  base = `http://localhost:${srv.address().port}`
})
after(() => srv.close())

async function chamar(metodo, caminho, corpo, token, cabecalhos = {}) {
  const r = await fetch(base + caminho, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cabecalhos },
    body: corpo ? JSON.stringify(corpo) : undefined,
  })
  const tipo = r.headers.get('content-type') ?? ''
  return { status: r.status, corpo: tipo.includes('json') ? await r.json() : await r.arrayBuffer(), tipo }
}
const cadastrar = async (usuario, extra = {}) =>
  (await chamar('POST', '/api/cadastro', { usuario, senha: 'senha123', ...extra })).corpo

test('primeira conta vira administração; as outras não', async () => {
  const a = await cadastrar('dona')
  assert.equal(a.admin, true)
  const b = await cadastrar('jogador1')
  assert.equal(b.admin, false)
  assert.equal((await chamar('GET', '/api/eu', null, a.token)).corpo.admin, true)
  assert.equal((await chamar('GET', '/api/admin/usuarios', null, b.token)).status, 403)
})

test('e-mail: cadastra, confirma com código, recupera a senha', async () => {
  const { token } = await cadastrar('ana', { email: 'ana@teste.com' })
  let eu = (await chamar('GET', '/api/eu', null, token)).corpo
  assert.deepEqual([eu.email, eu.emailConfirmado, eu.emailDisponivel], ['ana@teste.com', false, true])
  const codigo = codigoPara('ana@teste.com')
  assert.ok(codigo, 'mandou o código ao cadastrar')
  assert.equal((await chamar('POST', '/api/eu/email/confirmar', { codigo: '000000' === codigo ? '111111' : '000000' }, token)).status, 400)
  eu = (await chamar('POST', '/api/eu/email/confirmar', { codigo }, token)).corpo
  assert.equal(eu.emailConfirmado, true)

  // esqueci a senha (pelo e-mail ou pelo usuário), sem revelar se a conta existe
  assert.equal((await chamar('POST', '/api/senha/esqueci', { usuario: 'ninguem' })).status, 200)
  await chamar('POST', '/api/senha/esqueci', { usuario: 'ANA@teste.com' })
  const rec = codigoPara('ana@teste.com')
  assert.notEqual(rec, codigo)
  assert.equal((await chamar('POST', '/api/senha/redefinir', { usuario: 'ana', codigo: rec, senha: '123' })).status, 400)
  assert.equal((await chamar('POST', '/api/senha/redefinir', { usuario: 'ana', codigo: rec, senha: 'nova-senha' })).status, 200)
  assert.equal((await chamar('GET', '/api/eu', null, token)).status, 401, 'redefinir derruba as sessões')
  assert.equal((await chamar('POST', '/api/entrar', { usuario: 'ana', senha: 'nova-senha' })).status, 200)
  assert.equal((await chamar('POST', '/api/senha/redefinir', { usuario: 'ana', codigo: rec, senha: 'outra-senha' })).status, 400, 'código só vale uma vez')
})

test('código errado 5 vezes trava o código', async () => {
  const { token } = await cadastrar('bruno', { email: 'bruno@teste.com' })
  const certo = codigoPara('bruno@teste.com')
  const errado = certo === '999999' ? '999998' : '999999'
  for (let i = 0; i < 5; i++) await chamar('POST', '/api/eu/email/confirmar', { codigo: errado }, token)
  assert.equal((await chamar('POST', '/api/eu/email/confirmar', { codigo: certo }, token)).status, 429)
})

test('perfil: nome de exibição, cor, senha e avatar', async () => {
  const { token } = await cadastrar('carla')
  let eu = (await chamar('PATCH', '/api/eu', { nome: '  Carla   a Bruxa ', cor: '#7b4fa6' }, token)).corpo
  assert.deepEqual([eu.nome, eu.cor], ['Carla a Bruxa', '#7b4fa6'])
  assert.equal((await chamar('PATCH', '/api/eu', { cor: 'roxo' }, token)).status, 400)

  assert.equal((await chamar('POST', '/api/eu/senha', { atual: 'errada', nova: 'nova123' }, token)).status, 403)
  const outro = (await chamar('POST', '/api/entrar', { usuario: 'carla', senha: 'senha123' })).corpo.token
  assert.equal((await chamar('POST', '/api/eu/senha', { atual: 'senha123', nova: 'nova123' }, token)).status, 200)
  assert.equal((await chamar('GET', '/api/eu', null, token)).status, 200, 'este aparelho continua conectado')
  assert.equal((await chamar('GET', '/api/eu', null, outro)).status, 401, 'os outros precisam entrar de novo')

  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a3e5b1c50000000049454e44ae426082', 'hex')
  eu = (await chamar('PUT', '/api/eu/avatar', { imagem: `data:image/png;base64,${png.toString('base64')}` }, token)).corpo
  assert.ok(eu.avatar)
  const img = await chamar('GET', '/api/avatares/carla')
  assert.equal(img.tipo, 'image/png')
  assert.deepEqual(Buffer.from(img.corpo), png)
  assert.equal((await chamar('PUT', '/api/eu/avatar', { imagem: 'data:image/gif;base64,AAAA' }, token)).status, 400)
  await chamar('DELETE', '/api/eu/avatar', null, token)
  assert.equal((await chamar('GET', '/api/avatares/carla')).status, 404)
})

test('aparelhos conectados: lista e desconecta', async () => {
  await cadastrar('davi')
  const cel = (await chamar('POST', '/api/entrar', { usuario: 'davi', senha: 'senha123', aparelho: 'android' })).corpo.token
  const pc = (await chamar('POST', '/api/entrar', { usuario: 'davi', senha: 'senha123' }, null,
    { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0 Safari/537.36' })).corpo.token
  const lista = (await chamar('GET', '/api/eu/sessoes', null, pc)).corpo.sessoes
  assert.ok(lista.some((s) => s.aparelho === 'App Android'))
  assert.ok(lista.some((s) => s.aparelho === 'Chrome no Linux' && s.atual))
  const doCel = lista.find((s) => s.aparelho === 'App Android')
  await chamar('DELETE', `/api/eu/sessoes/${doCel.id}`, null, pc)
  assert.equal((await chamar('GET', '/api/eu', null, cel)).status, 401)
  assert.equal((await chamar('GET', '/api/eu', null, pc)).status, 200)
})

test('baixar dados e excluir a própria conta', async () => {
  const { token } = await cadastrar('elisa')
  await chamar('PUT', '/api/fichas/f1', { atualizada: 5, dados: { ficha: { sistema: 'aerthe', nome: 'Elara' }, atributos: {} } }, token)
  const mesa = (await chamar('POST', '/api/mesas', { nome: 'Mesa da Elisa' }, token)).corpo
  const dados = (await chamar('GET', '/api/eu/dados', null, token)).corpo
  assert.equal(dados.fichas[0].dados.ficha.nome, 'Elara')
  assert.equal(dados.mesas[0].nome, 'Mesa da Elisa')
  assert.equal(JSON.stringify(dados).includes('senha'), false)

  assert.equal((await chamar('POST', '/api/eu/excluir', { senha: 'errada' }, token)).status, 403)
  assert.equal((await chamar('POST', '/api/eu/excluir', { senha: 'senha123' }, token)).status, 200)
  assert.equal((await chamar('POST', '/api/entrar', { usuario: 'elisa', senha: 'senha123' })).status, 401)
  const dona = (await chamar('POST', '/api/entrar', { usuario: 'dona', senha: 'senha123' })).corpo.token
  assert.equal((await chamar('POST', '/api/mesas/entrar', { convite: mesa.convite }, dona)).status, 404, 'a mesa dela sumiu')
})

test('administração: senha, bloqueio, admin, exclusão, cadastro por convite', async () => {
  const adm = (await chamar('POST', '/api/entrar', { usuario: 'dona', senha: 'senha123' })).corpo.token
  const f = await cadastrar('fabio')
  let lista = (await chamar('GET', '/api/admin/usuarios', null, adm)).corpo.usuarios
  assert.ok(lista.find((u) => u.usuario === 'fabio'))

  await chamar('POST', '/api/admin/usuarios/fabio/senha', { nova: 'trocada1' }, adm)
  assert.equal((await chamar('GET', '/api/eu', null, f.token)).status, 401)
  assert.equal((await chamar('POST', '/api/entrar', { usuario: 'fabio', senha: 'trocada1' })).status, 200)

  await chamar('POST', '/api/admin/usuarios/fabio/bloquear', { bloqueado: true }, adm)
  assert.equal((await chamar('POST', '/api/entrar', { usuario: 'fabio', senha: 'trocada1' })).status, 403)
  await chamar('POST', '/api/admin/usuarios/fabio/bloquear', { bloqueado: false }, adm)

  assert.equal((await chamar('POST', '/api/admin/usuarios/dona/admin', { admin: false }, adm)).status, 400, 'precisa de 1 admin')
  assert.equal((await chamar('POST', '/api/admin/usuarios/dona/bloquear', { bloqueado: true }, adm)).status, 400)
  await chamar('POST', '/api/admin/usuarios/fabio/admin', { admin: true }, adm)
  assert.equal((await chamar('POST', '/api/admin/usuarios/dona/admin', { admin: false }, adm)).status, 200)
  const fabioTk = (await chamar('POST', '/api/entrar', { usuario: 'fabio', senha: 'trocada1' })).corpo.token
  await chamar('POST', '/api/admin/usuarios/dona/admin', { admin: true }, fabioTk)

  // cadastro por convite
  await chamar('PUT', '/api/admin/config', { cadastro: 'convite' }, adm)
  assert.equal((await chamar('GET', '/api/saude')).corpo.cadastro, 'convite')
  assert.equal((await chamar('POST', '/api/cadastro', { usuario: 'gil', senha: 'senha123' })).status, 403)
  const { codigo } = (await chamar('POST', '/api/admin/convites', { dias: 3, nota: 'Gil, da mesa de sábado' }, adm)).corpo
  assert.equal((await chamar('POST', '/api/cadastro', { usuario: 'gil', senha: 'senha123', convite: codigo.toLowerCase() })).status, 201)
  assert.equal((await chamar('POST', '/api/cadastro', { usuario: 'hugo', senha: 'senha123', convite: codigo })).status, 403, 'convite vale uma vez')
  const convites = (await chamar('GET', '/api/admin/convites', null, adm)).corpo.convites
  assert.equal(convites.find((c) => c.codigo === codigo).usado_por, 'gil')

  await chamar('PUT', '/api/admin/config', { cadastro: 'fechado' }, adm)
  assert.equal((await chamar('POST', '/api/cadastro', { usuario: 'ivo', senha: 'senha123' })).status, 403)

  assert.equal((await chamar('DELETE', '/api/admin/usuarios/gil', null, adm)).status, 200)
  assert.equal((await chamar('POST', '/api/entrar', { usuario: 'gil', senha: 'senha123' })).status, 401)
})

test('mesa mostra nome de exibição, cor e avatar das pessoas', async () => {
  const adm = (await chamar('POST', '/api/entrar', { usuario: 'dona', senha: 'senha123' })).corpo.token
  await chamar('PATCH', '/api/eu', { nome: 'A Dona da Mesa', cor: '#3b6ea8' }, adm)
  const m = (await chamar('POST', '/api/mesas', { nome: 'Teste' }, adm)).corpo
  assert.deepEqual(m.pessoas.dona, { nome: 'A Dona da Mesa', cor: '#3b6ea8', avatar: null })
  const est = (await chamar('GET', `/api/mesas/${m.id}/estado`, null, adm)).corpo
  assert.equal(est.pessoas.dona.nome, 'A Dona da Mesa')
})

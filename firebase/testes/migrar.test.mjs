// Testes do script de migração (firebase/migrar.mjs).
// A leitura do banco roda em qualquer lugar; a gravação roda nos emuladores:
//   npm run test:migrar   (o CI faz isso em cada PR que mexe em firebase/)
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import { abrirBanco } from '../../servidor/servidor.js'
import { gerarHashSenha } from '../../servidor/comum.js'
import { conflitos, gravar, lerBanco, uidDe } from '../migrar.mjs'

const pasta = mkdtempSync(join(tmpdir(), 'sarp-migrar-'))
after(() => rmSync(pasta, { recursive: true, force: true }))

/** Um banco do servidor antigo com um pouco de tudo. */
function bancoDeExemplo() {
  const db = abrirBanco(join(pasta, `sarp-${Math.random()}.db`))
  const u = db.prepare(`INSERT INTO usuarios (usuario, senha, criado, nome, email, email_confirmado, admin, avatar, avatar_tipo, avatar_versao)
                        VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`)
  u.run('Bia', gerarHashSenha('senha-da-bia'), 'Bia M.', 'bia@exemplo.com', 1, 1, Buffer.from([1, 2, 3]), 'image/png', 7)
  u.run('Caio', gerarHashSenha('senha-do-caio'), '', null, 0, 0, null, null, null)
  const ficha = { ficha: { sistema: 'cybervamp-2277', nome: 'Mara', mesa: 'm0000000000000001' }, atributos: { FOR: 10 }, grade: [[1, 2]] }
  db.prepare("INSERT INTO mesas (id, nome, mestre_id, convite, criada) VALUES ('m0000000000000001', 'Mesa', 1, 'ABC234', 1)").run()
  db.prepare("INSERT INTO membros (mesa_id, usuario_id) VALUES ('m0000000000000001', 1), ('m0000000000000001', 2)").run()
  db.prepare("INSERT INTO fichas (usuario_id, id, atualizada, dados, apagada, mesa_id) VALUES (2, 'f1', 100, ?, 0, 'm0000000000000001')").run(JSON.stringify(ficha))
  db.prepare("INSERT INTO fichas (usuario_id, id, atualizada, dados, apagada) VALUES (2, 'f2', 50, NULL, 1)").run()
  db.prepare(`INSERT INTO rolagens (mesa_id, usuario_id, quando, secreta, dados) VALUES ('m0000000000000001', 2, 10, 0, ?)`)
    .run(JSON.stringify({ personagem: 'Mara', teste: 'Furtividade', nivel: 3, dados: [12], escolhido: 12, grau: 's', grauNome: 'S', modo: 'normal' }))
  db.prepare(`INSERT INTO notas (mesa_id, autor_id, titulo, texto, privada, fixada, criada, atualizada) VALUES ('m0000000000000001', 1, 'Segredo', 'x', 1, 0, 1, 1)`).run()
  db.prepare(`INSERT INTO oficina_itens (id, autor_id, tipo, titulo, descricao, tags, sistema, pacote_id, versao, criado, atualizado)
              VALUES ('abcdefghjk', 1, 'sistema', 'Casa', '', 'regras,casa', NULL, 'casa', 2, 1, 2)`).run()
  db.prepare(`INSERT INTO oficina_versoes (item_id, numero, rotulo, notas, conteudo, criada) VALUES ('abcdefghjk', 1, '1', '', 'pacote:\n  id: casa\n', 1),
              ('abcdefghjk', 2, '2', 'nova', 'pacote:\n  id: casa\n  nome: Casa\n', 2)`).run()
  db.prepare("INSERT INTO oficina_inscricoes (item_id, usuario_id, criada) VALUES ('abcdefghjk', 2, 3)").run()
  db.prepare("INSERT INTO oficina_avaliacoes (item_id, usuario_id, nota) VALUES ('abcdefghjk', 2, 4)").run()
  db.prepare("INSERT INTO config (chave, valor) VALUES ('cadastro', 'convite')").run()
  return db
}

describe('leitura do banco antigo', () => {
  test('monta contas, fichas, mesas e Oficina', () => {
    const d = lerBanco(bancoDeExemplo())
    const [bia, caio] = d.contas
    assert.equal(bia.uid, uidDe(1))
    assert.deepEqual([bia.email, bia.provisorio, bia.emailConfirmado, bia.conta.admin], ['bia@exemplo.com', false, true, true])
    assert.deepEqual([caio.email, caio.provisorio], ['caio@sem-email.sarp', true])
    assert.equal(bia.perfil.avatar, 7)
    assert.equal(bia.avatar.dados, Buffer.from([1, 2, 3]).toString('base64'))
    assert.equal(bia.sal.length, 16)
    assert.equal(bia.hash.length, 64)

    const f1 = d.fichas.find((f) => f.id === 'f1')
    assert.equal(f1.doc.mesa, 'm0000000000000001')
    assert.deepEqual(f1.doc.dados.grade, [{ $lista: [1, 2] }])   // lista dentro de lista, pelo codec
    assert.equal(d.fichas.find((f) => f.id === 'f2').doc.apagada, true)

    const [m] = d.mesas
    assert.equal(m.doc.mestre, uidDe(1))
    assert.deepEqual(m.membros.map((x) => x.usuario), ['Bia', 'Caio'])
    assert.equal(m.rolagens[0].doc.autor, uidDe(2))
    assert.equal(m.notas[0].doc.privada, true)

    const [item] = d.oficina
    assert.deepEqual([item.doc.versao, item.doc.rotulo, item.doc.inscritos, item.doc.notaSoma, item.doc.notaN], [2, '2', 1, 4, 1])
    assert.deepEqual(item.doc.historico.map((h) => h.numero), [1, 2])
    assert.equal(d.pacotesOficina.get('casa'), uidDe(1))
    assert.equal(d.cadastro, 'convite')
  })
})

describe('gravação no Firebase (emuladores)', { skip: !process.env.FIRESTORE_EMULATOR_HOST }, () => {
  let auth, fs, cliente
  before(async () => {
    const { initializeApp } = await import('firebase-admin/app')
    const { getAuth } = await import('firebase-admin/auth')
    const { getFirestore } = await import('firebase-admin/firestore')
    const app = initializeApp({ projectId: 'demo-sarp' })
    auth = getAuth(app); fs = getFirestore(app)
    const c = await import('firebase/app')
    const a = await import('firebase/auth')
    const ca = a.getAuth(c.initializeApp({ apiKey: 'demo', projectId: 'demo-sarp' }, 'cliente'))
    a.connectAuthEmulator(ca, `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`, { disableWarnings: true })
    cliente = { entrar: (e, s) => a.signInWithEmailAndPassword(ca, e, s), sair: () => a.signOut(ca) }
  })

  test('copia tudo, e as senhas de antes continuam valendo', async () => {
    const d = lerBanco(bancoDeExemplo())
    assert.deepEqual(await conflitos(d, auth, fs), [])
    const { falhas } = await gravar(d, auth, fs, () => {})
    assert.equal(falhas, 0)

    const { user } = await cliente.entrar('bia@exemplo.com', 'senha-da-bia')
    assert.equal(user.uid, uidDe(1))
    await cliente.sair()
    await assert.rejects(cliente.entrar('bia@exemplo.com', 'errada'))
    assert.equal((await cliente.entrar('caio@sem-email.sarp', 'senha-do-caio')).user.uid, uidDe(2))
    await cliente.sair()

    assert.deepEqual((await fs.doc(`nomes/caio`).get()).data(), { uid: uidDe(2) })
    assert.equal((await fs.doc(`contas/${uidDe(1)}`).get()).data().admin, true)
    assert.equal((await fs.doc(`fichas/${uidDe(2)}/lista/f1`).get()).data().mesa, 'm0000000000000001')
    assert.deepEqual((await fs.doc(`mesas/m0000000000000001/membros/${uidDe(2)}`).get()).data(), { uid: uidDe(2), usuario: 'Caio' })
    assert.equal((await fs.doc('convitesMesa/ABC234').get()).data().mesa, 'm0000000000000001')
    assert.equal((await fs.doc('oficina/abcdefghjk/versoes/2').get()).data().conteudo, 'pacote:\n  id: casa\n  nome: Casa\n')
    assert.equal((await fs.doc('config/geral').get()).data().cadastro, 'convite')

    // de novo: não estraga nada, e os logins não são reimportados
    assert.equal((await gravar(d, auth, fs, () => {})).falhas, 0)
    assert.equal((await cliente.entrar('bia@exemplo.com', 'senha-da-bia')).user.uid, uidDe(1))
    await cliente.sair()
  })

  test('para antes se o nome ou o e-mail já é de outra conta na nuvem', async () => {
    const d = lerBanco(bancoDeExemplo())
    await auth.createUser({ uid: 'teste', email: 'outra-bia@exemplo.com', password: 'qualquer1' })
    await fs.doc('nomes/bia').set({ uid: 'teste' })
    const p = await conflitos(d, auth, fs)
    assert.ok(p.some((x) => x.includes('"Bia"')))
  })
})

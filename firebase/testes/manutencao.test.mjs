// Testes da manutenção diária (firebase/manutencao.mjs), no emulador: `npm test` dentro de firebase/.
import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { deleteApp, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { manutencao } from '../manutencao.mjs'

const PROJETO = 'demo-sarp'
const DIA = 24 * 60 * 60 * 1000
const AGORA = Date.UTC(2027, 0, 31)
let app, db

before(() => {
  app = initializeApp({ projectId: PROJETO }, 'manutencao')
  db = getFirestore(app)
})
after(() => deleteApp(app))
beforeEach(async () => {
  const host = process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080'
  await fetch(`http://${host}/emulator/v1/projects/${PROJETO}/databases/(default)/documents`, { method: 'DELETE' })
})

async function imagem(mesa, id, dias, extra = {}) {
  const ref = db.doc(`mesas/${mesa}/anexos/${id}`)
  await ref.set({ id, autor: 'caio', mensagem: 1, tipo: 'image/png', bytes: 3000, pedacos: 2, largura: 10, altura: 10,
    quando: AGORA - dias * DIA, ...extra })
  await ref.collection('pedacos').doc('0').set({ dados: 'QUFB' })
  await ref.collection('pedacos').doc('1').set({ dados: 'QkJC' })
}
const existe = async (caminho) => (await db.doc(caminho).get()).exists

test('apaga as imagens com mais de 30 dias, com os pedaços; guarda as novas e as fixadas', async () => {
  await imagem('m1', 'velha', 31)
  await imagem('m1', 'nova', 29)
  await imagem('m2', 'fixada', 90, { fixa: true })
  await db.doc('mesas/m1/mensagens/1').set({ id: 1, autor: 'caio', canal: 'mesa', texto: '', quando: 1, imagens: [{ id: 'velha' }] })

  const r = await manutencao(db, AGORA)

  assert.equal(r.apagadasHoje, 1)
  assert.equal(r.bytesApagadosHoje, 3000)
  assert.equal(await existe('mesas/m1/anexos/velha'), false)
  assert.equal(await existe('mesas/m1/anexos/velha/pedacos/0'), false)
  assert.equal(await existe('mesas/m1/anexos/velha/pedacos/1'), false)
  assert.equal(await existe('mesas/m1/anexos/nova/pedacos/0'), true)
  assert.equal(await existe('mesas/m2/anexos/fixada'), true)
  assert.equal(await existe('mesas/m1/mensagens/1'), true)          // a mensagem fica
})

test('conta o uso e grava em config/uso', async () => {
  await imagem('m1', 'a', 1)
  await imagem('m1', 'b', 2, { fixa: true })
  await db.doc('contas/caio').set({ admin: false })
  await db.doc('mesas/m1').set({ nome: 'Mesa', mestre: 'bia' })
  await db.doc('fichas/caio/lista/f1').set({ atualizada: 1 })
  await db.doc('fichas/bia/lista/f2').set({ atualizada: 1 })

  await manutencao(db, AGORA)
  const uso = (await db.doc('config/uso').get()).data()

  assert.equal(uso.imagens, 2)
  assert.equal(uso.imagensFixadas, 1)
  assert.equal(uso.bytesImagens, 6000)
  assert.equal(uso.bytesImagensGuardados, 8000)
  assert.equal(uso.contas, 1)
  assert.equal(uso.mesas, 1)
  assert.equal(uso.fichas, 2)
  assert.equal(uso.cotaBytes, 1024 ** 3)
  assert.equal(uso.atualizado, AGORA)
})

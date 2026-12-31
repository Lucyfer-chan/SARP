// Testes das regras de segurança do Firestore (firebase/firestore.rules).
// Rodam no emulador: `npm test` dentro de firebase/ (o CI faz isso em cada PR).
import { readFileSync } from 'node:fs'
import { after, before, beforeEach, describe, test } from 'node:test'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { collectionGroup, deleteDoc, doc, getDoc, getDocs, collection, orderBy, limit, query, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore'

let env
before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-sarp',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 },
  })
})
after(() => env?.cleanup())
beforeEach(() => env.clearFirestore())

const db = (uid) => (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).firestore()
// grava sem regras (o estado inicial de cada teste)
const semRegras = (fn) => env.withSecurityRulesDisabled((ctx) => fn(ctx.firestore()))
const agora = () => Date.now()

/** Contas prontas: ana (admin), bia, caio, e as que o teste pedir bloqueadas. */
async function contas({ bloqueados = [] } = {}) {
  await semRegras(async (d) => {
    for (const [uid, adm] of [['ana', true], ['bia', false], ['caio', false], ['davi', false]]) {
      await setDoc(doc(d, 'contas', uid), { email: `${uid}@x.com`, admin: adm, bloqueado: bloqueados.includes(uid) })
      await setDoc(doc(d, 'perfis', uid), { usuario: uid, nome: uid })
      await setDoc(doc(d, 'nomes', uid), { uid })
    }
  })
}

/** Mesa "m1" com a bia de Mestre e o caio de jogador (código ABC234). */
async function mesa() {
  await semRegras(async (d) => {
    await setDoc(doc(d, 'mesas', 'm1'), { nome: 'Mesa', mestre: 'bia', convite: 'ABC234', criada: 1 })
    await setDoc(doc(d, 'convitesMesa', 'ABC234'), { mesa: 'm1' })
    await setDoc(doc(d, 'mesas/m1/membros', 'bia'), { uid: 'bia', usuario: 'bia', entrou: 1 })
    await setDoc(doc(d, 'mesas/m1/membros', 'caio'), { uid: 'caio', usuario: 'caio', entrou: 1 })
  })
}

const ficha = (extra = {}) => ({ dados: { ficha: { sistema: 'cybervamp-2277', nome: 'Mara' }, atributos: { FOR: 10 }, estado: {} },
  atualizada: 100, apagada: false, mesa: null, ...extra })

// ---------------------------------------------------------------------
describe('cadastro e contas', () => {
  const cadastro = (d, uid, nome, extra = {}) => {
    const b = writeBatch(d)
    b.set(doc(d, 'contas', uid), { email: `${uid}@x.com`, admin: false, bloqueado: false, ...extra })
    b.set(doc(d, 'perfis', uid), { usuario: nome, nome })
    b.set(doc(d, 'nomes', nome.toLowerCase()), { uid })
    return b
  }

  test('cadastro aberto: conta, perfil e nome num lote só', async () => {
    await assertSucceeds(cadastro(db('eva'), 'eva', 'Eva').commit())
  })
  test('ninguém se cria como admin nem bloqueado', async () => {
    await assertFails(setDoc(doc(db('eva'), 'contas', 'eva'), { email: 'e@x.com', admin: true, bloqueado: false }))
  })
  test('nome de usuário já usado é recusado', async () => {
    await contas()
    await assertFails(cadastro(db('eva'), 'eva', 'Bia').commit())
  })
  test('reservar nome sem o perfil é recusado', async () => {
    await semRegras((d) => setDoc(doc(d, 'contas', 'eva'), { email: 'e@x.com', admin: false, bloqueado: false }))
    await assertFails(setDoc(doc(db('eva'), 'nomes', 'livre'), { uid: 'eva' }))
  })
  test('cadastro por convite: sem convite não entra; com convite válido entra uma vez', async () => {
    await semRegras(async (d) => {
      await setDoc(doc(d, 'config', 'geral'), { cadastro: 'convite' })
      await setDoc(doc(d, 'convites', 'CV1'), { criado: 1, expira: agora() + 3600e3, usadoPor: null })
      await setDoc(doc(d, 'convites', 'VELHO'), { criado: 1, expira: agora() - 1000, usadoPor: null })
    })
    await assertFails(cadastro(db('eva'), 'eva', 'Eva').commit())
    const com = (uid, nome, codigo) => {
      const d = db(uid)
      const b = cadastro(d, uid, nome, { convite: codigo })
      b.update(doc(d, 'convites', codigo), { usadoPor: uid })
      return b.commit()
    }
    await assertFails(com('eva', 'Eva', 'VELHO'))
    await assertSucceeds(com('eva', 'Eva', 'CV1'))
    await assertFails(com('gil', 'Gil', 'CV1'))      // já usado
  })
  test('cadastro fechado: ninguém entra', async () => {
    await semRegras((d) => setDoc(doc(d, 'config', 'geral'), { cadastro: 'fechado' }))
    await assertFails(cadastro(db('eva'), 'eva', 'Eva').commit())
  })
  test('perfis são públicos para quem está logado; contas, não', async () => {
    await contas()
    await assertSucceeds(getDoc(doc(db('bia'), 'perfis', 'caio')))
    await assertFails(getDoc(doc(db(null), 'perfis', 'caio')))
    await assertFails(getDoc(doc(db('bia'), 'contas', 'caio')))
    await assertSucceeds(getDoc(doc(db('caio'), 'contas', 'caio')))
    await assertSucceeds(getDoc(doc(db('ana'), 'contas', 'caio')))   // admin
  })
  test('ninguém se faz admin; a administração bloqueia os outros, não a si', async () => {
    await contas()
    await assertFails(updateDoc(doc(db('bia'), 'contas', 'bia'), { admin: true }))
    await assertSucceeds(updateDoc(doc(db('bia'), 'contas', 'bia'), { email: 'nova@x.com' }))
    await assertSucceeds(updateDoc(doc(db('ana'), 'contas', 'bia'), { bloqueado: true }))
    await assertFails(updateDoc(doc(db('ana'), 'contas', 'ana'), { admin: false }))
    await assertFails(updateDoc(doc(db('caio'), 'contas', 'bia'), { bloqueado: false }))
  })
  test('o nome de usuário não muda; o nome de exibição sim', async () => {
    await contas()
    await assertFails(updateDoc(doc(db('bia'), 'perfis', 'bia'), { usuario: 'outra' }))
    await assertSucceeds(updateDoc(doc(db('bia'), 'perfis', 'bia'), { nome: 'Bia Lobo', cor: '#aa0000' }))
  })
  test('perfil: pronomes, bio e até 3 destaques bem formados', async () => {
    await contas()
    const ref = doc(db('bia'), 'perfis', 'bia')
    const d = (n, extra = {}) => ({ tipo: 'personagem', titulo: `Mara ${n}`, detalhe: 'Cybervamp 2277', origem: `ficha:${n}`, oficina: null, ...extra })
    await assertSucceeds(updateDoc(ref, { pronomes: 'ela/dela', bio: 'Mestra de terror 🧛\nSábados à noite.',
      destaques: [d(1), d(2, { tipo: 'mapa', oficina: 'abc123' }), d(3, { tipo: 'modulo' })] }))
    await assertFails(updateDoc(ref, { destaques: [d(1), d(2), d(3), d(4)] }))
    await assertFails(updateDoc(ref, { destaques: [d(1, { tipo: 'npc' })] }))
    await assertFails(updateDoc(ref, { destaques: [d(1, { titulo: '' })] }))
    await assertFails(updateDoc(ref, { destaques: [d(1, { extra: 1 })] }))
    await assertFails(updateDoc(ref, { destaques: 'muitos' }))
    await assertSucceeds(updateDoc(ref, { destaques: [d(1, { imagem: 'data:image/webp;base64,UklGRg==' })] }))
    await assertFails(updateDoc(ref, { destaques: [d(1, { imagem: 'https://exemplo.com/x.png' })] }))
    await assertFails(updateDoc(ref, { destaques: [d(1, { imagem: 'data:image/png;base64,' + 'A'.repeat(20000) })] }))
    await assertFails(updateDoc(ref, { bio: 'x'.repeat(1001) }))
    await assertFails(updateDoc(doc(db('caio'), 'perfis', 'bia'), { bio: 'invasão' }))
  })
  test('conta bloqueada não grava nada', async () => {
    await contas({ bloqueados: ['caio'] })
    await assertFails(setDoc(doc(db('caio'), 'fichas/caio/lista', 'f1'), ficha()))
  })
  test('só a administração muda o modo de cadastro', async () => {
    await contas()
    await assertSucceeds(getDoc(doc(db(null), 'config', 'geral')))
    await assertFails(setDoc(doc(db('bia'), 'config', 'geral'), { cadastro: 'aberto' }))
    await assertSucceeds(setDoc(doc(db('ana'), 'config', 'geral'), { cadastro: 'convite' }))
    await assertFails(setDoc(doc(db('ana'), 'config', 'geral'), { cadastro: 'qualquer' }))
  })
})

// ---------------------------------------------------------------------
describe('fichas', () => {
  test('o dono lê e grava; os outros não', async () => {
    await contas()
    await assertSucceeds(setDoc(doc(db('caio'), 'fichas/caio/lista', 'f1'), ficha()))
    await assertSucceeds(getDoc(doc(db('caio'), 'fichas/caio/lista', 'f1')))
    await assertFails(getDoc(doc(db('bia'), 'fichas/caio/lista', 'f1')))
    await assertFails(setDoc(doc(db('bia'), 'fichas/caio/lista', 'f2'), ficha()))
  })
  test('a versão mais velha não sobrescreve a mais nova', async () => {
    await contas()
    await semRegras((d) => setDoc(doc(d, 'fichas/caio/lista', 'f1'), ficha({ atualizada: 500 })))
    await assertFails(setDoc(doc(db('caio'), 'fichas/caio/lista', 'f1'), ficha({ atualizada: 400 })))
    await assertSucceeds(setDoc(doc(db('caio'), 'fichas/caio/lista', 'f1'), ficha({ atualizada: 600 })))
  })
  test('a ficha só entra numa mesa de que o dono é membro', async () => {
    await contas(); await mesa()
    await assertSucceeds(setDoc(doc(db('caio'), 'fichas/caio/lista', 'f1'), ficha({ mesa: 'm1' })))
    await assertFails(setDoc(doc(db('davi'), 'fichas/davi/lista', 'f1'), ficha({ mesa: 'm1' })))
  })
  test('o Mestre lê as fichas da mesa e muda só o estado', async () => {
    await contas(); await mesa()
    await semRegras(async (d) => {
      await setDoc(doc(d, 'mesas/m1/membros', 'davi'), { uid: 'davi', usuario: 'davi', entrou: 1 })
      await setDoc(doc(d, 'fichas/caio/lista', 'f1'), ficha({ mesa: 'm1' }))
    })
    await assertSucceeds(getDoc(doc(db('bia'), 'fichas/caio/lista', 'f1')))
    await assertFails(getDoc(doc(db('davi'), 'fichas/caio/lista', 'f1')))          // outro jogador
    const ref = doc(db('bia'), 'fichas/caio/lista', 'f1')
    await assertSucceeds(updateDoc(ref, { 'dados.estado': { dano: { tronco: 300 } }, atualizada: 101 }))
    await assertFails(updateDoc(ref, { 'dados.atributos': { FOR: 25 }, atualizada: 102 }))
    await assertFails(updateDoc(ref, { 'dados.estado': {}, atualizada: 50 }))      // mais velha
    await assertSucceeds(updateDoc(ref, { mesa: null, atualizada: 103 }))           // tira da mesa
  })
  test('o Mestre muda a ficha inteira, marcando mestre_em; a ficha continua na mesa', async () => {
    await contas(); await mesa()
    await semRegras(async (d) => {
      await setDoc(doc(d, 'mesas/m1/membros', 'davi'), { uid: 'davi', usuario: 'davi', entrou: 1 })
      await setDoc(doc(d, 'fichas/caio/lista', 'f1'), ficha({ mesa: 'm1', dados: { ficha: { sistema: 'cybervamp-2277', nome: 'Mara', mesa: 'm1' }, atributos: { FOR: 10 }, estado: {} } }))
      await setDoc(doc(d, 'fichas/caio/lista', 'f2'), ficha())                     // fora da mesa
    })
    const ref = doc(db('bia'), 'fichas/caio/lista', 'f1')
    const nova = (extra = {}) => ({ ficha: { sistema: 'cybervamp-2277', nome: 'Mara Lobo', mesa: 'm1' }, atributos: { FOR: 12 }, estado: {}, ...extra })
    await assertSucceeds(updateDoc(ref, { dados: nova(), atualizada: 110, mestre_em: 110 }))
    await assertFails(updateDoc(ref, { dados: nova({ atributos: { FOR: 14 } }), atualizada: 111 }))   // sem a marca (mudando além do estado)
    await assertFails(updateDoc(ref, { dados: nova({ atributos: { FOR: 14 } }), atualizada: 112, mestre_em: 100 }))   // marca diferente
    await assertFails(updateDoc(ref, { dados: nova({ atributos: { FOR: 14 } }), atualizada: 50, mestre_em: 50 }))     // mais velha
    await assertFails(updateDoc(ref, { dados: nova({ ficha: { sistema: 'cybervamp-2277', nome: 'X', mesa: 'outra' } }), atualizada: 113, mestre_em: 113 }))
    await assertFails(updateDoc(ref, { dados: nova({ ficha: { nome: 'Sem sistema', mesa: 'm1' } }), atualizada: 114, mestre_em: 114 }))
    await assertFails(updateDoc(ref, { dados: nova(), atualizada: 115, mestre_em: 115, mesa: 'outra' }))
    await assertFails(updateDoc(doc(db('davi'), 'fichas/caio/lista', 'f1'), { dados: nova(), atualizada: 116, mestre_em: 116 }))   // outro jogador
    await assertFails(updateDoc(doc(db('bia'), 'fichas/caio/lista', 'f2'), { dados: nova(), atualizada: 117, mestre_em: 117 }))    // ficha fora da mesa
    // o dono grava por cima (a marca some) e continua podendo
    await assertSucceeds(setDoc(doc(db('caio'), 'fichas/caio/lista', 'f1'), ficha({ mesa: 'm1', atualizada: 120 })))
  })
  test('o Mestre tira a ficha da mesa, sem mudar mais nada nela', async () => {
    await contas(); await mesa()
    const dados = { ficha: { sistema: 'cybervamp-2277', nome: 'Mara', mesa: 'm1' }, atributos: { FOR: 10 }, estado: {} }
    await semRegras((d) => setDoc(doc(d, 'fichas/caio/lista', 'f1'), ficha({ mesa: 'm1', dados })))
    const ref = doc(db('bia'), 'fichas/caio/lista', 'f1')
    const fora = { ...dados, ficha: { sistema: 'cybervamp-2277', nome: 'Mara' } }
    await assertFails(updateDoc(ref, { dados: { ...fora, atributos: { FOR: 1 } }, mesa: null, atualizada: 110, mestre_em: 110 }))
    await assertFails(updateDoc(ref, { dados: { ...fora, ficha: { ...fora.ficha, nome: 'Outra' } }, mesa: null, atualizada: 110, mestre_em: 110 }))
    await assertFails(updateDoc(ref, { dados, mesa: null, atualizada: 110, mestre_em: 110 }))            // a ficha ainda diz que está na mesa
    await assertFails(updateDoc(ref, { dados: fora, mesa: null, atualizada: 110, mestre_em: 109 }))
    await assertSucceeds(updateDoc(ref, { dados: fora, mesa: null, atualizada: 110, mestre_em: 110 }))
    await assertFails(getDoc(ref))                                                                        // já não é da mesa dele
  })
  test('ficha apagada pode ficar sem dados (marca de apagada)', async () => {
    await contas()
    await assertSucceeds(setDoc(doc(db('caio'), 'fichas/caio/lista', 'f1'), { dados: null, atualizada: 9, apagada: true, mesa: null }))
    await assertFails(setDoc(doc(db('caio'), 'fichas/caio/lista', 'f2'), { dados: {}, atualizada: 9, apagada: false, mesa: null }))
  })
})

// ---------------------------------------------------------------------
describe('mesas', () => {
  test('criar a mesa: mesa, Mestre como membro e código, num lote', async () => {
    await contas()
    const d = db('bia')
    const b = writeBatch(d)
    b.set(doc(d, 'mesas', 'mx'), { nome: 'Nova', mestre: 'bia', convite: 'XYZ789', criada: 1 })
    b.set(doc(d, 'mesas/mx/membros', 'bia'), { uid: 'bia', usuario: 'bia', entrou: 1 })
    b.set(doc(d, 'convitesMesa', 'XYZ789'), { mesa: 'mx' })
    await assertSucceeds(b.commit())
    await assertFails(getDoc(doc(db('caio'), 'mesas', 'mx')))
  })
  test('ninguém cria mesa em nome de outro', async () => {
    await contas()
    const d = db('caio')
    const b = writeBatch(d)
    b.set(doc(d, 'mesas', 'mx'), { nome: 'Nova', mestre: 'bia', convite: 'XYZ789', criada: 1 })
    b.set(doc(d, 'mesas/mx/membros', 'caio'), { uid: 'caio', usuario: 'caio', entrou: 1 })
    b.set(doc(d, 'convitesMesa', 'XYZ789'), { mesa: 'mx' })
    await assertFails(b.commit())
  })
  test('entrar com o código certo; com o errado, não', async () => {
    await contas(); await mesa()
    const d = db('davi')
    await assertSucceeds(getDoc(doc(d, 'convitesMesa', 'ABC234')))
    await assertFails(getDocs(collection(d, 'convitesMesa')))                      // não lista os códigos
    await assertFails(setDoc(doc(d, 'mesas/m1/membros', 'davi'), { uid: 'davi', usuario: 'davi', entrou: 1, convite: 'ERRADO' }))
    await assertSucceeds(setDoc(doc(d, 'mesas/m1/membros', 'davi'), { uid: 'davi', usuario: 'davi', entrou: 1, convite: 'ABC234' }))
    await assertSucceeds(getDoc(doc(d, 'mesas', 'm1')))
  })
  test('o jogador sai; o Mestre não sai, mas tira os outros', async () => {
    await contas(); await mesa()
    await semRegras((d) => setDoc(doc(d, 'mesas/m1/membros', 'davi'), { uid: 'davi', usuario: 'davi', entrou: 1 }))
    await assertSucceeds(deleteDoc(doc(db('caio'), 'mesas/m1/membros', 'caio')))
    await assertFails(deleteDoc(doc(db('bia'), 'mesas/m1/membros', 'bia')))
    await assertFails(deleteDoc(doc(db('davi'), 'mesas/m1/membros', 'bia')))
    await assertSucceeds(deleteDoc(doc(db('bia'), 'mesas/m1/membros', 'davi')))
  })
  test('encontros preparados: só o Mestre lê e grava', async () => {
    await contas(); await mesa()
    const e = { nome: 'Emboscada', nota: '', mapa: null, grupos: [{ tipo: 'modelo', sistema: 'x', origem: 'capanga', nome: 'Capanga', qtd: 3 }], criado: 1, atualizado: 1 }
    const ref = (u, id = 'e1') => doc(db(u), 'mesas/m1/encontros', id)
    await assertSucceeds(setDoc(ref('bia'), e))
    await assertSucceeds(getDocs(collection(db('bia'), 'mesas/m1/encontros')))
    await assertFails(getDoc(ref('caio')))
    await assertFails(getDocs(collection(db('caio'), 'mesas/m1/encontros')))
    await assertFails(setDoc(ref('caio', 'e2'), e))
    await assertFails(setDoc(ref('bia'), { ...e, grupos: [] }))
    await assertFails(setDoc(ref('bia'), { ...e, grupos: Array(13).fill(e.grupos[0]) }))
    await assertFails(setDoc(ref('bia'), { ...e, nome: '' }))
    await assertFails(deleteDoc(ref('caio')))
    await assertSucceeds(deleteDoc(ref('bia')))
  })
  test('resumo dos personagens: o Mestre grava, quem é da mesa lê; NPC nunca leva números', async () => {
    await contas(); await mesa()
    const r = { dono: 'caio', npc: false, nome: 'Mara', origem: 'Mortal', retrato: null, estado: 'ferido', saude: [{ nome: 'Tronco', atual: 5, base: 10 }], energia: { atual: 3, maxima: 9 } }
    const ref = (u, id = 'caio~f1') => doc(db(u), 'mesas/m1/resumos', id)
    await assertSucceeds(setDoc(ref('bia'), r))
    await assertSucceeds(getDocs(collection(db('caio'), 'mesas/m1/resumos')))
    await assertFails(getDoc(ref('davi')))                               // não é da mesa
    await assertFails(setDoc(ref('caio'), { ...r, estado: 'ileso' }))    // nem o dono muda o próprio
    await assertFails(setDoc(ref('bia'), { ...r, senha: 1 }))
    await assertFails(setDoc(ref('bia', 'bia~n1'), { ...r, npc: true }))
    const { saude, energia, ...npc } = r
    await assertSucceeds(setDoc(ref('bia', 'bia~n1'), { ...npc, npc: true }))
    await assertFails(deleteDoc(ref('caio')))
    await assertSucceeds(deleteDoc(ref('bia')))
    await assertFails(updateDoc(doc(db('bia'), 'mesas', 'm1'), { resumo: 'tudo' }))
    await assertFails(updateDoc(doc(db('caio'), 'mesas', 'm1'), { resumo: 'numeros' }))
    await assertSucceeds(updateDoc(doc(db('bia'), 'mesas', 'm1'), { resumo: 'numeros' }))
  })
  test('agenda: só o Mestre marca a sessão; cada um responde por si, e só para a sessão marcada', async () => {
    await contas(); await mesa()
    const s = { id: 5, quando: 2000, nota: 'Online, pelo Discord' }
    const eu = (u) => doc(db(u), 'mesas/m1/membros', u)
    await assertFails(updateDoc(eu('caio'), { presenca: { sessao: 5, resposta: 'sim' } }))        // nada marcado ainda
    await assertFails(updateDoc(doc(db('caio'), 'mesas', 'm1'), { sessao: s }))
    await assertFails(updateDoc(doc(db('bia'), 'mesas', 'm1'), { sessao: { ...s, extra: 1 } }))
    await assertFails(updateDoc(doc(db('bia'), 'mesas', 'm1'), { sessao: { ...s, nota: 'x'.repeat(201) } }))
    await assertSucceeds(updateDoc(doc(db('bia'), 'mesas', 'm1'), { sessao: s }))
    await assertSucceeds(updateDoc(eu('caio'), { presenca: { sessao: 5, resposta: 'sim' } }))
    await assertSucceeds(updateDoc(eu('caio'), { presenca: { sessao: 5, resposta: 'nao' } }))
    await assertFails(updateDoc(eu('caio'), { presenca: { sessao: 4, resposta: 'sim' } }))
    await assertFails(updateDoc(eu('caio'), { presenca: { sessao: 5, resposta: 'claro' } }))
    await assertFails(updateDoc(eu('caio'), { usuario: 'bia' }))
    await assertFails(updateDoc(doc(db('bia'), 'mesas/m1/membros', 'caio'), { presenca: { sessao: 5, resposta: 'sim' } }))
    await assertFails(updateDoc(doc(db('davi'), 'mesas/m1/membros', 'caio'), { presenca: { sessao: 5, resposta: 'sim' } }))
    await assertSucceeds(updateDoc(doc(db('bia'), 'mesas', 'm1'), { sessao: null }))
  })
  test('só o Mestre muda a mesa e o combate', async () => {
    await contas(); await mesa()
    await assertFails(updateDoc(doc(db('caio'), 'mesas', 'm1'), { nome: 'Minha' }))
    await assertSucceeds(updateDoc(doc(db('bia'), 'mesas', 'm1'), { nome: 'Outra' }))
    await assertFails(updateDoc(doc(db('bia'), 'mesas', 'm1'), { mestre: 'caio' }))
    await assertSucceeds(setDoc(doc(db('bia'), 'mesas/m1/combate', 'atual'), { rodada: 1, vez: 0, ordem: [] }))
    await assertFails(setDoc(doc(db('caio'), 'mesas/m1/combate', 'atual'), { rodada: 2, vez: 0, ordem: [] }))
    await assertSucceeds(getDoc(doc(db('caio'), 'mesas/m1/combate', 'atual')))
  })
  test('rolagens: secretas só do Mestre; o jogador não as vê', async () => {
    await contas(); await mesa()
    const rol = (autor, secreta) => ({ autor, secreta, quando: 10, teste: 'Combate', dados: [12], escolhido: 12 })
    await assertSucceeds(setDoc(doc(db('caio'), 'mesas/m1/rolagens', 'r1'), rol('caio', false)))
    await assertFails(setDoc(doc(db('caio'), 'mesas/m1/rolagens', 'r2'), rol('caio', true)))
    await assertFails(setDoc(doc(db('caio'), 'mesas/m1/rolagens', 'r3'), rol('bia', false)))
    await assertSucceeds(setDoc(doc(db('bia'), 'mesas/m1/rolagens', 'r4'), rol('bia', true)))
    await assertFails(getDoc(doc(db('caio'), 'mesas/m1/rolagens', 'r4')))
    await assertSucceeds(getDoc(doc(db('bia'), 'mesas/m1/rolagens', 'r1')))
    // as consultas que o app faz
    await assertSucceeds(getDocs(query(collection(db('caio'), 'mesas/m1/rolagens'), where('secreta', '==', false))))
    await assertSucceeds(getDocs(query(collection(db('caio'), 'mesas/m1/rolagens'), where('autor', '==', 'caio'))))
    await assertFails(getDocs(collection(db('caio'), 'mesas/m1/rolagens')))
    await assertSucceeds(getDocs(collection(db('bia'), 'mesas/m1/rolagens')))
    await assertFails(getDocs(collection(db('davi'), 'mesas/m1/rolagens')))       // não é da mesa
  })
  test('diário: notas privadas só do Mestre; mudar, só quem escreveu ou o Mestre', async () => {
    await contas(); await mesa()
    const nota = (autor, privada) => ({ autor, privada, titulo: 'T', texto: 'x', fixada: false, criada: 1, atualizada: 1 })
    await assertFails(setDoc(doc(db('caio'), 'mesas/m1/notas', 'n1'), nota('caio', true)))
    await assertSucceeds(setDoc(doc(db('caio'), 'mesas/m1/notas', 'n2'), nota('caio', false)))
    await assertSucceeds(setDoc(doc(db('bia'), 'mesas/m1/notas', 'n3'), nota('bia', true)))
    await assertFails(getDoc(doc(db('caio'), 'mesas/m1/notas', 'n3')))
    await assertSucceeds(getDocs(query(collection(db('caio'), 'mesas/m1/notas'), where('privada', '==', false))))
    await assertSucceeds(updateDoc(doc(db('bia'), 'mesas/m1/notas', 'n2'), { texto: 'editada pelo Mestre' }))
    await semRegras((d) => setDoc(doc(d, 'mesas/m1/membros', 'davi'), { uid: 'davi', usuario: 'davi', entrou: 1 }))
    await assertFails(updateDoc(doc(db('davi'), 'mesas/m1/notas', 'n2'), { texto: 'não é minha' }))
    await assertFails(updateDoc(doc(db('caio'), 'mesas/m1/notas', 'n2'), { privada: true }))
    await assertSucceeds(deleteDoc(doc(db('caio'), 'mesas/m1/notas', 'n2')))
  })
  test('pacotes da mesa: todos leem, o Mestre grava', async () => {
    await contas(); await mesa()
    await assertSucceeds(setDoc(doc(db('bia'), 'mesas/m1/pacotes', 'casa'), { nome: 'Casa', texto: 'x: 1', atualizado: 1 }))
    await assertFails(setDoc(doc(db('caio'), 'mesas/m1/pacotes', 'casa'), { nome: 'Casa', texto: 'x: 2', atualizado: 2 }))
    await assertSucceeds(getDoc(doc(db('caio'), 'mesas/m1/pacotes', 'casa')))
  })
  test('membro: uid e usuario têm de ser os da própria pessoa', async () => {
    await contas(); await mesa()
    const d = db('davi')
    await assertFails(setDoc(doc(d, 'mesas/m1/membros', 'davi'), { uid: 'davi', usuario: 'ana', convite: 'ABC234' }))
    await assertFails(setDoc(doc(d, 'mesas/m1/membros', 'davi'), { uid: 'bia', usuario: 'davi', convite: 'ABC234' }))
    await assertSucceeds(setDoc(doc(d, 'mesas/m1/membros', 'davi'), { uid: 'davi', usuario: 'davi', convite: 'ABC234' }))
  })
  test('as minhas mesas: consulta em todos os membros com o meu uid', async () => {
    await contas(); await mesa()
    await assertSucceeds(getDocs(query(collectionGroup(db('caio'), 'membros'), where('uid', '==', 'caio'))))
    await assertFails(getDocs(query(collectionGroup(db('caio'), 'membros'), where('uid', '==', 'bia'))))
    await assertFails(getDocs(collectionGroup(db('caio'), 'membros')))
  })
  test('o Mestre consulta as fichas da mesa; o jogador, não', async () => {
    await contas(); await mesa()
    await semRegras((d) => setDoc(doc(d, 'fichas/caio/lista', 'f1'), ficha({ mesa: 'm1' })))
    await assertSucceeds(getDocs(query(collectionGroup(db('bia'), 'lista'), where('mesa', '==', 'm1'))))
    await assertFails(getDocs(query(collectionGroup(db('caio'), 'lista'), where('mesa', '==', 'm1'))))
    await assertFails(getDocs(query(collectionGroup(db('davi'), 'lista'), where('mesa', '==', 'm1'))))
  })
  test('rolagens: as consultas da tela da mesa', async () => {
    await contas(); await mesa()
    await assertSucceeds(getDocs(query(collection(db('caio'), 'mesas/m1/rolagens'), where('secreta', '==', false), orderBy('id', 'desc'), limit(60))))
    await assertSucceeds(getDocs(query(collection(db('bia'), 'mesas/m1/rolagens'), orderBy('id', 'desc'), limit(60))))
  })
  test('trocar o código: mesa e códigos num lote', async () => {
    await contas(); await mesa()
    const d = db('bia')
    const b = writeBatch(d)
    b.update(doc(d, 'mesas', 'm1'), { convite: 'NOV234' })
    b.set(doc(d, 'convitesMesa', 'NOV234'), { mesa: 'm1' })
    b.delete(doc(d, 'convitesMesa', 'ABC234'))
    await assertSucceeds(b.commit())
    await assertFails(setDoc(doc(db('davi'), 'mesas/m1/membros', 'davi'), { uid: 'davi', usuario: 'davi', entrou: 1, convite: 'ABC234' }))
  })
})

// ---------------------------------------------------------------------
describe('mapas', () => {
  const mapa = (extra = {}) => ({ nome: 'Taverna', grade: { tipo: 'quadrado', colunas: 20, linhas: 15 },
    paredes: [{ id: 'p1', a: [0, 0], b: [5, 0], tipo: 'parede', espessura: 2 }], formas: [], itens: [],
    fundo: null, criado: 1, atualizado: 1, ...extra })
  test('o Mestre desenha; o jogador só vê; quem não é da mesa, nem isso', async () => {
    await contas(); await mesa()
    await assertSucceeds(setDoc(doc(db('bia'), 'mesas/m1/mapas', 'mp1'), mapa()))
    await assertFails(setDoc(doc(db('caio'), 'mesas/m1/mapas', 'mp2'), mapa()))
    await assertFails(updateDoc(doc(db('caio'), 'mesas/m1/mapas', 'mp1'), { nome: 'Minha' }))
    await assertSucceeds(getDoc(doc(db('caio'), 'mesas/m1/mapas', 'mp1')))
    await assertFails(getDoc(doc(db('davi'), 'mesas/m1/mapas', 'mp1')))
  })
  test('grade e listas dentro dos limites', async () => {
    await contas(); await mesa()
    await assertFails(setDoc(doc(db('bia'), 'mesas/m1/mapas', 'mp1'), mapa({ grade: { tipo: 'triangulo', colunas: 5, linhas: 5 } })))
    await assertFails(setDoc(doc(db('bia'), 'mesas/m1/mapas', 'mp1'), mapa({ grade: { tipo: 'hex', colunas: 500, linhas: 5 } })))
    await assertSucceeds(setDoc(doc(db('bia'), 'mesas/m1/mapas', 'mp1'), mapa({ grade: { tipo: 'hex', colunas: 30, linhas: 30 } })))
  })
  test('névoa: ligada, compartilhada e as casas reveladas dentro do limite', async () => {
    await contas(); await mesa()
    const revelado = { colunas: 20, linhas: 15, bits: 'AAAA' }
    await assertSucceeds(setDoc(doc(db('bia'), 'mesas/m1/mapas', 'mp1'), mapa({ nevoa: true, visaoCompartilhada: false, revelado })))
    await assertSucceeds(setDoc(doc(db('bia'), 'mesas/m1/mapas', 'mp1'), mapa({ nevoa: false, revelado: null })))
    await assertFails(setDoc(doc(db('bia'), 'mesas/m1/mapas', 'mp1'), mapa({ nevoa: 'sim' })))
    await assertFails(setDoc(doc(db('bia'), 'mesas/m1/mapas', 'mp1'), mapa({ revelado: { ...revelado, bits: 'A'.repeat(2401) } })))
    await assertFails(setDoc(doc(db('bia'), 'mesas/m1/mapas', 'mp1'), mapa({ revelado: 'tudo' })))
    await assertSucceeds(setDoc(doc(db('bia'), 'mesas/m1/mapas', 'mp1'), mapa({ dificuldadeTiro: 'sucesso' })))
    await assertFails(setDoc(doc(db('bia'), 'mesas/m1/mapas', 'mp1'), mapa({ dificuldadeTiro: 'critico' })))
  })
  test('tokens e fundo: o Mestre grava, todos da mesa leem', async () => {
    await contas(); await mesa()
    await semRegras((d) => setDoc(doc(d, 'mesas/m1/mapas', 'mp1'), mapa()))
    const token = { x: 1.5, y: 2.5, nome: 'Mara', cor: '#c33', tamanho: 1, npc: false, ficha: { dono: 'caio', id: 'f1' } }
    await assertSucceeds(setDoc(doc(db('bia'), 'mesas/m1/mapas/mp1/tokens', 't1'), token))
    await assertFails(setDoc(doc(db('caio'), 'mesas/m1/mapas/mp1/tokens', 't9'), { ...token, x: 9.5 }))
    await assertFails(setDoc(doc(db('bia'), 'mesas/m1/mapas/mp1/tokens', 't2'), { ...token, tamanho: 7 }))
    await assertSucceeds(getDoc(doc(db('caio'), 'mesas/m1/mapas/mp1/tokens', 't1')))
    await assertSucceeds(setDoc(doc(db('bia'), 'mesas/m1/mapas/mp1/fundo', 'imagem'), { tipo: 'image/webp', dados: 'AAAA' }))
    await assertFails(setDoc(doc(db('bia'), 'mesas/m1/mapas/mp1/fundo', 'outra'), { tipo: 'image/webp', dados: 'AAAA' }))
    await assertFails(setDoc(doc(db('caio'), 'mesas/m1/mapas/mp1/fundo', 'imagem'), { tipo: 'image/webp', dados: 'AAAA' }))
    await assertSucceeds(getDoc(doc(db('caio'), 'mesas/m1/mapas/mp1/fundo', 'imagem')))
  })
})

describe('mapas: o retrato no token', () => {
  test('o Mestre grava o retrato; grande demais não', async () => {
    await contas(); await mesa()
    const t = { x: 1.5, y: 2.5, nome: 'Mara', cor: '#c33', tamanho: 1, npc: false, ficha: { dono: 'caio', id: 'f1' } }
    await assertSucceeds(setDoc(doc(db('bia'), 'mesas/m1/mapas/mp1/tokens', 't1'), { ...t, imagem: 'data:image/webp;base64,AAAA' }))
    await assertSucceeds(setDoc(doc(db('bia'), 'mesas/m1/mapas/mp1/tokens', 't1'), { ...t, imagem: null }))
    await assertFails(setDoc(doc(db('bia'), 'mesas/m1/mapas/mp1/tokens', 't1'), { ...t, imagem: 'A'.repeat(120001) }))
    await assertFails(updateDoc(doc(db('caio'), 'mesas/m1/mapas/mp1/tokens', 't1'), { imagem: 'data:image/webp;base64,BBBB' }))
  })
  test('a imagem original fica à parte: o Mestre grava, todos da mesa leem', async () => {
    await contas(); await mesa()
    const t = { x: 1.5, y: 2.5, nome: 'Mara', cor: '#c33', tamanho: 1, npc: false, ficha: { dono: 'caio', id: 'f1' } }
    await assertSucceeds(setDoc(doc(db('bia'), 'mesas/m1/mapas/mp1/tokens', 't1'), { ...t, original: '312044:AbCd' }))
    await assertFails(setDoc(doc(db('bia'), 'mesas/m1/mapas/mp1/tokens', 't1'), { ...t, original: 'x'.repeat(65) }))
    const orig = (uid) => doc(db(uid), 'mesas/m1/mapas/mp1/originais', 't1')
    await assertSucceeds(setDoc(orig('bia'), { dados: 'data:image/webp;base64,AAAA' }))
    await assertSucceeds(getDoc(orig('caio')))
    await assertFails(getDoc(orig('davi')))                                                  // não é da mesa
    await assertFails(setDoc(orig('caio'), { dados: 'data:image/webp;base64,AAAA' }))       // só o Mestre
    await assertFails(setDoc(orig('bia'), { dados: 'data:text/html;base64,AAAA' }))
    await assertFails(setDoc(orig('bia'), { dados: 'data:image/webp;base64,' + 'A'.repeat(1000000) }))
    await assertFails(setDoc(orig('bia'), { dados: 'data:image/webp;base64,AAAA', extra: 1 }))
    await assertSucceeds(deleteDoc(orig('bia')))
  })
})

describe('mapas: o jogador move o próprio token', () => {
  const token = (extra = {}) => ({ x: 1.5, y: 2.5, nome: 'Mara', cor: '#c33', tamanho: 1, npc: false, ficha: { dono: 'caio', id: 'f1' }, ...extra })
  const preparar = async () => {
    await contas(); await mesa()
    await semRegras(async (d) => {
      await setDoc(doc(d, 'mesas/m1/mapas/mp1/tokens', 't1'), token())
      await setDoc(doc(d, 'mesas/m1/mapas/mp1/tokens', 't2'), token({ nome: 'Lobo', ficha: { dono: 'bia', id: 'n1' }, npc: true }))
      await setDoc(doc(d, 'mesas/m1/mapas/mp1/tokens', 't3'), token({ nome: 'Livre', ficha: null }))
      await setDoc(doc(d, 'mesas/m1/mapas/mp1/tokens', 't4'), token({ oculto: true }))
    })
  }
  const ref = (uid, t) => doc(db(uid), 'mesas/m1/mapas/mp1/tokens', t)
  test('fora de combate: move o seu, só x e y', async () => {
    await preparar()
    await assertSucceeds(updateDoc(ref('caio', 't1'), { x: 4.5, y: 2.5 }))
    await assertFails(updateDoc(ref('caio', 't1'), { nome: 'Outro' }))
    await assertFails(updateDoc(ref('caio', 't1'), { x: 4.5, cor: '#000' }))
    await assertFails(updateDoc(ref('caio', 't1'), { x: -3 }))
    await assertFails(updateDoc(ref('caio', 't2'), { x: 4.5 }))   // o do Mestre
    await assertFails(updateDoc(ref('caio', 't3'), { x: 4.5 }))   // token livre
    await assertFails(updateDoc(ref('caio', 't4'), { x: 4.5 }))   // escondido
    await assertFails(updateDoc(ref('davi', 't1'), { x: 4.5 }))   // não é da mesa
  })
  test('em combate: só na vez da ficha', async () => {
    await preparar()
    const ordem = [
      { chave: 'bia/n1', nome: 'Lobo', dono: 'bia', npc: true, grau: 'sucesso', grauNome: 'Sucesso', d20: 15, nivel: 30 },
      { chave: 'caio/f1', nome: 'Mara', dono: 'caio', npc: false, grau: 'falha', grauNome: 'Falha', d20: 5, nivel: 20 },
    ]
    await semRegras((d) => setDoc(doc(d, 'mesas/m1/combate', 'atual'), { rodada: 1, vez: 0, ordem }))
    await assertFails(updateDoc(ref('caio', 't1'), { x: 4.5 }))
    await semRegras((d) => setDoc(doc(d, 'mesas/m1/combate', 'atual'), { rodada: 1, vez: 1, ordem }))
    await assertSucceeds(updateDoc(ref('caio', 't1'), { x: 4.5 }))
    // o Mestre move qualquer um a qualquer hora
    await assertSucceeds(updateDoc(ref('bia', 't2'), { x: 6.5 }))
  })
})

describe('chat da mesa', () => {
  const msg = (extra = {}) => ({ id: 1001, autor: 'caio', canal: 'mesa', texto: 'Abro a porta.', quando: 1, ...extra })
  const ref = (uid, id = '1001') => doc(db(uid), 'mesas/m1/mensagens', id)
  test('quem é da mesa lê e escreve em nome próprio; apaga a sua, e o Mestre qualquer uma', async () => {
    await contas(); await mesa()
    await assertSucceeds(setDoc(ref('caio'), msg()))
    await assertSucceeds(getDoc(ref('bia')))
    await assertFails(getDoc(ref('davi')))
    await assertFails(updateDoc(ref('caio'), { texto: 'Mudei de ideia.' }))
    await assertSucceeds(setDoc(ref('bia', '1002'), msg({ id: 1002, autor: 'bia', canal: 'off', texto: 'Pizza?' })))
    await assertFails(deleteDoc(ref('caio', '1002')))
    await assertSucceeds(deleteDoc(ref('bia', '1001')))
    await assertSucceeds(deleteDoc(ref('bia', '1002')))
  })
  test('a mensagem vem certa', async () => {
    await contas(); await mesa()
    await assertFails(setDoc(ref('caio'), msg({ autor: 'bia' })))
    await assertFails(setDoc(ref('caio'), msg({ canal: 'privado' })))
    await assertFails(setDoc(ref('caio'), msg({ texto: '' })))
    await assertFails(setDoc(ref('caio'), msg({ texto: 'a'.repeat(1001) })))
    await assertFails(setDoc(ref('caio', '9999'), msg()))           // id do documento diferente do campo
    await assertFails(setDoc(ref('caio'), msg({ extra: 1 })))
    await assertFails(setDoc(ref('davi'), msg({ autor: 'davi' })))  // não é da mesa
  })
  test('com imagens, o texto pode ficar vazio; no máximo 4', async () => {
    await contas(); await mesa()
    await assertSucceeds(setDoc(ref('caio'), msg({ texto: '', imagens: [{ id: 'a1' }] })))
    await assertSucceeds(setDoc(ref('caio', '1002'), msg({ id: 1002, imagens: ['a', 'b', 'c', 'd'] })))
    await assertFails(setDoc(ref('caio', '1003'), msg({ id: 1003, imagens: ['a', 'b', 'c', 'd', 'e'] })))
    await assertFails(setDoc(ref('caio', '1003'), msg({ id: 1003, texto: '', imagens: [] })))
    await assertFails(setDoc(ref('caio', '1003'), msg({ id: 1003, imagens: 'a1' })))
  })
})

describe('chat da mesa: imagens (anexos em pedaços)', () => {
  const cab = (extra = {}) => ({ id: 'a1', autor: 'caio', mensagem: 1001, tipo: 'image/gif', bytes: 1200000, pedacos: 2,
    largura: 480, altura: 270, quando: 1, ...extra })
  // as referências recebem o uid ou a instância do Firestore (um lote usa uma instância só)
  const fs = (quem) => (typeof quem === 'string' ? db(quem) : quem)
  const anexo = (quem, id = 'a1') => doc(fs(quem), 'mesas/m1/anexos', id)
  const pedaco = (quem, k, id = 'a1') => doc(fs(quem), `mesas/m1/anexos/${id}/pedacos`, String(k))
  /** grava o cabeçalho e os pedaços no mesmo lote, como o app */
  const enviar = (uid, c = cab(), pedacos = ['QUFB', 'QkJC']) => {
    const d = db(uid)
    const lote = writeBatch(d)
    lote.set(anexo(d, c.id), c)
    pedacos.forEach((p, k) => lote.set(pedaco(d, k, c.id), { dados: p }))
    return lote.commit()
  }
  test('quem é da mesa envia e lê; quem não é, não', async () => {
    await contas(); await mesa()
    await assertSucceeds(enviar('caio'))
    await assertSucceeds(getDoc(anexo('bia')))
    await assertSucceeds(getDocs(collection(db('bia'), 'mesas/m1/anexos/a1/pedacos')))
    await assertFails(getDoc(pedaco('davi', 0)))
    await assertFails(enviar('davi', cab({ id: 'a2', autor: 'davi' })))
  })
  test('só imagens, até 2,5 MB, até 4 pedaços de 900.000 caracteres', async () => {
    await contas(); await mesa()
    await assertFails(enviar('caio', cab({ tipo: 'image/svg+xml' })))
    await assertFails(enviar('caio', cab({ tipo: 'application/pdf' })))
    await assertFails(enviar('caio', cab({ bytes: 2621441 })))
    await assertFails(enviar('caio', cab({ pedacos: 5 }), ['a', 'b', 'c', 'd', 'e']))
    await assertFails(enviar('caio', cab({ autor: 'bia' })))
    await assertFails(setDoc(anexo('caio', 'a1'), cab({ id: 'outro' })))       // id do documento diferente do campo
    await assertSucceeds(setDoc(anexo('caio', 'a9'), cab({ id: 'a9' })))        // o cabeçalho sozinho também vale
    await assertFails(enviar('caio', cab({ extra: 1 })))
    await assertFails(enviar('caio', cab(), ['QUFB', 'x'.repeat(900001)]))
    await assertFails(enviar('caio', cab({ pedacos: 1 }), ['QUFB', 'QkJC']))     // pedaço além do cabeçalho
    await assertFails(enviar('caio', cab(), ['']))
    await assertSucceeds(enviar('caio', cab({ tipo: 'image/webp', pedacos: 1, bytes: 600000 }), ['x'.repeat(900000)]))
  })
  test('pedaço sem cabeçalho, ou no anexo de outro, não entra; ninguém edita', async () => {
    await contas(); await mesa()
    await assertFails(setDoc(pedaco('caio', 0, 'nada'), { dados: 'QUFB' }))
    await assertSucceeds(enviar('caio'))
    await assertFails(setDoc(pedaco('bia', 1), { dados: 'QkJC' }))      // o anexo é do caio
    await assertFails(updateDoc(pedaco('caio', 0), { dados: 'Q0ND' }))
    await assertFails(updateDoc(anexo('caio'), { bytes: 1 }))
  })
  test('o autor apaga o seu, o Mestre qualquer um, com os pedaços; outro jogador não', async () => {
    await contas(); await mesa()
    await semRegras((d) => setDoc(doc(d, 'mesas/m1/membros', 'davi'), { uid: 'davi', usuario: 'davi', entrou: 1 }))
    const apagar = (uid, id) => {
      const d = db(uid)
      const lote = writeBatch(d)
      lote.delete(pedaco(d, 0, id)); lote.delete(pedaco(d, 1, id)); lote.delete(anexo(d, id))
      return lote.commit()
    }
    await assertSucceeds(enviar('caio'))
    await assertSucceeds(enviar('caio', cab({ id: 'a2' })))
    await assertFails(apagar('davi', 'a1'))
    await assertSucceeds(apagar('caio', 'a1'))
    await assertSucceeds(apagar('bia', 'a2'))
  })
  test('só o Mestre fixa e desafixa uma imagem (a manutenção não apaga as fixadas); nada mais muda', async () => {
    await contas(); await mesa()
    await assertSucceeds(enviar('caio'))
    await assertFails(updateDoc(anexo('caio'), { fixa: true }))          // nem o autor
    await assertSucceeds(updateDoc(anexo('bia'), { fixa: true }))
    await assertSucceeds(updateDoc(anexo('bia'), { fixa: false }))
    await assertFails(updateDoc(anexo('bia'), { fixa: 'sim' }))
    await assertFails(updateDoc(anexo('bia'), { fixa: true, quando: 999 }))
    await assertFails(updateDoc(pedaco('bia', 0), { dados: 'Q0ND' }))
  })
})

describe('uso da nuvem (config/uso)', () => {
  test('só a administração lê; ninguém grava pelo app', async () => {
    await contas()
    await semRegras((d) => setDoc(doc(d, 'config', 'uso'), { imagens: 1 }))
    await assertSucceeds(getDoc(doc(db('ana'), 'config', 'uso')))
    await assertFails(getDoc(doc(db('bia'), 'config', 'uso')))
    await assertFails(getDoc(doc(db(), 'config', 'uso')))
    await assertFails(setDoc(doc(db('ana'), 'config', 'uso'), { imagens: 0 }))
  })
})

describe('ações no mapa', () => {
  const acao = (extra = {}) => ({ tipo: 'ataque', autor: 'caio', quem: 'caio', criado: 1, mapa: 'mp1',
    ator: { token: 't1', nome: 'Mara' }, alvo: { token: 't2', nome: 'Lobo', ficha: { dono: 'bia', id: 'n1' } },
    ataque: { arma: 'Machado', grau: 'sucesso' }, estado: 'pendente', ...extra })
  const ref = (uid, id = 'a1') => doc(db(uid), 'mesas/m1/acoes', id)
  test('quem é da mesa pede; só o Mestre resolve e apaga', async () => {
    await contas(); await mesa()
    await assertSucceeds(setDoc(ref('caio'), acao()))
    await assertSucceeds(getDoc(ref('bia')))
    await assertFails(updateDoc(ref('caio'), { estado: 'feito', resultado: 'Acertei tudo.' }))
    await assertSucceeds(updateDoc(ref('bia'), { estado: 'feito', resultado: '600 de dano no tronco.' }))
    await assertFails(deleteDoc(ref('caio')))
    await assertSucceeds(deleteDoc(ref('bia')))
    await assertFails(getDoc(ref('davi')))
  })
  test('o pedido não vem pronto nem em nome de outro', async () => {
    await contas(); await mesa()
    await assertFails(setDoc(ref('caio'), acao({ estado: 'feito', resultado: 'Lobo morreu.' })))
    await assertSucceeds(setDoc(ref('caio'), acao({ tipo: 'item', estado: 'feito', alvo: { nome: 'Baú', item: 'i1' } })))
    await assertFails(setDoc(ref('caio', 'a2'), acao({ autor: 'bia' })))
    await assertFails(setDoc(ref('caio', 'a3'), acao({ tipo: 'feitico' })))
    await assertFails(setDoc(ref('caio', 'a4'), acao({ extra: 1 })))
    await assertFails(setDoc(ref('davi', 'a5'), acao({ autor: 'davi', quem: 'davi' })))
  })
})

describe('Meus mapas', () => {
  const mapa = (extra = {}) => ({ nome: 'Taverna', grade: { tipo: 'quadrado', colunas: 20, linhas: 15 },
    paredes: [], formas: [], itens: [], fundo: null, criado: 1, atualizado: 1, ...extra })
  test('só o dono lê, grava e apaga', async () => {
    await contas()
    await assertSucceeds(setDoc(doc(db('caio'), 'mapasPessoais/caio/mapas', 'mp1'), mapa()))
    await assertSucceeds(getDoc(doc(db('caio'), 'mapasPessoais/caio/mapas', 'mp1')))
    await assertFails(getDoc(doc(db('bia'), 'mapasPessoais/caio/mapas', 'mp1')))
    await assertFails(setDoc(doc(db('bia'), 'mapasPessoais/caio/mapas', 'mp2'), mapa()))
    await assertSucceeds(setDoc(doc(db('caio'), 'mapasPessoais/caio/mapas', 'mp1'), mapa({ oficina: 'abcdefghjk' })))
    await assertFails(setDoc(doc(db('caio'), 'mapasPessoais/caio/mapas', 'mp1'), mapa({ oficina: 3 })))
    await assertFails(setDoc(doc(db('caio'), 'mapasPessoais/caio/mapas', 'mp1'), mapa({ grade: { tipo: 'hex', colunas: 500, linhas: 1 } })))
    await assertSucceeds(setDoc(doc(db('caio'), 'mapasPessoais/caio/mapas/mp1/fundo', 'imagem'), { tipo: 'image/png', dados: 'data:image/png;base64,AAAA' }))
    await assertFails(getDoc(doc(db('bia'), 'mapasPessoais/caio/mapas/mp1/fundo', 'imagem')))
    await assertFails(deleteDoc(doc(db('bia'), 'mapasPessoais/caio/mapas', 'mp1')))
    await assertSucceeds(deleteDoc(doc(db('caio'), 'mapasPessoais/caio/mapas', 'mp1')))
  })
})

describe('Oficina', () => {
  const novoItem = (autor, extra = {}) => ({ autor, tipo: 'personagem', titulo: 'Mara', descricao: '', tags: [], palavras: ['mara'],
    sistema: 'cybervamp-2277', pacoteId: null, versao: 1, rotulo: '1', criado: 1, atualizado: 1, oculto: false,
    inscritos: 0, notaSoma: 0, notaN: 0, ...extra })
  const publicar = (uid, id, extra = {}) => {
    const d = db(uid)
    const b = writeBatch(d)
    b.set(doc(d, 'oficina', id), novoItem(uid, extra))
    b.set(doc(d, `oficina/${id}/versoes`, '1'), { numero: 1, rotulo: '1', notas: '', conteudo: 'ficha: {}', criada: 1 })
    return b.commit()
  }
  async function itemPronto() {
    await contas()
    await semRegras(async (d) => {
      await setDoc(doc(d, 'oficina', 'i1'), novoItem('bia'))
      await setDoc(doc(d, 'oficina/i1/versoes', '1'), { numero: 1, rotulo: '1', notas: '', conteudo: 'x', criada: 1 })
    })
  }

  test('publicar: item e versão 1 num lote; contadores começam em zero', async () => {
    await contas()
    await assertSucceeds(publicar('bia', 'i1'))
    await assertFails(publicar('bia', 'i2', { notaSoma: 50, notaN: 10 }))
    await assertFails(publicar('caio', 'i3', { autor: 'bia' }))
  })
  test('o id do pacote é de quem publicou primeiro', async () => {
    await contas()
    await semRegras((d) => setDoc(doc(d, 'pacotesOficina', 'meu-mundo'), { autor: 'bia' }))
    await assertFails(publicar('caio', 'i1', { tipo: 'sistema', pacoteId: 'meu-mundo' }))
    await assertSucceeds(publicar('bia', 'i2', { tipo: 'sistema', pacoteId: 'meu-mundo' }))
  })
  test('nova versão: só o autor, um número de cada vez', async () => {
    await itemPronto()
    const lancar = (uid, n) => {
      const d = db(uid)
      const b = writeBatch(d)
      b.update(doc(d, 'oficina', 'i1'), { versao: n, rotulo: String(n), atualizado: 2 })
      b.set(doc(d, 'oficina/i1/versoes', String(n)), { numero: n, rotulo: String(n), notas: '', conteudo: 'y', criada: 2 })
      return b.commit()
    }
    await assertFails(lancar('caio', 2))
    await assertFails(lancar('bia', 3))
    await assertSucceeds(lancar('bia', 2))
  })
  test('inscrição: o contador acompanha, de 1 em 1', async () => {
    await itemPronto()
    const d = db('caio')
    const b = writeBatch(d)
    b.set(doc(d, 'oficina/i1/inscritos', 'caio'), { uid: 'caio', criada: 1 })
    b.update(doc(d, 'oficina', 'i1'), { inscritos: 1 })
    await assertSucceeds(b.commit())
    await assertFails(updateDoc(doc(d, 'oficina', 'i1'), { inscritos: 5 }))
    await assertFails(setDoc(doc(db('davi'), 'oficina/i1/inscritos', 'davi'), { uid: 'davi', criada: 1 }))   // sem contar
    const s = writeBatch(d)
    s.delete(doc(d, 'oficina/i1/inscritos', 'caio'))
    s.update(doc(d, 'oficina', 'i1'), { inscritos: 0 })
    await assertSucceeds(s.commit())
  })
  test('minhas inscrições: consulta em todas as oficinas com o meu uid', async () => {
    await itemPronto()
    await semRegras((d) => setDoc(doc(d, 'oficina/i1/inscritos', 'caio'), { uid: 'caio', criada: 1 }))
    await assertSucceeds(getDocs(query(collectionGroup(db('caio'), 'inscritos'), where('uid', '==', 'caio'))))
    await assertFails(getDocs(query(collectionGroup(db('caio'), 'inscritos'), where('uid', '==', 'bia'))))
  })
  test('avaliação: a média acompanha a nota; o autor não se avalia', async () => {
    await itemPronto()
    const avaliar = (uid, nota, soma, n, criar = true) => {
      const d = db(uid)
      const b = writeBatch(d)
      b.set(doc(d, 'oficina/i1/avaliacoes', uid), { nota })
      b.update(doc(d, 'oficina', 'i1'), { notaSoma: soma, notaN: n })
      return b.commit()
    }
    await assertFails(avaliar('bia', 5, 5, 1))
    await assertFails(avaliar('caio', 4, 5, 1))       // soma errada
    await assertSucceeds(avaliar('caio', 4, 4, 1))
    await assertSucceeds(avaliar('caio', 2, 2, 1))    // muda de 4 para 2
    await assertFails(avaliar('caio', 6, 6, 1))       // de 1 a 5
    // tirar a nota: some a avaliação e o contador volta
    const d = db('caio')
    const b = writeBatch(d)
    b.delete(doc(d, 'oficina/i1/avaliacoes', 'caio'))
    b.update(doc(d, 'oficina', 'i1'), { notaSoma: 0, notaN: 0 })
    await assertSucceeds(b.commit())
  })
  test('item oculto: só o autor e a moderação veem; só a moderação esconde', async () => {
    await itemPronto()
    await assertFails(updateDoc(doc(db('caio'), 'oficina', 'i1'), { oculto: true }))
    await assertFails(updateDoc(doc(db('bia'), 'oficina', 'i1'), { oculto: true }))
    await assertSucceeds(updateDoc(doc(db('ana'), 'oficina', 'i1'), { oculto: true, motivoOculto: 'spam' }))
    await assertFails(getDoc(doc(db('caio'), 'oficina', 'i1')))
    await assertSucceeds(getDoc(doc(db('bia'), 'oficina', 'i1')))
    await assertSucceeds(getDoc(doc(db('ana'), 'oficina', 'i1')))
    await assertSucceeds(getDocs(query(collection(db('caio'), 'oficina'), where('oculto', '==', false))))
  })
  test('relatos de problema: cada um escreve o seu; só a administração vê todos e resolve', async () => {
    await contas()
    const r = { autor: 'caio', texto: 'Não consigo aceitar.', versao: '0.18.0', aparelho: 'Android 14', tela: 'amigos', erros: 'PUT → 404', quando: 7, resolvido: false }
    const ref = (u, id = 'caio-7') => doc(db(u), 'relatos', id)
    await assertFails(setDoc(ref('caio', 'outro'), r))
    await assertFails(setDoc(ref('davi', 'davi-7'), r))                          // em nome de outro
    await assertFails(setDoc(ref('caio'), { ...r, texto: '' }))
    await assertFails(setDoc(ref('caio'), { ...r, erros: 'x'.repeat(4001) }))
    await assertFails(setDoc(ref('caio'), { ...r, resolvido: true }))
    await assertSucceeds(setDoc(ref('caio'), r))
    await assertFails(getDoc(ref('davi')))
    await assertFails(getDocs(collection(db('caio'), 'relatos')))
    await assertSucceeds(getDocs(query(collection(db('caio'), 'relatos'), where('autor', '==', 'caio'))))
    await assertSucceeds(getDocs(collection(db('ana'), 'relatos')))
    await assertFails(updateDoc(ref('caio'), { resolvido: true }))
    await assertFails(updateDoc(ref('ana'), { texto: 'mudado' }))
    await assertSucceeds(updateDoc(ref('ana'), { resolvido: true }))
    await assertSucceeds(deleteDoc(ref('caio')))
  })
  test('comentários e denúncias', async () => {
    await itemPronto()
    await assertSucceeds(setDoc(doc(db('caio'), 'oficina/i1/comentarios', 'c1'), { autor: 'caio', texto: 'Boa!', criado: 1, oculto: false }))
    await assertFails(setDoc(doc(db('caio'), 'oficina/i1/comentarios', 'c2'), { autor: 'bia', texto: 'falso', criado: 1, oculto: false }))
    await assertSucceeds(deleteDoc(doc(db('bia'), 'oficina/i1/comentarios', 'c1')))   // o autor do item apaga
    const den = { autor: 'caio', alvo: 'item', alvoId: 'i1', itemId: 'i1', motivo: 'cópia', criada: 1, resolvida: false }
    await assertFails(setDoc(doc(db('caio'), 'denuncias', 'qualquer'), den))
    await assertSucceeds(setDoc(doc(db('caio'), 'denuncias', 'item_i1_caio'), den))
    await assertFails(getDoc(doc(db('caio'), 'denuncias', 'item_i1_caio')))
    await assertSucceeds(getDocs(collection(db('ana'), 'denuncias')))
    await assertSucceeds(updateDoc(doc(db('ana'), 'denuncias', 'item_i1_caio'), { resolvida: true }))
  })
  test('apagar: o autor ou a moderação', async () => {
    await itemPronto()
    await assertFails(deleteDoc(doc(db('caio'), 'oficina', 'i1')))
    await assertSucceeds(deleteDoc(doc(db('ana'), 'oficina', 'i1')))
  })
})

// ---------------------------------------------------------------------
describe('amigos e conversas privadas', () => {
  const PAR = 'bia_caio'
  const pedido = (de = 'caio', para = 'bia', extra = {}) => ({
    uids: ['bia', 'caio'], de, para, estado: 'pedido', usuarios: { bia: 'bia', caio: 'caio' }, criada: 1, lido: {}, ...extra })
  const amizade = (uid) => doc(db(uid), 'amizades', PAR)
  const msg = (uid, id, dados) => setDoc(doc(db(uid), 'conversas', PAR, 'mensagens', String(id)),
    { id, autor: uid, quando: 1, tipo: 'texto', texto: 'oi', ...dados })
  const amigos = () => semRegras((d) => setDoc(doc(d, 'amizades', PAR), pedido('caio', 'bia', { estado: 'aceita', aceita: 2 })))

  test('pedir: só em nome próprio, com o par certo e os nomes de verdade', async () => {
    await contas()
    await assertFails(setDoc(amizade('davi'), pedido()))                                    // em nome de outro
    await assertFails(setDoc(doc(db('caio'), 'amizades', 'caio_bia'), pedido()))            // par fora de ordem
    await assertFails(setDoc(amizade('caio'), pedido('caio', 'bia', { usuarios: { bia: 'Rainha', caio: 'caio' } })))
    await assertFails(setDoc(amizade('caio'), pedido('caio', 'bia', { estado: 'aceita' })))
    await assertFails(setDoc(doc(db('caio'), 'amizades', 'caio_caio'), pedido('caio', 'caio', { uids: ['caio', 'caio'] })))
    await assertSucceeds(setDoc(amizade('caio'), pedido()))
  })

  test('aceitar: só quem recebeu; ler e desfazer: só os dois', async () => {
    await contas()
    await assertSucceeds(setDoc(amizade('caio'), pedido()))
    await assertFails(updateDoc(amizade('caio'), { estado: 'aceita', aceita: 2 }))          // quem pediu não aceita
    await assertFails(getDoc(amizade('davi')))
    await assertSucceeds(updateDoc(amizade('bia'), { estado: 'aceita', aceita: 2 }))
    await assertSucceeds(getDoc(amizade('caio')))
    await assertSucceeds(getDocs(query(collection(db('bia'), 'amizades'), where('uids', 'array-contains', 'bia'))))
    await assertFails(deleteDoc(amizade('davi')))
    await assertSucceeds(deleteDoc(amizade('bia')))
  })

  test('mensagens: só amigos escrevem, só os dois leem, cada um apaga as suas', async () => {
    await contas()
    await semRegras((d) => setDoc(doc(d, 'amizades', PAR), pedido()))                       // ainda é pedido
    await assertFails(msg('caio', 1000, {}))
    await amigos()
    await assertSucceeds(msg('caio', 1000, {}))
    await assertFails(msg('caio', 2000, { autor: 'bia' }))                                   // em nome do outro
    await assertFails(msg('caio', 3000, { id: 4000 }))                                       // id diferente do documento
    await assertFails(msg('caio', 5000, { texto: 'x'.repeat(2001) }))
    await assertFails(msg('caio', 6000, { texto: '' }))
    await assertFails(msg('caio', 7000, { extra: 1 }))
    await assertFails(msg('davi', 8000, {}))                                                 // de fora
    await assertSucceeds(msg('caio', 9000, { tipo: 'rolagem', texto: '', rolagem: { teste: '2d6+3', escolhido: 11 } }))
    await assertSucceeds(getDoc(doc(db('bia'), 'conversas', PAR, 'mensagens', '1000')))
    await assertFails(getDoc(doc(db('davi'), 'conversas', PAR, 'mensagens', '1000')))
    await assertFails(deleteDoc(doc(db('bia'), 'conversas', PAR, 'mensagens', '1000')))
    await assertSucceeds(deleteDoc(doc(db('caio'), 'conversas', PAR, 'mensagens', '1000')))
  })

  test('convite de mesa: só o mestre, com o código de verdade; Oficina: só item que existe', async () => {
    await contas(); await mesa(); await amigos()
    const convite = (uid, extra = {}) => msg(uid, uid === 'bia' ? 11000 : 12000,
      { tipo: 'convite', texto: '', convite: { mesa: 'm1', nome: 'Mesa', codigo: 'ABC234', ...extra } })
    await assertFails(convite('caio'))                                                       // jogador não convida
    await assertFails(convite('bia', { codigo: 'ZZZ999' }))
    await assertSucceeds(convite('bia'))
    await semRegras((d) => setDoc(doc(d, 'oficina', 'o1'), { autor: 'bia', titulo: 'Katana', tipo: 'npc', oculto: false }))
    await assertSucceeds(msg('caio', 13000, { tipo: 'oficina', texto: '', oficina: { id: 'o1', titulo: 'Katana', tipo: 'npc' } }))
    await assertFails(msg('caio', 14000, { tipo: 'oficina', texto: '', oficina: { id: 'nao-existe', titulo: 'X', tipo: 'npc' } }))
  })

  test('a última mensagem e o "lido": cada um só a sua marca', async () => {
    await contas(); await amigos()
    await assertSucceeds(updateDoc(amizade('caio'), { ultima: { autor: 'caio', quando: 5, resumo: 'oi' }, 'lido.caio': 5 }))
    await assertFails(updateDoc(amizade('caio'), { 'lido.bia': 9 }))
    await assertFails(updateDoc(amizade('caio'), { ultima: { autor: 'bia', quando: 6, resumo: 'oi' }, 'lido.caio': 6 }))
    await assertSucceeds(updateDoc(amizade('bia'), { 'lido.bia': 9 }))
    await assertFails(updateDoc(amizade('bia'), { estado: 'pedido', 'lido.bia': 10 }))
  })

  test('bloquear: quem foi bloqueado não consegue pedir amizade', async () => {
    await contas()
    await assertFails(setDoc(doc(db('bia'), 'bloqueios', 'caio_bia'), { criado: 1 }))       // em nome de outro
    await assertSucceeds(setDoc(doc(db('bia'), 'bloqueios', 'bia_caio'), { criado: 1 }))
    await assertFails(setDoc(amizade('caio'), pedido()))
    await assertFails(getDoc(doc(db('caio'), 'bloqueios', 'bia_caio')))
  })
})

// ---------------------------------------------------------------------
describe('vitrine de mesas: publicar, entrar e pedir', () => {
  const anuncio = (extra = {}) => ({ mestre: 'bia', mestreUsuario: 'bia', mestreNome: 'Bia', nome: 'Mesa', ingresso: 'pedido',
    sistema: 'cybervamp-2277', sistemaNome: 'Cybervamp 2277', descricao: '', inicio: '2027-02-06', frequencia: 'semanal',
    horario: 'sábados, 20h', atualizada: 1, ...extra })
  const pub = (uid) => doc(db(uid), 'mesasPublicas', 'm1')
  const publicada = (extra) => semRegras((d) => setDoc(doc(d, 'mesasPublicas', 'm1'), anuncio(extra)))
  const membroDavi = (uid = 'davi', extra = {}) => setDoc(doc(db(uid), 'mesas/m1/membros', 'davi'), { uid: 'davi', usuario: 'davi', ...extra })
  const pedido = (extra = {}) => ({ uid: 'davi', usuario: 'davi', mensagem: 'Posso?', mesaNome: 'Mesa', quando: 1, ...extra })

  test('só o mestre publica, com os campos certos; todo mundo com conta lê', async () => {
    await contas(); await mesa()
    await assertFails(setDoc(pub('caio'), anuncio({ mestre: 'caio', mestreUsuario: 'caio' })))   // jogador não publica
    await assertFails(setDoc(pub('bia'), anuncio({ ingresso: 'livre' })))
    await assertFails(setDoc(pub('bia'), anuncio({ inicio: '06/02/2027' })))
    await assertFails(setDoc(pub('bia'), anuncio({ mestreUsuario: 'rainha' })))
    await assertFails(setDoc(pub('bia'), anuncio({ convite: 'ABC234' })))                          // o código não vai para a vitrine
    await assertSucceeds(setDoc(pub('bia'), anuncio()))
    await assertSucceeds(getDoc(pub('davi')))
    await assertFails(getDoc(doc(db(), 'mesasPublicas', 'm1')))
    await assertFails(deleteDoc(pub('caio')))
    await assertSucceeds(deleteDoc(pub('bia')))
  })

  test('entrar direto: só em mesa aberta, ou para amigos sendo amigo do mestre', async () => {
    await contas(); await mesa()
    await assertFails(membroDavi())                                      // sem publicação: só com o código
    await publicada({ ingresso: 'convite' })
    await assertFails(membroDavi())
    await publicada({ ingresso: 'amigos' })
    await assertFails(membroDavi())
    await semRegras((d) => setDoc(doc(d, 'amizades', 'bia_davi'), { uids: ['bia', 'davi'], de: 'davi', para: 'bia', estado: 'aceita' }))
    await assertSucceeds(membroDavi())
    await semRegras((d) => deleteDoc(doc(d, 'mesas/m1/membros', 'davi')))
    await semRegras((d) => deleteDoc(doc(d, 'amizades', 'bia_davi')))
    await publicada({ ingresso: 'aberta' })
    await assertFails(membroDavi('davi', { usuario: 'bia' }))           // com o nome de outro
    await assertSucceeds(membroDavi())
  })

  test('pedir para entrar: só em mesa por solicitação; o mestre lê, aceita (cria o membro) ou recusa', async () => {
    await contas(); await mesa()
    const ref = (uid) => doc(db(uid), 'mesas/m1/pedidos', 'davi')
    await publicada({ ingresso: 'aberta' })
    await assertFails(setDoc(ref('davi'), pedido()))                     // mesa aberta não tem pedido
    await publicada({ ingresso: 'pedido' })
    await assertFails(setDoc(ref('caio'), pedido()))                     // em nome de outro
    await assertFails(setDoc(ref('davi'), pedido({ mensagem: 'x'.repeat(301) })))
    await assertSucceeds(setDoc(ref('davi'), pedido()))
    await assertSucceeds(getDoc(ref('bia')))
    await assertFails(getDoc(ref('caio')))
    await assertSucceeds(getDocs(query(collectionGroup(db('davi'), 'pedidos'), where('uid', '==', 'davi'))))
    await assertFails(membroDavi('caio'))                                 // só o mestre aceita
    const dBia = db('bia')
    const b = writeBatch(dBia)
    b.set(doc(dBia, 'mesas/m1/membros', 'davi'), { uid: 'davi', usuario: 'davi', via: 'pedido' })
    b.delete(doc(dBia, 'mesas/m1/pedidos', 'davi'))
    await assertSucceeds(b.commit())
    await assertFails(setDoc(ref('davi'), pedido()))                     // já é membro
  })

  test('sem pedido, nem o mestre põe alguém na mesa', async () => {
    await contas(); await mesa()
    await publicada({ ingresso: 'pedido' })
    await assertFails(setDoc(doc(db('bia'), 'mesas/m1/membros', 'davi'), { uid: 'davi', usuario: 'davi' }))
  })
})

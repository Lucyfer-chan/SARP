#!/usr/bin/env node
// =====================================================================
// Migração do servidor antigo (sarp.db) para o Firebase.
//
// Copia contas (com as senhas: o Firebase aceita o mesmo scrypt do servidor),
// perfis, fotos, fichas, mesas (membros, rolagens, combate, diário, pacotes),
// Oficina (itens, versões, inscrições, avaliações, comentários, denúncias),
// convites de cadastro e o modo de cadastro.
//
// Uso (na pasta firebase/, depois de "npm install"):
//   node migrar.mjs --banco ../servidor/sarp.db --ensaio
//       só lê o banco e mostra o que seria copiado e os problemas; não grava nada
//   node migrar.mjs --banco ../servidor/sarp.db --chave ~/sarp-chave.json --conferir seu@email.com
//       copia para o projeto da chave de serviço (pede para confirmar) e, no fim, pede a senha
//       dessa conta para conferir que as senhas de antes funcionam na nuvem
//
// A chave de serviço é secreta: fica no seu computador, nunca no git.
// Pode rodar de novo: o que já foi copiado é regravado igual. As contas já
// importadas no Firebase são puladas (as senhas não mudam).
// =====================================================================
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { createInterface } from 'node:readline/promises'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

const EMAIL_VALIDO = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/
const CONTEUDO_MAX = 900_000
const AVATAR_MAX = 300_000
const DOMINIO_PROVISORIO = 'sem-email.sarp'
// a chave do app web (não é secreta: é a mesma de app/src/lib/nuvem/config.ts)
const CHAVE_WEB = 'AIzaSyBn_896d1ze--eznlkRhXdWTXnYAMJxAQY'

/** Entra com e-mail e senha pela API do Firebase, como o app faria. */
export async function conferirSenha(email, senha, apiKey = CHAVE_WEB) {
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: senha, returnSecureToken: false }),
  })
  return r.ok
}

/** uid no Firebase de quem era a conta "id" no servidor antigo. */
export const uidDe = (id) => `sarp-${id}`

// O mesmo codec do app (app/src/lib/nuvem/codec.ts): o Firestore não guarda lista dentro
// de lista nem chave vazia.
function paraFirestore(v, dentroDeLista = false) {
  if (Array.isArray(v)) {
    const l = v.map((x) => paraFirestore(x, true))
    return dentroDeLista ? { $lista: l } : l
  }
  if (v && typeof v === 'object') {
    const o = {}
    for (const [k, x] of Object.entries(v)) if (x !== undefined) o[k === '' ? '$vazia' : k] = paraFirestore(x)
    return o
  }
  return v
}

const json = (t, padrao = null) => { try { return JSON.parse(t) } catch { return padrao } }
const bytes = (s) => Buffer.byteLength(s, 'utf8')
const colunas = (db, tabela) => db.prepare(`PRAGMA table_info(${tabela})`).all().map((c) => c.name)
const existe = (db, tabela) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(tabela)

// ---------------------------------------------------------------------
// Leitura: monta tudo o que vai para o Firebase, sem gravar nada
// ---------------------------------------------------------------------
export function lerBanco(db) {
  const avisos = []
  const usuarios = db.prepare('SELECT * FROM usuarios ORDER BY id').all()
  const usuarioDe = new Map(usuarios.map((u) => [u.id, u.usuario]))

  // contas e e-mails (o login do Firebase precisa de um e-mail único)
  const emailsUsados = new Set()
  const contas = []
  for (const u of usuarios) {
    let email = typeof u.email === 'string' ? u.email.trim().toLowerCase() : ''
    let provisorio = false
    if (!EMAIL_VALIDO.test(email) || emailsUsados.has(email)) {
      if (email) avisos.push(`${u.usuario}: e-mail "${email}" ${emailsUsados.has(email) ? 'repetido' : 'inválido'}; vai com um provisório.`)
      email = `${u.usuario.toLowerCase()}@${DOMINIO_PROVISORIO}`
      provisorio = true
    }
    emailsUsados.add(email)
    const [sal, hash] = String(u.senha).split(':')
    let avatar = null
    if (u.avatar && u.avatar_tipo) {
      const b64 = Buffer.from(u.avatar).toString('base64')
      if (b64.length <= AVATAR_MAX && ['image/png', 'image/jpeg', 'image/webp'].includes(u.avatar_tipo))
        avatar = { tipo: u.avatar_tipo, dados: b64 }
      else avisos.push(`${u.usuario}: a foto é grande demais para a nuvem e fica de fora.`)
    }
    contas.push({
      id: u.id, uid: uidDe(u.id), usuario: u.usuario, email, provisorio,
      emailConfirmado: !provisorio && !!u.email_confirmado,
      sal: Buffer.from(sal ?? '', 'hex'), hash: Buffer.from(hash ?? '', 'hex'),
      conta: { email, admin: !!u.admin, bloqueado: !!u.bloqueado, criada: u.criado },
      perfil: { usuario: u.usuario, nome: u.nome || u.usuario, cor: u.cor || null, avatar: avatar ? (u.avatar_versao || Date.now()) : null },
      avatar,
    })
  }

  // fichas
  const fichas = db.prepare('SELECT * FROM fichas').all().map((f) => {
    const dados = f.apagada ? null : json(f.dados)
    return { uid: uidDe(f.usuario_id), id: f.id,
             doc: { dados: dados ? paraFirestore(dados) : null, atualizada: f.atualizada, apagada: !!f.apagada || !dados,
                    mesa: (!f.apagada && f.mesa_id) || null } }
  }).filter((f) => /^[A-Za-z0-9_-]{1,64}$/.test(f.id))

  // mesas
  const mesas = db.prepare('SELECT * FROM mesas').all().map((m) => {
    const membros = db.prepare('SELECT usuario_id FROM membros WHERE mesa_id = ?').all(m.id)
      .map((x) => ({ uid: uidDe(x.usuario_id), usuario: usuarioDe.get(x.usuario_id) }))
    const rolagens = db.prepare('SELECT * FROM rolagens WHERE mesa_id = ?').all(m.id).map((r) => ({
      id: String(r.id), doc: { ...json(r.dados, {}), id: r.id, autor: uidDe(r.usuario_id), quando: r.quando, secreta: !!r.secreta } }))
    const combate = existe(db, 'combates') ? db.prepare('SELECT dados FROM combates WHERE mesa_id = ?').get(m.id) : null
    const notas = db.prepare('SELECT * FROM notas WHERE mesa_id = ?').all(m.id).map((n) => ({
      id: String(n.id), doc: { id: n.id, autor: n.autor_id ? uidDe(n.autor_id) : null, titulo: n.titulo, texto: n.texto,
                               privada: !!n.privada, fixada: !!n.fixada, criada: n.criada, atualizada: n.atualizada } }))
    const pacotes = db.prepare('SELECT * FROM pacotes_mesa WHERE mesa_id = ?').all(m.id).map((p) => ({
      id: p.pacote_id, doc: { nome: p.nome, texto: p.texto, atualizado: p.atualizado } }))
    return { id: m.id, doc: { nome: m.nome, mestre: uidDe(m.mestre_id), convite: m.convite, criada: m.criada },
             membros, rolagens, combate: combate ? json(combate.dados) : null, notas, pacotes }
  })

  // Oficina
  const oficina = []
  const pacotesOficina = new Map()
  if (existe(db, 'oficina_itens')) {
    for (const i of db.prepare('SELECT * FROM oficina_itens').all()) {
      const versoes = db.prepare('SELECT * FROM oficina_versoes WHERE item_id = ? ORDER BY numero').all(i.id)
      const atual = versoes.find((v) => v.numero === i.versao)
      if (!atual || bytes(atual.conteudo) > CONTEUDO_MAX) {
        avisos.push(`Oficina "${i.titulo}": a versão atual passa de 900 KB (o limite da nuvem); o item fica de fora.`)
        continue
      }
      const cabem = versoes.filter((v) => bytes(v.conteudo) <= CONTEUDO_MAX)
      if (cabem.length < versoes.length) avisos.push(`Oficina "${i.titulo}": ${versoes.length - cabem.length} versão(ões) antiga(s) grande(s) demais ficam de fora.`)
      const inscritos = db.prepare('SELECT * FROM oficina_inscricoes WHERE item_id = ?').all(i.id)
      const avaliacoes = db.prepare('SELECT * FROM oficina_avaliacoes WHERE item_id = ?').all(i.id)
      const comentarios = db.prepare('SELECT * FROM oficina_comentarios WHERE item_id = ?').all(i.id)
      if (i.pacote_id && !pacotesOficina.has(i.pacote_id)) pacotesOficina.set(i.pacote_id, uidDe(i.autor_id))
      oficina.push({
        id: i.id,
        doc: {
          autor: uidDe(i.autor_id), tipo: i.tipo, titulo: i.titulo, descricao: i.descricao ?? '',
          tags: i.tags ? i.tags.split(',').filter(Boolean) : [], sistema: i.sistema ?? null, pacoteId: i.pacote_id ?? null,
          versao: i.versao, rotulo: atual.rotulo, versaoNotas: atual.notas ?? '', versaoCriada: atual.criada,
          historico: cabem.map((v) => ({ numero: v.numero, rotulo: v.rotulo, notas: v.notas ?? '', criada: v.criada, tamanho: bytes(v.conteudo) })),
          criado: i.criado, atualizado: i.atualizado, oculto: !!i.oculto, motivoOculto: i.motivo_oculto ?? null,
          inscritos: inscritos.length, notaSoma: avaliacoes.reduce((s, a) => s + a.nota, 0), notaN: avaliacoes.length,
        },
        versoes: cabem.map((v) => ({ id: String(v.numero), doc: { numero: v.numero, rotulo: v.rotulo, notas: v.notas ?? '', conteudo: v.conteudo, criada: v.criada } })),
        inscritos: inscritos.map((x) => ({ id: uidDe(x.usuario_id), doc: { uid: uidDe(x.usuario_id), criada: x.criada } })),
        avaliacoes: avaliacoes.map((a) => ({ id: uidDe(a.usuario_id), doc: { nota: a.nota } })),
        comentarios: comentarios.map((c) => ({ id: String(c.id), doc: { autor: uidDe(c.usuario_id), texto: c.texto, criado: c.criado, oculto: !!c.oculto } })),
      })
    }
  }
  const itensCopiados = new Set(oficina.map((i) => i.id))
  const denuncias = existe(db, 'oficina_denuncias')
    ? db.prepare('SELECT * FROM oficina_denuncias WHERE resolvida = 0').all()
        .filter((d) => d.item_id && itensCopiados.has(d.item_id))
        .map((d) => ({ id: `${d.alvo}_${d.alvo_id}_${uidDe(d.usuario_id)}`,
                       doc: { autor: uidDe(d.usuario_id), alvo: d.alvo, alvoId: String(d.alvo_id), itemId: d.item_id,
                              motivo: d.motivo, criada: d.criada, resolvida: false } }))
    : []

  // cadastro e convites
  const cadastro = (existe(db, 'config') && db.prepare("SELECT valor FROM config WHERE chave = 'cadastro'").get()?.valor) || 'aberto'
  const convites = existe(db, 'convites_cadastro')
    ? db.prepare('SELECT * FROM convites_cadastro').all().map((c) => ({
        id: c.codigo, doc: { criado: c.criado, expira: c.expira, nota: c.nota ?? null, usadoPor: c.usado_por ? uidDe(c.usado_por) : null } }))
    : []

  return { contas, fichas, mesas, oficina, pacotesOficina, denuncias, cadastro, convites, avisos }
}

export function resumo(d) {
  const soma = (l, f) => l.reduce((s, x) => s + f(x), 0)
  return [
    `Contas: ${d.contas.length} (${d.contas.filter((c) => c.provisorio).length} com e-mail provisório, ${d.contas.filter((c) => c.conta.admin).length} da administração)`,
    `Fichas: ${d.fichas.filter((f) => !f.doc.apagada).length} (+ ${d.fichas.filter((f) => f.doc.apagada).length} marcas de apagadas)`,
    `Mesas: ${d.mesas.length} (${soma(d.mesas, (m) => m.rolagens.length)} rolagens, ${soma(d.mesas, (m) => m.notas.length)} notas, ${soma(d.mesas, (m) => m.pacotes.length)} pacotes)`,
    `Oficina: ${d.oficina.length} itens (${soma(d.oficina, (i) => i.versoes.length)} versões, ${soma(d.oficina, (i) => i.comentarios.length)} comentários), ${d.denuncias.length} denúncias abertas`,
    `Cadastro: ${d.cadastro}; convites: ${d.convites.length}`,
  ].join('\n')
}

// ---------------------------------------------------------------------
// Gravação
// ---------------------------------------------------------------------
/** Confere se algo no Firebase já ocupa um nome ou e-mail com outra conta (ex.: contas de teste). */
export async function conflitos(d, auth, fs) {
  const problemas = []
  for (const c of d.contas) {
    const nome = await fs.doc(`nomes/${c.usuario.toLowerCase()}`).get()
    if (nome.exists && nome.data().uid !== c.uid)
      problemas.push(`O nome "${c.usuario}" já é de outra conta na nuvem (criada para teste?). Apague essa conta no console antes.`)
    const login = await auth.getUserByEmail(c.email).catch(() => null)
    if (login && login.uid !== c.uid)
      problemas.push(`O e-mail ${c.email} (de ${c.usuario}) já tem outro login na nuvem. Apague esse login em Authentication antes.`)
  }
  return problemas
}

export async function gravar(d, auth, fs, log = console.log) {
  // 1. logins, com as senhas de antes (scrypt N=16384, r=8, p=1, 64 bytes: o padrão do Node)
  const jaExistem = new Set()
  for (const c of d.contas) if (await auth.getUser(c.uid).catch(() => null)) jaExistem.add(c.uid)
  const novos = d.contas.filter((c) => !jaExistem.has(c.uid))
  for (let i = 0; i < novos.length; i += 1000) {
    const lote = novos.slice(i, i + 1000)
    const r = await auth.importUsers(lote.map((c) => ({
      uid: c.uid, email: c.email, emailVerified: c.emailConfirmado, disabled: false,
      passwordHash: c.hash, passwordSalt: c.sal,
    })), { hash: { algorithm: 'STANDARD_SCRYPT', memoryCost: 16384, parallelization: 1, blockSize: 8, derivedKeyLength: 64 } })
    for (const e of r.errors) log(`  ! login de ${lote[e.index].usuario}: ${e.error.message}`)
  }
  log(`Logins: ${novos.length} importados, ${jaExistem.size} já estavam lá.`)

  // 2. documentos
  const w = fs.bulkWriter()
  let falhas = 0
  w.onWriteError((e) => { if (e.failedAttempts < 3) return true; falhas++; log(`  ! ${e.documentRef.path}: ${e.message}`); return false })
  const set = (caminho, dados) => w.set(fs.doc(caminho), dados)

  set('config/geral', { cadastro: d.cadastro })
  for (const c of d.convites) set(`convites/${c.id}`, c.doc)
  for (const c of d.contas) {
    set(`contas/${c.uid}`, c.conta)
    set(`perfis/${c.uid}`, c.perfil)
    set(`nomes/${c.usuario.toLowerCase()}`, { uid: c.uid })
    if (c.avatar) set(`avatares/${c.uid}`, c.avatar)
  }
  for (const f of d.fichas) set(`fichas/${f.uid}/lista/${f.id}`, f.doc)
  for (const m of d.mesas) {
    set(`mesas/${m.id}`, m.doc)
    set(`convitesMesa/${m.doc.convite}`, { mesa: m.id })
    for (const x of m.membros) set(`mesas/${m.id}/membros/${x.uid}`, x)
    for (const r of m.rolagens) set(`mesas/${m.id}/rolagens/${r.id}`, r.doc)
    for (const n of m.notas) set(`mesas/${m.id}/notas/${n.id}`, n.doc)
    for (const p of m.pacotes) set(`mesas/${m.id}/pacotes/${p.id}`, p.doc)
    if (m.combate) set(`mesas/${m.id}/combate/atual`, m.combate)
  }
  for (const [pid, autor] of d.pacotesOficina) set(`pacotesOficina/${pid}`, { autor })
  for (const i of d.oficina) {
    set(`oficina/${i.id}`, i.doc)
    for (const sub of ['versoes', 'inscritos', 'avaliacoes', 'comentarios'])
      for (const x of i[sub]) set(`oficina/${i.id}/${sub}/${x.id}`, x.doc)
  }
  for (const x of d.denuncias) set(`denuncias/${x.id}`, x.doc)
  await w.close()
  log(`Documentos gravados${falhas ? `, com ${falhas} falha(s)` : ''}.`)
  return { falhas }
}

// ---------------------------------------------------------------------
// Linha de comando
// ---------------------------------------------------------------------
async function principal() {
  const args = process.argv.slice(2)
  const valor = (nome) => { const i = args.indexOf(nome); return i >= 0 ? args[i + 1] : undefined }
  const banco = valor('--banco')
  if (!banco || args.includes('--ajuda')) {
    console.log('Uso: node migrar.mjs --banco ../servidor/sarp.db [--ensaio | --chave chave-de-servico.json]')
    process.exit(banco ? 0 : 1)
  }
  const db = new DatabaseSync(banco, { readOnly: true })
  const dados = lerBanco(db)
  console.log(resumo(dados))
  if (dados.avisos.length) console.log('\nAvisos:\n' + dados.avisos.map((a) => '  - ' + a).join('\n'))
  const provisorios = dados.contas.filter((c) => c.provisorio)
  if (provisorios.length) {
    console.log('\nContas sem e-mail: entram com o e-mail provisório abaixo e a senha de sempre, e depois cadastram o e-mail delas em Minha conta.')
    for (const c of provisorios) console.log(`  ${c.usuario}: ${c.email}`)
  }
  if (args.includes('--ensaio')) { console.log('\nEnsaio: nada foi gravado.'); return }

  const { initializeApp, cert } = await import('firebase-admin/app')
  const { getAuth } = await import('firebase-admin/auth')
  const { getFirestore } = await import('firebase-admin/firestore')
  let app
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    app = initializeApp({ projectId: process.env.GCLOUD_PROJECT ?? 'demo-sarp' })
  } else {
    const arq = valor('--chave')
    if (!arq) { console.error('\nFalta --chave (o arquivo da chave de serviço do Firebase).'); process.exit(1) }
    const chave = JSON.parse(readFileSync(arq.replace(/^~(?=\/|$)/, homedir()), 'utf8'))
    app = initializeApp({ credential: cert(chave), projectId: chave.project_id })
    if (!args.includes('--sim')) {
      const rl = createInterface({ input: process.stdin, output: process.stdout })
      const r = await rl.question(`\nCopiar tudo para o projeto "${chave.project_id}"? Escreva o nome do projeto para confirmar: `)
      rl.close()
      if (r.trim() !== chave.project_id) { console.log('Cancelado.'); return }
    }
  }
  const auth = getAuth(app), fs = getFirestore(app)
  const problemas = await conflitos(dados, auth, fs)
  if (problemas.length) {
    console.error('\nNada foi gravado. Antes, resolva:\n' + problemas.map((p) => '  - ' + p).join('\n'))
    process.exit(1)
  }
  console.log('')
  const { falhas } = await gravar(dados, auth, fs)
  console.log(falhas ? '\nTerminou com falhas (veja acima). Pode rodar de novo.' : '\nPronto. Todos entram com o e-mail e a senha de sempre.')
  const conferir = valor('--conferir')
  if (conferir && !process.env.FIRESTORE_EMULATOR_HOST) {
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    const senha = await rl.question(`\nSenha de ${conferir} (a de sempre), para conferir o login na nuvem: `)
    rl.close()
    console.log(await conferirSenha(conferir, senha)
      ? 'Login conferido: as senhas de antes funcionam na nuvem.'
      : 'O login NÃO funcionou com essa senha. Confira se digitou certo; se continuar, avise a frente do App antes de desligar o servidor.')
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  principal().catch((e) => { console.error(e); process.exit(1) })
}

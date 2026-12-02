#!/usr/bin/env node
// =====================================================================
// SARP 2 — servidor da mesa
// Contas, sessões e fichas sincronizadas. Também serve o app (app/dist).
// Sem dependências: só Node.js 22.13 ou mais novo (usa node:sqlite).
//
//   node servidor.js
//
// Configuração (tudo opcional), no arquivo servidor/config.json (veja config.exemplo.json)
// ou por variáveis de ambiente, que têm prioridade:
//   PORTA            porta HTTP (padrão 2277)
//   SARP_DADOS       arquivo do banco (padrão: servidor/sarp.db)
//   SARP_APP         pasta do app compilado (padrão: app/dist)
//   SARP_CADASTRO    modo de cadastro inicial: "aberto", "convite" ou "fechado".
//                    Depois a administração muda isso pelo app.
//   SARP_SMTP_HOST, SARP_SMTP_PORTA, SARP_SMTP_USUARIO, SARP_SMTP_SENHA, SARP_SMTP_REMETENTE
//                    envio de e-mail (ex.: Gmail com senha de app).
// =====================================================================
import { randomBytes } from 'node:crypto'
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'
import { dirname, extname, join, normalize, resolve, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import {
  conferirSenha, DIA, EMAIL_VALIDO, ErroHttp, gerarHashSenha, nomeAparelho, sha256, USUARIO_VALIDO, validarSenhaNova,
} from './comum.js'
import { criarRotasConta } from './contas.js'
import { criarRotasOficina, criarTabelasOficina } from './oficina.js'
import { enviarEmail } from './email.js'

const AQUI = dirname(fileURLToPath(import.meta.url))

/**
 * IP de quem fez o pedido. Pelo túnel da Cloudflare, tudo chega do próprio computador
 * (o cloudflared), e o IP real vem no cabeçalho CF-Connecting-IP. O cabeçalho só vale
 * quando a conexão é local: de fora, qualquer um poderia inventá-lo.
 */
export function ipDoCliente(req) {
  const direto = req.socket.remoteAddress ?? '?'
  const local = direto === '127.0.0.1' || direto === '::1' || direto === '::ffff:127.0.0.1'
  const cf = req.headers['cf-connecting-ip']
  return local && typeof cf === 'string' && cf ? cf.trim() : direto
}

/** Lê servidor/config.json (se existir) e aplica as variáveis de ambiente por cima. */
export function lerConfig(arquivo = join(AQUI, 'config.json')) {
  let c = {}
  if (existsSync(arquivo)) {
    try { c = JSON.parse(readFileSync(arquivo, 'utf8')) } catch (e) { console.error(`config.json inválido: ${e.message}`) }
  }
  const env = process.env
  const smtp = { ...(c.smtp ?? {}) }
  if (env.SARP_SMTP_HOST) smtp.host = env.SARP_SMTP_HOST
  if (env.SARP_SMTP_PORTA) smtp.porta = Number(env.SARP_SMTP_PORTA)
  if (env.SARP_SMTP_USUARIO) smtp.usuario = env.SARP_SMTP_USUARIO
  if (env.SARP_SMTP_SENHA) smtp.senha = env.SARP_SMTP_SENHA
  if (env.SARP_SMTP_REMETENTE) smtp.remetente = env.SARP_SMTP_REMETENTE
  return {
    porta: Number(env.PORTA ?? c.porta ?? 2277),
    dados: env.SARP_DADOS ?? c.dados ?? join(AQUI, 'sarp.db'),
    app: resolve(env.SARP_APP ?? c.app ?? join(AQUI, '..', 'app', 'dist')),
    cadastro: env.SARP_CADASTRO ?? c.cadastro ?? 'aberto',
    smtp: smtp.host ? smtp : null,
  }
}
const CONFIG = lerConfig()
const ARQ_DADOS = CONFIG.dados
const PASTA_APP = CONFIG.app
const SESSAO_CURTA = 12 * 60 * 60 * 1000 // sem "salvar senha"
const SESSAO_LONGA = 90 * DIA            // com "salvar senha"
const LIMITE_CORPO = 2 * 1024 * 1024     // 2 MB por requisição

// ---------------------------------------------------------------------
// Banco de dados
// ---------------------------------------------------------------------
export function abrirBanco(arquivo = ARQ_DADOS) {
  const db = new DatabaseSync(arquivo)
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS usuarios (
      id        INTEGER PRIMARY KEY,
      usuario   TEXT NOT NULL UNIQUE COLLATE NOCASE,
      senha     TEXT NOT NULL,           -- scrypt, "sal:hash" em hex
      criado    INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessoes (
      token     TEXT PRIMARY KEY,        -- sha256 do token; o token em si não é guardado
      usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
      expira    INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS fichas (
      usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
      id         TEXT NOT NULL,
      atualizada INTEGER NOT NULL,       -- milissegundos; a mais nova vence
      dados      TEXT,                   -- JSON da ficha; NULL se apagada
      apagada    INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (usuario_id, id)
    );
    CREATE TABLE IF NOT EXISTS mesas (
      id        TEXT PRIMARY KEY,
      nome      TEXT NOT NULL,
      mestre_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
      convite   TEXT NOT NULL UNIQUE,
      criada    INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS membros (
      mesa_id    TEXT NOT NULL REFERENCES mesas(id) ON DELETE CASCADE,
      usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
      PRIMARY KEY (mesa_id, usuario_id)
    );
    CREATE TABLE IF NOT EXISTS pacotes_mesa (
      mesa_id    TEXT NOT NULL REFERENCES mesas(id) ON DELETE CASCADE,
      pacote_id  TEXT NOT NULL,
      nome       TEXT NOT NULL,
      texto      TEXT NOT NULL,
      atualizado INTEGER NOT NULL,
      PRIMARY KEY (mesa_id, pacote_id)
    );
    CREATE TABLE IF NOT EXISTS rolagens (
      id         INTEGER PRIMARY KEY,
      mesa_id    TEXT NOT NULL REFERENCES mesas(id) ON DELETE CASCADE,
      usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
      quando     INTEGER NOT NULL,
      secreta    INTEGER NOT NULL DEFAULT 0,
      dados      TEXT NOT NULL            -- JSON: personagem, teste, nivel, dados, escolhido, grau, modo
    );
    CREATE INDEX IF NOT EXISTS rolagens_mesa ON rolagens (mesa_id, id);
    CREATE TABLE IF NOT EXISTS combates (
      mesa_id    TEXT PRIMARY KEY REFERENCES mesas(id) ON DELETE CASCADE,
      dados      TEXT NOT NULL,           -- JSON: rodada, vez, ordem
      atualizado INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS codigos (
      usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
      tipo       TEXT NOT NULL,           -- confirmar_email | recuperar_senha
      codigo     TEXT NOT NULL,           -- sha256 do código de 6 números
      expira     INTEGER NOT NULL,
      tentativas INTEGER NOT NULL DEFAULT 0,
      valor      TEXT,                    -- ex.: o e-mail que está sendo confirmado
      PRIMARY KEY (usuario_id, tipo)
    );
    CREATE TABLE IF NOT EXISTS convites_cadastro (
      codigo     TEXT PRIMARY KEY,
      criado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
      criado     INTEGER NOT NULL,
      expira     INTEGER NOT NULL,
      nota       TEXT,
      usado_por  INTEGER REFERENCES usuarios(id) ON DELETE SET NULL
    );
    CREATE TABLE IF NOT EXISTS notas (
      id         INTEGER PRIMARY KEY,
      mesa_id    TEXT NOT NULL REFERENCES mesas(id) ON DELETE CASCADE,
      autor_id   INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
      titulo     TEXT NOT NULL,
      texto      TEXT NOT NULL,
      privada    INTEGER NOT NULL DEFAULT 0,   -- 1 = só o mestre vê
      fixada     INTEGER NOT NULL DEFAULT 0,
      criada     INTEGER NOT NULL,
      atualizada INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS notas_mesa ON notas (mesa_id);
    CREATE TABLE IF NOT EXISTS config (
      chave TEXT PRIMARY KEY,
      valor TEXT NOT NULL
    );
    PRAGMA foreign_keys = ON;
  `)
  // Colunas acrescentadas em versões novas (bancos antigos ganham sem perder nada).
  const acrescentar = (tabela, coluna, tipo) => {
    const existentes = db.prepare(`PRAGMA table_info(${tabela})`).all().map((c) => c.name)
    if (!existentes.includes(coluna)) db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${tipo}`)
  }
  for (const [col, tipo] of [['nome', 'TEXT'], ['email', 'TEXT'], ['email_confirmado', 'INTEGER NOT NULL DEFAULT 0'],
    ['cor', 'TEXT'], ['avatar', 'BLOB'], ['avatar_tipo', 'TEXT'], ['avatar_versao', 'INTEGER'],
    ['admin', 'INTEGER NOT NULL DEFAULT 0'], ['bloqueado', 'INTEGER NOT NULL DEFAULT 0']]) acrescentar('usuarios', col, tipo)
  for (const [col, tipo] of [['criada', 'INTEGER'], ['ultimo_uso', 'INTEGER'], ['aparelho', 'TEXT']]) acrescentar('sessoes', col, tipo)
  // Todo servidor tem administração: se ninguém é admin, a conta mais antiga vira.
  if (!db.prepare('SELECT 1 FROM usuarios WHERE admin = 1').get())
    db.exec('UPDATE usuarios SET admin = 1 WHERE id = (SELECT id FROM usuarios ORDER BY criado, id LIMIT 1)')
  // Bancos criados antes das mesas: acrescenta a coluna da mesa nas fichas.
  const colunas = db.prepare('PRAGMA table_info(fichas)').all().map((c) => c.name)
  if (!colunas.includes('mesa_id')) db.exec('ALTER TABLE fichas ADD COLUMN mesa_id TEXT')
  criarTabelasOficina(db)
  return db
}

// ---------------------------------------------------------------------
// API
// ---------------------------------------------------------------------
const ID_VALIDO = /^[A-Za-z0-9_-]{1,64}$/
const LETRAS_CONVITE = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // sem 0/O, 1/I/L
const novoConvite = () => Array.from(randomBytes(6), (b) => LETRAS_CONVITE[b % LETRAS_CONVITE.length]).join('')

export function criarApi(db, opcoes = {}) {
  // modo de cadastro: guardado no banco; o da configuração só vale até a administração mudar
  const cfgGet = db.prepare('SELECT valor FROM config WHERE chave = ?')
  const cfgSet = db.prepare('INSERT INTO config (chave, valor) VALUES (?, ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor')
  const config = {
    obter: (chave) => cfgGet.get(chave)?.valor ?? (chave === 'cadastro' ? (opcoes.cadastro ?? CONFIG.cadastro) : undefined),
    definir: (chave, valor) => cfgSet.run(chave, String(valor)),
  }
  const smtp = opcoes.smtp === undefined ? CONFIG.smtp : opcoes.smtp
  const email = {
    disponivel: !!(opcoes.enviarEmail || smtp),
    enviar: (para, assunto, texto) => (opcoes.enviarEmail ?? ((p, a, x) => enviarEmail(smtp, { para: p, assunto: a, texto: x })))(para, assunto, texto),
  }

  const q = {
    usuarioPorNome: db.prepare('SELECT * FROM usuarios WHERE usuario = ?'),
    criarUsuario: db.prepare('INSERT INTO usuarios (usuario, senha, criado, admin, email) VALUES (?, ?, ?, ?, ?)'),
    contarUsuarios: db.prepare('SELECT count(*) AS n FROM usuarios'),
    convite: db.prepare('SELECT * FROM convites_cadastro WHERE codigo = ?'),
    usarConvite: db.prepare('UPDATE convites_cadastro SET usado_por = ? WHERE codigo = ? AND usado_por IS NULL'),
    criarSessao: db.prepare('INSERT INTO sessoes (token, usuario_id, expira, criada, ultimo_uso, aparelho) VALUES (?, ?, ?, ?, ?, ?)'),
    sessao: db.prepare(`SELECT s.usuario_id, s.expira, s.ultimo_uso, u.usuario, u.bloqueado FROM sessoes s
                        JOIN usuarios u ON u.id = s.usuario_id WHERE s.token = ?`),
    usarSessao: db.prepare('UPDATE sessoes SET ultimo_uso = ? WHERE token = ?'),
    pessoasDaMesa: db.prepare(`SELECT u.usuario, u.nome, u.cor, u.avatar_versao FROM membros mb
                               JOIN usuarios u ON u.id = mb.usuario_id WHERE mb.mesa_id = ?`),
    apagarSessao: db.prepare('DELETE FROM sessoes WHERE token = ?'),
    limparSessoes: db.prepare('DELETE FROM sessoes WHERE expira < ?'),
    fichas: db.prepare('SELECT id, atualizada, dados, apagada FROM fichas WHERE usuario_id = ?'),
    ficha: db.prepare('SELECT id, atualizada, dados, apagada FROM fichas WHERE usuario_id = ? AND id = ?'),
    gravarFicha: db.prepare(`INSERT INTO fichas (usuario_id, id, atualizada, dados, apagada, mesa_id) VALUES (?, ?, ?, ?, ?, ?)
                             ON CONFLICT (usuario_id, id) DO UPDATE SET
                               atualizada = excluded.atualizada, dados = excluded.dados,
                               apagada = excluded.apagada, mesa_id = excluded.mesa_id`),
    criarMesa: db.prepare('INSERT INTO mesas (id, nome, mestre_id, convite, criada) VALUES (?, ?, ?, ?, ?)'),
    mesa: db.prepare('SELECT * FROM mesas WHERE id = ?'),
    mesaPorConvite: db.prepare('SELECT * FROM mesas WHERE convite = ?'),
    mesasDe: db.prepare(`SELECT m.*, u.usuario AS mestre FROM mesas m JOIN membros mb ON mb.mesa_id = m.id
                         JOIN usuarios u ON u.id = m.mestre_id WHERE mb.usuario_id = ? ORDER BY m.criada`),
    membrosDe: db.prepare(`SELECT u.usuario FROM membros mb JOIN usuarios u ON u.id = mb.usuario_id
                           WHERE mb.mesa_id = ? ORDER BY u.usuario`),
    ehMembro: db.prepare('SELECT 1 AS ok FROM membros WHERE mesa_id = ? AND usuario_id = ?'),
    entrarMesa: db.prepare('INSERT OR IGNORE INTO membros (mesa_id, usuario_id) VALUES (?, ?)'),
    sairMesa: db.prepare('DELETE FROM membros WHERE mesa_id = ? AND usuario_id = ?'),
    desligarFichas: db.prepare('UPDATE fichas SET mesa_id = NULL WHERE mesa_id = ? AND usuario_id = ?'),
    desligarTodas: db.prepare('UPDATE fichas SET mesa_id = NULL WHERE mesa_id = ?'),
    apagarMesa: db.prepare('DELETE FROM mesas WHERE id = ?'),
    trocarConvite: db.prepare('UPDATE mesas SET convite = ? WHERE id = ?'),
    fichasDaMesa: db.prepare(`SELECT f.id, f.atualizada, f.dados, u.usuario AS dono FROM fichas f
                              JOIN usuarios u ON u.id = f.usuario_id
                              JOIN membros mb ON mb.mesa_id = f.mesa_id AND mb.usuario_id = f.usuario_id
                              WHERE f.mesa_id = ? AND f.apagada = 0 ORDER BY u.usuario, f.id`),
    pacotesDaMesa: db.prepare('SELECT pacote_id AS id, nome, texto, atualizado FROM pacotes_mesa WHERE mesa_id = ? ORDER BY nome'),
    gravarPacote: db.prepare(`INSERT INTO pacotes_mesa (mesa_id, pacote_id, nome, texto, atualizado) VALUES (?, ?, ?, ?, ?)
                              ON CONFLICT (mesa_id, pacote_id) DO UPDATE SET
                                nome = excluded.nome, texto = excluded.texto, atualizado = excluded.atualizado`),
    apagarPacote: db.prepare('DELETE FROM pacotes_mesa WHERE mesa_id = ? AND pacote_id = ?'),
    notasDaMesa: db.prepare(`SELECT n.*, u.usuario AS autor FROM notas n LEFT JOIN usuarios u ON u.id = n.autor_id
                             WHERE n.mesa_id = ? AND (n.privada = 0 OR ? = 1) ORDER BY n.fixada DESC, n.atualizada DESC`),
    nota: db.prepare(`SELECT n.*, u.usuario AS autor FROM notas n LEFT JOIN usuarios u ON u.id = n.autor_id
                      WHERE n.mesa_id = ? AND n.id = ?`),
    criarNota: db.prepare(`INSERT INTO notas (mesa_id, autor_id, titulo, texto, privada, fixada, criada, atualizada)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`),
    mudarNota: db.prepare('UPDATE notas SET titulo = ?, texto = ?, privada = ?, fixada = ?, atualizada = ? WHERE id = ?'),
    apagarNota: db.prepare('DELETE FROM notas WHERE id = ?'),
    resumoNotas: db.prepare(`SELECT COUNT(*) AS n, MAX(atualizada) AS ultima FROM notas WHERE mesa_id = ? AND (privada = 0 OR ? = 1)`),
    usuarioId: db.prepare('SELECT id FROM usuarios WHERE usuario = ?'),
    fichaNaMesa: db.prepare(`SELECT f.usuario_id, f.id, f.atualizada, f.dados FROM fichas f
                             JOIN usuarios u ON u.id = f.usuario_id
                             JOIN membros mb ON mb.mesa_id = f.mesa_id AND mb.usuario_id = f.usuario_id
                             WHERE f.mesa_id = ? AND u.usuario = ? AND f.id = ? AND f.apagada = 0`),
    atualizarDados: db.prepare('UPDATE fichas SET dados = ?, atualizada = ? WHERE usuario_id = ? AND id = ?'),
    criarRolagem: db.prepare('INSERT INTO rolagens (mesa_id, usuario_id, quando, secreta, dados) VALUES (?, ?, ?, ?, ?)'),
    rolagensDesde: db.prepare(`SELECT r.id, r.quando, r.secreta, r.dados, u.usuario FROM rolagens r
                               JOIN usuarios u ON u.id = r.usuario_id
                               WHERE r.mesa_id = ? AND r.id > ? AND (r.secreta = 0 OR ? = 1 OR r.usuario_id = ?)
                               ORDER BY r.id DESC LIMIT 60`),
    combate: db.prepare('SELECT dados, atualizado FROM combates WHERE mesa_id = ?'),
    gravarCombate: db.prepare(`INSERT INTO combates (mesa_id, dados, atualizado) VALUES (?, ?, ?)
                               ON CONFLICT (mesa_id) DO UPDATE SET dados = excluded.dados, atualizado = excluded.atualizado`),
    apagarCombate: db.prepare('DELETE FROM combates WHERE mesa_id = ?'),
  }

  /**
   * Soma as diferenças de estado (dano, agravado, energia, desgaste de armadura e
   * contadores) numa ficha. Só os contadores podem ficar negativos: eles guardam a
   * diferença em relação ao valor inicial.
   */
  function somarEstado(dados, delta) {
    const e = (dados.estado ??= {})
    for (const campo of ['dano', 'agravado', 'desgaste', 'contadores']) {
      if (!delta[campo] || typeof delta[campo] !== 'object') continue
      e[campo] ??= {}
      for (const [membro, v] of Object.entries(delta[campo])) {
        if (!/^[A-Za-z0-9_-]{1,64}$/.test(membro) || !Number.isFinite(v)) continue
        const soma = (e[campo][membro] ?? 0) + v
        const novo = campo === 'contadores' ? soma : Math.max(0, soma)
        if (novo) e[campo][membro] = novo
        else delete e[campo][membro]
      }
    }
    if (Number.isFinite(delta.energia_gasta))
      e.energia_gasta = Math.max(0, (e.energia_gasta ?? 0) + delta.energia_gasta)
    return dados
  }

  // Limite simples de tentativas de login: 10 erros por IP a cada 10 minutos.
  const erros = new Map()
  const bloqueado = (ip) => {
    const e = erros.get(ip)
    return e && e.n >= 10 && Date.now() - e.desde < 10 * 60 * 1000
  }
  const anotarErro = (ip) => {
    const e = erros.get(ip)
    if (!e || Date.now() - e.desde > 10 * 60 * 1000) erros.set(ip, { n: 1, desde: Date.now() })
    else e.n++
  }

  function abrirSessao(usuario, lembrar, req, aparelho) {
    const token = randomBytes(32).toString('base64url')
    const agora = Date.now()
    const expira = agora + (lembrar ? SESSAO_LONGA : SESSAO_CURTA)
    q.criarSessao.run(sha256(token), usuario.id, expira, agora, agora, nomeAparelho(aparelho, req?.headers?.['user-agent']))
    q.limparSessoes.run(agora)
    return { token, usuario: usuario.usuario, expira }
  }

  function autenticar(req) {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')
    if (!m) throw new ErroHttp(401, 'Entre na sua conta para continuar.')
    const token = sha256(m[1])
    const s = q.sessao.get(token)
    if (!s || s.expira < Date.now()) throw new ErroHttp(401, 'A sessão expirou. Entre de novo.')
    if (s.bloqueado) throw new ErroHttp(401, 'Esta conta foi bloqueada pela administração do servidor.')
    // "último acesso" com folga de 5 minutos, para não gravar a cada chamada
    if (!s.ultimo_uso || Date.now() - s.ultimo_uso > 5 * 60 * 1000) q.usarSessao.run(Date.now(), token)
    return { id: s.usuario_id, usuario: s.usuario, token }
  }
  const rotasConta = criarRotasConta(db, { autenticar, email, config })
  const rotasOficina = criarRotasOficina(db, { autenticar })

  const formatar = (f) => ({
    id: f.id, atualizada: f.atualizada, apagada: !!f.apagada, dados: f.dados ? JSON.parse(f.dados) : null,
  })

  /** Devolve { status, corpo } para uma requisição da API. */
  return async function api(metodo, caminho, corpo, req) {
    if (metodo === 'GET' && caminho === '/api/saude')
      return { status: 200, corpo: { ok: true, nome: 'SARP', cadastro: config.obter('cadastro'), emailDisponivel: email.disponivel, agora: Date.now() } }

    if (metodo === 'POST' && (caminho === '/api/cadastro' || caminho === '/api/entrar')) {
      const ip = ipDoCliente(req)
      if (bloqueado(ip)) throw new ErroHttp(429, 'Muitas tentativas. Espere alguns minutos.')
      const usuario = String(corpo?.usuario ?? '').trim()
      const senha = String(corpo?.senha ?? '')
      const lembrar = !!corpo?.lembrar
      const aparelho = String(corpo?.aparelho ?? '')
      if (caminho === '/api/cadastro') {
        const primeira = q.contarUsuarios.get().n === 0
        const modo = config.obter('cadastro')
        let convite = null
        // a primeira conta sempre pode ser criada: ela vira a administração
        if (!primeira && modo === 'fechado') throw new ErroHttp(403, 'Este servidor não aceita contas novas.')
        if (!primeira && modo === 'convite') {
          const codigo = String(corpo?.convite ?? '').trim().toUpperCase()
          convite = q.convite.get(codigo)
          if (!convite || convite.usado_por || convite.expira < Date.now())
            throw new ErroHttp(403, codigo ? 'Código de convite inválido, expirado ou já usado.' : 'Este servidor só aceita contas com código de convite.')
        }
        if (!USUARIO_VALIDO.test(usuario))
          throw new ErroHttp(400, 'O usuário precisa ter de 3 a 32 letras, números, ponto, hífen ou sublinhado.')
        validarSenhaNova(senha)
        const emailInformado = String(corpo?.email ?? '').trim()
        if (emailInformado && !EMAIL_VALIDO.test(emailInformado)) throw new ErroHttp(400, 'E-mail inválido.')
        if (q.usuarioPorNome.get(usuario)) throw new ErroHttp(409, 'Já existe uma conta com esse usuário.')
        q.criarUsuario.run(usuario, gerarHashSenha(senha), Date.now(), primeira ? 1 : 0, emailInformado || null)
        const novo = q.usuarioPorNome.get(usuario)
        if (convite) q.usarConvite.run(novo.id, convite.codigo)
        const sessao = abrirSessao(novo, lembrar, req, aparelho)
        // com e-mail informado, já manda o código de confirmação (se o servidor envia e-mails)
        if (emailInformado && email.disponivel) {
          req.headers.authorization = `Bearer ${sessao.token}`
          await rotasConta('POST', '/api/eu/email/reenviar', {}, req).catch(() => {})
        }
        return { status: 201, corpo: { ...sessao, admin: primeira } }
      }
      const u = q.usuarioPorNome.get(usuario)
      if (!u || !conferirSenha(senha, u.senha)) {
        anotarErro(ip)
        throw new ErroHttp(401, 'Usuário ou senha incorretos.')
      }
      if (u.bloqueado) throw new ErroHttp(403, 'Esta conta foi bloqueada pela administração do servidor.')
      return { status: 200, corpo: abrirSessao(u, lembrar, req, aparelho) }
    }

    const daConta = await rotasConta(metodo, caminho, corpo, req)
    if (daConta) return daConta
    const daOficina = await rotasOficina(metodo, caminho, corpo, req)
    if (daOficina) return daOficina

    const quem = autenticar(req)

    if (metodo === 'POST' && caminho === '/api/sair') {
      q.apagarSessao.run(quem.token)
      return { status: 200, corpo: { ok: true } }
    }
    if (metodo === 'GET' && caminho === '/api/fichas')
      return { status: 200, corpo: { agora: Date.now(), fichas: q.fichas.all(quem.id).map(formatar) } }

    const m = /^\/api\/fichas\/([^/]+)$/.exec(caminho)
    if (m && (metodo === 'PUT' || metodo === 'DELETE')) {
      const id = decodeURIComponent(m[1])
      if (!ID_VALIDO.test(id)) throw new ErroHttp(400, 'Identificador de ficha inválido.')
      const atualizada = Number(corpo?.atualizada)
      if (!Number.isFinite(atualizada) || atualizada <= 0) throw new ErroHttp(400, 'Falta a data "atualizada".')
      if (metodo === 'PUT' && (typeof corpo?.dados !== 'object' || !corpo.dados?.ficha?.sistema))
        throw new ErroHttp(400, 'A ficha precisa ter "ficha.sistema".')
      const atual = q.ficha.get(quem.id, id)
      // A versão mais nova vence. Uma versão mais velha não sobrescreve nada.
      if (atual && atual.atualizada > atualizada)
        return { status: 200, corpo: { aceita: false, ficha: formatar(atual) } }
      if (metodo === 'PUT') {
        // a ficha só entra na mesa se o dono for membro dela
        const mesa = typeof corpo.dados.ficha.mesa === 'string' ? corpo.dados.ficha.mesa : null
        const mesaOk = mesa && q.ehMembro.get(mesa, quem.id) ? mesa : null
        q.gravarFicha.run(quem.id, id, atualizada, JSON.stringify(corpo.dados), 0, mesaOk)
      } else q.gravarFicha.run(quem.id, id, atualizada, null, 1, null)
      return { status: 200, corpo: { aceita: true, ficha: formatar(q.ficha.get(quem.id, id)) } }
    }

    // ----------------------------- mesas -----------------------------
    // nome de exibição, cor e versão do avatar de cada pessoa da mesa
    const pessoasDe = (mid) => Object.fromEntries(q.pessoasDaMesa.all(mid).map((p) =>
      [p.usuario, { nome: p.nome || p.usuario, cor: p.cor || null, avatar: p.avatar_versao || null }]))
    const mesaParaCliente = (m) => {
      const mestre = m.mestre_id === quem.id
      return {
        id: m.id, nome: m.nome, mestre: m.mestre, souMestre: mestre,
        convite: mestre ? m.convite : undefined,
        membros: q.membrosDe.all(m.id).map((x) => x.usuario),
        pessoas: pessoasDe(m.id),
      }
    }
    const pegarMesa = (mid, soMestre) => {
      const m = q.mesa.get(mid)
      if (!m || !q.ehMembro.get(mid, quem.id)) throw new ErroHttp(404, 'Mesa não encontrada.')
      if (soMestre && m.mestre_id !== quem.id) throw new ErroHttp(403, 'Só o mestre da mesa pode fazer isso.')
      return m
    }

    if (metodo === 'GET' && caminho === '/api/mesas')
      return { status: 200, corpo: { mesas: q.mesasDe.all(quem.id).map(mesaParaCliente) } }

    if (metodo === 'POST' && caminho === '/api/mesas') {
      const nome = String(corpo?.nome ?? '').trim().slice(0, 80)
      if (!nome) throw new ErroHttp(400, 'Dê um nome para a mesa.')
      const id = randomBytes(8).toString('hex')
      q.criarMesa.run(id, nome, quem.id, novoConvite(), Date.now())
      q.entrarMesa.run(id, quem.id)
      return { status: 201, corpo: mesaParaCliente({ ...q.mesa.get(id), mestre: quem.usuario }) }
    }

    if (metodo === 'POST' && caminho === '/api/mesas/entrar') {
      const codigo = String(corpo?.convite ?? '').trim().toUpperCase()
      const m = q.mesaPorConvite.get(codigo)
      if (!m) throw new ErroHttp(404, 'Nenhuma mesa com esse código. Confira com o mestre.')
      q.entrarMesa.run(m.id, quem.id)
      return { status: 200, corpo: mesaParaCliente(q.mesasDe.all(quem.id).find((x) => x.id === m.id)) }
    }

    let mm
    if ((mm = /^\/api\/mesas\/([a-f0-9]{16})(\/.*)?$/.exec(caminho))) {
      const [, mid, resto = ''] = mm
      if (metodo === 'DELETE' && resto === '') {
        pegarMesa(mid, true)
        q.desligarTodas.run(mid)
        q.apagarMesa.run(mid)
        return { status: 200, corpo: { ok: true } }
      }
      if (metodo === 'POST' && resto === '/sair') {
        const m = pegarMesa(mid, false)
        if (m.mestre_id === quem.id) throw new ErroHttp(400, 'O mestre não sai da mesa: apague a mesa se ela acabou.')
        q.sairMesa.run(mid, quem.id)
        q.desligarFichas.run(mid, quem.id)
        return { status: 200, corpo: { ok: true } }
      }
      if (metodo === 'POST' && resto === '/convite') {
        pegarMesa(mid, true)
        q.trocarConvite.run(novoConvite(), mid)
        return { status: 200, corpo: mesaParaCliente({ ...q.mesa.get(mid), mestre: quem.usuario }) }
      }
      let r
      if (metodo === 'GET' && resto === '/estado') {
        // tudo o que a tela da mesa precisa, numa chamada só
        const m = pegarMesa(mid, false)
        const souMestre = m.mestre_id === quem.id
        const desde = Number(new URL(req.url ?? '', 'http://x').searchParams.get('desde') ?? 0) || 0
        const rolagens = q.rolagensDesde.all(mid, desde, souMestre ? 1 : 0, quem.id)
          .map((r) => ({ id: r.id, quando: r.quando, usuario: r.usuario, secreta: !!r.secreta, ...JSON.parse(r.dados) }))
        const c = q.combate.get(mid)
        const fichas = souMestre
          ? q.fichasDaMesa.all(mid).map((f) => ({ id: f.id, dono: f.dono, atualizada: f.atualizada, dados: JSON.parse(f.dados) }))
          : undefined
        const rn = q.resumoNotas.get(mid, souMestre ? 1 : 0)
        return { status: 200, corpo: { agora: Date.now(), rolagens, combate: c ? JSON.parse(c.dados) : null, fichas, pessoas: pessoasDe(mid),
                                       notas: { quantas: rn.n, ultima: rn.ultima ?? 0 } } }
      }
      if (metodo === 'POST' && resto === '/rolagens') {
        const m = pegarMesa(mid, false)
        const d = corpo ?? {}
        const nums = (x) => Array.isArray(x) && x.length <= 2 && x.every((n) => Number.isInteger(n) && n >= 1 && n <= 100)
        if (!nums(d.dados) || !Number.isInteger(d.escolhido)) throw new ErroHttp(400, 'Rolagem inválida.')
        const registro = {
          personagem: String(d.personagem ?? '').slice(0, 80), teste: String(d.teste ?? '').slice(0, 80),
          nivel: Number(d.nivel) || 0, dados: d.dados, escolhido: d.escolhido,
          grau: String(d.grau ?? '').slice(0, 40), grauNome: String(d.grauNome ?? '').slice(0, 40),
          modo: ['normal', 'vantagem', 'desvantagem', 'local'].includes(d.modo) ? d.modo : 'normal',
        }
        const secreta = d.secreta && m.mestre_id === quem.id ? 1 : 0
        // rolagem feita sem conexão chega depois: guarda a hora em que foi rolada (até 7 dias atrás)
        const agora = Date.now()
        const quando = Number.isFinite(d.quando) && d.quando <= agora && d.quando > agora - 7 * DIA ? d.quando : agora
        const r = q.criarRolagem.run(mid, quem.id, quando, secreta, JSON.stringify(registro))
        return { status: 201, corpo: { id: Number(r.lastInsertRowid) } }
      }
      if (metodo === 'POST' && (r = /^\/fichas\/([^/]+)\/([^/]+)\/estado$/.exec(resto))) {
        // o mestre muda dano/energia de uma ficha da mesa mandando só a diferença
        pegarMesa(mid, true)
        const f = q.fichaNaMesa.get(mid, decodeURIComponent(r[1]), decodeURIComponent(r[2]))
        if (!f) throw new ErroHttp(404, 'Ficha não encontrada nesta mesa.')
        const dados = somarEstado(JSON.parse(f.dados), corpo?.delta ?? {})
        const atualizada = Math.max(Date.now(), f.atualizada + 1)
        q.atualizarDados.run(JSON.stringify(dados), atualizada, f.usuario_id, f.id)
        return { status: 200, corpo: { atualizada, dados } }
      }
      if (resto === '/combate' && (metodo === 'PUT' || metodo === 'DELETE')) {
        pegarMesa(mid, true)
        if (metodo === 'DELETE') { q.apagarCombate.run(mid); return { status: 200, corpo: { combate: null } } }
        const c = corpo?.combate
        if (!c || !Array.isArray(c.ordem) || c.ordem.length > 100) throw new ErroHttp(400, 'Combate inválido.')
        const limpo = {
          rodada: Math.max(1, Number(c.rodada) || 1), vez: Math.max(0, Number(c.vez) || 0),
          ordem: c.ordem.map((x) => ({
            chave: String(x.chave ?? '').slice(0, 140), nome: String(x.nome ?? '').slice(0, 80),
            dono: String(x.dono ?? '').slice(0, 40), npc: !!x.npc,
            grau: String(x.grau ?? '').slice(0, 40), grauNome: String(x.grauNome ?? '').slice(0, 40),
            d20: Number(x.d20) || 0, nivel: Number(x.nivel) || 0,
          })),
        }
        q.gravarCombate.run(mid, JSON.stringify(limpo), Date.now())
        return { status: 200, corpo: { combate: limpo } }
      }
      if (metodo === 'DELETE' && (r = /^\/membros\/([^/]+)$/.exec(resto))) {
        const m = pegarMesa(mid, true)
        const alvo = q.usuarioId.get(decodeURIComponent(r[1]))
        if (!alvo) throw new ErroHttp(404, 'Jogador não encontrado.')
        if (alvo.id === m.mestre_id) throw new ErroHttp(400, 'O mestre não pode ser removido.')
        q.sairMesa.run(mid, alvo.id)
        q.desligarFichas.run(mid, alvo.id)
        return { status: 200, corpo: mesaParaCliente({ ...m, mestre: quem.usuario }) }
      }
      if (metodo === 'GET' && resto === '/fichas') {
        pegarMesa(mid, true)
        const fichas = q.fichasDaMesa.all(mid).map((f) => ({ id: f.id, dono: f.dono, atualizada: f.atualizada, dados: JSON.parse(f.dados) }))
        return { status: 200, corpo: { agora: Date.now(), fichas } }
      }
      // ---- diário: notas da mesa ----
      // Todos da mesa leem e escrevem as notas abertas; as privadas são só do mestre.
      // Editar ou apagar: quem escreveu ou o mestre.
      const notaParaCliente = (n) => ({ id: n.id, titulo: n.titulo, texto: n.texto, privada: !!n.privada, fixada: !!n.fixada,
                                        autor: n.autor ?? null, criada: n.criada, atualizada: n.atualizada })
      const lerNota = (m, d, antiga) => {
        const titulo = String(d?.titulo ?? antiga?.titulo ?? '').trim().slice(0, 120)
        const texto = String(d?.texto ?? antiga?.texto ?? '').slice(0, 50_000)
        if (!titulo && !texto.trim()) throw new ErroHttp(400, 'A nota está vazia.')
        const mestre = m.mestre_id === quem.id
        const privada = d && 'privada' in d ? !!d.privada : !!antiga?.privada
        if (privada && !mestre) throw new ErroHttp(403, 'Só o mestre escreve notas privadas.')
        const fixada = d && 'fixada' in d ? !!d.fixada : !!antiga?.fixada
        return { titulo: titulo || texto.trim().split('\n')[0].slice(0, 60), texto, privada: privada ? 1 : 0, fixada: fixada ? 1 : 0 }
      }
      if (metodo === 'GET' && resto === '/notas') {
        const m = pegarMesa(mid, false)
        return { status: 200, corpo: { notas: q.notasDaMesa.all(mid, m.mestre_id === quem.id ? 1 : 0).map(notaParaCliente) } }
      }
      if (metodo === 'POST' && resto === '/notas') {
        const m = pegarMesa(mid, false)
        const n = lerNota(m, corpo, null)
        const agora = Date.now()
        const r = q.criarNota.run(mid, quem.id, n.titulo, n.texto, n.privada, n.fixada, agora, agora)
        return { status: 201, corpo: { nota: notaParaCliente(q.nota.get(mid, Number(r.lastInsertRowid))) } }
      }
      if ((r = /^\/notas\/(\d+)$/.exec(resto)) && (metodo === 'PATCH' || metodo === 'DELETE')) {
        const m = pegarMesa(mid, false)
        const mestre = m.mestre_id === quem.id
        const antiga = q.nota.get(mid, Number(r[1]))
        if (!antiga || (antiga.privada && !mestre)) throw new ErroHttp(404, 'Nota não encontrada.')
        if (!mestre && antiga.autor_id !== quem.id) throw new ErroHttp(403, 'Só quem escreveu a nota ou o mestre pode mudar.')
        if (metodo === 'DELETE') { q.apagarNota.run(antiga.id); return { status: 200, corpo: { ok: true } } }
        // alguém mudou a nota depois que esta pessoa abriu: devolve a versão atual
        if (corpo?.base !== undefined && Number(corpo.base) !== antiga.atualizada)
          return { status: 409, corpo: { erro: 'Esta nota mudou enquanto você editava.', nota: notaParaCliente(antiga) } }
        const n = lerNota(m, corpo, antiga)
        q.mudarNota.run(n.titulo, n.texto, n.privada, n.fixada, Math.max(Date.now(), antiga.atualizada + 1), antiga.id)
        return { status: 200, corpo: { nota: notaParaCliente(q.nota.get(mid, antiga.id)) } }
      }
      if (metodo === 'GET' && resto === '/pacotes') {
        pegarMesa(mid, false)
        return { status: 200, corpo: { pacotes: q.pacotesDaMesa.all(mid) } }
      }
      if ((r = /^\/pacotes\/([^/]+)$/.exec(resto)) && (metodo === 'PUT' || metodo === 'DELETE')) {
        pegarMesa(mid, true)
        const pid = decodeURIComponent(r[1])
        if (!ID_VALIDO.test(pid)) throw new ErroHttp(400, 'Identificador de pacote inválido.')
        if (metodo === 'DELETE') { q.apagarPacote.run(mid, pid); return { status: 200, corpo: { ok: true } } }
        const texto = String(corpo?.texto ?? '')
        const nome = String(corpo?.nome ?? pid).slice(0, 80)
        if (!texto.trim()) throw new ErroHttp(400, 'O pacote está vazio.')
        q.gravarPacote.run(mid, pid, nome, texto, Date.now())
        return { status: 200, corpo: { pacotes: q.pacotesDaMesa.all(mid) } }
      }
    }

    throw new ErroHttp(404, 'Rota desconhecida.')
  }
}

// ---------------------------------------------------------------------
// HTTP: API + arquivos do app
// ---------------------------------------------------------------------
const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.png': 'image/png', '.ico': 'image/x-icon', '.yaml': 'text/yaml; charset=utf-8',
}

function lerCorpo(req) {
  return new Promise((ok, falha) => {
    let tam = 0
    const partes = []
    req.on('data', (p) => {
      tam += p.length
      if (tam > LIMITE_CORPO) { falha(new ErroHttp(413, 'Requisição grande demais.')); req.destroy() }
      else partes.push(p)
    })
    req.on('end', () => {
      if (!partes.length) return ok(null)
      try { ok(JSON.parse(Buffer.concat(partes).toString('utf8'))) } catch { falha(new ErroHttp(400, 'JSON inválido.')) }
    })
    req.on('error', falha)
  })
}

function servirArquivo(caminho, res) {
  let rel = normalize(decodeURIComponent(caminho)).replace(/^([/\\])+/, '')
  let alvo = resolve(PASTA_APP, rel)
  if (!alvo.startsWith(PASTA_APP + sep) && alvo !== PASTA_APP) { res.writeHead(403).end(); return }
  if (!existsSync(alvo) || statSync(alvo).isDirectory()) alvo = join(PASTA_APP, 'index.html')
  if (!existsSync(alvo)) {
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' })
      .end('O app ainda não foi compilado. Rode "npm run build" na pasta app.')
    return
  }
  const ext = extname(alvo)
  const cache = alvo.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache'
  res.writeHead(200, { 'Content-Type': TIPOS[ext] ?? 'application/octet-stream', 'Cache-Control': cache })
  createReadStream(alvo).pipe(res)
}

export function criarServidor(db, opcoes) {
  const api = criarApi(db, opcoes)
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    // CORS: o app pode estar em outro endereço (ex.: npm run dev). A sessão vai no cabeçalho, sem cookies.
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
    if (req.method === 'OPTIONS') { res.writeHead(204).end(); return }

    if (!url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return }
      servirArquivo(url.pathname, res)
      return
    }
    try {
      const corpo = req.method === 'GET' ? null : await lerCorpo(req)
      const r = await api(req.method ?? 'GET', url.pathname, corpo, req)
      if (r.bruto) {
        res.writeHead(r.status, { 'Content-Type': r.bruto.tipo, 'Cache-Control': r.bruto.cache ?? 'no-store' })
        res.end(r.bruto.dados)
        return
      }
      res.writeHead(r.status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(r.corpo))
    } catch (e) {
      const status = e instanceof ErroHttp ? e.status : 500
      if (status === 500) console.error(e)
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ erro: status === 500 ? 'Erro interno no servidor.' : e.message }))
    }
  })
}

// ---------------------------------------------------------------------
// Início
// ---------------------------------------------------------------------
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const db = abrirBanco()
  const PORTA = CONFIG.porta
  criarServidor(db).listen(PORTA, () => {
    const enderecos = Object.values(networkInterfaces()).flat()
      .filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => `http://${i.address}:${PORTA}`)
    const modo = db.prepare("SELECT valor FROM config WHERE chave = 'cadastro'").get()?.valor ?? CONFIG.cadastro
    console.log(`SARP rodando.`)
    console.log(`  Neste computador:  http://localhost:${PORTA}`)
    for (const e of enderecos) console.log(`  Na rede de casa:   ${e}`)
    console.log(`  Banco de dados:    ${ARQ_DADOS}`)
    console.log(`  Cadastro de contas: ${modo}`)
    console.log(`  E-mail:            ${CONFIG.smtp ? `${CONFIG.smtp.host} (${CONFIG.smtp.usuario ?? 'sem usuário'})` : 'desligado (veja config.exemplo.json)'}`)
    if (!db.prepare('SELECT 1 FROM usuarios').get()) console.log('  Nenhuma conta ainda: a primeira conta criada vira a administração.')
    if (!existsSync(join(PASTA_APP, 'index.html')))
      console.log(`  Aviso: app não compilado em ${PASTA_APP}. Rode "npm run build" na pasta app.`)
  })
}

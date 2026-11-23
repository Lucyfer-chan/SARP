// =====================================================================
// Gerenciamento de contas: perfil, e-mail, senha, avatar, aparelhos,
// exclusão, exportação e administração do servidor.
// =====================================================================
import { randomBytes } from 'node:crypto'
import {
  codigoNumerico, conferirSenha, COR_VALIDA, DIA, EMAIL_VALIDO, ErroHttp, gerarHashSenha, sha256, validarSenhaNova,
} from './comum.js'

const VALIDADE_CODIGO = 30 * 60 * 1000 // 30 minutos
const TENTATIVAS_CODIGO = 5
const AVATAR_MAX = 300 * 1024          // 300 KB
const TIPOS_AVATAR = ['image/webp', 'image/png', 'image/jpeg']
const LETRAS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const codigoConvite = () => Array.from(randomBytes(8), (b) => LETRAS[b % LETRAS.length]).join('')

/**
 * Cria as rotas de conta. Devolve uma função que responde à rota
 * ou devolve null se a rota não for dela.
 *   ctx.autenticar(req)          → { id, usuario, token }
 *   ctx.email                    → { disponivel, enviar(para, assunto, texto) }
 *   ctx.config                   → { obter(chave), definir(chave, valor) }
 */
export function criarRotasConta(db, ctx) {
  const q = {
    usuario: db.prepare('SELECT * FROM usuarios WHERE id = ?'),
    usuarioPorNome: db.prepare('SELECT * FROM usuarios WHERE usuario = ?'),
    usuarioPorEmail: db.prepare('SELECT * FROM usuarios WHERE email = ? COLLATE NOCASE AND email_confirmado = 1'),
    emailEmUso: db.prepare('SELECT id FROM usuarios WHERE email = ? COLLATE NOCASE AND email_confirmado = 1 AND id <> ?'),
    perfil: db.prepare('UPDATE usuarios SET nome = ?, cor = ? WHERE id = ?'),
    senha: db.prepare('UPDATE usuarios SET senha = ? WHERE id = ?'),
    email: db.prepare('UPDATE usuarios SET email = ?, email_confirmado = ? WHERE id = ?'),
    avatar: db.prepare('UPDATE usuarios SET avatar = ?, avatar_tipo = ?, avatar_versao = ? WHERE id = ?'),
    avatarDe: db.prepare('SELECT avatar, avatar_tipo, avatar_versao FROM usuarios WHERE usuario = ?'),
    gravarCodigo: db.prepare(`INSERT INTO codigos (usuario_id, tipo, codigo, expira, tentativas, valor) VALUES (?, ?, ?, ?, 0, ?)
                              ON CONFLICT (usuario_id, tipo) DO UPDATE SET codigo = excluded.codigo, expira = excluded.expira,
                              tentativas = 0, valor = excluded.valor`),
    codigo: db.prepare('SELECT * FROM codigos WHERE usuario_id = ? AND tipo = ?'),
    tentativa: db.prepare('UPDATE codigos SET tentativas = tentativas + 1 WHERE usuario_id = ? AND tipo = ?'),
    apagarCodigo: db.prepare('DELETE FROM codigos WHERE usuario_id = ? AND tipo = ?'),
    sessoes: db.prepare('SELECT token, aparelho, criada, ultimo_uso, expira FROM sessoes WHERE usuario_id = ? AND expira > ? ORDER BY ultimo_uso DESC'),
    apagarSessaoDe: db.prepare('DELETE FROM sessoes WHERE usuario_id = ? AND substr(token, 1, 16) = ?'),
    apagarOutrasSessoes: db.prepare('DELETE FROM sessoes WHERE usuario_id = ? AND token <> ?'),
    apagarTodasSessoes: db.prepare('DELETE FROM sessoes WHERE usuario_id = ?'),
    excluir: db.prepare('DELETE FROM usuarios WHERE id = ?'),
    mesasDoMestre: db.prepare('SELECT id, nome FROM mesas WHERE mestre_id = ?'),
    desligarFichasDasMesas: db.prepare('UPDATE fichas SET mesa_id = NULL WHERE mesa_id IN (SELECT id FROM mesas WHERE mestre_id = ?)'),
    exportarFichas: db.prepare('SELECT id, atualizada, dados FROM fichas WHERE usuario_id = ? AND apagada = 0'),
    exportarMesas: db.prepare(`SELECT m.id, m.nome, (m.mestre_id = ?) AS sou_mestre FROM mesas m
                               JOIN membros mb ON mb.mesa_id = m.id WHERE mb.usuario_id = ?`),
    exportarRolagens: db.prepare('SELECT mesa_id, quando, secreta, dados FROM rolagens WHERE usuario_id = ? ORDER BY id'),
    exportarOficina: db.prepare(`SELECT i.id, i.tipo, i.titulo, i.descricao, i.versao, v.rotulo, v.conteudo, i.criado,
                                   (SELECT count(*) FROM oficina_inscricoes x WHERE x.item_id = i.id) AS inscritos
                                 FROM oficina_itens i JOIN oficina_versoes v ON v.item_id = i.id AND v.numero = i.versao
                                 WHERE i.autor_id = ?`),
    exportarNotas: db.prepare('SELECT mesa_id, titulo, texto, privada, criada, atualizada FROM notas WHERE autor_id = ? ORDER BY id'),
    // administração
    listaUsuarios: db.prepare(`SELECT u.id, u.usuario, u.nome, u.email, u.email_confirmado, u.admin, u.bloqueado, u.criado,
                                 (SELECT max(ultimo_uso) FROM sessoes s WHERE s.usuario_id = u.id) AS ultimo_acesso,
                                 (SELECT count(*) FROM fichas f WHERE f.usuario_id = u.id AND f.apagada = 0) AS fichas
                               FROM usuarios u ORDER BY u.criado`),
    contarAdmins: db.prepare('SELECT count(*) AS n FROM usuarios WHERE admin = 1 AND bloqueado = 0'),
    definirAdmin: db.prepare('UPDATE usuarios SET admin = ? WHERE id = ?'),
    definirBloqueio: db.prepare('UPDATE usuarios SET bloqueado = ? WHERE id = ?'),
    criarConvite: db.prepare('INSERT INTO convites_cadastro (codigo, criado_por, criado, expira, nota) VALUES (?, ?, ?, ?, ?)'),
    convites: db.prepare(`SELECT c.codigo, c.criado, c.expira, c.nota, u.usuario AS usado_por FROM convites_cadastro c
                          LEFT JOIN usuarios u ON u.id = c.usado_por ORDER BY c.criado DESC LIMIT 100`),
    apagarConvite: db.prepare('DELETE FROM convites_cadastro WHERE codigo = ?'),
  }

  const agora = () => Date.now()
  const idSessao = (token) => token.slice(0, 16) // pedaço do hash: identifica a sessão sem revelar o token

  function perfilDe(u) {
    return {
      usuario: u.usuario, nome: u.nome || u.usuario, cor: u.cor || null,
      email: u.email || null, emailConfirmado: !!u.email_confirmado,
      avatar: u.avatar_versao || null, admin: !!u.admin, emailDisponivel: ctx.email.disponivel,
    }
  }

  function exigirSenha(u, senha) {
    if (!conferirSenha(String(senha ?? ''), u.senha)) throw new ErroHttp(403, 'Senha atual incorreta.')
  }

  async function enviarCodigo(u, tipo, destino, valor = null) {
    if (!ctx.email.disponivel) throw new ErroHttp(503, 'Este servidor não está configurado para enviar e-mails.')
    const codigo = codigoNumerico()
    q.gravarCodigo.run(u.id, tipo, sha256(codigo), agora() + VALIDADE_CODIGO, valor)
    const nome = u.nome || u.usuario
    const textos = {
      confirmar_email: ['Confirme seu e-mail no SARP',
        `Olá, ${nome}!\n\nSeu código para confirmar este e-mail no SARP é:\n\n    ${codigo}\n\nEle vale por 30 minutos. Se não foi você, ignore esta mensagem.`],
      recuperar_senha: ['Código para redefinir sua senha do SARP',
        `Olá, ${nome}!\n\nAlguém pediu para redefinir a senha da conta "${u.usuario}" no SARP. O código é:\n\n    ${codigo}\n\nEle vale por 30 minutos. Se não foi você, ignore esta mensagem: sua senha continua a mesma.`],
    }
    const [assunto, texto] = textos[tipo]
    try {
      await ctx.email.enviar(destino, assunto, texto)
    } catch (e) {
      console.error('Falha ao enviar e-mail:', e.message)
      throw new ErroHttp(502, 'Não foi possível enviar o e-mail agora. Tente de novo mais tarde.')
    }
  }

  function conferirCodigo(u, tipo, codigo) {
    const c = q.codigo.get(u.id, tipo)
    if (!c || c.expira < agora()) throw new ErroHttp(400, 'Código expirado. Peça um novo.')
    if (c.tentativas >= TENTATIVAS_CODIGO) throw new ErroHttp(429, 'Tentativas demais com este código. Peça um novo.')
    if (sha256(String(codigo ?? '').trim()) !== c.codigo) {
      q.tentativa.run(u.id, tipo)
      throw new ErroHttp(400, 'Código incorreto.')
    }
    q.apagarCodigo.run(u.id, tipo)
    return c
  }

  function lerAvatar(dataUrl) {
    const m = /^data:(image\/[a-z]+);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl ?? ''))
    if (!m || !TIPOS_AVATAR.includes(m[1])) throw new ErroHttp(400, 'A imagem precisa ser WebP, PNG ou JPEG.')
    const dados = Buffer.from(m[2], 'base64')
    if (dados.length > AVATAR_MAX) throw new ErroHttp(413, 'Imagem grande demais (máximo 300 KB).')
    return { tipo: m[1], dados }
  }

  function excluirUsuario(u) {
    // mesas em que a pessoa é mestre somem junto; as fichas dos jogadores saem da mesa
    q.desligarFichasDasMesas.run(u.id)
    q.excluir.run(u.id)
  }

  function exigirAdmin(quem) {
    const u = q.usuario.get(quem.id)
    if (!u?.admin) throw new ErroHttp(403, 'Só a administração do servidor pode fazer isso.')
    return u
  }
  function alvoAdmin(nome) {
    const alvo = q.usuarioPorNome.get(decodeURIComponent(nome))
    if (!alvo) throw new ErroHttp(404, 'Conta não encontrada.')
    return alvo
  }
  const restariaAdmin = (alvo) => !(alvo.admin && !alvo.bloqueado && q.contarAdmins.get().n <= 1)

  return async function rotasConta(metodo, caminho, corpo, req) {
    // ---------- públicas ----------
    let m
    if (metodo === 'GET' && (m = /^\/api\/avatares\/([^/]+)$/.exec(caminho))) {
      const a = q.avatarDe.get(decodeURIComponent(m[1]))
      if (!a?.avatar) throw new ErroHttp(404, 'Sem avatar.')
      return { status: 200, bruto: { tipo: a.avatar_tipo, dados: Buffer.from(a.avatar), cache: 'public, max-age=31536000, immutable' } }
    }
    if (metodo === 'POST' && caminho === '/api/senha/esqueci') {
      // sempre responde igual, para não revelar quais contas existem
      const chave = String(corpo?.usuario ?? '').trim()
      const u = q.usuarioPorNome.get(chave) ?? (EMAIL_VALIDO.test(chave) ? q.usuarioPorEmail.get(chave) : undefined)
      if (u && u.email && u.email_confirmado && !u.bloqueado) {
        const c = q.codigo.get(u.id, 'recuperar_senha')
        // no máximo um e-mail por minuto para a mesma conta
        if (!c || c.expira - VALIDADE_CODIGO < agora() - 60_000) await enviarCodigo(u, 'recuperar_senha', u.email)
      }
      return { status: 200, corpo: { ok: true, emailDisponivel: ctx.email.disponivel } }
    }
    if (metodo === 'POST' && caminho === '/api/senha/redefinir') {
      const chave = String(corpo?.usuario ?? '').trim()
      const u = q.usuarioPorNome.get(chave) ?? (EMAIL_VALIDO.test(chave) ? q.usuarioPorEmail.get(chave) : undefined)
      if (!u) throw new ErroHttp(400, 'Código expirado. Peça um novo.')
      validarSenhaNova(corpo?.senha)
      conferirCodigo(u, 'recuperar_senha', corpo?.codigo)
      q.senha.run(gerarHashSenha(String(corpo.senha)), u.id)
      q.apagarTodasSessoes.run(u.id)
      return { status: 200, corpo: { ok: true, usuario: u.usuario } }
    }

    if (!caminho.startsWith('/api/eu') && !caminho.startsWith('/api/admin')) return null
    const quem = ctx.autenticar(req)
    const eu = q.usuario.get(quem.id)

    // ---------- minha conta ----------
    if (metodo === 'GET' && caminho === '/api/eu') return { status: 200, corpo: perfilDe(eu) }

    if (metodo === 'PATCH' && caminho === '/api/eu') {
      const nome = corpo?.nome !== undefined ? String(corpo.nome).trim().replace(/\s+/g, ' ').slice(0, 40) : eu.nome
      const cor = corpo?.cor !== undefined ? (corpo.cor === null || corpo.cor === '' ? null : String(corpo.cor)) : eu.cor
      if (cor && !COR_VALIDA.test(cor)) throw new ErroHttp(400, 'Cor inválida.')
      q.perfil.run(nome || null, cor, eu.id)
      return { status: 200, corpo: perfilDe(q.usuario.get(eu.id)) }
    }

    if (metodo === 'POST' && caminho === '/api/eu/senha') {
      exigirSenha(eu, corpo?.atual)
      validarSenhaNova(corpo?.nova)
      q.senha.run(gerarHashSenha(String(corpo.nova)), eu.id)
      q.apagarOutrasSessoes.run(eu.id, quem.token) // os outros aparelhos precisam entrar de novo
      return { status: 200, corpo: { ok: true } }
    }

    if (metodo === 'POST' && caminho === '/api/eu/email') {
      exigirSenha(eu, corpo?.senha)
      const email = String(corpo?.email ?? '').trim()
      if (!email) { q.email.run(null, 0, eu.id); q.apagarCodigo.run(eu.id, 'confirmar_email'); return { status: 200, corpo: perfilDe(q.usuario.get(eu.id)) } }
      if (!EMAIL_VALIDO.test(email) || email.length > 200) throw new ErroHttp(400, 'E-mail inválido.')
      if (q.emailEmUso.get(email, eu.id)) throw new ErroHttp(409, 'Este e-mail já está em outra conta.')
      q.email.run(email, 0, eu.id)
      if (ctx.email.disponivel) await enviarCodigo({ ...eu, email }, 'confirmar_email', email, email)
      return { status: 200, corpo: perfilDe(q.usuario.get(eu.id)) }
    }
    if (metodo === 'POST' && caminho === '/api/eu/email/reenviar') {
      if (!eu.email) throw new ErroHttp(400, 'Cadastre um e-mail primeiro.')
      if (eu.email_confirmado) throw new ErroHttp(400, 'Este e-mail já está confirmado.')
      const c = q.codigo.get(eu.id, 'confirmar_email')
      if (c && c.expira - VALIDADE_CODIGO > agora() - 60_000) throw new ErroHttp(429, 'Espere um minuto para pedir outro código.')
      await enviarCodigo(eu, 'confirmar_email', eu.email, eu.email)
      return { status: 200, corpo: { ok: true } }
    }
    if (metodo === 'POST' && caminho === '/api/eu/email/confirmar') {
      const c = conferirCodigo(eu, 'confirmar_email', corpo?.codigo)
      if (c.valor !== eu.email) throw new ErroHttp(400, 'O e-mail mudou depois do código. Peça um novo.')
      if (q.emailEmUso.get(eu.email, eu.id)) throw new ErroHttp(409, 'Este e-mail já está em outra conta.')
      q.email.run(eu.email, 1, eu.id)
      return { status: 200, corpo: perfilDe(q.usuario.get(eu.id)) }
    }

    if (caminho === '/api/eu/avatar' && (metodo === 'PUT' || metodo === 'DELETE')) {
      if (metodo === 'DELETE') q.avatar.run(null, null, null, eu.id)
      else { const a = lerAvatar(corpo?.imagem); q.avatar.run(a.dados, a.tipo, agora(), eu.id) }
      return { status: 200, corpo: perfilDe(q.usuario.get(eu.id)) }
    }

    if (metodo === 'GET' && caminho === '/api/eu/sessoes') {
      const sessoes = q.sessoes.all(eu.id, agora()).map((s) => ({
        id: idSessao(s.token), aparelho: s.aparelho || 'Aparelho desconhecido',
        criada: s.criada, ultimoUso: s.ultimo_uso, expira: s.expira, atual: s.token === quem.token,
      }))
      return { status: 200, corpo: { sessoes } }
    }
    if (metodo === 'POST' && caminho === '/api/eu/sessoes/sair-dos-outros') {
      q.apagarOutrasSessoes.run(eu.id, quem.token)
      return { status: 200, corpo: { ok: true } }
    }
    if (metodo === 'DELETE' && (m = /^\/api\/eu\/sessoes\/([a-f0-9]{16})$/.exec(caminho))) {
      q.apagarSessaoDe.run(eu.id, m[1])
      return { status: 200, corpo: { ok: true } }
    }

    if (metodo === 'GET' && caminho === '/api/eu/dados') {
      const dados = {
        sarp_dados_da_conta: 1,
        exportado: new Date().toISOString(),
        conta: { ...perfilDe(eu), criada: new Date(eu.criado).toISOString(), emailDisponivel: undefined },
        fichas: q.exportarFichas.all(eu.id).map((f) => ({ id: f.id, atualizada: f.atualizada, dados: JSON.parse(f.dados) })),
        mesas: q.exportarMesas.all(eu.id, eu.id).map((x) => ({ id: x.id, nome: x.nome, souMestre: !!x.sou_mestre })),
        rolagens: q.exportarRolagens.all(eu.id).map((r) => ({ mesa: r.mesa_id, quando: new Date(r.quando).toISOString(), secreta: !!r.secreta, ...JSON.parse(r.dados) })),
        oficina: q.exportarOficina.all(eu.id).map((o) => ({ id: o.id, tipo: o.tipo, titulo: o.titulo, descricao: o.descricao,
          versao: o.rotulo, inscritos: o.inscritos, publicado: new Date(o.criado).toISOString(), conteudo: o.conteudo })),
        notas: q.exportarNotas.all(eu.id).map((n) => ({ mesa: n.mesa_id, titulo: n.titulo, texto: n.texto, privada: !!n.privada,
          criada: new Date(n.criada).toISOString(), atualizada: new Date(n.atualizada).toISOString() })),
      }
      return { status: 200, corpo: dados }
    }

    if (metodo === 'POST' && caminho === '/api/eu/excluir') {
      exigirSenha(eu, corpo?.senha)
      if (!restariaAdmin(eu)) throw new ErroHttp(400, 'Você é a única administração do servidor. Passe a administração para outra conta antes de excluir a sua.')
      excluirUsuario(eu)
      return { status: 200, corpo: { ok: true } }
    }

    // ---------- administração ----------
    if (caminho.startsWith('/api/admin')) {
      exigirAdmin(quem)

      if (metodo === 'GET' && caminho === '/api/admin/usuarios') {
        const usuarios = q.listaUsuarios.all().map((u) => ({
          usuario: u.usuario, nome: u.nome || u.usuario, email: u.email || null, emailConfirmado: !!u.email_confirmado,
          admin: !!u.admin, bloqueado: !!u.bloqueado, criado: u.criado, ultimoAcesso: u.ultimo_acesso, fichas: u.fichas,
          eu: u.id === eu.id,
        }))
        return { status: 200, corpo: { usuarios } }
      }
      if (metodo === 'GET' && caminho === '/api/admin/config')
        return { status: 200, corpo: { cadastro: ctx.config.obter('cadastro'), emailDisponivel: ctx.email.disponivel } }
      if (metodo === 'PUT' && caminho === '/api/admin/config') {
        const cadastro = String(corpo?.cadastro ?? '')
        if (!['aberto', 'convite', 'fechado'].includes(cadastro)) throw new ErroHttp(400, 'Modo de cadastro inválido.')
        ctx.config.definir('cadastro', cadastro)
        return { status: 200, corpo: { cadastro } }
      }
      if (metodo === 'GET' && caminho === '/api/admin/convites')
        return { status: 200, corpo: { convites: q.convites.all().map((c) => ({ ...c, usado_por: c.usado_por ?? null })) } }
      if (metodo === 'POST' && caminho === '/api/admin/convites') {
        const dias = Math.min(90, Math.max(1, Number(corpo?.dias) || 7))
        const codigo = codigoConvite()
        q.criarConvite.run(codigo, eu.id, agora(), agora() + dias * DIA, String(corpo?.nota ?? '').slice(0, 80) || null)
        return { status: 201, corpo: { codigo, expira: agora() + dias * DIA } }
      }
      if (metodo === 'DELETE' && (m = /^\/api\/admin\/convites\/([A-Z0-9]{8})$/.exec(caminho))) {
        q.apagarConvite.run(m[1])
        return { status: 200, corpo: { ok: true } }
      }
      if ((m = /^\/api\/admin\/usuarios\/([^/]+)(\/[a-z]+)?$/.exec(caminho))) {
        const alvo = alvoAdmin(m[1])
        const acao = m[2] ?? ''
        if (metodo === 'POST' && acao === '/senha') {
          validarSenhaNova(corpo?.nova)
          q.senha.run(gerarHashSenha(String(corpo.nova)), alvo.id)
          q.apagarTodasSessoes.run(alvo.id)
          return { status: 200, corpo: { ok: true } }
        }
        if (metodo === 'POST' && acao === '/bloquear') {
          const bloquear = !!corpo?.bloqueado
          if (alvo.id === eu.id) throw new ErroHttp(400, 'Você não pode bloquear a própria conta.')
          if (bloquear && !restariaAdmin(alvo)) throw new ErroHttp(400, 'Não dá para bloquear a última administração.')
          q.definirBloqueio.run(bloquear ? 1 : 0, alvo.id)
          if (bloquear) q.apagarTodasSessoes.run(alvo.id)
          return { status: 200, corpo: { ok: true } }
        }
        if (metodo === 'POST' && acao === '/admin') {
          const tornar = !!corpo?.admin
          if (!tornar && !restariaAdmin(alvo)) throw new ErroHttp(400, 'O servidor precisa de pelo menos uma administração.')
          q.definirAdmin.run(tornar ? 1 : 0, alvo.id)
          return { status: 200, corpo: { ok: true } }
        }
        if (metodo === 'DELETE' && acao === '') {
          if (alvo.id === eu.id) throw new ErroHttp(400, 'Para excluir a própria conta, use Minha conta.')
          if (!restariaAdmin(alvo)) throw new ErroHttp(400, 'Não dá para excluir a última administração.')
          excluirUsuario(alvo)
          return { status: 200, corpo: { ok: true } }
        }
      }
    }
    throw new ErroHttp(404, 'Rota desconhecida.')
  }
}

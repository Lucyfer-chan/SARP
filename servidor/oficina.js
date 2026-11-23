// =====================================================================
// Oficina: onde as pessoas publicam personagens, NPCs, sistemas e
// módulos, e se inscrevem nos dos outros (como a oficina da Steam).
//
// Tudo fica em /api/oficina, sem depender do resto da API: um servidor
// SARP pode servir de Oficina central para apps de outros servidores.
// =====================================================================
import { randomBytes } from 'node:crypto'
import { ErroHttp } from './comum.js'

export const TIPOS_OFICINA = ['personagem', 'npc', 'sistema', 'modulo']
const CONTEUDO_MAX = 1024 * 1024   // 1 MB de YAML por versão
const POR_PAGINA = 24
const LETRAS = 'abcdefghjkmnpqrstuvwxyz23456789'
const novoId = () => Array.from(randomBytes(10), (b) => LETRAS[b % LETRAS.length]).join('')

/** Cria as tabelas da Oficina (chamado na abertura do banco). */
export function criarTabelasOficina(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS oficina_itens (
      id          TEXT PRIMARY KEY,
      autor_id    INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
      tipo        TEXT NOT NULL,
      titulo      TEXT NOT NULL,
      descricao   TEXT NOT NULL DEFAULT '',
      tags        TEXT NOT NULL DEFAULT '',     -- separadas por vírgula
      sistema     TEXT,                         -- sistema que a ficha (ou o pacote) usa
      pacote_id   TEXT,                         -- id do pacote, para sistemas e módulos
      versao      INTEGER NOT NULL DEFAULT 1,   -- número da versão atual
      criado      INTEGER NOT NULL,
      atualizado  INTEGER NOT NULL,
      oculto      INTEGER NOT NULL DEFAULT 0,   -- escondido pela moderação
      motivo_oculto TEXT
    );
    CREATE INDEX IF NOT EXISTS oficina_tipo ON oficina_itens (tipo, atualizado);
    CREATE TABLE IF NOT EXISTS oficina_versoes (
      item_id   TEXT NOT NULL REFERENCES oficina_itens(id) ON DELETE CASCADE,
      numero    INTEGER NOT NULL,
      rotulo    TEXT NOT NULL,                  -- ex.: "1.2" (o que o autor escreveu)
      notas     TEXT NOT NULL DEFAULT '',       -- o que mudou
      conteudo  TEXT NOT NULL,                  -- YAML
      criada    INTEGER NOT NULL,
      PRIMARY KEY (item_id, numero)
    );
    CREATE TABLE IF NOT EXISTS oficina_inscricoes (
      item_id    TEXT NOT NULL REFERENCES oficina_itens(id) ON DELETE CASCADE,
      usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
      criada     INTEGER NOT NULL,
      PRIMARY KEY (item_id, usuario_id)
    );
    CREATE TABLE IF NOT EXISTS oficina_avaliacoes (
      item_id    TEXT NOT NULL REFERENCES oficina_itens(id) ON DELETE CASCADE,
      usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
      nota       INTEGER NOT NULL,              -- 1 a 5
      PRIMARY KEY (item_id, usuario_id)
    );
    CREATE TABLE IF NOT EXISTS oficina_comentarios (
      id         INTEGER PRIMARY KEY,
      item_id    TEXT NOT NULL REFERENCES oficina_itens(id) ON DELETE CASCADE,
      usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
      texto      TEXT NOT NULL,
      criado     INTEGER NOT NULL,
      oculto     INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS oficina_coment_item ON oficina_comentarios (item_id, criado);
    CREATE TABLE IF NOT EXISTS oficina_denuncias (
      id         INTEGER PRIMARY KEY,
      alvo       TEXT NOT NULL,                 -- 'item' ou 'comentario'
      alvo_id    TEXT NOT NULL,
      item_id    TEXT REFERENCES oficina_itens(id) ON DELETE CASCADE,
      usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
      motivo     TEXT NOT NULL,
      criada     INTEGER NOT NULL,
      resolvida  INTEGER NOT NULL DEFAULT 0,
      UNIQUE (alvo, alvo_id, usuario_id)
    );
  `)
}

/**
 * Rotas da Oficina. Devolve null se a rota não for dela.
 *   ctx.autenticar(req) → { id, usuario }
 */
export function criarRotasOficina(db, ctx) {
  const RESUMO = `
    SELECT i.*, u.usuario AS autor, COALESCE(NULLIF(u.nome, ''), u.usuario) AS autor_nome,
      (SELECT count(*) FROM oficina_inscricoes x WHERE x.item_id = i.id) AS inscritos,
      (SELECT avg(nota) FROM oficina_avaliacoes a WHERE a.item_id = i.id) AS media,
      (SELECT count(*) FROM oficina_avaliacoes a WHERE a.item_id = i.id) AS votos,
      (SELECT count(*) FROM oficina_comentarios c WHERE c.item_id = i.id AND c.oculto = 0) AS comentarios,
      v.rotulo AS versao_rotulo, v.notas AS versao_notas, v.criada AS versao_criada,
      EXISTS (SELECT 1 FROM oficina_inscricoes x WHERE x.item_id = i.id AND x.usuario_id = $eu) AS inscrito,
      (SELECT nota FROM oficina_avaliacoes a WHERE a.item_id = i.id AND a.usuario_id = $eu) AS minha_nota
    FROM oficina_itens i
    JOIN usuarios u ON u.id = i.autor_id
    JOIN oficina_versoes v ON v.item_id = i.id AND v.numero = i.versao`
  const q = {
    eAdmin: db.prepare('SELECT admin FROM usuarios WHERE id = ?'),
    item: db.prepare(`${RESUMO} WHERE i.id = $id`),
    itemCru: db.prepare('SELECT * FROM oficina_itens WHERE id = ?'),
    pacoteDeOutro: db.prepare('SELECT id, autor_id FROM oficina_itens WHERE pacote_id = ? AND autor_id <> ?'),
    criar: db.prepare(`INSERT INTO oficina_itens (id, autor_id, tipo, titulo, descricao, tags, sistema, pacote_id, versao, criado, atualizado)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`),
    versao: db.prepare('INSERT INTO oficina_versoes (item_id, numero, rotulo, notas, conteudo, criada) VALUES (?, ?, ?, ?, ?, ?)'),
    subirVersao: db.prepare('UPDATE oficina_itens SET versao = ?, atualizado = ?, sistema = COALESCE(?, sistema) WHERE id = ?'),
    mudarInfo: db.prepare('UPDATE oficina_itens SET titulo = ?, descricao = ?, tags = ?, atualizado = ? WHERE id = ?'),
    apagar: db.prepare('DELETE FROM oficina_itens WHERE id = ?'),
    versoes: db.prepare('SELECT numero, rotulo, notas, criada, length(conteudo) AS tamanho FROM oficina_versoes WHERE item_id = ? ORDER BY numero DESC'),
    conteudo: db.prepare('SELECT numero, rotulo, conteudo FROM oficina_versoes WHERE item_id = ? AND numero = ?'),
    inscrever: db.prepare('INSERT OR IGNORE INTO oficina_inscricoes (item_id, usuario_id, criada) VALUES (?, ?, ?)'),
    desinscrever: db.prepare('DELETE FROM oficina_inscricoes WHERE item_id = ? AND usuario_id = ?'),
    inscricoes: db.prepare(`SELECT i.id, i.tipo, i.titulo, i.sistema, i.pacote_id, i.versao, i.oculto, v.rotulo, i.autor_id
                            FROM oficina_inscricoes x JOIN oficina_itens i ON i.id = x.item_id
                            JOIN oficina_versoes v ON v.item_id = i.id AND v.numero = i.versao
                            WHERE x.usuario_id = ? ORDER BY x.criada`),
    avaliar: db.prepare(`INSERT INTO oficina_avaliacoes (item_id, usuario_id, nota) VALUES (?, ?, ?)
                         ON CONFLICT (item_id, usuario_id) DO UPDATE SET nota = excluded.nota`),
    tirarNota: db.prepare('DELETE FROM oficina_avaliacoes WHERE item_id = ? AND usuario_id = ?'),
    comentarios: db.prepare(`SELECT c.id, c.texto, c.criado, c.oculto, u.usuario, c.usuario_id FROM oficina_comentarios c
                             JOIN usuarios u ON u.id = c.usuario_id WHERE c.item_id = ? AND (c.oculto = 0 OR ? = 1)
                             ORDER BY c.criado DESC LIMIT 200`),
    comentario: db.prepare('SELECT * FROM oficina_comentarios WHERE id = ? AND item_id = ?'),
    comentar: db.prepare('INSERT INTO oficina_comentarios (item_id, usuario_id, texto, criado) VALUES (?, ?, ?, ?)'),
    apagarComentario: db.prepare('DELETE FROM oficina_comentarios WHERE id = ?'),
    ocultarComentario: db.prepare('UPDATE oficina_comentarios SET oculto = ? WHERE id = ?'),
    ocultar: db.prepare('UPDATE oficina_itens SET oculto = ?, motivo_oculto = ? WHERE id = ?'),
    denunciar: db.prepare(`INSERT INTO oficina_denuncias (alvo, alvo_id, item_id, usuario_id, motivo, criada) VALUES (?, ?, ?, ?, ?, ?)
                           ON CONFLICT (alvo, alvo_id, usuario_id) DO UPDATE SET motivo = excluded.motivo, criada = excluded.criada, resolvida = 0`),
    denuncias: db.prepare(`SELECT d.id, d.alvo, d.alvo_id, d.item_id, d.motivo, d.criada, u.usuario AS por,
                             i.titulo, i.oculto AS item_oculto, c.texto AS comentario, c.oculto AS comentario_oculto
                           FROM oficina_denuncias d JOIN usuarios u ON u.id = d.usuario_id
                           LEFT JOIN oficina_itens i ON i.id = d.item_id
                           LEFT JOIN oficina_comentarios c ON d.alvo = 'comentario' AND c.id = CAST(d.alvo_id AS INTEGER)
                           WHERE d.resolvida = 0 ORDER BY d.criada DESC LIMIT 200`),
    resolver: db.prepare('UPDATE oficina_denuncias SET resolvida = 1 WHERE id = ?'),
    resolverDoAlvo: db.prepare('UPDATE oficina_denuncias SET resolvida = 1 WHERE alvo = ? AND alvo_id = ?'),
  }

  const agora = () => Date.now()
  const texto = (v, max) => String(v ?? '').trim().slice(0, max)
  const lerTags = (v) => [...new Set((Array.isArray(v) ? v : String(v ?? '').split(','))
    .map((t) => String(t).trim().toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 24)).filter(Boolean))].slice(0, 8)

  function paraCliente(i, quemId, admin) {
    return {
      id: i.id, tipo: i.tipo, titulo: i.titulo, descricao: i.descricao,
      tags: i.tags ? i.tags.split(',') : [], sistema: i.sistema, pacoteId: i.pacote_id,
      autor: i.autor, autorNome: i.autor_nome, meu: i.autor_id === quemId,
      versao: { numero: i.versao, rotulo: i.versao_rotulo, notas: i.versao_notas, criada: i.versao_criada },
      criado: i.criado, atualizado: i.atualizado,
      inscritos: i.inscritos, comentarios: i.comentarios,
      nota: { media: i.media ? Math.round(i.media * 10) / 10 : null, votos: i.votos },
      inscrito: !!i.inscrito, minhaNota: i.minha_nota ?? null,
      oculto: !!i.oculto, ...(i.oculto && (admin || i.autor_id === quemId) ? { motivoOculto: i.motivo_oculto } : {}),
    }
  }

  /** O item, se esta pessoa pode vê-lo (oculto: só autor e administração). */
  function pegar(id, quem, admin) {
    const i = q.item.get({ $id: id, $eu: quem.id })
    if (!i || (i.oculto && !admin && i.autor_id !== quem.id)) throw new ErroHttp(404, 'Item não encontrado na Oficina.')
    return i
  }

  function lerConteudo(d, tipo, pacoteId) {
    const conteudo = String(d?.conteudo ?? '')
    if (!conteudo.trim()) throw new ErroHttp(400, 'O conteúdo está vazio.')
    if (Buffer.byteLength(conteudo) > CONTEUDO_MAX) throw new ErroHttp(413, 'O conteúdo passa de 1 MB.')
    if ((tipo === 'sistema' || tipo === 'modulo') && !new RegExp(`^\\s+id:\\s*["']?${pacoteId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']?\\s*$`, 'm').test(conteudo))
      throw new ErroHttp(400, `O YAML não é o pacote "${pacoteId}".`)
    if ((tipo === 'personagem' || tipo === 'npc') && !/^ficha:\s*$/m.test(conteudo))
      throw new ErroHttp(400, 'O YAML não é uma ficha.')
    return conteudo
  }

  const listar = (filtros, quem, admin) => {
    const onde = ['(i.oculto = 0 OR i.autor_id = $eu OR $admin = 1)']
    const p = { $eu: quem.id, $admin: admin ? 1 : 0 }
    if (filtros.get('tipo') && TIPOS_OFICINA.includes(filtros.get('tipo'))) { onde.push('i.tipo = $tipo'); p.$tipo = filtros.get('tipo') }
    if (filtros.get('sistema')) { onde.push('(i.sistema = $sistema OR i.pacote_id = $sistema)'); p.$sistema = filtros.get('sistema') }
    if (filtros.get('autor')) { onde.push('u.usuario = $autor'); p.$autor = filtros.get('autor') }
    if (filtros.get('meus') === '1') onde.push('i.autor_id = $eu')
    if (filtros.get('inscritos') === '1') onde.push('EXISTS (SELECT 1 FROM oficina_inscricoes x WHERE x.item_id = i.id AND x.usuario_id = $eu)')
    if (filtros.get('ocultos') === '1' && admin) onde.push('i.oculto = 1')
    const busca = texto(filtros.get('q'), 80)
    if (busca) {
      onde.push("(i.titulo LIKE $q ESCAPE '\\' OR i.descricao LIKE $q ESCAPE '\\' OR i.tags LIKE $q ESCAPE '\\' OR u.usuario LIKE $q ESCAPE '\\')")
      p.$q = `%${busca.replace(/[\\%_]/g, (c) => '\\' + c)}%`
    }
    const ordens = {
      populares: 'inscritos DESC, i.atualizado DESC',
      novos: 'i.criado DESC',
      atualizados: 'i.atualizado DESC',
      nota: 'votos > 0 DESC, media DESC, votos DESC',
    }
    const ordem = ordens[filtros.get('ordem')] ?? ordens.populares
    const pagina = Math.max(0, Math.floor(Number(filtros.get('pagina')) || 0))
    const linhas = db.prepare(`${RESUMO} WHERE ${onde.join(' AND ')} ORDER BY ${ordem} LIMIT ${POR_PAGINA + 1} OFFSET ${pagina * POR_PAGINA}`).all(p)
    return { itens: linhas.slice(0, POR_PAGINA).map((i) => paraCliente(i, quem.id, admin)), mais: linhas.length > POR_PAGINA, pagina }
  }

  return async function rotas(metodo, caminho, corpo, req) {
    if (!caminho.startsWith('/api/oficina')) return null
    const quem = ctx.autenticar(req)
    const admin = !!q.eAdmin.get(quem.id)?.admin
    const ok = (c, status = 200) => ({ status, corpo: c })
    const filtros = new URL(req.url ?? '', 'http://x').searchParams

    // ----- explorar -----
    if (metodo === 'GET' && caminho === '/api/oficina') return ok(listar(filtros, quem, admin))

    // ----- inscrições (para atualizar o que está no aparelho) -----
    if (metodo === 'GET' && caminho === '/api/oficina/inscricoes') {
      const itens = q.inscricoes.all(quem.id).map((i) => ({
        id: i.id, tipo: i.tipo, titulo: i.titulo, sistema: i.sistema, pacoteId: i.pacote_id,
        versao: i.versao, rotulo: i.rotulo, oculto: !!i.oculto && i.autor_id !== quem.id && !admin,
      }))
      return ok({ itens })
    }

    // ----- publicar -----
    if (metodo === 'POST' && caminho === '/api/oficina') {
      const tipo = String(corpo?.tipo ?? '')
      if (!TIPOS_OFICINA.includes(tipo)) throw new ErroHttp(400, 'Tipo inválido.')
      const titulo = texto(corpo?.titulo, 100)
      if (!titulo) throw new ErroHttp(400, 'Dê um título.')
      const pacoteId = tipo === 'sistema' || tipo === 'modulo' ? texto(corpo?.pacoteId, 80) : null
      if ((tipo === 'sistema' || tipo === 'modulo') && !pacoteId) throw new ErroHttp(400, 'Falta o id do pacote.')
      if (pacoteId && q.pacoteDeOutro.get(pacoteId, quem.id))
        throw new ErroHttp(409, `Já existe um pacote "${pacoteId}" de outra pessoa na Oficina. Troque o id do seu pacote.`)
      const conteudo = lerConteudo(corpo, tipo, pacoteId)
      const id = novoId()
      const t = agora()
      db.exec('BEGIN')
      try {
        q.criar.run(id, quem.id, tipo, titulo, texto(corpo?.descricao, 5000), lerTags(corpo?.tags).join(','),
          texto(corpo?.sistema, 80) || null, pacoteId, t, t)
        q.versao.run(id, 1, texto(corpo?.rotulo, 20) || '1', texto(corpo?.notas, 2000), conteudo, t)
        db.exec('COMMIT')
      } catch (e) { db.exec('ROLLBACK'); throw e }
      return ok({ item: paraCliente(pegar(id, quem, admin), quem.id, admin) }, 201)
    }

    // ----- moderação -----
    if (caminho.startsWith('/api/oficina/moderacao')) {
      if (!admin) throw new ErroHttp(403, 'Só a administração do servidor pode moderar a Oficina.')
      if (metodo === 'GET' && caminho === '/api/oficina/moderacao/denuncias')
        return ok({ denuncias: q.denuncias.all().map((d) => ({
          id: d.id, alvo: d.alvo, alvoId: d.alvo_id, itemId: d.item_id, motivo: d.motivo, criada: d.criada, por: d.por,
          titulo: d.titulo, itemOculto: !!d.item_oculto, comentario: d.comentario ?? null, comentarioOculto: !!d.comentario_oculto,
        })) })
      const m = /^\/api\/oficina\/moderacao\/denuncias\/(\d+)\/resolver$/.exec(caminho)
      if (metodo === 'POST' && m) { q.resolver.run(Number(m[1])); return ok({ ok: true }) }
      throw new ErroHttp(404, 'Rota desconhecida.')
    }

    if (metodo === 'POST' && caminho === '/api/oficina/denuncias') {
      const alvo = corpo?.alvo === 'comentario' ? 'comentario' : 'item'
      const motivo = texto(corpo?.motivo, 500)
      if (!motivo) throw new ErroHttp(400, 'Diga o motivo da denúncia.')
      let itemId = String(corpo?.itemId ?? '')
      const alvoId = String(alvo === 'item' ? itemId : corpo?.id ?? '')
      pegar(itemId, quem, admin)
      if (alvo === 'comentario' && !q.comentario.get(Number(alvoId), itemId)) throw new ErroHttp(404, 'Comentário não encontrado.')
      q.denunciar.run(alvo, alvoId, itemId, quem.id, motivo, agora())
      return ok({ ok: true }, 201)
    }

    // ----- um item -----
    const r = /^\/api\/oficina\/([a-z0-9]{10})(\/.*)?$/.exec(caminho)
    if (!r) throw new ErroHttp(404, 'Rota desconhecida.')
    const id = r[1]
    const resto = r[2] ?? ''
    const i = pegar(id, quem, admin)
    const meu = i.autor_id === quem.id

    if (metodo === 'GET' && resto === '') {
      const comentarios = q.comentarios.all(id, admin ? 1 : 0).map((c) => ({
        id: c.id, texto: c.texto, criado: c.criado, usuario: c.usuario, oculto: !!c.oculto,
        podeApagar: c.usuario_id === quem.id || meu || admin,
      }))
      return ok({ item: paraCliente(i, quem.id, admin), versoes: q.versoes.all(id), comentarios, admin })
    }
    if (metodo === 'GET' && resto === '/conteudo') {
      const n = Number(filtros.get('versao')) || i.versao
      const v = q.conteudo.get(id, n)
      if (!v) throw new ErroHttp(404, 'Versão não encontrada.')
      return ok({ numero: v.numero, rotulo: v.rotulo, conteudo: v.conteudo })
    }
    if (metodo === 'PATCH' && resto === '') {
      if (!meu) throw new ErroHttp(403, 'Só quem publicou pode mudar.')
      const titulo = corpo && 'titulo' in corpo ? texto(corpo.titulo, 100) : i.titulo
      if (!titulo) throw new ErroHttp(400, 'Dê um título.')
      q.mudarInfo.run(titulo, corpo && 'descricao' in corpo ? texto(corpo.descricao, 5000) : i.descricao,
        corpo && 'tags' in corpo ? lerTags(corpo.tags).join(',') : i.tags, agora(), id)
      return ok({ item: paraCliente(pegar(id, quem, admin), quem.id, admin) })
    }
    if (metodo === 'POST' && resto === '/versoes') {
      if (!meu) throw new ErroHttp(403, 'Só quem publicou pode lançar versões.')
      const conteudo = lerConteudo(corpo, i.tipo, i.pacote_id)
      const n = i.versao + 1
      const t = agora()
      db.exec('BEGIN')
      try {
        q.versao.run(id, n, texto(corpo?.rotulo, 20) || String(n), texto(corpo?.notas, 2000), conteudo, t)
        q.subirVersao.run(n, t, texto(corpo?.sistema, 80) || null, id)
        db.exec('COMMIT')
      } catch (e) { db.exec('ROLLBACK'); throw e }
      return ok({ item: paraCliente(pegar(id, quem, admin), quem.id, admin) }, 201)
    }
    if (metodo === 'DELETE' && resto === '') {
      if (!meu && !admin) throw new ErroHttp(403, 'Só quem publicou ou a administração podem apagar.')
      q.apagar.run(id)
      return ok({ ok: true })
    }
    if (resto === '/inscricao' && (metodo === 'POST' || metodo === 'DELETE')) {
      if (metodo === 'POST') q.inscrever.run(id, quem.id, agora())
      else q.desinscrever.run(id, quem.id)
      return ok({ item: paraCliente(pegar(id, quem, admin), quem.id, admin) })
    }
    if (resto === '/avaliacao' && (metodo === 'PUT' || metodo === 'DELETE')) {
      if (meu) throw new ErroHttp(400, 'Você não pode avaliar o que publicou.')
      if (metodo === 'PUT') {
        const nota = Math.round(Number(corpo?.nota))
        if (!(nota >= 1 && nota <= 5)) throw new ErroHttp(400, 'A nota vai de 1 a 5.')
        q.avaliar.run(id, quem.id, nota)
      } else q.tirarNota.run(id, quem.id)
      return ok({ item: paraCliente(pegar(id, quem, admin), quem.id, admin) })
    }
    if (metodo === 'POST' && resto === '/comentarios') {
      const t = texto(corpo?.texto, 2000)
      if (!t) throw new ErroHttp(400, 'O comentário está vazio.')
      const c = q.comentar.run(id, quem.id, t, agora())
      return ok({ id: Number(c.lastInsertRowid) }, 201)
    }
    const rc = /^\/comentarios\/(\d+)(\/ocultar)?$/.exec(resto)
    if (rc) {
      const c = q.comentario.get(Number(rc[1]), id)
      if (!c) throw new ErroHttp(404, 'Comentário não encontrado.')
      if (metodo === 'DELETE' && !rc[2]) {
        if (c.usuario_id !== quem.id && !meu && !admin) throw new ErroHttp(403, 'Você não pode apagar este comentário.')
        q.apagarComentario.run(c.id)
        q.resolverDoAlvo.run('comentario', String(c.id))
        return ok({ ok: true })
      }
      if (metodo === 'POST' && rc[2]) {
        if (!admin) throw new ErroHttp(403, 'Só a administração pode ocultar comentários.')
        q.ocultarComentario.run(corpo?.oculto ? 1 : 0, c.id)
        if (corpo?.oculto) q.resolverDoAlvo.run('comentario', String(c.id))
        return ok({ ok: true })
      }
    }
    if (metodo === 'POST' && resto === '/ocultar') {
      if (!admin) throw new ErroHttp(403, 'Só a administração pode ocultar itens.')
      q.ocultar.run(corpo?.oculto ? 1 : 0, corpo?.oculto ? texto(corpo?.motivo, 300) || null : null, id)
      if (corpo?.oculto) q.resolverDoAlvo.run('item', id)
      return ok({ item: paraCliente(pegar(id, quem, admin), quem.id, admin) })
    }
    throw new ErroHttp(404, 'Rota desconhecida.')
  }
}

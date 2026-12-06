// Oficina no SARP na nuvem: as mesmas rotas /api/oficina/... do servidor antigo.
//
// A vitrine (os itens, sem o conteúdo) fica num vigia enquanto a conta está aberta: a lista,
// a busca, os filtros e a ordem são feitos aqui no app, e as inscrições (conferidas a cada
// sincronização) não gastam leituras. O conteúdo de cada versão só é lido quando alguém baixa.
// Os contadores (inscritos, nota) mudam no mesmo lote que a inscrição ou a avaliação, e as
// regras conferem que cada um muda só o que deve.
import {
  collection, collectionGroup, deleteDoc, doc, getDoc, getDocs, increment, limit, orderBy, query, setDoc, updateDoc,
  where, writeBatch, type DocumentData, type QuerySnapshot,
} from 'firebase/firestore'
import { comPrazo, db, ErroNuvem, pessoaDe, souAdmin, traduzirErro, uidDe, usuarioAtual, type Corpo } from './base'
import { Vigia } from './vigia'

export const TIPOS_OFICINA = ['personagem', 'npc', 'sistema', 'modulo', 'mapa']
const CONTEUDO_MAX = 900_000     // bytes: cada versão é um documento, e o Firestore aceita até 1 MiB
const POR_PAGINA = 24
const LETRAS = 'abcdefghjkmnpqrstuvwxyz23456789'
const novoId = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => LETRAS[b % LETRAS.length]).join('')
const NAO_ACHEI = 'Item não encontrado na Oficina.'

interface Historico { numero: number; rotulo: string; notas: string; criada: number; tamanho: number }
interface ItemDoc {
  autor: string; tipo: string; titulo: string; descricao: string; tags: string[]
  sistema: string | null; pacoteId: string | null
  versao: number; rotulo: string; versaoNotas: string; versaoCriada: number; historico: Historico[]
  criado: number; atualizado: number; oculto: boolean; motivoOculto: string | null
  inscritos: number; notaSoma: number; notaN: number
}

// ---------------------------------------------------------------------------
// Vigias: a vitrine e as minhas inscrições
// ---------------------------------------------------------------------------
let dono: string | null = null
let vitrine: Vigia<QuerySnapshot>[] = []
let inscricoes: Vigia<QuerySnapshot> | null = null
/** Itens que sumiram da vitrine e já se sabe se foram escondidos ou apagados. */
const sumidos = new Map<string, 'oculto' | 'apagado'>()

export function pararVigiasDaOficina() {
  for (const v of vitrine) v.parar()
  vitrine = []
  inscricoes?.parar()
  inscricoes = null
  dono = null
  sumidos.clear()
}

async function ligar(): Promise<{ uid: string; admin: boolean }> {
  const u = await usuarioAtual()
  const admin = await souAdmin()
  if (dono !== u.uid) {
    pararVigiasDaOficina()
    dono = u.uid
    const itens = collection(db, 'oficina')
    // quem não é da administração só consulta o que está visível, mais o que publicou
    vitrine = admin ? [new Vigia(itens)]
      : [new Vigia(query(itens, where('oculto', '==', false))), new Vigia(query(itens, where('autor', '==', u.uid)))]
    inscricoes = new Vigia(query(collectionGroup(db, 'inscritos'), where('uid', '==', u.uid)))
  }
  return { uid: u.uid, admin }
}

async function itensDaVitrine(): Promise<Map<string, ItemDoc>> {
  await ligar()
  const fotos = await Promise.all(vitrine.map((v) => v.pronto()))
  const m = new Map<string, ItemDoc>()
  for (const f of fotos) for (const d of f.docs) m.set(d.id, d.data() as ItemDoc)
  return m
}
async function idsInscritos(): Promise<Set<string>> {
  await ligar()
  const f = await inscricoes!.pronto()
  return new Set(f.docs.map((d) => d.ref.parent.parent!.id))
}

/** O item, se esta pessoa pode vê-lo (oculto: só o autor e a administração). */
async function pegar(id: string): Promise<ItemDoc> {
  if (!/^[a-z0-9]{10}$/.test(id)) throw new ErroNuvem(404, NAO_ACHEI)
  const v = (await itensDaVitrine()).get(id)
  if (v) return v
  // ainda não chegou na vitrine (acabou de ser publicado em outro aparelho)
  try {
    const d = await getDoc(doc(db, 'oficina', id))
    if (d.exists()) return d.data() as ItemDoc
  } catch (e) { if (traduzirErro(e).status !== 403) throw e }
  throw new ErroNuvem(404, NAO_ACHEI)
}

async function paraCliente(id: string, i: ItemDoc, extra: { inscritos?: Set<string>; minhaNota?: number | null; comentarios?: number } = {}) {
  const { uid, admin } = await ligar()
  const autor = await pessoaDe(i.autor)
  const meu = i.autor === uid
  const inscritos = extra.inscritos ?? await idsInscritos()
  return {
    id, tipo: i.tipo, titulo: i.titulo, descricao: i.descricao ?? '', tags: i.tags ?? [],
    sistema: i.sistema ?? null, pacoteId: i.pacoteId ?? null,
    autor: autor?.usuario ?? '?', autorNome: autor?.nome ?? '?', meu,
    versao: { numero: i.versao, rotulo: i.rotulo, notas: i.versaoNotas ?? '', criada: i.versaoCriada ?? i.atualizado },
    criado: i.criado, atualizado: i.atualizado,
    inscritos: i.inscritos ?? 0, comentarios: extra.comentarios ?? 0,
    nota: { media: i.notaN ? Math.round((i.notaSoma / i.notaN) * 10) / 10 : null, votos: i.notaN ?? 0 },
    inscrito: inscritos.has(id), minhaNota: extra.minhaNota ?? null,
    oculto: i.oculto === true, ...(i.oculto && (admin || meu) ? { motivoOculto: i.motivoOculto ?? null } : {}),
  }
}

// ---------------------------------------------------------------------------
// Ajudantes
// ---------------------------------------------------------------------------
const texto = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max)
const lerTags = (v: unknown) => [...new Set((Array.isArray(v) ? v : String(v ?? '').split(','))
  .map((t) => String(t).trim().toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 24)).filter(Boolean))].slice(0, 8)
const bytes = (s: string) => new TextEncoder().encode(s).length

function lerConteudo(d: Corpo, tipo: string, pacoteId: string | null) {
  const conteudo = String(d?.conteudo ?? '')
  if (!conteudo.trim()) throw new ErroNuvem(400, 'O conteúdo está vazio.')
  if (bytes(conteudo) > CONTEUDO_MAX) throw new ErroNuvem(413, tipo === 'mapa'
    ? 'O mapa com a imagem de fundo passa de 900 KB, o limite da Oficina. Use uma imagem menor (JPEG ou WebP).'
    : 'O conteúdo passa de 900 KB, o limite da Oficina na nuvem.')
  if ((tipo === 'sistema' || tipo === 'modulo')
      && !new RegExp(`^\\s+id:\\s*["']?${pacoteId!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']?\\s*$`, 'm').test(conteudo))
    throw new ErroNuvem(400, `O YAML não é o pacote "${pacoteId}".`)
  if (tipo === 'mapa') {
    let m: { formato?: string; mapa?: { grade?: unknown; paredes?: unknown } } | null = null
    try { m = JSON.parse(conteudo) } catch { /* abaixo */ }
    if (m?.formato !== 'sarp-mapa' || !m.mapa?.grade || !Array.isArray(m.mapa.paredes)) throw new ErroNuvem(400, 'O conteúdo não é um mapa do SARP.')
  }
  if ((tipo === 'personagem' || tipo === 'npc') && !/^ficha:\s*$/m.test(conteudo))
    throw new ErroNuvem(400, 'O YAML não é uma ficha.')
  return conteudo
}

/** Arquiva as denúncias abertas de um alvo (quando a moderação já agiu sobre ele). */
async function resolverDenunciasDe(alvo: 'item' | 'comentario', alvoId: string) {
  const r = await getDocs(query(collection(db, 'denuncias'), where('alvo', '==', alvo), where('alvoId', '==', alvoId)))
  await Promise.all(r.docs.filter((d) => d.data().resolvida !== true).map((d) => updateDoc(d.ref, { resolvida: true })))
}
async function soAdmin(msg: string) {
  if (!(await souAdmin())) throw new ErroNuvem(403, msg)
}

// ---------------------------------------------------------------------------
// Rotas
// ---------------------------------------------------------------------------
async function listar(filtros: URLSearchParams) {
  const { uid, admin } = await ligar()
  const [itens, inscritos] = await Promise.all([itensDaVitrine(), idsInscritos()])
  const tipo = filtros.get('tipo'), sistema = filtros.get('sistema'), autor = filtros.get('autor')
  const autorUid = autor ? await uidDe(autor) : null
  const busca = texto(filtros.get('q'), 80).toLowerCase()
  let lista = await Promise.all([...itens].map(async ([id, i]) => ({ id, i, autor: await pessoaDe(i.autor) })))
  lista = lista.filter(({ id, i, autor: a }) =>
    (!i.oculto || i.autor === uid || admin)
    && (!tipo || !TIPOS_OFICINA.includes(tipo) || i.tipo === tipo)
    && (!sistema || i.sistema === sistema || i.pacoteId === sistema)
    && (!autor || i.autor === autorUid)
    && (filtros.get('meus') !== '1' || i.autor === uid)
    && (filtros.get('inscritos') !== '1' || inscritos.has(id))
    && (filtros.get('ocultos') !== '1' || !admin || i.oculto)
    && (!busca || [i.titulo, i.descricao, (i.tags ?? []).join(','), a?.usuario ?? ''].some((t) => (t ?? '').toLowerCase().includes(busca))))
  const media = (i: ItemDoc) => (i.notaN ? i.notaSoma / i.notaN : 0)
  const ordens: Record<string, (a: ItemDoc, b: ItemDoc) => number> = {
    populares: (a, b) => (b.inscritos ?? 0) - (a.inscritos ?? 0) || b.atualizado - a.atualizado,
    novos: (a, b) => b.criado - a.criado,
    atualizados: (a, b) => b.atualizado - a.atualizado,
    nota: (a, b) => Number(b.notaN > 0) - Number(a.notaN > 0) || media(b) - media(a) || b.notaN - a.notaN,
  }
  const ordem = ordens[filtros.get('ordem') ?? ''] ?? ordens.populares
  lista.sort((a, b) => ordem(a.i, b.i))
  const pagina = Math.max(0, Math.floor(Number(filtros.get('pagina')) || 0))
  const pedaco = lista.slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA)
  return {
    itens: await Promise.all(pedaco.map(({ id, i }) => paraCliente(id, i, { inscritos }))),
    mais: lista.length > (pagina + 1) * POR_PAGINA, pagina,
  }
}

async function minhasInscricoes() {
  const { uid, admin } = await ligar()
  const [itens, ids] = await Promise.all([itensDaVitrine(), idsInscritos()])
  const saida = []
  for (const id of ids) {
    const i = itens.get(id)
    if (i) {
      saida.push({ id, tipo: i.tipo, titulo: i.titulo, sistema: i.sistema ?? null, pacoteId: i.pacoteId ?? null,
                   versao: i.versao, rotulo: i.rotulo, oculto: i.oculto === true && i.autor !== uid && !admin })
      continue
    }
    // Não está na vitrine: foi escondido pela moderação ou apagado. A regra só deixa tirar a
    // própria inscrição sem mexer no contador quando o item não existe mais: é assim que se sabe.
    let sumiu = sumidos.get(id)
    if (!sumiu) {
      sumiu = await deleteDoc(doc(db, 'oficina', id, 'inscritos', uid)).then(() => 'apagado' as const, () => 'oculto' as const)
      sumidos.set(id, sumiu)
    }
    if (sumiu === 'oculto') saida.push({ id, tipo: 'personagem', titulo: '', sistema: null, pacoteId: null, versao: 0, rotulo: '', oculto: true })
  }
  return { itens: saida }
}

async function publicar(corpo: Corpo) {
  const { uid } = await ligar()
  const tipo = String(corpo?.tipo ?? '')
  if (!TIPOS_OFICINA.includes(tipo)) throw new ErroNuvem(400, 'Tipo inválido.')
  const titulo = texto(corpo?.titulo, 100)
  if (!titulo) throw new ErroNuvem(400, 'Dê um título.')
  const ehPacote = tipo === 'sistema' || tipo === 'modulo'
  const pacoteId = ehPacote ? texto(corpo?.pacoteId, 80) : null
  if (ehPacote && !pacoteId) throw new ErroNuvem(400, 'Falta o id do pacote.')
  if (pacoteId && !/^[A-Za-z0-9_-]{1,64}$/.test(pacoteId)) throw new ErroNuvem(400, 'O id do pacote só pode ter letras, números, - e _.')
  let pacoteJaEMeu = false
  if (pacoteId) {
    const p = await getDoc(doc(db, 'pacotesOficina', pacoteId))
    if (p.exists() && p.data().autor !== uid)
      throw new ErroNuvem(409, `Já existe um pacote "${pacoteId}" de outra pessoa na Oficina. Troque o id do seu pacote.`)
    pacoteJaEMeu = p.exists()
  }
  const conteudo = lerConteudo(corpo, tipo, pacoteId)
  const id = novoId()
  const t = Date.now()
  const rotulo = texto(corpo?.rotulo, 20) || '1'
  const notas = texto(corpo?.notas, 2000)
  const item: ItemDoc = {
    autor: uid, tipo, titulo, descricao: texto(corpo?.descricao, 5000), tags: lerTags(corpo?.tags),
    sistema: texto(corpo?.sistema, 80) || null, pacoteId,
    versao: 1, rotulo, versaoNotas: notas, versaoCriada: t, historico: [{ numero: 1, rotulo, notas, criada: t, tamanho: bytes(conteudo) }],
    criado: t, atualizado: t, oculto: false, motivoOculto: null, inscritos: 0, notaSoma: 0, notaN: 0,
  }
  const lote = writeBatch(db)
  if (pacoteId && !pacoteJaEMeu) lote.set(doc(db, 'pacotesOficina', pacoteId), { autor: uid })
  lote.set(doc(db, 'oficina', id), item)
  lote.set(doc(db, 'oficina', id, 'versoes', '1'), { numero: 1, rotulo, notas, conteudo, criada: t })
  await comPrazo(lote.commit())
  return { item: await paraCliente(id, item) }
}

async function verItem(id: string) {
  const { uid, admin } = await ligar()
  const i = await pegar(id)
  const meu = i.autor === uid
  const base = collection(db, 'oficina', id, 'comentarios')
  const [cs, nota] = await Promise.all([
    getDocs(admin ? query(base, orderBy('criado', 'desc'), limit(200))
                  : query(base, where('oculto', '==', false), orderBy('criado', 'desc'), limit(200))),
    getDoc(doc(db, 'oficina', id, 'avaliacoes', uid)).catch(() => null),
  ])
  const comentarios = await Promise.all(cs.docs.map(async (d) => {
    const c = d.data()
    return { id: Number(d.id), texto: c.texto, criado: c.criado, usuario: (await pessoaDe(c.autor))?.usuario ?? '?',
             oculto: c.oculto === true, podeApagar: c.autor === uid || meu || admin }
  }))
  const versoes = [...(i.historico ?? [])].sort((a, b) => b.numero - a.numero)
  return {
    item: await paraCliente(id, i, { minhaNota: (nota?.data()?.nota as number | undefined) ?? null,
                                     comentarios: comentarios.filter((c) => !c.oculto).length }),
    versoes, comentarios, admin,
  }
}

async function conteudo(id: string, filtros: URLSearchParams) {
  const i = await pegar(id)
  const n = Number(filtros.get('versao')) || i.versao
  const v = await getDoc(doc(db, 'oficina', id, 'versoes', String(n))).catch(() => null)
  if (!v?.exists()) throw new ErroNuvem(404, 'Versão não encontrada.')
  const d = v.data()
  return { numero: d.numero, rotulo: d.rotulo, conteudo: d.conteudo }
}

async function mudarInfo(id: string, corpo: Corpo) {
  const { uid } = await ligar()
  const i = await pegar(id)
  if (i.autor !== uid) throw new ErroNuvem(403, 'Só quem publicou pode mudar.')
  const titulo = corpo && 'titulo' in corpo ? texto(corpo.titulo, 100) : i.titulo
  if (!titulo) throw new ErroNuvem(400, 'Dê um título.')
  const mudanca = {
    titulo, descricao: corpo && 'descricao' in corpo ? texto(corpo.descricao, 5000) : i.descricao,
    tags: corpo && 'tags' in corpo ? lerTags(corpo.tags) : i.tags, atualizado: Date.now(),
  }
  await comPrazo(updateDoc(doc(db, 'oficina', id), mudanca))
  return { item: await paraCliente(id, { ...i, ...mudanca }) }
}

async function novaVersao(id: string, corpo: Corpo) {
  const { uid } = await ligar()
  const i = await pegar(id)
  if (i.autor !== uid) throw new ErroNuvem(403, 'Só quem publicou pode lançar versões.')
  const conteudo = lerConteudo(corpo, i.tipo, i.pacoteId)
  const n = i.versao + 1
  const t = Date.now()
  const rotulo = texto(corpo?.rotulo, 20) || String(n)
  const notas = texto(corpo?.notas, 2000)
  const sistema = texto(corpo?.sistema, 80) || i.sistema
  const mudanca = {
    versao: n, rotulo, versaoNotas: notas, versaoCriada: t, atualizado: t, sistema,
    historico: [...(i.historico ?? []), { numero: n, rotulo, notas, criada: t, tamanho: bytes(conteudo) }],
  }
  const lote = writeBatch(db)
  lote.set(doc(db, 'oficina', id, 'versoes', String(n)), { numero: n, rotulo, notas, conteudo, criada: t })
  lote.update(doc(db, 'oficina', id), mudanca)
  await comPrazo(lote.commit())
  return { item: await paraCliente(id, { ...i, ...mudanca }) }
}

async function apagar(id: string) {
  const { uid, admin } = await ligar()
  const i = await pegar(id)
  if (i.autor !== uid && !admin) throw new ErroNuvem(403, 'Só quem publicou ou a administração podem apagar.')
  // Apaga o que dá para listar (versões e comentários). Avaliações e inscrições de outras pessoas
  // não podem ser lidas; ficam sem item, e cada inscrito tira a sua na próxima sincronização.
  const listas = await Promise.all([
    getDocs(collection(db, 'oficina', id, 'versoes')),
    getDocs(admin ? collection(db, 'oficina', id, 'comentarios')
                  : query(collection(db, 'oficina', id, 'comentarios'), where('oculto', '==', false))),
  ])
  const docs = listas.flatMap((l) => l.docs)
  for (let k = 0; k < docs.length; k += 400) {
    const lote = writeBatch(db)
    for (const d of docs.slice(k, k + 400)) lote.delete(d.ref)
    await comPrazo(lote.commit())
  }
  await comPrazo(deleteDoc(doc(db, 'oficina', id)))
  await deleteDoc(doc(db, 'oficina', id, 'inscritos', uid)).catch(() => {})
  // o id do pacote fica livre se não há outro item com ele
  if (i.pacoteId && ![...(await itensDaVitrine())].some(([x, o]) => x !== id && o.pacoteId === i.pacoteId))
    await deleteDoc(doc(db, 'pacotesOficina', i.pacoteId)).catch(() => {})
  if (admin) await resolverDenunciasDe('item', id).catch(() => {})
  return { ok: true }
}

async function inscricao(id: string, metodo: string) {
  const { uid } = await ligar()
  const i = await pegar(id)
  if (i.tipo === 'mapa' && metodo === 'POST') throw new ErroNuvem(400, 'Mapas não têm inscrição: use "Copiar para Meus mapas".')
  const ja = (await idsInscritos()).has(id)
  const ref = doc(db, 'oficina', id, 'inscritos', uid)
  let inscritos = i.inscritos ?? 0
  if (metodo === 'POST' && !ja) {
    const lote = writeBatch(db)
    lote.set(ref, { uid, criada: Date.now() })
    lote.update(doc(db, 'oficina', id), { inscritos: increment(1) })
    await comPrazo(lote.commit())
    inscritos++
  } else if (metodo === 'DELETE' && ja) {
    const lote = writeBatch(db)
    lote.delete(ref)
    lote.update(doc(db, 'oficina', id), { inscritos: increment(-1) })
    await comPrazo(lote.commit())
    inscritos--
  }
  return { item: await paraCliente(id, { ...i, inscritos }, { inscritos: await idsInscritos() }) }
}

async function avaliacao(id: string, metodo: string, corpo: Corpo) {
  const { uid } = await ligar()
  const i = await pegar(id)
  if (i.autor === uid) throw new ErroNuvem(400, 'Você não pode avaliar o que publicou.')
  const ref = doc(db, 'oficina', id, 'avaliacoes', uid)
  const antiga = ((await getDoc(ref)).data()?.nota as number | undefined) ?? null
  let { notaSoma, notaN } = i
  let minha: number | null = null
  const lote = writeBatch(db)
  if (metodo === 'PUT') {
    const nota = Math.round(Number(corpo?.nota))
    if (!(nota >= 1 && nota <= 5)) throw new ErroNuvem(400, 'A nota vai de 1 a 5.')
    lote.set(ref, { nota })
    lote.update(doc(db, 'oficina', id), { notaSoma: increment(nota - (antiga ?? 0)), notaN: increment(antiga === null ? 1 : 0) })
    notaSoma += nota - (antiga ?? 0); notaN += antiga === null ? 1 : 0; minha = nota
  } else if (antiga !== null) {
    lote.delete(ref)
    lote.update(doc(db, 'oficina', id), { notaSoma: increment(-antiga), notaN: increment(-1) })
    notaSoma -= antiga; notaN -= 1
  }
  if (metodo === 'PUT' || antiga !== null) await comPrazo(lote.commit())
  return { item: await paraCliente(id, { ...i, notaSoma, notaN }, { minhaNota: minha }) }
}

async function comentar(id: string, corpo: Corpo) {
  const { uid } = await ligar()
  await pegar(id)
  const t = texto(corpo?.texto, 2000)
  if (!t) throw new ErroNuvem(400, 'O comentário está vazio.')
  const agora = Date.now()
  const cid = agora * 1000 + Math.floor(Math.random() * 1000)
  await comPrazo(setDoc(doc(db, 'oficina', id, 'comentarios', String(cid)), { autor: uid, texto: t, criado: agora, oculto: false }))
  return { id: cid }
}

async function mexerNoComentario(id: string, cid: string, ocultar: boolean, corpo: Corpo) {
  const { uid, admin } = await ligar()
  const i = await pegar(id)
  const ref = doc(db, 'oficina', id, 'comentarios', cid)
  const c = await getDoc(ref).catch(() => null)
  if (!c?.exists()) throw new ErroNuvem(404, 'Comentário não encontrado.')
  if (ocultar) {
    if (!admin) throw new ErroNuvem(403, 'Só a administração pode ocultar comentários.')
    await comPrazo(updateDoc(ref, { oculto: !!corpo?.oculto }))
    if (corpo?.oculto) await resolverDenunciasDe('comentario', cid).catch(() => {})
  } else {
    if (c.data().autor !== uid && i.autor !== uid && !admin) throw new ErroNuvem(403, 'Você não pode apagar este comentário.')
    await comPrazo(deleteDoc(ref))
    if (admin) await resolverDenunciasDe('comentario', cid).catch(() => {})
  }
  return { ok: true }
}

async function ocultarItem(id: string, corpo: Corpo) {
  await soAdmin('Só a administração pode ocultar itens.')
  const i = await pegar(id)
  const oculto = !!corpo?.oculto
  const motivoOculto = oculto ? texto(corpo?.motivo, 300) || null : null
  await comPrazo(updateDoc(doc(db, 'oficina', id), { oculto, motivoOculto }))
  if (oculto) await resolverDenunciasDe('item', id).catch(() => {})
  return { item: await paraCliente(id, { ...i, oculto, motivoOculto }) }
}

async function denunciar(corpo: Corpo) {
  const { uid } = await ligar()
  const alvo = corpo?.alvo === 'comentario' ? 'comentario' : 'item'
  const motivo = texto(corpo?.motivo, 500)
  if (!motivo) throw new ErroNuvem(400, 'Diga o motivo da denúncia.')
  const itemId = String(corpo?.itemId ?? '')
  const alvoId = String(alvo === 'item' ? itemId : corpo?.id ?? '')
  await pegar(itemId)
  if (alvo === 'comentario' && !(await getDoc(doc(db, 'oficina', itemId, 'comentarios', alvoId)).catch(() => null))?.exists())
    throw new ErroNuvem(404, 'Comentário não encontrado.')
  try {
    await comPrazo(setDoc(doc(db, 'denuncias', `${alvo}_${alvoId}_${uid}`),
      { autor: uid, alvo, alvoId, itemId, motivo, criada: Date.now(), resolvida: false }))
  } catch (e) {
    // já denunciado por esta pessoa: a denúncia anterior continua valendo
    if (traduzirErro(e).status !== 403) throw e
  }
  return { ok: true }
}

async function denuncias() {
  await soAdmin('Só a administração do servidor pode moderar a Oficina.')
  const r = await getDocs(query(collection(db, 'denuncias'), where('resolvida', '==', false), orderBy('criada', 'desc'), limit(200)))
  const itens = await itensDaVitrine()
  return {
    denuncias: await Promise.all(r.docs.map(async (d) => {
      const x = d.data() as DocumentData
      const i = itens.get(x.itemId)
      const c = x.alvo === 'comentario'
        ? (await getDoc(doc(db, 'oficina', x.itemId, 'comentarios', x.alvoId)).catch(() => null))?.data() : undefined
      return {
        id: d.id, alvo: x.alvo, alvoId: x.alvoId, itemId: i ? x.itemId : null, motivo: x.motivo, criada: x.criada,
        por: (await pessoaDe(x.autor))?.usuario ?? '?', titulo: i?.titulo ?? null, itemOculto: i?.oculto === true,
        comentario: c?.texto ?? null, comentarioOculto: c?.oculto === true,
      }
    })),
  }
}

/** Atende /api/oficina/... ; devolve undefined se a rota não é da Oficina. */
export async function rotaOficina(metodo: string, caminho: string, corpo: Corpo): Promise<unknown> {
  const [rota, busca = ''] = caminho.split('?')
  if (!rota.startsWith('/api/oficina')) return undefined
  const filtros = new URLSearchParams(busca)
  if (metodo === 'GET' && rota === '/api/oficina') return listar(filtros)
  if (metodo === 'GET' && rota === '/api/oficina/inscricoes') return minhasInscricoes()
  if (metodo === 'POST' && rota === '/api/oficina') return publicar(corpo)
  if (metodo === 'GET' && rota === '/api/oficina/moderacao/denuncias') return denuncias()
  let m = /^\/api\/oficina\/moderacao\/denuncias\/([^/]+)\/resolver$/.exec(rota)
  if (metodo === 'POST' && m) {
    await soAdmin('Só a administração do servidor pode moderar a Oficina.')
    await comPrazo(updateDoc(doc(db, 'denuncias', decodeURIComponent(m[1])), { resolvida: true }))
    return { ok: true }
  }
  if (metodo === 'POST' && rota === '/api/oficina/denuncias') return denunciar(corpo)
  m = /^\/api\/oficina\/([a-z0-9]{10})(\/.*)?$/.exec(rota)
  if (!m) return undefined
  const [, id, resto = ''] = m
  if (metodo === 'GET' && resto === '') return verItem(id)
  if (metodo === 'GET' && resto === '/conteudo') return conteudo(id, filtros)
  if (metodo === 'PATCH' && resto === '') return mudarInfo(id, corpo)
  if (metodo === 'POST' && resto === '/versoes') return novaVersao(id, corpo)
  if (metodo === 'DELETE' && resto === '') return apagar(id)
  if (resto === '/inscricao' && (metodo === 'POST' || metodo === 'DELETE')) return inscricao(id, metodo)
  if (resto === '/avaliacao' && (metodo === 'PUT' || metodo === 'DELETE')) return avaliacao(id, metodo, corpo)
  if (metodo === 'POST' && resto === '/comentarios') return comentar(id, corpo)
  const rc = /^\/comentarios\/(\d+)(\/ocultar)?$/.exec(resto)
  if (rc && ((metodo === 'DELETE' && !rc[2]) || (metodo === 'POST' && rc[2]))) return mexerNoComentario(id, rc[1], !!rc[2], corpo)
  if (metodo === 'POST' && resto === '/ocultar') return ocultarItem(id, corpo)
  return undefined
}

// Encontros preparados na nuvem: mesas/{mesa}/encontros/{id}, só do mestre (os jogadores não leem).
import { collection, deleteDoc, doc, getDoc, getDocs, onSnapshot, setDoc, writeBatch } from 'firebase/firestore'
import { comPrazo, db, ErroNuvem, iniciar, traduzirErro, usuarioAtual } from './base'
import { limparEncontro, tokensDoEncontro, type Encontro } from '../encontros'
import { novoIdMapa, type Mapa, type Token } from '../mapa/geometria'
import type { Ficha } from '../motor/tipos'

async function tentar<T>(f: () => Promise<T>): Promise<T> {
  iniciar()
  await usuarioAtual()
  try { return await comPrazo(f(), 20000) } catch (e) { throw traduzirErro(e) }
}

export function ouvirEncontros(mesa: string, aoMudar: (l: Encontro[]) => void, aoErro?: (m: string) => void) {
  let parar = () => {}
  let parado = false
  const erro = (e: unknown) => aoErro?.(traduzirErro(e).message)
  iniciar()
  usuarioAtual().then(() => {
    if (parado) return
    parar = onSnapshot(collection(db, 'mesas', mesa, 'encontros'), (r) => {
      aoMudar(r.docs.map((d) => ({ ...(d.data() as Omit<Encontro, 'id'>), id: d.id })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true })))
    }, erro)
  }, erro)
  return () => { parado = true; parar() }
}

export async function gravarEncontro(mesa: string, e: Pick<Encontro, 'nome' | 'nota' | 'mapa' | 'grupos'> & { id?: string; criado?: number }): Promise<string> {
  const r = limparEncontro(e)
  if (!r.encontro) throw new ErroNuvem(400, r.erro!)
  const id = e.id ?? novoIdMapa()
  const agora = Date.now()
  await tentar(() => setDoc(doc(db, 'mesas', mesa, 'encontros', id), { ...r.encontro!, criado: e.criado ?? agora, atualizado: agora }))
  return id
}
export const apagarEncontro = (mesa: string, id: string) => tentar(() => deleteDoc(doc(db, 'mesas', mesa, 'encontros', id)))

/** Põe os tokens dos NPCs no mapa (em casas livres perto do meio), com a imagem original à parte. */
export function porTokens(mesa: string, mapa: string, npcs: { id: string; dono: string; ficha: Ficha }[], oculto: boolean): Promise<number> {
  return tentar(async () => {
    const ref = doc(db, 'mesas', mesa, 'mapas', mapa)
    const [m, ts] = await Promise.all([getDoc(ref), getDocs(collection(ref, 'tokens'))])
    if (!m.exists()) throw new ErroNuvem(404, 'O mapa deste encontro não existe mais.')
    const tokens = tokensDoEncontro(m.data() as Mapa, ts.docs.map((d) => ({ ...(d.data() as Omit<Token, 'id'>), id: d.id })), npcs, oculto)
    const lote = writeBatch(db)
    for (const { id, ...t } of tokens) lote.set(doc(ref, 'tokens', id), t)
    await lote.commit()
    // as imagens originais (até ~1 MB cada) vão uma a uma, fora do lote
    for (const [i, t] of tokens.entries()) {
      const o = npcs[i].ficha.ficha.retrato_original
      if (o) await setDoc(doc(ref, 'originais', t.id), { dados: o }).catch(() => { /* o retrato pequeno já está no token */ })
    }
    return tokens.length
  })
}

/** Ao recolher um encontro: tira dos mapas da mesa os tokens destas fichas. */
export function tirarTokens(mesa: string, fichas: string[]): Promise<void> {
  const ids = new Set(fichas)
  return tentar(async () => {
    const mapas = await getDocs(collection(db, 'mesas', mesa, 'mapas'))
    for (const m of mapas.docs) {
      const ts = (await getDocs(collection(m.ref, 'tokens'))).docs.filter((d) => ids.has((d.data() as Token).ficha?.id ?? ''))
      if (!ts.length) continue
      const lote = writeBatch(db)
      for (const t of ts) { lote.delete(t.ref); lote.delete(doc(m.ref, 'originais', t.id)) }
      await lote.commit()
    }
  })
}

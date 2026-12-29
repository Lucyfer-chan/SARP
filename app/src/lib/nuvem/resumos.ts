// Resumos dos personagens na nuvem: mesas/{mesa}/resumos/{dono}~{ficha}. O Mestre grava; quem é da mesa lê.
import { collection, deleteDoc, doc, onSnapshot, setDoc } from 'firebase/firestore'
import { comPrazo, db, iniciar, traduzirErro, usuarioAtual } from './base'
import type { Resumo } from '../resumos'

export function ouvirResumos(mesa: string, aoMudar: (l: Resumo[]) => void, aoErro?: (m: string) => void) {
  let parar = () => {}
  let parado = false
  const erro = (e: unknown) => aoErro?.(traduzirErro(e).message)
  iniciar()
  usuarioAtual().then(() => {
    if (parado) return
    parar = onSnapshot(collection(db, 'mesas', mesa, 'resumos'), (r) => aoMudar(r.docs
      .map((d) => ({ ...(d.data() as Omit<Resumo, 'id'>), id: d.id }))
      .sort((a, b) => Number(a.npc) - Number(b.npc) || a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }))), erro)
  }, erro)
  return () => { parado = true; parar() }
}
export async function gravarResumo(mesa: string, r: Resumo) {
  const { id, ...dados } = r
  try { await comPrazo(setDoc(doc(db, 'mesas', mesa, 'resumos', id), dados), 10000) } catch (e) { throw traduzirErro(e) }
}
export async function apagarResumo(mesa: string, id: string) {
  try { await comPrazo(deleteDoc(doc(db, 'mesas', mesa, 'resumos', id)), 10000) } catch (e) { throw traduzirErro(e) }
}

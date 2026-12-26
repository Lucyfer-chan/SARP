// Oficina: tipos e ajudantes do lado do app (a API fica em lib/nuvem/oficina.ts).
import { parse, stringify } from 'yaml'
import type { Ficha, Pacote } from './motor/tipos'

export type TipoOficina = 'personagem' | 'npc' | 'sistema' | 'modulo' | 'mapa'
export const TIPOS: { id: TipoOficina; nome: string; plural: string }[] = [
  { id: 'personagem', nome: 'Personagem', plural: 'Personagens' },
  { id: 'npc', nome: 'NPC', plural: 'NPCs' },
  { id: 'sistema', nome: 'Sistema', plural: 'Sistemas' },
  { id: 'modulo', nome: 'Módulo', plural: 'Módulos' },
  { id: 'mapa', nome: 'Mapa', plural: 'Mapas' },
]
export const nomeTipo = (t: string) => TIPOS.find((x) => x.id === t)?.nome ?? t

export interface ItemOficina {
  id: string; tipo: TipoOficina; titulo: string; descricao: string; tags: string[]
  sistema: string | null; pacoteId: string | null
  autor: string; autorNome: string; meu: boolean
  versao: { numero: number; rotulo: string; notas: string; criada: number }
  criado: number; atualizado: number
  inscritos: number; comentarios: number
  nota: { media: number | null; votos: number }
  inscrito: boolean; minhaNota: number | null
  oculto: boolean; motivoOculto?: string | null
}
export interface VersaoOficina { numero: number; rotulo: string; notas: string; criada: number; tamanho: number }
export interface ComentarioOficina { id: number; texto: string; criado: number; usuario: string; oculto: boolean; podeApagar: boolean }
export interface DenunciaOficina {
  id: number; alvo: 'item' | 'comentario'; alvoId: string; itemId: string | null; motivo: string; criada: number; por: string
  titulo: string | null; itemOculto: boolean; comentario: string | null; comentarioOculto: boolean
}

/** O que fica no aparelho de quem se inscreveu: funciona sem conexão. */
export interface InscricaoLocal {
  id: string; tipo: TipoOficina; titulo: string
  sistema: string | null; pacoteId: string | null
  versao: number; rotulo: string
  texto: string               // o YAML da versão que está no aparelho
  oculto?: boolean            // escondido pela moderação: não recebe versões novas
  removido?: boolean          // apagado da Oficina: a cópia continua aqui
  recebida: number
}

/** O YAML que vai para a Oficina: a ficha sem o que é pessoal (mesa, dano, vínculo). */
export function fichaParaPublicar(f: Ficha): string {
  const d = structuredClone(f)
  delete d.ficha.mesa
  delete d.ficha.encontro
  delete (d.ficha as Record<string, unknown>).publicada
  d.estado = { dano: {}, agravado: {}, energia_gasta: 0 }
  for (const m of d.evolucao ?? []) delete m.nota      // as anotações do histórico são de quem joga
  return stringify(d)
}

/** Lê a ficha de um item da Oficina. */
export function lerFicha(texto: string): Ficha {
  const d = parse(texto) as Ficha
  if (!d?.ficha?.sistema) throw new Error('O conteúdo não é uma ficha.')
  delete (d.ficha as Record<string, unknown>).publicada
  return d
}

export function lerPacote(texto: string): Pacote {
  const p = parse(texto) as Pacote
  if (!p?.pacote?.id) throw new Error('O conteúdo não é um pacote.')
  return p
}

export const quando = (t: number) =>
  new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' })

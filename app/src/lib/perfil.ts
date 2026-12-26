// Os campos do perfil que os outros veem além do nome e da foto: pronomes, bio e itens em destaque.
// As mesmas regras valem na tela (Minha conta) e na gravação (nuvem/index.ts).

/** Os pronomes da lista; qualquer outro texto (até 30 letras) é um pronome personalizado. */
export const PRONOMES = ['ela/dela', 'ele/dele', 'elu/delu', 'ela/ele', 'qualquer pronome'] as const
export const MAX_PRONOMES = 30
export const MAX_BIO = 250
export const MAX_DESTAQUES = 3

export type TipoDestaque = 'personagem' | 'mapa' | 'sistema' | 'modulo'
export const TIPOS_DESTAQUE: TipoDestaque[] = ['personagem', 'mapa', 'sistema', 'modulo']
export const NOME_DESTAQUE: Record<TipoDestaque, string> = { personagem: 'Personagem', mapa: 'Mapa', sistema: 'Sistema', modulo: 'Módulo' }

/**
 * Um item em destaque. `origem` diz de onde veio ("ficha:<id>", "mapa:<id>" ou "pacote:<id>"), para
 * achar o link quando o item for publicado depois; `oficina` é o id do item na Oficina, se houver.
 */
export interface Destaque { tipo: TipoDestaque; titulo: string; detalhe: string; origem: string; oficina: string | null
  /** miniatura (data URL, 96×96): o retrato do personagem */
  imagem?: string | null }
export const MAX_IMAGEM = 20_000
const IMAGEM = /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/

const ID_OFICINA = /^[A-Za-z0-9_-]{1,64}$/

/** Conta o que a pessoa vê como um caractere: um emoji (mesmo os compostos, como 👩‍👩‍👧) conta 1. */
export function contarCaracteres(s: string): number {
  const Seg = (Intl as unknown as { Segmenter?: new (l: string, o: { granularity: string }) => { segment(s: string): Iterable<unknown> } }).Segmenter
  if (Seg) { let n = 0; for (const _ of new Seg('pt-BR', { granularity: 'grapheme' }).segment(s)) n++; return n }
  return Array.from(s).length
}

export function limparPronomes(v: unknown): string {
  if (v == null) return ''
  if (typeof v !== 'string') throw new Error('Pronomes inválidos.')
  const p = v.replace(/\s+/g, ' ').trim()
  if (contarCaracteres(p) > MAX_PRONOMES) throw new Error(`Os pronomes podem ter até ${MAX_PRONOMES} caracteres.`)
  return p
}

/** A bio: quebras de linha valem (no máximo uma linha em branco seguida), as pontas sem espaço. */
export function limparBio(v: unknown): string {
  if (v == null) return ''
  if (typeof v !== 'string') throw new Error('Bio inválida.')
  const b = v.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  if (contarCaracteres(b) > MAX_BIO) throw new Error(`A bio pode ter até ${MAX_BIO} caracteres.`)
  return b
}

export function limparDestaques(v: unknown): Destaque[] {
  if (v == null) return []
  if (!Array.isArray(v)) throw new Error('Destaques inválidos.')
  if (v.length > MAX_DESTAQUES) throw new Error(`Escolha até ${MAX_DESTAQUES} itens em destaque.`)
  const vistos = new Set<string>()
  return v.map((d) => {
    const o = (d ?? {}) as Record<string, unknown>
    const tipo = o.tipo as TipoDestaque
    if (!TIPOS_DESTAQUE.includes(tipo)) throw new Error('Tipo de destaque inválido.')
    const titulo = String(o.titulo ?? '').trim().slice(0, 80)
    if (!titulo) throw new Error('Um item em destaque ficou sem nome.')
    const origem = String(o.origem ?? '').slice(0, 100)
    if (!/^(ficha|mapa|pacote):.+/.test(origem)) throw new Error('Destaque sem origem.')
    if (vistos.has(origem)) throw new Error('O mesmo item apareceu duas vezes nos destaques.')
    vistos.add(origem)
    const oficina = typeof o.oficina === 'string' && ID_OFICINA.test(o.oficina) ? o.oficina : null
    const imagem = typeof o.imagem === 'string' && o.imagem.length <= MAX_IMAGEM && IMAGEM.test(o.imagem) ? o.imagem : null
    return { tipo, titulo, detalhe: String(o.detalhe ?? '').trim().slice(0, 60), origem, oficina, imagem }
  })
}

/** Põe o link da Oficina nos destaques que vieram de `origem` (quando o item acaba de ser publicado). */
export function ligarDestaque(lista: Destaque[], origem: string, oficina: string): Destaque[] | null {
  if (!lista.some((d) => d.origem === origem && d.oficina !== oficina)) return null
  return lista.map((d) => (d.origem === origem ? { ...d, oficina } : d))
}

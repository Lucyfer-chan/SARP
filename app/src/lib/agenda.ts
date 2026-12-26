// Agenda da mesa: a próxima sessão que o mestre marcou e quem confirmou.
export type Resposta = 'sim' | 'talvez' | 'nao'
export const RESPOSTAS: { id: Resposta; nome: string }[] = [
  { id: 'sim', nome: 'Vou' }, { id: 'talvez', nome: 'Talvez' }, { id: 'nao', nome: 'Não vou' },
]
/** id muda quando o dia ou a hora mudam: as respostas da data antiga deixam de valer. */
export interface Sessao { id: number; quando: number; nota: string }
export const MAX_NOTA_SESSAO = 200
/** Uma sessão continua "agora" por algumas horas depois de começar. */
const DURACAO = 6 * 3600_000

export type Momento = 'futura' | 'agora' | 'passou'
export const momento = (s: Sessao, agora = Date.now()): Momento =>
  agora < s.quando ? 'futura' : agora < s.quando + DURACAO ? 'agora' : 'passou'

const diaDe = (t: number) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() }
/** Dias de calendário entre hoje e a sessão, no fuso do aparelho (0 = hoje, 1 = amanhã). */
export const emDias = (t: number, agora = Date.now()) => Math.round((diaDe(t) - diaDe(agora)) / 86400_000)

/** "hoje às 20:00", "amanhã às 20:00", "sábado, 2 de jan. às 20:00" (com o ano, se for outro). */
export function dataDaSessao(t: number, agora = Date.now()): string {
  const d = new Date(t), dias = emDias(t, agora)
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  if (dias === 0) return `hoje às ${hora}`
  if (dias === 1) return `amanhã às ${hora}`
  if (dias === -1) return `ontem às ${hora}`
  const semana = d.toLocaleDateString('pt-BR', { weekday: 'long' }).replace('-feira', '')
  const dia = d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date(agora).getFullYear() ? { year: 'numeric' } : {}) })
  return `${semana}, ${dia} às ${hora}`
}

/** O texto de um campo datetime-local, no fuso do aparelho. */
export function paraCampo(t: number): string {
  const d = new Date(t), p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
/** Sugestão ao marcar: uma semana depois da última (ou o próximo sábado, 20h), sempre no futuro. */
export function sugestao(ultima: Sessao | null | undefined, agora = Date.now()): number {
  const d = ultima ? new Date(ultima.quando) : new Date(agora)
  if (!ultima) { d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7)); d.setHours(20, 0, 0, 0) }
  while (d.getTime() <= agora) d.setDate(d.getDate() + 7)
  return d.getTime()
}

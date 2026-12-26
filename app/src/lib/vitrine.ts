// Vitrine de mesas: os nomes que aparecem na tela e o filtro da lista.
import type { Frequencia, Ingresso, MesaPublica } from './estado.svelte'

export const INGRESSO: Record<Ingresso, { nome: string; explica: string }> = {
  convite: { nome: 'Só por convite', explica: 'Aparece na vitrine, mas só entra quem tem o código.' },
  amigos: { nome: 'Aberta para amigos', explica: 'Seus amigos entram direto; os outros, só com o código.' },
  pedido: { nome: 'Por solicitação', explica: 'Quem quer entrar pede, e você aceita ou recusa.' },
  aberta: { nome: 'Aberta', explica: 'Qualquer pessoa com conta entra direto.' },
}

export const FREQUENCIA: Record<Frequencia, string> = {
  semanal: 'Toda semana', quinzenal: 'A cada 15 dias', mensal: 'Uma vez por mês', unica: 'Sessão única', combinar: 'A combinar',
}

/** "2027-01-09" → "9 de jan. de 2027"; vazio → "A combinar". */
export function dataDeInicio(inicio: string, hoje = new Date()): string {
  if (!inicio) return 'A combinar'
  const [a, m, d] = inicio.split('-').map(Number)
  const data = new Date(a, m - 1, d)
  const texto = data.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' })
  const zero = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate())
  return data < zero ? `Começou em ${texto}` : texto
}

export interface FiltroVitrine { busca: string; sistema: string; soQueEntro: boolean }

const sem = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** As mesas que passam no filtro, as que dá para entrar primeiro e, dentro disso, as mais recentes. */
export function filtrarVitrine(mesas: MesaPublica[], f: FiltroVitrine): MesaPublica[] {
  const busca = sem(f.busca.trim())
  return mesas
    .filter((m) => !f.sistema || m.sistema === f.sistema)
    .filter((m) => !busca || sem(`${m.nome} ${m.mestre} ${m.mestreNome} ${m.sistemaNome} ${m.descricao}`).includes(busca))
    .filter((m) => !f.soQueEntro || m.entraDireto || (m.ingresso === 'pedido' && !m.souMembro))
    .sort((a, b) => Number(podeEntrar(b)) - Number(podeEntrar(a)) || b.atualizada - a.atualizada)
}
const podeEntrar = (m: MesaPublica) => !m.souMembro && !m.souMestre && (m.entraDireto || m.ingresso === 'pedido')

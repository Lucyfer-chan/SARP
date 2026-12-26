// Relatar um problema: o app guarda (só na memória) os últimos erros que aconteceram e monta um
// relato com a versão, o aparelho e a tela. A pessoa vê tudo antes de mandar. Os relatos ficam na
// nuvem, em relatos/{id}, e só a administração (e quem escreveu) lê.
import { plataforma } from './plataforma'

export interface ErroVisto { quando: number; tela: string; texto: string }
export interface Relato {
  id: string; usuario: string; texto: string
  versao: string; aparelho: string; tela: string; erros: string
  quando: number; resolvido: boolean
}
export const MAX_RELATO = 1500
const MAX_ERROS = 12
const vistos: ErroVisto[] = []

/** Tira do texto o que pode identificar alguém: e-mails e o meio de códigos compridos (tokens). */
export const semDadosPessoais = (t: string) => t
  .replace(/[^\s@"'<>()]+@[^\s@"'<>()]+\.[a-z]{2,}/gi, '(e-mail)')
  .replace(/\b(?=[\w.-]*\d)(?=[\w.-]*[A-Za-z])[\w-]{40,}(?:\.[\w-]+)*/g, (c) => `${c.slice(0, 6)}…`)
/** A tela em que a pessoa está, sem os ids das fichas e mesas. */
export const telaAtual = (hash = typeof location === 'undefined' ? '' : location.hash) =>
  (hash.replace(/^#\/?/, '').split('/').map((p) => (/\d/.test(p) && !/^guia-\d$/.test(p) ? '…' : p)).join('/') || 'fichas').slice(0, 80)

export function anotarErro(texto: string, quando = Date.now(), tela = telaAtual()) {
  const t = semDadosPessoais(String(texto)).replace(/\s+/g, ' ').trim().slice(0, 300)
  if (!t) return
  const ultimo = vistos.at(-1)
  if (ultimo?.texto === t && quando - ultimo.quando < 60_000) return       // a mesma falha se repetindo
  vistos.push({ quando, tela, texto: t })
  if (vistos.length > MAX_ERROS) vistos.shift()
}
export const errosVistos = (): ErroVisto[] => [...vistos]
export const esquecerErros = () => { vistos.length = 0 }

/** Liga a escuta dos erros da página (uma vez, ao abrir o app). */
export function vigiarErros() {
  addEventListener('error', (e) => { if (e.message) anotarErro(`${e.message}${e.filename ? ` (${e.filename.split('/').pop()}:${e.lineno})` : ''}`) })
  addEventListener('unhandledrejection', (e) => anotarErro(`Sem tratamento: ${(e.reason as Error)?.message ?? e.reason}`))
}

/** Sistema e navegador, curto (ex.: "Android, app instalado · Chrome 131 · tela 390×844"). */
export function descreverAparelho(ua: string, onde: string, largura: number, altura: number): string {
  const so = /Android ([\d.]+)/.exec(ua)?.[0] ?? (/iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'outro sistema')
  const nav = /(?:Edg|OPR|Firefox)\/\d+/.exec(ua)?.[0] ?? /Chrome\/\d+/.exec(ua)?.[0] ?? (/Safari/.test(ua) ? `Safari/${/Version\/(\d+)/.exec(ua)?.[1] ?? '?'}` : 'outro navegador')
  const app = { web: 'site', desktop: 'programa', android: 'app instalado' }[onde] ?? onde
  return `${so}, ${app} · ${nav.replace('/', ' ').replace('Edg ', 'Edge ').replace('OPR ', 'Opera ')} · tela ${largura}×${altura}`
}

export interface NovoRelato { texto: string; versao: string; aparelho: string; tela: string; erros: string }
export function montarRelato(texto: string, tela: string): NovoRelato {
  const hora = (t: number) => new Date(t).toLocaleTimeString('pt-BR')
  return {
    texto: texto.trim().slice(0, MAX_RELATO), versao: __VERSAO__, tela,
    aparelho: descreverAparelho(navigator.userAgent, plataforma, innerWidth, innerHeight).slice(0, 200),
    erros: vistos.map((e) => `${hora(e.quando)} [${e.tela}] ${e.texto}`).join('\n').slice(-4000),
  }
}
/** O relato em texto corrido, para copiar. */
export const relatoEmTexto = (r: NovoRelato & { usuario?: string; quando?: number }) => [
  `Relato de problema${r.usuario ? ` de ${r.usuario}` : ''}${r.quando ? `, ${new Date(r.quando).toLocaleString('pt-BR')}` : ''}`,
  r.texto || '(sem descrição)', '', `SARP ${r.versao}`, r.aparelho, `Tela: ${r.tela}`, '', 'Erros recentes:', r.erros || 'nenhum',
].join('\n')

/** Quantos relatos esperam a administração (para o ponto na conta). Lido uma vez por abertura do app. */
export const relatosAbertos = $state({ quantos: 0 })

// Atualização dos apps instalados (o site se atualiza sozinho: ver atualizacao.svelte.ts).
//
//   desktop  o atualizador do Tauri lê o latest.json da última Release, baixa o
//            instalador, confere a assinatura e instala (Windows .exe/.msi,
//            Linux .AppImage/.deb/.rpm). Depois o SARP abre de novo.
//   android  o Android não deixa um app se instalar sozinho: o app compara a
//            versão com a última Release do GitHub e mostra um botão para baixar o APK.
//
// O app procura ao abrir, a cada 6 horas e sempre que a pessoa volta para ele, se a
// última busca foi há mais de 30 minutos (no Android, voltar ao app não o abre de novo
// e o relógio para em segundo plano). "Depois" esconde o aviso até o app abrir de novo
// (ou até chegar uma versão ainda mais nova).
import { plataforma } from './plataforma'
import { compararVersoes } from './novidades.svelte'

const REPO = 'Lucyfer-chan/SARP'
const INTERVALO = 6 * 60 * 60 * 1000
/** Ao voltar para o app, procura de novo se a última busca foi há mais que isto. */
export const INTERVALO_AO_VOLTAR = 30 * 60 * 1000
let ultimaBusca = 0

/** Ao voltar para o app: vale procurar de novo? */
export const procurarAoVoltar = (agora: number, ultima: number) => agora - ultima >= INTERVALO_AO_VOLTAR

export interface VersaoNova {
  versao: string
  /** As notas da versão (a seção dela no NOVIDADES.md). */
  notas: string
  /** instalar: o próprio app baixa e instala. baixar: abre o link do instalador. */
  modo: 'instalar' | 'baixar'
  url?: string
}

export const atualizador = $state({
  nova: null as VersaoNova | null,
  fase: 'aviso' as 'aviso' | 'baixando' | 'instalando' | 'erro',
  /** 0 a 100 durante o download, ou null se o tamanho é desconhecido. */
  progresso: null as number | null,
  erro: '',
  adiada: '',
})

/** Separa as notas em resumo e itens ("- ..."). Corta as instruções de instalação, que vêm depois de um "---". */
export function lerNotas(texto: string): { resumo: string; itens: string[] } {
  const corpo = texto.split(/\r?\n-{3,}\s*(?:\r?\n|$)/)[0]
  const itens: string[] = []
  const resumo: string[] = []
  let item: string[] | null = null
  const fechar = () => { if (item) itens.push(item.join(' ').trim()); item = null }
  for (const linha of corpo.split(/\r?\n/)) {
    const marca = /^\s*[-*]\s+(.*)$/.exec(linha)
    if (marca) { fechar(); item = [marca[1]]; continue }
    if (!linha.trim()) { fechar(); continue }
    if (item) item.push(linha.trim())
    else resumo.push(linha.trim())
  }
  fechar()
  return { resumo: resumo.join(' '), itens }
}

/** A resposta de /releases/latest do GitHub vira uma versão nova para o Android, ou null se não há. */
export function lerRelease(release: any, atual: string): VersaoNova | null {
  const versao = String(release?.tag_name ?? '').replace(/^v/, '')
  if (!/^\d+\.\d+\.\d+$/.test(versao) || compararVersoes(versao, atual) <= 0) return null
  const apk = (release.assets ?? []).find((a: any) => /\.apk$/i.test(a?.name ?? ''))
  return {
    versao,
    notas: String(release.body ?? ''),
    modo: 'baixar',
    url: apk?.browser_download_url ?? release.html_url ?? `https://github.com/${REPO}/releases/latest`,
  }
}

// a atualização encontrada pelo Tauri (tem o download e a instalação)
let doTauri: { downloadAndInstall: (cb?: (e: any) => void) => Promise<void> } | null = null

async function procurarNoDesktop(): Promise<VersaoNova | null> {
  const { check } = await import('@tauri-apps/plugin-updater')
  const u = await check()
  if (!u) return null
  doTauri = u
  return { versao: u.version, notas: u.body ?? '', modo: 'instalar' }
}

async function procurarNoAndroid(): Promise<VersaoNova | null> {
  const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } })
  if (!r.ok) return null
  return lerRelease(await r.json(), __VERSAO__)
}

export async function procurarAtualizacao() {
  if (plataforma === 'web' || atualizador.fase !== 'aviso') return
  ultimaBusca = Date.now()
  try {
    const nova = plataforma === 'desktop' ? await procurarNoDesktop() : await procurarNoAndroid()
    if (nova && nova.versao !== atualizador.adiada) atualizador.nova = nova
  } catch (e) {
    // sem internet, ou a Release ainda está sendo montada: tenta de novo mais tarde, sem avisar
    console.warn('SARP: não deu para procurar versão nova', e)
  }
}

export function adiarAtualizacao() {
  if (atualizador.nova) atualizador.adiada = atualizador.nova.versao
  atualizador.nova = null
  atualizador.fase = 'aviso'
}

/** Desktop: baixa, instala e abre o SARP de novo. */
export async function instalarAtualizacao() {
  if (!doTauri) return
  atualizador.fase = 'baixando'
  atualizador.progresso = null
  let total = 0, baixado = 0
  try {
    await doTauri.downloadAndInstall((e) => {
      if (e.event === 'Started') total = e.data?.contentLength ?? 0
      else if (e.event === 'Progress') {
        baixado += e.data?.chunkLength ?? 0
        atualizador.progresso = total ? Math.min(100, Math.round((baixado / total) * 100)) : null
      } else if (e.event === 'Finished') atualizador.fase = 'instalando'
    })
    const { relaunch } = await import('@tauri-apps/plugin-process')
    await relaunch()
  } catch (e) {
    atualizador.fase = 'erro'
    atualizador.erro = String((e as Error)?.message ?? e)
  }
}

let vigiando = false
export function vigiarVersoesNovas() {
  if (vigiando || plataforma === 'web') return
  vigiando = true
  setTimeout(procurarAtualizacao, 5000)            // deixa o app abrir primeiro
  setInterval(procurarAtualizacao, INTERVALO)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && procurarAoVoltar(Date.now(), ultimaBusca)) void procurarAtualizacao()
  })
}

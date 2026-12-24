// Backup automático das fichas.
//
//   desktop e android  uma vez por semana, o app grava sozinho o mesmo arquivo do botão
//                      "Fazer backup de tudo" em Documentos/SARP/backups, e guarda os 4 mais novos.
//   site               o navegador não deixa gravar arquivo sem perguntar. Para quem joga sem
//                      conta (as fichas só existem naquele navegador), a lista de fichas lembra
//                      de fazer o backup depois de 30 dias sem um.
import { estado } from './estado.svelte'
import { plataforma } from './plataforma'

const DIA = 24 * 60 * 60 * 1000
const CHAVE = 'sarp-backup'
export const INTERVALO_DIAS = 7          // apps instalados: backup automático
export const LEMBRETE_DIAS = 30          // site sem conta: lembrete
export const GUARDAR = 4                 // quantos backups automáticos ficam na pasta
const PASTA = 'SARP/backups'

interface Registro { ultimo: number; adiado: number; pasta: string }
function ler(): Registro {
  try { return { ultimo: 0, adiado: 0, pasta: '', ...JSON.parse(localStorage.getItem(CHAVE) ?? '{}') } } catch { return { ultimo: 0, adiado: 0, pasta: '' } }
}
export const backup = $state<Registro & { erro: string }>({ ...ler(), erro: '' })
function gravar() {
  try { localStorage.setItem(CHAVE, JSON.stringify({ ultimo: backup.ultimo, adiado: backup.adiado, pasta: backup.pasta })) } catch { /* sem armazenamento */ }
}
// primeira vez neste aparelho: o prazo do lembrete conta daqui (não lembra logo de cara)
try { if (typeof window !== 'undefined' && localStorage.getItem(CHAVE) === null) { backup.adiado = Date.now(); gravar() } } catch { /* sem armazenamento */ }

/** Um backup (automático ou pelo botão) acabou de ser feito. */
export function marcarBackup(agora = Date.now()) {
  backup.ultimo = agora
  backup.erro = ''
  gravar()
}

/** Já passou o intervalo desde o último backup? Sem fichas, nunca precisa. */
export function precisaDeBackup(ultimo: number, agora: number, dias: number, temFichas: boolean): boolean {
  return temFichas && agora - ultimo >= dias * DIA
}

/** O site lembra de fazer backup? Só sem conta, com fichas, 30 dias depois do último (ou da primeira visita). */
export function mostrarLembrete(agora = Date.now()): boolean {
  if (plataforma !== 'web' || estado.conta || !estado.fichas.length) return false
  return precisaDeBackup(Math.max(backup.ultimo, backup.adiado), agora, LEMBRETE_DIAS, true)
}
export function adiarLembrete(agora = Date.now()) {
  // "Agora não": volta a lembrar em 7 dias
  backup.adiado = agora - (LEMBRETE_DIAS - 7) * DIA
  gravar()
}

/** Dos arquivos de backup da pasta, os que saem para ficar só os `guardar` mais novos. */
export function backupsParaApagar(nomes: string[], guardar = GUARDAR): string[] {
  return nomes.filter((n) => /^sarp-backup-\d{4}-\d{2}-\d{2}\.yaml$/.test(n)).sort().reverse().slice(guardar)
}

async function gravarNoDesktop(nome: string, texto: string): Promise<string> {
  const { documentDir, join } = await import('@tauri-apps/api/path')
  const { mkdir, writeTextFile, readDir, remove } = await import('@tauri-apps/plugin-fs')
  const pasta = await join(await documentDir(), ...PASTA.split('/'))
  await mkdir(pasta, { recursive: true })
  await writeTextFile(await join(pasta, nome), texto)
  const nomes = (await readDir(pasta)).filter((e) => e.isFile).map((e) => e.name)
  for (const velho of backupsParaApagar(nomes)) await remove(await join(pasta, velho))
  return pasta
}

async function gravarNoAndroid(nome: string, texto: string): Promise<string> {
  const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem')
  await Filesystem.writeFile({ path: `${PASTA}/${nome}`, data: texto, directory: Directory.Documents, encoding: Encoding.UTF8, recursive: true })
  const { files } = await Filesystem.readdir({ path: PASTA, directory: Directory.Documents })
  for (const velho of backupsParaApagar(files.map((f) => f.name)))
    await Filesystem.deleteFile({ path: `${PASTA}/${velho}`, directory: Directory.Documents })
  return 'Documentos/SARP/backups'
}

/** Apps instalados: faz o backup se já passou uma semana. */
export async function backupSeNecessario(agora = Date.now()) {
  if (plataforma === 'web' || !precisaDeBackup(backup.ultimo, agora, INTERVALO_DIAS, estado.fichas.length > 0)) return
  try {
    const { nome, texto } = estado.exportarTudo()
    backup.pasta = plataforma === 'desktop' ? await gravarNoDesktop(nome, texto) : await gravarNoAndroid(nome, texto)
    marcarBackup(agora)
  } catch (e) {
    backup.erro = `O backup automático não foi gravado: ${(e as Error)?.message ?? e}`
    console.warn('SARP:', backup.erro)
  }
}

let vigiando = false
export function vigiarBackups() {
  if (vigiando || plataforma === 'web') return
  vigiando = true
  setTimeout(backupSeNecessario, 15000)                      // deixa o app abrir primeiro
  setInterval(backupSeNecessario, 6 * 60 * 60 * 1000)        // o app pode ficar aberto dias
}

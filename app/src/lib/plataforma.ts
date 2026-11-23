// Onde o app está rodando e como salvar arquivos em cada lugar.
//   web      navegador (ou o app servido pelo servidor da mesa)
//   desktop  programa Tauri (Windows / Linux)
//   android  app Capacitor
import { Capacitor } from '@capacitor/core'

export type Plataforma = 'web' | 'desktop' | 'android'

export const plataforma: Plataforma =
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window ? 'desktop'
    : Capacitor.isNativePlatform() ? 'android'
    : 'web'

export const ehNativo = plataforma !== 'web'

/**
 * Salva um arquivo de texto. Devolve uma frase dizendo onde ficou,
 * ou null se a pessoa cancelou.
 */
export async function salvarArquivo(nome: string, texto: string): Promise<string | null> {
  if (plataforma === 'desktop') {
    const { save } = await import('@tauri-apps/plugin-dialog')
    const { writeTextFile } = await import('@tauri-apps/plugin-fs')
    const caminho = await save({ defaultPath: nome, filters: [{ name: 'YAML', extensions: ['yaml', 'yml'] }] })
    if (!caminho) return null
    await writeTextFile(caminho, texto)
    return `Salvo em ${caminho}`
  }
  if (plataforma === 'android') {
    const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem')
    await Filesystem.writeFile({
      path: `SARP/${nome}`, data: texto, directory: Directory.Documents, encoding: Encoding.UTF8, recursive: true,
    })
    return `Salvo em Documentos/SARP/${nome}`
  }
  const url = URL.createObjectURL(new Blob([texto], { type: 'text/yaml' }))
  const a = document.createElement('a')
  a.href = url
  a.download = nome
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return `Baixado como ${nome}`
}

/**
 * fetch para falar com o servidor da mesa. Nos apps instalados, a chamada sai pelo
 * próprio programa (não pelo navegador embutido), o que evita bloqueios de http:// na rede de casa.
 */
export async function buscar(url: string, init?: RequestInit): Promise<Response> {
  if (plataforma === 'desktop') {
    const { fetch: fetchTauri } = await import('@tauri-apps/plugin-http')
    return fetchTauri(url, init)
  }
  return fetch(url, init)
}

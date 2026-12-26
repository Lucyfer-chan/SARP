import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { INTERVALO_AO_VOLTAR, lerNotas, lerRelease, procurarAoVoltar } from './atualizador.svelte'

const corpo = `A página de Novidades.

- **Novidades:** esta página, no menu do topo,
  com o que mudou.
- No menu do topo, **Livros de regras** virou **Livros**.

---
**Android:** baixe \`SARP-android.apk\` no celular e abra.
- uma linha que não é novidade`

describe('lerNotas', () => {
  it('separa o resumo e os itens, junta linhas quebradas e corta as instruções depois do ---', () => {
    const n = lerNotas(corpo)
    expect(n.resumo).toBe('A página de Novidades.')
    expect(n.itens).toEqual([
      '**Novidades:** esta página, no menu do topo, com o que mudou.',
      'No menu do topo, **Livros de regras** virou **Livros**.',
    ])
  })
  it('aceita notas vazias', () => {
    expect(lerNotas('')).toEqual({ resumo: '', itens: [] })
  })
})

describe('lerRelease (Android)', () => {
  const release = {
    tag_name: 'v0.15.0',
    body: corpo,
    html_url: 'https://github.com/Lucyfer-chan/SARP/releases/tag/v0.15.0',
    assets: [
      { name: 'SARP_0.15.0_amd64.deb', browser_download_url: 'https://x/deb' },
      { name: 'SARP-android.apk', browser_download_url: 'https://x/apk' },
    ],
  }
  it('avisa quando a Release é mais nova, com o link do APK', () => {
    expect(lerRelease(release, '0.14.1')).toMatchObject({ versao: '0.15.0', modo: 'baixar', url: 'https://x/apk' })
  })
  it('não avisa quando o app já está nessa versão ou numa mais nova', () => {
    expect(lerRelease(release, '0.15.0')).toBeNull()
    expect(lerRelease(release, '0.16.0')).toBeNull()
  })
  it('sem APK na Release, o link vai para a página dela', () => {
    expect(lerRelease({ ...release, assets: [] }, '0.14.1')?.url).toBe(release.html_url)
  })
  it('ignora respostas sem uma versão', () => {
    expect(lerRelease({ message: 'Not Found' }, '0.14.1')).toBeNull()
    expect(lerRelease(null, '0.14.1')).toBeNull()
  })
})

describe('configuração do atualizador', () => {
  const conf = JSON.parse(readFileSync(new URL('../../src-tauri/tauri.conf.json', import.meta.url), 'utf8'))
  it('o tauri.conf.json tem a chave pública de verdade (um programa instalado sem ela nunca se atualiza)', () => {
    const texto = Buffer.from(conf.plugins.updater.pubkey, 'base64').toString('utf8')
    expect(texto).toMatch(/^untrusted comment: minisign public key/)
  })
  it('procura o latest.json da última Release e gera os instaladores assinados', () => {
    expect(conf.plugins.updater.endpoints).toEqual(['https://github.com/Lucyfer-chan/SARP/releases/latest/download/latest.json'])
    expect(conf.bundle.createUpdaterArtifacts).toBe(true)
  })
})

describe('procurar ao voltar para o app', () => {
  it('só procura de novo depois de 30 minutos', () => {
    const agora = 10_000_000
    expect(procurarAoVoltar(agora, agora - 5 * 60 * 1000)).toBe(false)
    expect(procurarAoVoltar(agora, agora - INTERVALO_AO_VOLTAR)).toBe(true)
    expect(procurarAoVoltar(agora, 0)).toBe(true)
  })
})

// Um mapa fora do lugar dele: o desenho e a imagem de fundo, sem tokens. É o conteúdo de um
// mapa na Oficina e o que se copia entre uma mesa e "Meus mapas".
import type { Mapa } from './geometria'

export interface MapaExportado {
  formato: 'sarp-mapa'
  versao: 1
  mapa: Mapa
  fundo: { tipo: string; dados: string } | null
}

/** Lê o texto de um mapa exportado (o conteúdo de uma versão na Oficina). */
export function lerMapaExportado(texto: string): MapaExportado {
  let e: MapaExportado
  try { e = JSON.parse(texto) } catch { throw new Error('O conteúdo não é um mapa do SARP.') }
  if (e?.formato !== 'sarp-mapa' || !e.mapa?.grade || !Array.isArray(e.mapa.paredes)) throw new Error('O conteúdo não é um mapa do SARP.')
  return e
}

/** Um resumo para mostrar: tamanho, grid e o que tem desenhado. */
export function resumoDoMapa(e: MapaExportado): string {
  const m = e.mapa
  const portas = m.paredes.filter((w) => w.tipo === 'porta').length
  const janelas = m.paredes.filter((w) => w.tipo === 'janela').length
  const paredes = m.paredes.length - portas - janelas
  const partes = [
    `${m.grade.colunas} × ${m.grade.linhas} ${m.grade.tipo === 'hex' ? 'hexágonos' : 'quadrados'}`,
    paredes && `${paredes} parede${paredes === 1 ? '' : 's'}`,
    portas && `${portas} porta${portas === 1 ? '' : 's'}`,
    janelas && `${janelas} janela${janelas === 1 ? '' : 's'}`,
    m.formas.length && `${m.formas.length} forma${m.formas.length === 1 ? '' : 's'}`,
    m.itens.length && `${m.itens.length} ite${m.itens.length === 1 ? 'm' : 'ns'}`,
    e.fundo && 'com imagem de fundo',
    m.nevoa && 'com névoa',
  ].filter(Boolean)
  return partes.join(' · ')
}

import { describe, expect, it } from 'vitest'
import { lerMapaExportado, resumoDoMapa, type MapaExportado } from './exportar'
import { mapaNovo } from './geometria'

describe('mapa exportado', () => {
  const e: MapaExportado = {
    formato: 'sarp-mapa', versao: 1,
    mapa: { ...mapaNovo('Cripta', { tipo: 'hex', colunas: 12, linhas: 8 }),
      paredes: [
        { id: 'a', a: [0, 0], b: [1, 0], tipo: 'parede', espessura: 2 },
        { id: 'b', a: [1, 0], b: [2, 0], tipo: 'porta', espessura: 2, estado: 'fechada' },
      ],
      itens: [{ id: 'i', x: 1, y: 1, nome: 'Baú', icone: '★', cor: '#000', descricao: '' }], nevoa: true },
    fundo: { tipo: 'image/png', dados: 'AAAA' },
  }
  it('lê de volta o que foi escrito', () => {
    expect(lerMapaExportado(JSON.stringify(e)).mapa.paredes).toHaveLength(2)
  })
  it('recusa o que não é mapa', () => {
    expect(() => lerMapaExportado('ficha:\n  nome: x')).toThrow('não é um mapa')
    expect(() => lerMapaExportado('{"formato":"sarp-mapa","mapa":{}}')).toThrow('não é um mapa')
  })
  it('resume o que tem dentro', () => {
    expect(resumoDoMapa(e)).toBe('12 × 8 hexágonos · 1 parede · 1 porta · 1 item · com imagem de fundo · com névoa')
  })
})

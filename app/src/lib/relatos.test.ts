import { beforeEach, describe, expect, it } from 'vitest'
import { anotarErro, descreverAparelho, errosVistos, esquecerErros, semDadosPessoais, telaAtual } from './relatos.svelte'

describe('relatar um problema', () => {
  beforeEach(esquecerErros)
  it('guarda os últimos erros, sem repetir a mesma falha em seguida', () => {
    for (let i = 0; i < 5; i++) anotarErro('Sem conexão', 1000 + i, 'mesas')
    anotarErro('Sem conexão', 100_000, 'mesas')
    expect(errosVistos()).toHaveLength(2)
    for (let i = 0; i < 20; i++) anotarErro(`falha ${i}`, 200_000 + i, 'mesas')
    expect(errosVistos()).toHaveLength(12)
    expect(errosVistos().at(-1)!.texto).toBe('falha 19')
  })
  it('tira e-mails, tokens e os ids da tela', () => {
    expect(semDadosPessoais('A conta bia.lobo@exemplo.com não existe')).toBe('A conta (e-mail) não existe')
    expect(semDadosPessoais('token eyJhbGciOiJSUzI1NiIsImtpZCI6IjEyMzQ1Njc4OTAi.abc.def inválido')).toBe('token eyJhbG… inválido')
    expect(semDadosPessoais('PUT /api/amigos/sarp-1_AbC123xyz → erro 404')).toContain('sarp-1_AbC123xyz')
    expect(telaAtual('#/mesa/1f2e3d/ficha/Bia/ab12/evolucao')).toBe('mesa/…/ficha/Bia/…/evolucao')
    expect(telaAtual('#/')).toBe('fichas')
  })
  it('descreve o aparelho', () => {
    expect(descreverAparelho('Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36', 'android', 390, 844))
      .toBe('Android 14, app instalado · Chrome 131 · tela 390×844')
    expect(descreverAparelho('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0', 'web', 1360, 700)).toBe('Linux, site · Firefox 140 · tela 1360×700')
  })
})

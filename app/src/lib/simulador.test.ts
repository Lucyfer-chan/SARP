import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { resolver } from './motor/pacotes'
import type { Pacote } from './motor/tipos'
import { aleatorio, lutadorPadrao, prepararFicha, simular } from './simulador'

const RAIZ = join(__dirname, '../../..')
const catalogo = new Map<string, Pacote>(readdirSync(join(RAIZ, 'pacotes')).filter((f) => f.endsWith('.yaml'))
  .map((f) => { const p = parse(readFileSync(join(RAIZ, 'pacotes', f), 'utf8')) as Pacote; return [p.pacote.id, p] }))
const s = resolver('cybervamp-2277', catalogo)
const padrao = lutadorPadrao(s, 13, 30)

describe('simulador de combate', () => {
  it('a mesma semente dá o mesmo resultado', () => {
    const r = aleatorio(7)
    const a = [r(), r(), r()]
    const r2 = aleatorio(7)
    expect([r2(), r2(), r2()]).toEqual(a)
    const o = { arma: 'katana', armaduras: ['jaqueta_de_couro_sintetico'] }
    expect(simular(s, padrao, padrao, o, o, { duelos: 300, semente: 1 })).toEqual(simular(s, padrao, padrao, o, o, { duelos: 300, semente: 1 }))
  })
  it('troca a arma e as armaduras da ficha', () => {
    const f = prepararFicha(s, padrao, { arma: 'katana', armaduras: ['colete_balistico'] })
    expect(f.equipamento!.map((e) => e.item)).toEqual(['katana', 'colete_balistico'])
  })
  it('dois iguais empatam perto de 50%; armado contra desarmado ganha quase sempre', () => {
    const o = { arma: 'katana', armaduras: ['jaqueta_de_couro_sintetico'] }
    const igual = simular(s, padrao, padrao, o, o, { duelos: 2000 })
    expect(igual.taxaA).toBeGreaterThan(0.42)
    expect(igual.taxaA).toBeLessThan(0.58)
    expect(igual.vitoriasA + igual.vitoriasB + igual.empates).toBe(2000)
    expect(igual.turnosMedios).toBeGreaterThan(1)
    const desarmado = simular(s, padrao, padrao, o, { armaduras: [] }, { duelos: 1000 })
    expect(desarmado.taxaA).toBeGreaterThan(0.85)
  })
  it('num tiroteio de pistola, o colete balístico ajuda; dano pela metade também', () => {
    const pistola = { arma: 'pistola_pesada', armaduras: ['jaqueta_de_couro_sintetico'] }
    const nada = simular(s, padrao, padrao, { arma: 'pistola_pesada', armaduras: [] }, pistola, { duelos: 2000, distancia: 15 })
    const colete = simular(s, padrao, padrao, { arma: 'pistola_pesada', armaduras: ['colete_balistico'] }, pistola, { duelos: 2000, distancia: 15 })
    expect(colete.taxaA).toBeGreaterThan(nada.taxaA)
    const vampiro = simular(s, padrao, padrao, { ...pistola, metadeDe: ['balistico', 'perfurante'] }, pistola, { duelos: 2000, distancia: 15 })
    expect(vampiro.taxaA).toBeGreaterThan(0.6)
  })
})

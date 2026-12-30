import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { comprarItem, custoDaCompra, desfazerNegocio, emMoeda, precoDe, valorDaVenda, venderItem } from './comercio'
import { mesclar, resolver } from './pacotes'
import type { Ficha, Pacote, Sistema } from './tipos'

const RAIZ = join(__dirname, '../../../..')
const catalogo = new Map<string, Pacote>(readdirSync(join(RAIZ, 'pacotes')).filter((f) => f.endsWith('.yaml')).map((f) => {
  const p = parse(readFileSync(join(RAIZ, 'pacotes', f), 'utf8')) as Pacote
  return [p.pacote.id, p]
}))
const CR = 'Créditos (Cr)'
const s = mesclar(resolver('cybervamp-2277', catalogo), {
  moedas: { unidades: [CR], revenda: { padrao: 0.4, raridades: { Ilegal: 0.25 } } },
  itens: [{ id: 't_faca', nome: 'Faca', tipo: 'arma', raridade: 'Comum', preco: 554, mod_dano: 1 }, { id: 't_estaca', nome: 'Estaca', raridade: 'Comum', preco: 70.5 },
    { id: 't_bomba', nome: 'Bomba', raridade: 'Ilegal', preco: 1000 }, { id: 't_dado', nome: 'Presente' }, { id: 't_implante', nome: 'Olho', tipo: 'implante', preco: 100 }],
}) as Sistema
const it_ = (id: string) => s.itens!.find((x) => x.id === id)
const nova = (dinheiro: number, equipamento: Ficha['equipamento'] = []): Ficha =>
  ({ ficha: { sistema: 'x', nome: 'N' }, atributos: {}, equipamento, dinheiro: { [CR]: dinheiro } } as unknown as Ficha)

describe('comprar e vender', () => {
  it('compra desconta o preço, soma ao que já tem e se desfaz', () => {
    const f = nova(1200)
    expect(comprarItem(s, f, 't_faca')).toEqual({ tipo: 'compra', item: 't_faca', valor: 554 })
    const n = comprarItem(s, f, 't_faca')!
    expect(f.equipamento).toEqual([{ item: 't_faca', quantidade: 2 }])
    expect(f.dinheiro![CR]).toBe(92)
    expect(comprarItem(s, f, 't_faca')).toBeNull()               // faltam 462
    desfazerNegocio(s, f, n)
    expect([f.dinheiro![CR], f.equipamento![0].quantidade]).toEqual([646, 1])
  })
  it('sem preço não está à venda; implante comprado entra instalado; preço quebrado cobra para cima', () => {
    const f = nova(1000)
    expect(comprarItem(s, f, 't_dado')).toBeNull()
    comprarItem(s, f, 't_implante')
    expect(f.equipamento).toEqual([{ item: 't_implante', equipado: true }])
    expect(custoDaCompra(s, it_('t_estaca'))).toBe(71)
    expect(precoDe(resolver('aerthe', catalogo), it_('t_dado'))).toBeUndefined()
  })
  it('revenda pela raridade, uma unidade por vez, e desfazer devolve a linha como estava', () => {
    expect([valorDaVenda(s, it_('t_faca')), valorDaVenda(s, it_('t_estaca')), valorDaVenda(s, it_('t_bomba')), valorDaVenda(s, it_('t_dado'))]).toEqual([221, 28, 250, undefined])
    const f = nova(0, [{ item: 't_faca', quantidade: 2, equipado: true, nota: 'da avó' }])
    venderItem(s, f, 0)
    const n = venderItem(s, f, 0)!
    expect([f.equipamento, f.dinheiro![CR]]).toEqual([[], 442])
    desfazerNegocio(s, f, n)
    expect(f.dinheiro![CR]).toBe(221)
    expect(f.equipamento![0]).toMatchObject({ item: 't_faca', equipado: true, nota: 'da avó' })
    const sem = { ...s, moedas: { unidades: [CR] } } as Sistema
    expect(valorDaVenda(sem, it_('t_faca'))).toBeUndefined()
  })
  it('usa a abreviação da moeda', () => {
    expect(emMoeda(s, 1200)).toBe('1.200 Cr')
    expect(emMoeda(s, 3, 'Moeda de ouro')).toBe('3 Moeda de ouro')
  })
})

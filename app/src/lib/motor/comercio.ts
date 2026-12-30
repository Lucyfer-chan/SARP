// Comprar e vender itens com o dinheiro da ficha, pelo `preco` de cada item do pacote.
// O preço vale na moeda do cenário (moedas.inicial.moeda ou a primeira de unidades). O dinheiro anda em
// números inteiros: a compra arredonda para cima e a venda, para baixo.
import { moedaDoComeco, por, somar, tirar } from './comeco'
import type { Ficha, Item, ItemEquipado, Sistema } from './tipos'

/** O preço de um item, ou undefined se ele não está à venda (sem preço, ou o cenário não tem moeda). */
export const precoDe = (s: Sistema, it?: Item): number | undefined =>
  it && typeof it.preco === 'number' && moedaDoComeco(s) ? it.preco : undefined
/** "554 Cr": o que vem entre parênteses no nome da moeda é a abreviação. */
export function emMoeda(s: Sistema, valor: number, moeda = moedaDoComeco(s) ?? ''): string {
  return `${valor.toLocaleString('pt-BR')} ${/\(([^()]+)\)\s*$/.exec(moeda)?.[1] ?? moeda}`.trim()
}
export const saldo = (s: Sistema, f: Ficha): number => f.dinheiro?.[moedaDoComeco(s) ?? ''] ?? 0

const doSistema = (s: Sistema, id: string) => s.itens?.find((x) => x.id === id)
/** Quanto a compra tira do dinheiro. */
export const custoDaCompra = (s: Sistema, it?: Item): number | undefined => {
  const p = precoDe(s, it)
  return p === undefined ? undefined : Math.ceil(p)
}
/** Quanto a venda de um item devolve; undefined se o cenário não tem revenda ou o item não tem preço. */
export function valorDaVenda(s: Sistema, it?: Item): number | undefined {
  const p = precoDe(s, it), r = s.moedas?.revenda
  if (p === undefined || !r) return undefined
  const fracao = (it!.raridade !== undefined ? r.raridades?.[it!.raridade] : undefined) ?? r.padrao
  // arredonda antes para não perder 1 por causa da conta em binário (ex.: 0,29 × 100)
  return Math.floor(Math.round(p * fracao * 1e6) / 1e6)
}

/** O que foi feito, para o botão Desfazer. */
export type Negocio =
  | { tipo: 'compra'; item: string; valor: number }
  | { tipo: 'venda'; item: string; valor: number; linha: ItemEquipado }

/** Compra um item: põe na ficha e desconta. Sem dinheiro bastante ou sem preço, não faz nada. */
export function comprarItem(s: Sistema, f: Ficha, id: string): Negocio | null {
  const valor = custoDaCompra(s, doSistema(s, id)), moeda = moedaDoComeco(s)
  if (valor === undefined || !moeda || saldo(s, f) < valor) return null
  por(s, f, id, 1, false)
  somar(f, moeda, -valor)
  return { tipo: 'compra', item: id, valor }
}
/** Vende uma unidade da linha i do equipamento. */
export function venderItem(s: Sistema, f: Ficha, i: number): Negocio | null {
  const e = f.equipamento?.[i], moeda = moedaDoComeco(s)
  const valor = e && valorDaVenda(s, doSistema(s, e.item))
  if (!e || valor === undefined || !moeda) return null
  const linha = { ...e, quantidade: undefined }
  if ((e.quantidade ?? 1) > 1) e.quantidade = e.quantidade! - 1
  else f.equipamento!.splice(i, 1)
  somar(f, moeda, valor)
  return { tipo: 'venda', item: e.item, valor, linha }
}
export function desfazerNegocio(s: Sistema, f: Ficha, n: Negocio) {
  const moeda = moedaDoComeco(s)
  if (!moeda) return
  if (n.tipo === 'compra') { tirar(f, n.item, 1); somar(f, moeda, n.valor); return }
  const ja = f.equipamento?.find((e) => e.item === n.item)
  if (ja) ja.quantidade = (ja.quantidade ?? 1) + 1
  else (f.equipamento ??= []).push(n.linha)
  somar(f, moeda, -n.valor)
}

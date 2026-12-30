// O começo do personagem: os itens que todos têm, os da origem, o dinheiro inicial e os kits prontos.
//  - Sistema.itens_iniciais (todos) e "itens" em cada camada da origem (espécie, subespécie, variante,
//    cultura, posição): vão para o equipamento quando a ficha nasce e acompanham a troca de origem;
//  - moedas.inicial: a conta do dinheiro, com um dado, o "dinheiro" das camadas e os traços por nível;
//  - Sistema.kits: conjuntos com preço fechado, comprados na aba Itens.
// O que já foi dado fica em ficha.inicio, para trocar de origem ou desfazer sem mexer no resto.
import { nivelDoTraco, tipoImplante } from './ficha'
import { avaliar } from './formula'
import { fontes } from './origem'
import type { DinheiroInicial, Ficha, ItemInicial, KitPronto, Sistema } from './tipos'

// ---------------- itens ----------------
export interface ItemDoComeco { chave: string; de: string; opcoes: string[]; item: string; quantidade: number; equipado: boolean }

const linhas = (chave: string, de: string, lista: ItemInicial[] | undefined, escolhas: Record<string, string> = {}): ItemDoComeco[] =>
  (lista ?? []).flatMap((x, i) => {
    const opcoes = x.um_de?.length ? x.um_de : x.item ? [x.item] : []
    if (!opcoes.length) return []
    const k = `${chave}/${i}`
    return [{ chave: k, de, opcoes, item: opcoes.includes(escolhas[k]) ? escolhas[k] : opcoes[0],
              quantidade: Math.max(1, x.quantidade ?? 1), equipado: x.equipado === true }]
  })

/** Os itens com que esta ficha começa, de todos e da origem dela, já com as escolhas feitas. */
export function itensDoComeco(s: Sistema, f: Ficha): ItemDoComeco[] {
  const e = f.inicio?.escolhas
  return [...linhas('todos', 'Todo personagem', s.itens_iniciais, e),
          ...fontes(s, f).lista.flatMap((x) => linhas(x.chave, x.nome, x.c.itens, e))]
}

/** O sistema dá itens no começo a alguém? (sem isso, a ficha nova nem guarda que os recebeu) */
export const temItensDoComeco = (s: Sistema): boolean => !!s.itens_iniciais?.length
  || [...(s.especies ?? []).flatMap((e) => [e, ...(e.subespecies ?? []), ...(e.variantes ?? [])]),
      ...(s.culturas ?? []).flatMap((c) => [c, ...(c.opcoes ?? [])]), ...(s.posicoes ?? [])].some((c) => c.itens?.length)

const contar = (l: { item: string; quantidade?: number }[]) => {
  const m = new Map<string, number>()
  for (const x of l) m.set(x.item, (m.get(x.item) ?? 0) + (x.quantidade ?? 1))
  return m
}
export function por(s: Sistema, f: Ficha, item: string, quantidade: number, equipado: boolean) {
  if (quantidade <= 0) return
  const eq = (f.equipamento ??= [])
  // cada implante é uma linha, já instalado
  if (s.itens?.find((x) => x.id === item)?.tipo === tipoImplante(s)) {
    for (let i = 0; i < quantidade; i++) eq.push({ item, equipado: true })
    return
  }
  const ja = eq.find((x) => x.item === item)
  if (ja) ja.quantidade = (ja.quantidade ?? 1) + quantidade
  else eq.push({ item, ...(quantidade > 1 ? { quantidade } : {}), ...(equipado ? { equipado: true } : {}) })
}
export function tirar(f: Ficha, item: string, quantidade: number) {
  const eq = f.equipamento ?? []
  for (let i = eq.length - 1; i >= 0 && quantidade > 0; i--) {
    if (eq[i].item !== item) continue
    const n = eq[i].quantidade ?? 1
    if (n > quantidade) { eq[i].quantidade = n - quantidade; return }
    quantidade -= n
    eq.splice(i, 1)
  }
}

/**
 * Deixa o equipamento de acordo com o começo da ficha. Só mexe na diferença entre o que já foi dado e
 * o que vale agora: o que o jogador comprou, gastou ou jogou fora fica como está. Na primeira vez, o
 * que a ficha já tem conta como dado (não vem em dobro).
 */
export function acertarItens(s: Sistema, f: Ficha) {
  const quero = itensDoComeco(s, f)
  const agora = contar(quero)
  const dados = f.inicio?.itens ? contar(f.inicio.itens) : null
  const tem = contar(f.equipamento ?? [])
  if (dados) for (const [item, n] of dados) tirar(f, item, n - (agora.get(item) ?? 0))
  for (const [item, n] of agora)
    por(s, f, item, n - (dados ? dados.get(item) ?? 0 : tem.get(item) ?? 0), quero.some((x) => x.item === item && x.equipado))
  f.inicio = { ...f.inicio, itens: [...agora].map(([item, quantidade]) => ({ item, quantidade })) }
}
/** Troca a opção de um item "um de" (ex.: a arma simples do kit). */
export function escolherItem(s: Sistema, f: Ficha, chave: string, item: string) {
  f.inicio = { ...f.inicio, escolhas: { ...f.inicio?.escolhas, [chave]: item } }
  if (f.inicio.itens) acertarItens(s, f)
}
const CAMADAS = ['especie', 'subespecie', 'variante', 'cultura', 'cultura_opcao', 'cultura_origem', 'posicao'] as const
/** Depois de uma mudança na ficha: se a origem mudou e os itens do começo já foram dados, acompanha. */
export function acompanharOrigem(s: Sistema, antes: Ficha, f: Ficha) {
  if (f.inicio?.itens && CAMADAS.some((k) => antes.ficha[k] !== f.ficha[k])) acertarItens(s, f)
}

// ---------------- dinheiro ----------------
export const moedaDoComeco = (s: Sistema): string | undefined => s.moedas?.inicial?.moeda ?? s.moedas?.unidades?.[0]

export function lerDado(dado: string): { n: number; faces: number } | null {
  const m = /^(\d*)d(\d+)$/i.exec(String(dado).trim())
  const n = m ? Number(m[1] || 1) : 0, faces = m ? Number(m[2]) : 0
  return n >= 1 && n <= 100 && faces >= 2 ? { n, faces } : null
}
export const rolarDado = (dado: string, rng: () => number = Math.random): number => {
  const d = lerDado(dado)
  return d ? Array.from({ length: d.n }, () => 1 + Math.floor(rng() * d.faces)).reduce((a, b) => a + b, 0) : 0
}

/** As variáveis da conta: BASE (soma do "dinheiro" das camadas), DADO e uma por traço, com o id em maiúsculas. */
export function variaveisDoDinheiro(s: Sistema, f: Ficha, r: DinheiroInicial, dado: number): Record<string, number> {
  const v: Record<string, number> = { DADO: dado, BASE: fontes(s, f).lista.reduce((a, x) => a + (x.c.dinheiro ?? 0), 0) }
  for (const [id, valores] of Object.entries(r.tracos ?? {})) {
    const custo = f.tracos_comprados?.[id]
    const nivel = custo === undefined ? 0 : nivelDoTraco(s.tracos?.find((t) => t.id === id), custo) ?? 0
    v[id.toUpperCase()] = valores[Math.max(0, Math.min(nivel, valores.length - 1))] ?? 0
  }
  return v
}
/** Quanto o personagem recebe com este resultado no dado (null se o sistema não tem dinheiro inicial). */
export function dinheiroDoComeco(s: Sistema, f: Ficha, dado: number): number | null {
  const r = s.moedas?.inicial
  if (!r) return null
  try { return Math.max(0, Math.round(avaliar(r.formula, variaveisDoDinheiro(s, f, r, dado)))) } catch { return null }
}
export const somar = (f: Ficha, moeda: string, n: number) => {
  f.dinheiro = { ...f.dinheiro, [moeda]: Math.max(0, (f.dinheiro?.[moeda] ?? 0) + n) }
}
/** Dá o dinheiro inicial, ou refaz a conta com outro dado ou outra origem (só a diferença entra). */
export function darDinheiro(s: Sistema, f: Ficha, dado: number) {
  const total = dinheiroDoComeco(s, f, dado), moeda = moedaDoComeco(s)
  if (total === null || !moeda) return
  somar(f, moeda, total - (f.inicio?.dinheiro?.total ?? 0))
  f.inicio = { ...f.inicio, dinheiro: { dado, total } }
}
export function desfazerDinheiro(s: Sistema, f: Ficha) {
  const moeda = moedaDoComeco(s)
  if (!f.inicio?.dinheiro || !moeda) return
  somar(f, moeda, -f.inicio.dinheiro.total)
  const { dinheiro: _d, ...resto } = f.inicio
  f.inicio = resto
}

// ---------------- kits prontos ----------------
export const itensDoKit = (k: KitPronto, escolhas?: Record<string, string>): ItemDoComeco[] => linhas(k.id, k.nome, k.itens, escolhas)
export const moedaDoKit = (s: Sistema, k: KitPronto): string | undefined => k.moeda ?? moedaDoComeco(s)
export const faltaParaKit = (s: Sistema, f: Ficha, k: KitPronto): number =>
  Math.max(0, k.preco - (f.dinheiro?.[moedaDoKit(s, k) ?? ''] ?? 0))
/** Põe os itens do kit na ficha e desconta o preço. Sem dinheiro para isso, não faz nada. */
export function comprarKit(s: Sistema, f: Ficha, k: KitPronto, escolhas?: Record<string, string>): boolean {
  if (faltaParaKit(s, f, k) > 0) return false
  const moeda = moedaDoKit(s, k)
  if (moeda && k.preco) somar(f, moeda, -k.preco)
  for (const x of itensDoKit(k, escolhas)) por(s, f, x.item, x.quantidade, x.equipado)
  return true
}
/** Devolve um kit comprado por engano: tira os itens e devolve o preço. */
export function devolverKit(s: Sistema, f: Ficha, k: KitPronto, escolhas?: Record<string, string>) {
  const moeda = moedaDoKit(s, k)
  for (const x of itensDoKit(k, escolhas)) tirar(f, x.item, x.quantidade)
  if (moeda && k.preco) somar(f, moeda, k.preco)
}

// ---------------- validação (mesmas checagens do ferramentas/sarp.py) ----------------
export function validarComeco(s: Sistema): string[] {
  const erros: string[] = []
  const itens = new Set((s.itens ?? []).map((i) => i.id))
  const lista = (onde: string, l: unknown) => {
    if (l === undefined || l === null) return
    if (!Array.isArray(l)) { erros.push(`${onde}: itens precisa ser uma lista`); return }
    for (const x of l as ItemInicial[]) {
      const ids = x?.um_de?.length ? x.um_de : x?.item ? [x.item] : []
      if (!ids.length) erros.push(`${onde}: cada item inicial precisa de item ou um_de`)
      for (const i of ids) if (!itens.has(i)) erros.push(`${onde}: o item '${i}' não existe`)
      if (x?.quantidade !== undefined && !(Number.isInteger(x.quantidade) && x.quantidade >= 1)) erros.push(`${onde}: quantidade precisa ser um inteiro de 1 para cima`)
    }
  }
  const camada = (onde: string, c: { itens?: unknown; dinheiro?: unknown }) => {
    lista(onde, c.itens)
    if (c.dinheiro !== undefined && typeof c.dinheiro !== 'number') erros.push(`${onde}: dinheiro precisa ser um número`)
  }
  lista('itens_iniciais', s.itens_iniciais)
  for (const e of s.especies ?? []) {
    camada(`Espécie ${e.id}`, e)
    for (const x of e.subespecies ?? []) camada(`Espécie ${x.id}`, x)
    for (const x of e.variantes ?? []) camada(`Variante ${e.id}/${x.id}`, x)
  }
  for (const c of s.culturas ?? []) {
    camada(`Cultura ${c.id}`, c)
    for (const x of c.opcoes ?? []) camada(`Cultura ${c.id}/${x.id}`, x)
  }
  for (const p of s.posicoes ?? []) camada(`Posição ${p.id}`, p)

  const moedas = new Set(s.moedas?.unidades ?? [])
  const r = s.moedas?.inicial
  if (r) {
    if (r.moeda !== undefined && !moedas.has(r.moeda)) erros.push(`moedas.inicial: a moeda '${r.moeda}' não está em unidades`)
    if (!moedas.size) erros.push('moedas.inicial: faltam as unidades da moeda')
    if (!lerDado(r.dado)) erros.push(`moedas.inicial.dado: '${r.dado}' não é um dado (ex.: 1d10)`)
    const vars: Record<string, number> = { BASE: 0, DADO: 1 }
    for (const [id, v] of Object.entries(r.tracos ?? {})) {
      const t = s.tracos?.find((x) => x.id === id)
      vars[id.toUpperCase()] = 1
      if (!t) erros.push(`moedas.inicial.tracos cita o traço '${id}', que não existe`)
      if (!Array.isArray(v) || !v.length || v.some((x) => typeof x !== 'number')) erros.push(`moedas.inicial.tracos.${id} precisa ser uma lista de números (a primeira é sem o traço)`)
      else if (t?.custos_por_nivel?.length && v.length !== t.custos_por_nivel.length + 1)
        erros.push(`moedas.inicial.tracos.${id}: esperava ${t.custos_por_nivel.length + 1} valores (sem o traço e um por nível), achei ${v.length}`)
    }
    try { avaliar(String(r.formula ?? ''), vars) } catch (e) { erros.push(`moedas.inicial.formula: ${(e as Error).message}`) }
  }
  const rv = s.moedas?.revenda
  if (rv) {
    const fracao = (x: unknown) => typeof x === 'number' && x >= 0 && x <= 1
    if (!fracao(rv.padrao)) erros.push('moedas.revenda.padrao precisa ser um número de 0 a 1')
    for (const [k, v] of Object.entries(rv.raridades ?? {})) {
      if (s.raridades?.length && !s.raridades.includes(k)) erros.push(`moedas.revenda.raridades: a raridade '${k}' não existe`)
      if (!fracao(v)) erros.push(`moedas.revenda.raridades.${k} precisa ser um número de 0 a 1`)
    }
  }
  for (const i of s.itens ?? [])
    if (i.preco !== undefined && !(typeof i.preco === 'number' && i.preco >= 0)) erros.push(`Item ${i.id}: preco precisa ser um número de 0 para cima`)
  for (const k of s.kits ?? []) {
    if (!k.nome) erros.push(`Kit ${k.id}: falta o nome`)
    if (!(typeof k.preco === 'number' && k.preco >= 0)) erros.push(`Kit ${k.id}: preco precisa ser um número de 0 para cima`)
    if (!k.itens?.length) erros.push(`Kit ${k.id}: não tem itens`)
    if (k.moeda !== undefined && !moedas.has(k.moeda)) erros.push(`Kit ${k.id}: a moeda '${k.moeda}' não está em moedas.unidades`)
    if (k.preco && !moedas.size) erros.push(`Kit ${k.id}: tem preço, mas o sistema não tem moedas`)
    lista(`Kit ${k.id}`, k.itens)
  }
  return erros
}

// Gerador de NPCs a partir dos modelos do pacote (modelos_npc).
import { sortearEscolhas } from './origem'
import type { Ficha, Sistema } from './tipos'

export interface ModeloNpc {
  id: string
  nome: string
  atributos?: string[]   // siglas que recebem mais pontos
  pericias?: string[]    // perícias treinadas
  itens?: string[]       // itens do cenário
}

export const NIVEIS_NPC = [
  { id: 'fraco', nome: 'Fraco', mult: 0.5 },
  { id: 'comum', nome: 'Comum', mult: 1 },
  { id: 'experiente', nome: 'Experiente', mult: 1.5 },
  { id: 'veterano', nome: 'Veterano', mult: 2 },
  { id: 'lendario', nome: 'Lendário', mult: 3 },
] as const

export function modelosNpc(s: Sistema): ModeloNpc[] {
  return ((s.modelos_npc as ModeloNpc[] | undefined) ?? []).filter((m) => m?.id && m.nome)
}

/** Divide `total` pontos inteiros entre `n` partes, com uma variação aleatória pequena. */
function repartir(total: number, n: number, rng: () => number): number[] {
  if (n <= 0 || total <= 0) return Array(Math.max(n, 0)).fill(0)
  const pesos = Array.from({ length: n }, () => 0.75 + rng() * 0.5)
  const soma = pesos.reduce((a, b) => a + b, 0)
  const partes = pesos.map((p) => Math.floor((total * p) / soma))
  let resto = total - partes.reduce((a, b) => a + b, 0)
  for (let i = 0; resto > 0; i = (i + 1) % n, resto--) partes[i]++
  return partes
}

export interface OpcoesNpc {
  nome: string
  modelo?: string        // id do modelo; vazio = NPC em branco
  nivel?: string         // id de NIVEIS_NPC
  especie?: string       // id da espécie, '' = sem espécie, '*' = sorteada
  mesa?: string
  rng?: () => number
}

/** Monta a ficha de um NPC. Os pontos seguem a criação do sistema × o nível. */
export function gerarNpc(s: Sistema, o: OpcoesNpc): Ficha {
  const rng = o.rng ?? Math.random
  const mult = NIVEIS_NPC.find((n) => n.id === (o.nivel ?? 'comum'))?.mult ?? 1
  const modelo = modelosNpc(s).find((m) => m.id === o.modelo)
  const ficha: Ficha = {
    ficha: { sistema: s.pacote.id, nome: o.nome.trim() || modelo?.nome || 'NPC', anatomia: s.anatomias?.[0]?.id ?? 'humanoide' },
    atributos: Object.fromEntries(s.atributos.map((a) => [a.sigla, 0])),
    bonus: [], pericias: {}, equipamento: [], estado: { dano: {}, agravado: {}, energia_gasta: 0 }, anotacoes: '',
  }
  if (o.mesa) ficha.ficha.mesa = o.mesa

  // espécie (e subespécie, sorteada se houver)
  const especies = s.especies ?? []
  const esp = o.especie === '*' ? especies[Math.floor(rng() * especies.length)] : especies.find((e) => e.id === o.especie)
  if (esp) {
    ficha.ficha.especie = esp.id
    const sub = esp.subespecies?.length ? esp.subespecies[Math.floor(rng() * esp.subespecies.length)] : undefined
    if (sub) ficha.ficha.subespecie = sub.id
    // a cultura de origem da subespécie (ou da espécie)
    const cultura = sub?.cultura ?? esp.cultura
    if (cultura && s.culturas?.some((c) => c.id === cultura)) ficha.ficha.cultura = cultura
  }
  if (!modelo) return esp ? sortearEscolhas(s, ficha, rng) : ficha

  // atributos: base da compra em todos; metade dos pontos nos de foco, o resto espalhado
  const compra = ((s.criacao?.atributos as { metodos?: { id: string; base?: number; pontos?: number }[] })?.metodos ?? [])
    .find((m) => m.id === 'compra')
  const base = compra?.base ?? 5
  const pontosAttr = Math.round((compra?.pontos ?? 60) * mult)
  const siglas = s.atributos.map((a) => a.sigla)
  const foco = (modelo.atributos ?? []).filter((x) => siglas.includes(x))
  const outros = siglas.filter((x) => !foco.includes(x))
  const paraFoco = foco.length ? Math.round(pontosAttr * (outros.length ? 0.55 : 1)) : 0
  const pf = repartir(paraFoco, foco.length, rng)
  const po = repartir(pontosAttr - paraFoco, outros.length, rng)
  foco.forEach((x, i) => (ficha.atributos[x] = base + pf[i]))
  outros.forEach((x, i) => (ficha.atributos[x] = base + po[i]))

  // perícias: 75% dos pontos nas do modelo, o resto em iniciativa/esquiva se não estiverem nele
  const ids = new Set(s.pericias.map((p) => p.id))
  const treinadas = (modelo.pericias ?? []).filter((x) => ids.has(x))
  const pontosPer = Math.round((s.criacao?.pericias?.pontos ?? 120) * mult)
  const extras = ['iniciativa', 'esquiva'].filter((x) => ids.has(x) && !treinadas.includes(x))
  const paraTreinadas = extras.length ? Math.round(pontosPer * 0.75) : pontosPer
  repartir(paraTreinadas, treinadas.length, rng).forEach((v, i) => (ficha.pericias![treinadas[i]] = v))
  repartir(pontosPer - paraTreinadas, extras.length, rng).forEach((v, i) => (ficha.pericias![extras[i]] = v))
  for (const k of Object.keys(ficha.pericias!)) if (!ficha.pericias![k]) delete ficha.pericias![k]

  // itens: armas, armaduras e escudos já equipados
  const itens = new Map((s.itens ?? []).map((i) => [i.id, i]))
  for (const id of modelo.itens ?? []) {
    const it = itens.get(id)
    if (!it) continue
    ficha.equipamento!.push(['arma', 'armadura', 'escudo'].includes(it.tipo ?? '') ? { item: id, equipado: true } : { item: id })
  }
  return sortearEscolhas(s, ficha, rng)
}

/** Nomes para um grupo: "Goblin", "Goblin 2"… sem repetir os já usados. */
export function nomesEmGrupo(base: string, quantidade: number, usados: string[]): string[] {
  const u = new Set(usados)
  const r: string[] = []
  let n = 1
  while (r.length < quantidade) {
    const nome = n === 1 ? base : `${base} ${n}`
    if (!u.has(nome)) r.push(nome)
    n++
  }
  return r
}

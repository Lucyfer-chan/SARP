// Simulador de combate: duelos entre duas fichas, com as regras do pacote (o mesmo motor da ficha).
// É a versão do navegador do ferramentas/simulador.py, para as frentes testarem custos de Energia,
// armaduras e pesos sem o terminal. Cada lutador é uma ficha calculada pelo motor (PV de cada
// membro, Energia e recuperação, armas com o dano por grau, armaduras com o teto da classe).
//
// O duelo segue o Manuel: quem tem arma de mão corre até o outro (2 de Energia a cada 1,5 m, ou a
// investida de 9 m por 15); cada ataque gasta a Energia da arma e precisa de Sucesso Parcial; o alvo
// reage se tiver Energia (apara com a arma de mão, se for melhor nisso, ou esquiva); o dano é o da
// arma no grau que passou e cai num membro sorteado pelo dado de localização, onde a armadura
// absorve até a Resistência e o teto da classe. Sai do combate quem zera a cabeça ou o tronco, ou
// o braço da arma.
import { grau } from './motor/acerto'
import { comoCondicao, calcular, reducaoContra, type ArmaCalc, type FichaCalc } from './motor/ficha'
import type { Ficha, Item, Sistema } from './motor/tipos'

export const ORDEM = ['catastrofica', 'falha', 'parcial', 'moderado', 'sucesso', 'excepcional', 'critico']

export interface OpcoesLutador {
  /** id do item: troca a arma da ficha por esta */
  arma?: string
  /** ids das armaduras: trocam as da ficha (lista vazia = sem armadura) */
  armaduras?: string[]
  /** tipos de dano que chegam pela metade (ex.: vampiro do Cybervamp contra balístico e perfurante) */
  metadeDe?: string[]
  /** a recuperação de Energia cai pela metade (ex.: Fome 4 ou mais) */
  recuperacaoMetade?: boolean
}

export interface Resultado {
  duelos: number
  vitoriasA: number; vitoriasB: number; empates: number
  /** vitórias de A contando o empate como meia */
  taxaA: number
  turnosMedios: number
  /** como o perdedor saiu: membro que zerou */
  fim: Record<string, number>
}

/** Gerador de números com semente (mulberry32): o mesmo teste dá o mesmo resultado. */
export function aleatorio(semente: number): () => number {
  let a = semente >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const aDistancia = (it: Item) => !!it.cartucho || (it.alcance_efetivo_m ?? it.alcance_maximo_m ?? it.alcance_m ?? 0) > 3

/** A ficha com a arma e as armaduras trocadas, sem dano nem Energia gasta. */
export function prepararFicha(s: Sistema, f: Ficha, o: OpcoesLutador = {}): Ficha {
  const c = structuredClone(copiaSimples(f))
  const itens = new Map((s.itens ?? []).map((i) => [i.id, i]))
  let eq = c.equipamento ?? []
  if (o.arma) eq = [...eq.filter((e) => itens.get(e.item)?.tipo !== 'arma'), { item: o.arma, equipado: true }]
  if (o.armaduras) eq = [...eq.filter((e) => !['armadura', 'escudo'].includes(itens.get(e.item)?.tipo ?? '')), ...o.armaduras.map((a) => ({ item: a, equipado: true }))]
  c.equipamento = eq
  c.estado = { dano: {}, agravado: {}, energia_gasta: 0 }
  return c
}
// sem Svelte aqui: um objeto $state chega como Proxy; JSON resolve
function copiaSimples<T>(x: T): T { return JSON.parse(JSON.stringify(x)) as T }

interface Lutador {
  calc: FichaCalc
  arma: ArmaCalc | null
  combate: number; esquiva: number; mira: number; iniciativa: number
  esquivaDesvantagem: boolean
  membros: { id: string; base: number; local: number[]; fatal: boolean; braco: boolean; junto?: string }[]
  dadoLocal: number
  opc: OpcoesLutador
  // estado do duelo
  pv: Record<string, number>; desgaste: Record<string, number>
  energia: number; max: number; porTurno: number; gastou: boolean; municao: number
}

function montar(s: Sistema, f: Ficha, o: OpcoesLutador): Lutador {
  const calc = calcular(s, prepararFicha(s, f, o))
  const total = (id: string) => calc.pericias.find((p) => p.id === id)?.total ?? 1
  const anat = calc.anatomia
  const como = (id?: string) => (id ? comoCondicao(s, id) : '')
  const lados = Number(/d(\d+)/.exec(anat?.dado_localizacao ?? 'd6')?.[1] ?? 6)
  return {
    calc, arma: calc.armas[0] ?? null,
    combate: total('combate'), esquiva: total('esquiva'), mira: total('mira'), iniciativa: total('iniciativa'),
    esquivaDesvantagem: calc.esquivaComDesvantagem,
    membros: calc.saude.map((m) => {
      const def = anat?.membros.find((x) => x.id === m.id)
      return { id: m.id, base: m.base, local: (def?.localizacao as number[] | undefined) ?? [],
               fatal: como(m.ao_destruir) === 'morte' || ['inconsciente', 'morrendo'].includes(como(m.ao_zerar)),
               braco: m.id === 'braco_direito', ...(m.implante?.extra ? { junto: m.implante.junto ?? '' } : {}) }
    }),
    dadoLocal: lados, opc: o,
    pv: {}, desgaste: {}, energia: 0, max: 0, porTurno: 0, gastou: true, municao: 0,
  }
}

function zerar(l: Lutador) {
  l.pv = Object.fromEntries(l.membros.map((m) => [m.id, m.base]))
  l.desgaste = {}
  l.energia = l.calc.energia.inicial
  l.max = l.calc.energia.maxima
  l.porTurno = l.calc.energia.porTurno * (l.opc.recuperacaoMetade ? 0.5 : 1)
  l.gastou = true
  l.municao = l.arma?.item.cartucho ?? Infinity
}

/** O membro que zerou e tira o lutador do combate, ou null se ele segue lutando. */
function fora(l: Lutador): string | null {
  for (const m of l.membros) if (m.fatal && l.pv[m.id] <= 0) return m.id
  for (const m of l.membros) if (m.braco && l.pv[m.id] <= 0) return m.id
  return null
}

export function simular(s: Sistema, fa: Ficha, fb: Ficha, oa: OpcoesLutador, ob: OpcoesLutador,
                        { duelos = 2000, distancia = 1.5, semente = 2277, maxRodadas = 60 } = {}): Resultado {
  const r = aleatorio(semente)
  const d20 = () => 1 + Math.floor(r() * 20)
  const mult = Object.fromEntries((s.graus ?? []).map((g) => [g.id, g.multiplicador]))
  const custoDe = (id: string, padrao: number) => {
    const a = (s.acoes ?? []).find((x) => x.id === id)
    return typeof a?.custo === 'number' ? a.custo : padrao
  }
  const C = { andar: custoDe('andar', 2), investida: custoDe('investida', 15), aparar: custoDe('aparar', 6),
              esquivar: custoDe('esquivar', 8), desarmado: 10 }
  const regrasArm = (s.armadura ?? {}) as { limite?: string }
  const cacheGrau = new Map<number, string[]>()
  const tabela = (n: number) => {
    const nivel = Math.max(1, Math.min(100, Math.round(n)))
    let t = cacheGrau.get(nivel)
    if (!t) { t = Array.from({ length: 20 }, (_, i) => grau(s, nivel, i + 1)); cacheGrau.set(nivel, t) }
    return t
  }
  /** rola e devolve o índice do grau (0 a 6); modo 1 = vantagem (o melhor de 2), −1 = desvantagem */
  const rolar = (nivel: number, modo = 0) => {
    const t = tabela(nivel)
    const a = ORDEM.indexOf(t[d20() - 1])
    if (!modo) return a
    const b = ORDEM.indexOf(t[d20() - 1])
    return modo > 0 ? Math.max(a, b) : Math.min(a, b)
  }
  const M = (idx: number) => mult[ORDEM[idx]] ?? 0

  const A = montar(s, fa, oa), B = montar(s, fb, ob)
  let dist = distancia

  function sofrer(alvo: Lutador, dano: number, tipo: string) {
    const v = 1 + Math.floor(r() * alvo.dadoLocal)
    let membro = alvo.membros.find((m) => m.local.includes(v)) ?? alvo.membros[Math.floor(r() * alvo.membros.length)]
    const extras = alvo.membros.filter((m) => m.junto === membro.id && alvo.pv[m.id] > 0)
    if (extras.length) membro = [membro, ...extras][Math.floor(r() * (extras.length + 1))]
    let melhor = 0, peca: string | null = null
    for (const a of alvo.calc.armaduras) {
      if (a.item.tipo === 'escudo' || !(membro.junto !== undefined ? a.item.cobre_membros_extras : (a.item.membros ?? []).includes(membro.id))) continue
      const teto = regrasArm.limite === 'sem_limite' ? Infinity : a.teto * dano
      const absorve = Math.min(a.item.resistencia?.[tipo] ?? 0, a.durabilidade - (alvo.desgaste[a.item.id] ?? 0), teto)
      if (absorve > melhor) { melhor = absorve; peca = a.item.id }
    }
    if (peca) alvo.desgaste[peca] = (alvo.desgaste[peca] ?? 0) + melhor
    let passa = dano - melhor
    if (alvo.opc.metadeDe?.includes(tipo)) passa /= 2
    passa = Math.max(0, passa - reducaoContra(alvo.calc, tipo))
    alvo.pv[membro.id] -= passa
  }

  /** a reação do alvo: o multiplicador de dano que passa (0 = anulado) */
  function reagir(alvo: Lutador, idx: number, deLonge: boolean) {
    const perna = alvo.membros.some((m) => m.id.startsWith('perna') && m.junto === undefined && alvo.pv[m.id] <= 0)
    const armaDeMao = alvo.arma && !aDistancia(alvo.arma.item)
    if (!deLonge && armaDeMao && alvo.energia >= C.aparar && alvo.combate > alvo.esquiva) {
      alvo.energia -= C.aparar; alvo.gastou = true
      return rolar(alvo.combate) >= idx ? 0 : M(idx)
    }
    if (alvo.energia >= C.esquivar) {
      alvo.energia -= C.esquivar; alvo.gastou = true
      const d = rolar(alvo.esquiva, deLonge || perna || alvo.esquivaDesvantagem ? -1 : 0)
      return d >= idx ? 0 : Math.max(0, M(idx) - M(d))
    }
    return M(idx)
  }

  function atacar(a: Lutador, b: Lutador) {
    const arma = a.arma
    const longe = !!arma && aDistancia(arma.item)
    const custo = arma?.item.energia ?? C.desarmado
    if (longe && a.municao <= 0) {
      const rec = arma!.item.energia_recarga ?? 8
      if (a.energia >= rec) { a.energia -= rec; a.municao = arma!.item.cartucho ?? 1; a.gastou = true }
      return false
    }
    a.energia -= custo; a.gastou = true
    let idx: number
    if (longe) {
      a.municao -= 1
      const alem = dist > (arma!.item.alcance_efetivo_m ?? Infinity)
      idx = rolar(a.mira, arma!.coice || arma!.semProficiencia || alem ? -1 : 0)
    } else {
      idx = rolar(a.combate, arma?.semProficiencia ? -1 : 0)
    }
    if (idx < 2) return true                       // precisa de Sucesso Parcial
    const m = reagir(b, idx, longe || dist > 1.5)
    if (m <= 0) return true
    const base = arma ? arma.base : 0
    sofrer(b, base * m, arma?.item.tipo_dano ?? 'impacto')
    return true
  }

  function turno(a: Lutador, b: Lutador, rodada: number) {
    if (rodada > 1) a.energia = Math.min(a.max, a.energia + a.porTurno * (a.gastou ? 1 : 2))
    a.gastou = false
    const longe = !!a.arma && aDistancia(a.arma.item)
    if (!longe) {
      while (dist > 1.5 && a.energia >= C.andar) {
        if (a.energia >= C.investida && dist >= 10.5) { a.energia -= C.investida; dist -= 9 }
        else { a.energia -= C.andar; dist = Math.max(1.5, dist - 1.5) }
        a.gastou = true
      }
      if (dist > 1.5) return
    }
    const custo = a.arma?.item.energia ?? C.desarmado
    const limite = a.arma?.item.disparos_por_turno ?? Infinity
    let feitos = 0
    // ataca enquanto tiver Energia, guardando o bastante para uma esquiva depois do primeiro ataque
    while (a.energia >= custo && (feitos === 0 || a.energia - custo >= C.esquivar) && feitos < limite) {
      if (!atacar(a, b)) break
      feitos++
      if (fora(b)) return
    }
  }

  const res: Resultado = { duelos, vitoriasA: 0, vitoriasB: 0, empates: 0, taxaA: 0, turnosMedios: 0, fim: {} }
  let turnos = 0
  for (let n = 0; n < duelos; n++) {
    zerar(A); zerar(B); dist = distancia
    const ordem: [Lutador, Lutador] = rolar(A.iniciativa) >= rolar(B.iniciativa) ? [A, B] : [B, A]
    let vencedor: Lutador | null = null, rodadas = maxRodadas
    fim: for (let rodada = 1; rodada <= maxRodadas; rodada++) {
      for (const [x, y] of [ordem, [ordem[1], ordem[0]] as [Lutador, Lutador]]) {
        turno(x, y, rodada)
        const saiu = fora(y)
        if (saiu) { vencedor = x; rodadas = rodada; res.fim[saiu] = (res.fim[saiu] ?? 0) + 1; break fim }
      }
    }
    turnos += rodadas
    if (vencedor === A) res.vitoriasA++
    else if (vencedor === B) res.vitoriasB++
    else res.empates++
  }
  res.taxaA = (res.vitoriasA + res.empates / 2) / duelos
  res.turnosMedios = turnos / duelos
  return res
}

/** Um lutador simples: todos os atributos e as perícias de combate num valor só. */
export function lutadorPadrao(s: Sistema, atributo = 13, pericia = 30): Ficha {
  const iniA = s.atributo_valor_inicial ?? 1
  const iniP = s.pericia_valor_inicial ?? 1
  const combate = ['combate', 'esquiva', 'mira', 'iniciativa']
  return {
    ficha: { sistema: s.pacote.id, nome: 'Lutador padrão', anatomia: s.anatomias?.[0]?.id ?? 'humanoide' },
    atributos: Object.fromEntries(s.atributos.map((a) => [a.sigla, atributo - iniA])),
    pericias: Object.fromEntries(s.pericias.filter((p) => combate.includes(p.id)).map((p) => [p.id, pericia - iniP])),
    bonus: [], equipamento: [], estado: { dano: {}, agravado: {}, energia_gasta: 0 }, anotacoes: '',
  } as unknown as Ficha
}

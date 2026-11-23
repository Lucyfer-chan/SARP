// Cálculo da ficha a partir do sistema. Mesmas contas do ferramentas/sarp.py.
import { faixa, GRAUS_LIMIAR } from './acerto'
import { avaliar } from './formula'
import { calcularOrigem, type OrigemCalc } from './origem'
import type { Anatomia, Especie, Ficha, Item, Sistema, Subespecie } from './tipos'

export interface Linha {
  id: string
  nome: string
  entrada: number   // pontos distribuídos pelo jogador
  bonus: number     // bônus manuais da ficha
  extra: number     // espécie, cultura, posição, traços + equipamento
  total: number
  limiares: number[] // menor d20 para 25%, 50%, 75%, 100%, CRIT
}

export interface MembroCalc {
  id: string; nome: string; base: number; atual: number
  dano: number; agravado: number; estado: 'ok' | 'zerado' | 'destruido'
  ao_zerar?: string; ao_destruir?: string
}

export interface ArmaCalc { item: Item; base: number; porGrau: number[] }

export interface FichaCalc {
  especie?: Subespecie & Partial<Especie>
  origem: OrigemCalc
  atributos: Linha[]
  pericias: Linha[]
  totais: Record<string, number>
  derivados: { id: string; nome: string; valor: number }[]
  anatomia?: Anatomia
  saude: MembroCalc[]
  energia: { maxima: number; gasta: number; restante: number; porTurno: number }
  armas: ArmaCalc[]
  pesoTotal: number      // o que o personagem carrega (sem os itens guardados)
  pesoGuardado: number
  carga: { limite: number; carregado: number; sobrecarregado: boolean }
  erros: string[]
}

export function acharEspecie(s: Sistema, f: Ficha): (Subespecie & Partial<Especie>) | undefined {
  const esp = s.especies?.find((e) => e.id === f.ficha.especie)
  if (!esp) return undefined
  if (esp.subespecies?.length) {
    const sub = esp.subespecies.find((x) => x.id === f.ficha.subespecie)
    return sub ? { ...sub, tiefling: esp.tiefling } : undefined
  }
  return esp
}

const somaBonus = (f: Ficha, alvo: string) =>
  (f.bonus ?? []).filter((b) => b.alvo === alvo).reduce((a, b) => a + b.valor, 0)

const limiares = (s: Sistema, nivel: number) => {
  const fx = faixa(s, nivel)
  return GRAUS_LIMIAR.map((g) => fx[g])
}

/** Itens do sistema + itens criados na própria ficha. */
export function itensDaFicha(s: Sistema, f: Ficha): Map<string, Item> {
  return new Map([...(s.itens ?? []), ...(f.itens_proprios ?? [])].map((i) => [i.id, i]))
}

export function calcular(s: Sistema, f: Ficha): FichaCalc {
  const erros: string[] = []
  const itens = itensDaFicha(s, f)
  const especie = acharEspecie(s, f)
  const origem = calcularOrigem(s, f)
  erros.push(...origem.erros)
  const equipados = (f.equipamento ?? []).filter((e) => e.equipado && !e.guardado).map((e) => itens.get(e.item))

  // Atributos: 1 + base + bônus + espécie + armaduras equipadas
  const iniAttr = s.atributo_valor_inicial ?? 1
  const totais: Record<string, number> = {}
  const atributos: Linha[] = s.atributos.map((a) => {
    const entrada = f.atributos?.[a.sigla] ?? 0
    const bonus = somaBonus(f, a.sigla)
    let extra = origem.atributos[a.sigla]?.valor ?? 0
    if (a.sigla === 'AGI') for (const it of equipados) extra += it?.mod_agilidade ?? 0
    const total = iniAttr + entrada + bonus + extra
    totais[a.sigla] = total
    return { id: a.sigla, nome: a.nome, entrada, bonus, extra, total, limiares: limiares(s, total) }
  })

  // Perícias: 1 + pontos + bônus + origem (cultura, traços…)
  const iniPer = s.pericia_valor_inicial ?? 1
  const pericias: Linha[] = s.pericias.map((p) => {
    const entrada = f.pericias?.[p.id] ?? 0
    const bonus = somaBonus(f, p.id)
    const extra = origem.pericias[p.id]?.valor ?? 0
    const total = iniPer + entrada + bonus + extra
    return { id: p.id, nome: p.nome, entrada, bonus, extra, total, limiares: limiares(s, total) }
  })

  const derivados = (s.derivados ?? []).map((d) => {
    let valor = NaN
    try { valor = avaliar(d.formula, totais) } catch (e) { erros.push(`${d.nome}: ${(e as Error).message}`) }
    return { id: d.id, nome: d.nome, valor }
  })
  const dv = (id: string) => derivados.find((d) => d.id === id)?.valor ?? 0

  const anatBase = s.anatomias?.find((a) => a.id === (f.ficha.anatomia ?? 'humanoide')) ?? s.anatomias?.[0]
  // membros extras da origem (ex.: cauda) entram na anatomia; sem "localizacao", o d6 não os sorteia
  const anatomia = anatBase && origem.membrosExtra.length
    ? { ...anatBase, membros: [...anatBase.membros, ...origem.membrosExtra.filter((m) => !anatBase.membros.some((x) => x.id === m.id))] }
    : anatBase
  const saude: MembroCalc[] = (anatomia?.membros ?? []).map((m) => {
    const original = totais['CON'] * m.fator
    const agravado = f.estado?.agravado?.[m.id] ?? 0
    const dano = f.estado?.dano?.[m.id] ?? 0
    const base = original - agravado
    const atual = base - dano
    const estado = agravado >= original ? 'destruido' : atual <= 0 ? 'zerado' : 'ok'
    return { id: m.id, nome: m.nome, base, atual, dano, agravado, estado,
             ao_zerar: m.ao_zerar, ao_destruir: m.ao_destruir }
  })

  const maxima = dv('energia_maxima')
  const gasta = f.estado?.energia_gasta ?? 0
  const energia = { maxima, gasta, restante: maxima - gasta, porTurno: dv('energia_por_turno') }

  const mult = GRAUS_LIMIAR.map((g) => s.graus.find((x) => x.id === g)?.multiplicador ?? 0)
  const armas: ArmaCalc[] = []
  let pesoTotal = 0
  let pesoGuardado = 0
  for (const e of f.equipamento ?? []) {
    const it = itens.get(e.item)
    if (!it) { erros.push(`Item não existe no sistema: ${e.item}`); continue }
    const peso = (it.peso_kg ?? 0) * (e.quantidade ?? 1)
    if (e.guardado) { pesoGuardado += peso; continue }
    pesoTotal += peso
    if (it.tipo === 'arma' && it.mod_dano !== undefined && !armas.some((a) => a.item.id === it.id)) {
      const base = s.dano.base_por_mod * it.mod_dano
      armas.push({ item: it, base, porGrau: mult.map((m) => base * m) })
    }
  }

  pesoTotal = Math.round(pesoTotal * 1000) / 1000
  pesoGuardado = Math.round(pesoGuardado * 1000) / 1000
  const limite = dv('carga_kg')
  const carga = { limite, carregado: pesoTotal, sobrecarregado: limite > 0 && pesoTotal > limite }

  return { especie, origem, atributos, pericias, totais, derivados, anatomia, saude, energia, armas,
           pesoTotal, pesoGuardado, carga, erros }
}

/** Aplica dano a um membro, separando o dano agravado (regra Core). */
export function aplicarDano(s: Sistema, f: Ficha, membroId: string, valor: number): Ficha {
  const calc = calcular(s, f)
  const m = calc.saude.find((x) => x.id === membroId)
  if (!m) return f
  const restante = Math.max(m.atual, 0)
  const comum = Math.min(valor, restante)
  const agravado = valor - comum
  const estado = { dano: { ...(f.estado?.dano ?? {}) }, agravado: { ...(f.estado?.agravado ?? {}) },
                   energia_gasta: f.estado?.energia_gasta ?? 0 }
  estado.dano[membroId] = (estado.dano[membroId] ?? 0) + comum
  if (agravado > 0) {
    // o agravado reduz a saúde base; o membro fica em 0 sobre a base nova
    estado.agravado[membroId] = (estado.agravado[membroId] ?? 0) + agravado
    estado.dano[membroId] = m.base - agravado
  }
  return { ...f, estado }
}

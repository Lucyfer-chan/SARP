// Ataque resolvido pelo app (Manuel 1.8, Combate), usado pelo mapa:
//  1. quem ataca rola Combate (corpo a corpo) ou Mira (à distância) com a arma;
//  2. o alvo reage sozinho, com a melhor reação que tem Energia para pagar:
//     aparar (Combate, com arma de corpo a corpo; desarmado, com Desvantagem), aparar com escudo,
//     ou esquivar (Esquiva; contra tiros, sempre com Desvantagem). No empate, vence quem reage;
//  3. o dano sai do grau: aparar que falha deixa passar o golpe inteiro; esquiva que falha deixa
//     passar a diferença entre os graus; o escudo absorve a diferença na Durabilidade dele;
//  4. o local do golpe sai do dado da anatomia, e a armadura absorve antes do dano.
// A dificuldade dos tiros é um grau (o Mestre escolhe no mapa; Sucesso Parcial se não escolher).
// Entre o alcance efetivo e o máximo, ela sobe um grau, ou o tiro tem Desvantagem se o sistema
// disser (distancia.alem_alcance_efetivo: desvantagem).
import { alcancaGrau, falhou, moverGrau, nomeGrau, ORDEM_GRAUS, rolar, type ModoRolagem, type Rolagem } from './acerto'
import { absorverArmadura, aplicarDano, calcular, type ArmaCalc, type FichaCalc, type Linha } from './ficha'
import { sortearLocal } from './membros'
import type { Ficha, Item, Sistema } from './tipos'

/** A arma é de distância (tem alcance efetivo)? */
export const armaDeDistancia = (it: Item) => it.alcance_efetivo_m !== undefined

/** A perícia que a arma usa: a dela, ou Mira (distância) ou Combate (corpo a corpo). */
export const periciaDaArma = (it: Item) => it.pericia ?? (armaDeDistancia(it) ? 'mira' : 'combate')

const custoDaAcao = (s: Sistema, id: string, padrao: number) => {
  const c = s.acoes?.find((a) => a.id === id)?.custo
  return typeof c === 'number' ? c : padrao
}
/** Energia para atacar com a arma (a da arma; sem ela, o custo desarmado da ação Atacar). */
export function custoDoAtaque(s: Sistema, it: Item): number {
  if (typeof it.energia === 'number') return it.energia
  const a = s.acoes?.find((x) => x.id === 'atacar')
  return a?.custo_desarmado ?? 10
}

/** Dano de um grau com a arma (Parcial em diante; abaixo disso, nada). */
export function danoDoGrau(porGrau: number[], g: string): number {
  const i = (ORDEM_GRAUS as readonly string[]).indexOf(g) - 2
  return i >= 0 ? porGrau[Math.min(i, porGrau.length - 1)] ?? 0 : 0
}

/** O dano de um ataque pelo grau, e quanto sobra se o alvo esquivar com cada grau menor. */
export function danoDoAtaque(porGrau: number[], g: string): { dano: number; esquiva: { grau: string; dano: number }[] } {
  const dano = danoDoGrau(porGrau, g)
  const i = (ORDEM_GRAUS as readonly string[]).indexOf(g)
  return { dano, esquiva: ORDEM_GRAUS.slice(2, Math.max(2, i)).map((x) => ({ grau: x, dano: Math.max(0, dano - danoDoGrau(porGrau, x)) })) }
}

export interface PlanoAtaque {
  ok: boolean
  motivo?: string
  pericia?: Linha
  modo: ModoRolagem
  /** por que tem Desvantagem (sem proficiência, coice, longe) */
  motivos: string[]
  /** o grau que o ataque precisa alcançar para acertar */
  minimo: string
  custo: number
  distancia: boolean
}

/** Confere se dá para atacar com a arma a essa distância e prepara a rolagem. */
export function planejarAtaque(s: Sistema, calc: FichaCalc, arma: ArmaCalc, metros: number, dificuldade = 'parcial'): PlanoAtaque {
  const it = arma.item
  const distancia = armaDeDistancia(it)
  const pericia = calc.pericias.find((p) => p.id === periciaDaArma(it))
  const motivos: string[] = []
  if (arma.semProficiencia) motivos.push('sem proficiência')
  if (arma.coice) motivos.push('coice')
  let minimo = 'parcial'
  const base = { pericia, motivos, custo: custoDoAtaque(s, it), distancia }
  if (!distancia) {
    const alcance = it.alcance_m ?? 1.5
    if (metros > alcance + 1e-6)
      return { ...base, ok: false, motivo: `Longe demais: ${it.nome} alcança ${fmt(alcance)} m, e o alvo está a ${fmt(metros)} m.`, modo: 'normal', minimo }
  } else {
    const efetivo = it.alcance_efetivo_m ?? 0
    const maximo = it.alcance_maximo_m ?? efetivo
    if (metros > maximo + 1e-6)
      return { ...base, ok: false, motivo: `Fora do alcance: ${it.nome} chega a ${fmt(maximo)} m, e o alvo está a ${fmt(metros)} m.`, modo: 'normal', minimo }
    minimo = dificuldade
    if (metros > efetivo + 1e-6) {
      const regra = (s as { distancia?: { alem_alcance_efetivo?: string } }).distancia?.alem_alcance_efetivo
      if (regra === 'desvantagem') motivos.push('além do alcance efetivo')
      else minimo = moverGrau(minimo, 1)
    }
  }
  if (!pericia) return { ...base, ok: false, motivo: `A ficha não tem a perícia ${periciaDaArma(it)}.`, modo: 'normal', minimo }
  return { ...base, ok: true, modo: motivos.length ? 'desvantagem' : 'normal', minimo }
}

// ---------------------------------------------------------------------------
// A reação do alvo
// ---------------------------------------------------------------------------
export interface Reacao {
  id: 'aparar' | 'aparar_escudo' | 'esquivar'
  nome: string
  pericia: Linha
  modo: ModoRolagem
  custo: number
  escudo?: string   // id do escudo
}

const NOMES_REACAO = { aparar: 'aparou', aparar_escudo: 'aparou com o escudo', esquivar: 'esquivou' } as const

/**
 * A reação que o alvo usa: a de maior nível que ele pode pagar. `energia`: a que ele tem livre
 * (null: fora de combate, a reação não custa Energia).
 */
export function escolherReacao(s: Sistema, calc: FichaCalc, distancia: boolean, energia: number | null): Reacao | null {
  const combate = calc.pericias.find((p) => p.id === 'combate')
  const esquiva = calc.pericias.find((p) => p.id === 'esquiva')
  const opcoes: Reacao[] = []
  if (!distancia && combate) {
    const escudo = calc.armaduras.find((a) => a.item.tipo === 'escudo' && a.restante > 0)
    const corpoACorpo = calc.armas.some((a) => !armaDeDistancia(a.item))
    const custo = custoDaAcao(s, 'aparar', 6)
    if (escudo) opcoes.push({ id: 'aparar_escudo', nome: 'aparar com escudo', pericia: combate, modo: 'normal', custo, escudo: escudo.item.id })
    else opcoes.push({ id: 'aparar', nome: 'aparar', pericia: combate, modo: corpoACorpo ? 'normal' : 'desvantagem', custo })
  }
  if (esquiva) {
    const desv = distancia || calc.esquivaComDesvantagem
    opcoes.push({ id: 'esquivar', nome: 'esquivar', pericia: esquiva, modo: desv ? 'desvantagem' : 'normal', custo: custoDaAcao(s, 'esquivar', 8) })
  }
  // Desvantagem vale como uns 10 níveis a menos, para comparar
  const peso = (r: Reacao) => r.pericia.total - (r.modo === 'desvantagem' ? 10 : 0) + (r.id === 'aparar_escudo' ? 1 : 0)
  const possiveis = opcoes.filter((r) => energia === null || r.custo <= energia)
  return possiveis.sort((a, b) => peso(b) - peso(a))[0] ?? null
}

// ---------------------------------------------------------------------------
// Resolver o ataque contra a ficha do alvo
// ---------------------------------------------------------------------------
/** O que quem ataca manda (o alvo resolve com isto). */
export interface DadosDoAtaque {
  arma: string
  tipoDano: string | null
  distancia: boolean
  /** dano da arma de quem ataca para Parcial, Moderado, Sucesso, Excepcional e Crítico */
  porGrau: number[]
  /** o grau que o ataque tirou e o mínimo para acertar */
  grau: string
  minimo: string
}

export interface ResultadoAtaque {
  ficha: Ficha
  acertou: boolean
  reacao?: { nome: string; rolagem: Rolagem; nivel: number; deuCerto: boolean }
  membro?: string
  dano: number        // o que o golpe traz depois da reação
  absorvido: number   // o que a armadura (ou o escudo) segurou
  passou: number      // o que chegou à vida
  energiaReacao: number
  texto: string
}

/**
 * Resolve o ataque contra o alvo: reação, local do golpe, armadura e dano.
 * `emCombate`: a reação gasta Energia do alvo (fora de combate, não).
 */
export function resolverAtaque(s: Sistema, alvo: Ficha, nomeAlvo: string, d: DadosDoAtaque,
  op: { emCombate: boolean; aleatorio?: () => number } = { emCombate: true }): ResultadoAtaque {
  const rng = op.aleatorio ?? Math.random
  const nada = { ficha: alvo, dano: 0, absorvido: 0, passou: 0, energiaReacao: 0 }
  if (falhou(d.grau) || !alcancaGrau(d.grau, d.minimo))
    return { ...nada, acertou: false, texto: `Errou (${nomeGrau(s, d.grau)}${d.minimo !== 'parcial' ? `; precisava de ${nomeGrau(s, d.minimo)}` : ''}).` }

  const calc = calcular(s, alvo)
  const reacao = escolherReacao(s, calc, d.distancia, op.emCombate ? calc.energia.restante : null)
  let golpe = danoDoGrau(d.porGrau, d.grau)
  let ficha = alvo
  let energiaReacao = 0
  let rel: ResultadoAtaque['reacao']
  let escudoAbsorveu = 0
  const partes: string[] = []
  if (reacao) {
    const r = rolar(s, reacao.pericia.total, reacao.modo, rng)
    const deuCerto = alcancaGrau(r.grau, d.grau)   // empate: vence quem reage
    rel = { nome: reacao.nome, rolagem: r, nivel: reacao.pericia.total, deuCerto }
    energiaReacao = op.emCombate ? reacao.custo : 0
    const comoFoi = `${nomeAlvo} tentou ${reacao.nome}${reacao.modo === 'desvantagem' ? ' (com Desvantagem)' : ''}: ${nomeGrau(s, r.grau)}`
    if (deuCerto) golpe = 0
    else if (reacao.id === 'esquivar') golpe = Math.max(0, golpe - danoDoGrau(d.porGrau, r.grau))
    else if (reacao.id === 'aparar_escudo') {
      escudoAbsorveu = Math.max(0, golpe - danoDoGrau(d.porGrau, r.grau))
      golpe = 0
    }
    partes.push(deuCerto ? `${comoFoi}, e ${NOMES_REACAO[reacao.id]}.`
      : falhou(r.grau) ? `${comoFoi}.` : `${comoFoi}, que não basta contra ${nomeGrau(s, d.grau)}.`)
  } else partes.push(`${nomeAlvo} não teve Energia para reagir.`)

  if (energiaReacao) {
    const estado = { ...(ficha.estado ?? {}) }
    estado.energia_gasta = Math.min(calc.energia.maxima, (estado.energia_gasta ?? 0) + energiaReacao)
    ficha = { ...ficha, estado }
  }
  if (escudoAbsorveu && reacao?.escudo) {
    const estado = { ...(ficha.estado ?? {}), desgaste: { ...(ficha.estado?.desgaste ?? {}) } }
    estado.desgaste[reacao.escudo] = (estado.desgaste[reacao.escudo] ?? 0) + escudoAbsorveu
    ficha = { ...ficha, estado }
    partes.push(`O escudo segurou ${escudoAbsorveu}.`)
  }
  if (golpe <= 0)
    return { ficha, acertou: true, reacao: rel, dano: 0, absorvido: escudoAbsorveu, passou: 0, energiaReacao, texto: partes.join(' ') }

  // local do golpe
  const membro = calc.anatomia ? sortearLocal(calc, rng).membro?.id : calc.saude[0]?.id
  if (!membro) return { ficha, acertou: true, reacao: rel, dano: golpe, absorvido: 0, passou: 0, energiaReacao, texto: partes.join(' ') }
  const nomeMembro = calc.saude.find((m) => m.id === membro)?.nome ?? membro
  const { absorvido, reduzido } = d.tipoDano ? absorverArmadura(s, ficha, membro, golpe, d.tipoDano) : { absorvido: 0, reduzido: 0 }
  ficha = aplicarDano(s, ficha, membro, golpe, d.tipoDano ?? undefined)
  const segurou = [absorvido ? `a armadura segurou ${absorvido}` : '', reduzido ? `${calc.reducoes.map((r) => r.nome).join(' e ')}: −${reduzido}` : ''].filter(Boolean)
  const antes = calc.saude.find((m) => m.id === membro)!
  const depois = calcular(s, ficha).saude.find((m) => m.id === membro)
  partes.push(`${golpe} de dano ${membroCom(nomeMembro)}${segurou.length ? ` (${segurou.join('; ')})` : ''}.`)
  if (depois?.estado === 'destruido') partes.push(`${nomeMembro}: destruído${depois.condicao ? ` (${depois.condicao.nome})` : ''}.`)
  else if (depois?.estado === 'zerado') partes.push(`${nomeMembro}: em 0${depois.condicao ? ` (${depois.condicao.nome})` : ''}.`)
  return { ficha, acertou: true, reacao: rel, membro, dano: golpe, absorvido, passou: antes.implante ? (depois?.dano ?? 0) - antes.dano : golpe - absorvido - reduzido, energiaReacao, texto: partes.join(' ') }
}

const membroCom = (nome: string) => /^(cabe|perna|cauda|asa)/i.test(nome) ? `na ${nome.toLowerCase()}` : `no ${nome.toLowerCase()}`
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ','))

/** A diferença entre duas fichas em dano, agravado, desgaste e Energia (para gravar só o que mudou). */
export function deltaDoEstado(antes: Ficha, depois: Ficha) {
  const delta: { dano: Record<string, number>; agravado: Record<string, number>; desgaste: Record<string, number>; energia_gasta: number } =
    { dano: {}, agravado: {}, desgaste: {}, energia_gasta: (depois.estado?.energia_gasta ?? 0) - (antes.estado?.energia_gasta ?? 0) }
  for (const campo of ['dano', 'agravado', 'desgaste'] as const) {
    const a = (antes.estado?.[campo] ?? {}) as Record<string, number>
    const b = (depois.estado?.[campo] ?? {}) as Record<string, number>
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const v = (b[k] ?? 0) - (a[k] ?? 0)
      if (v) delta[campo][k] = v
    }
  }
  return delta
}

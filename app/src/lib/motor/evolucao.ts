// Evolução do personagem depois da criação: Crítico Natural, treino e XP (Core, "Aprimorar uma
// perícia" e "Experiência"). Cada melhoria é um registro em ficha.evolucao; os pontos da criação
// (ficha.atributos, ficha.pericias…) não mudam. Assim os limites da criação continuam certos, o
// histórico conta a história do personagem e desfazer é só tirar o registro.
// Mesmas contas do ferramentas/sarp.py (com_evolucao).
import { avaliar } from './formula'
import { daOrigem, nivelDoTraco, siglaDoPapel, type FichaCalc } from './ficha'
import { poderDaFicha, type CriticoPendente, type Ficha, type Melhoria, type RegrasEvolucao, type Sistema, type Traco } from './tipos'

import { comEvolucao } from './comEvolucao'
export { comEvolucao }

/** Uma melhoria que dá para comprar com XP agora (ou não, e por quê). */
export interface OpcaoEvolucao {
  grupo: 'pericia' | 'atributo' | 'poder' | 'traco' | 'tirar'
  /** o grupo de traços com total próprio (ex.: antecedentes), ou '' */
  subgrupo: string
  tipo: Melhoria['tipo']; alvo: string; nome: string
  /** o que muda, em palavras (ex.: "12 → 13", "nível 2", "nova") */
  muda: string
  valor: number
  custo: number
  /** por que não dá para comprar (teto, máximo); sem isto, só falta ter XP */
  impede?: string
}

export const regras = (s: Sistema): RegrasEvolucao => s.evolucao ?? {}
const conta = (x: number | string | undefined, vars: Record<string, number>): number | undefined => {
  if (x === undefined) return undefined
  try { return Math.max(0, Math.round(typeof x === 'number' ? x : avaliar(x, vars))) } catch { return undefined }
}

/** O XP que a ficha tem agora (o contador que o sistema escolheu), ou null se o sistema não usa XP. */
export function xpDaFicha(s: Sistema, c: FichaCalc): number | null {
  const id = regras(s).xp?.contador
  return id ? c.contadores.find((x) => x.contador.id === id)?.atual ?? null : null
}

/** Por que esta perícia ou este atributo não pode subir mais um ponto (ou undefined, se pode). */
export function impedeSubir(s: Sistema, c: FichaCalc, tipo: 'pericia' | 'atributo', id: string): string | undefined {
  if (tipo === 'pericia') {
    const l = c.pericias.find((x) => x.id === id)
    if (!l) return 'Não existe no sistema'
    const permanente = l.valor + (l.evoluido ?? 0) + (c.origem.pericias[id]?.valor ?? 0)
    if (l.teto !== undefined && permanente >= l.teto && l.teto < (s.teste.nivel_maximo ?? 100)) return `No teto (${l.teto}): suba o atributo ligado`
    return permanente >= (s.teste.nivel_maximo ?? 100) ? 'Já está no máximo' : undefined
  }
  const l = c.atributos.find((x) => x.id === id)
  if (!l) return 'Não existe no sistema'
  // só a geração limita o atributo depois da criação; o máximo do Core vale só para criar
  const max = c.criacao.geracao?.maximo_atributo
  return max !== undefined && l.valor + (l.evoluido ?? 0) >= max ? `No máximo (${max})` : undefined
}

/** Dias de treino para +1 ponto numa perícia (dias ÷ atributo do papel), ou null se o sistema não tem treino. */
export function diasDeTreino(s: Sistema, c: FichaCalc): number | null {
  const t = regras(s).treino
  const v = t ? c.totais[siglaDoPapel(s, t.papel)] ?? 0 : 0
  return t && v > 0 ? Math.ceil((t.dias / v) * 10) / 10 : null
}

const faixaCusto = (t: Traco): number[] => {
  if (t.custos_por_nivel?.length) return t.custos_por_nivel
  const [a, b] = Array.isArray(t.custo) ? t.custo : [t.custo ?? 0, t.custo ?? 0]
  const [lo, hi] = [Math.min(a, b), Math.max(a, b)]
  return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)
}

/** Tudo o que o XP compra para esta ficha, com o custo de cada coisa. `ficha` é a original (com o histórico). */
export function opcoesDeXp(s: Sistema, ficha: Ficha, c: FichaCalc): OpcaoEvolucao[] {
  const x = regras(s).xp
  if (!x) return []
  const atual = comEvolucao(ficha)
  const r: OpcaoEvolucao[] = []
  const somar = (o: Omit<OpcaoEvolucao, 'custo'>, custo: number | undefined) => { if (custo !== undefined) r.push({ ...o, custo }) }

  for (const l of c.pericias) {
    const v = l.valor + (l.evoluido ?? 0) + (c.origem.pericias[l.id]?.valor ?? 0)
    somar({ grupo: 'pericia', subgrupo: '', tipo: 'pericia', alvo: l.id, nome: l.nome, muda: `${v} → ${v + 1}`, valor: 1,
            impede: impedeSubir(s, c, 'pericia', l.id) }, conta(x.pericia, { NOVO: v + 1 }))
  }
  for (const l of c.atributos) {
    // o valor do personagem: a caixa, a evolução, a origem e os bônus, sem o equipamento
    const v = l.valor + (l.evoluido ?? 0) + l.bonus + (c.origem.atributos[l.id]?.valor ?? 0)
    somar({ grupo: 'atributo', subgrupo: '', tipo: 'atributo', alvo: l.id, nome: l.nome, muda: `${v} → ${v + 1}`, valor: 1,
            impede: impedeSubir(s, c, 'atributo', l.id) }, conta(x.atributo, { NOVO: v + 1 }))
  }

  const maxPoder = s.regras_poderes?.maximo ?? 5
  const daCasa = (de?: string[]) => !!de?.some((o) => o === ficha.ficha.especie || o === ficha.ficha.subespecie || o === ficha.ficha.cultura)
  for (const p of s.poderes ?? []) {
    const nivel = poderDaFicha(atual.poderes?.[p.id]).nivel
    const casa = daCasa(p.de)
    if (!nivel) {
      // poder novo: só para quem o sistema deixa ter poderes, e sem os exclusivos de outra origem
      if (!daOrigem(ficha, s.regras_poderes?.origens) || (p.exclusivo && p.de?.length && !casa)) continue
      somar({ grupo: 'poder', subgrupo: '', tipo: 'poder', alvo: p.id, nome: p.nome, muda: casa ? 'novo, da sua origem' : 'novo, de fora da origem', valor: 1 },
            conta(casa ? x.poder_novo : x.poder_novo_fora ?? x.poder_novo, { NOVO: 1 }))
    } else {
      const teto = Math.min(maxPoder, p.niveis.length)
      somar({ grupo: 'poder', subgrupo: '', tipo: 'poder', alvo: p.id, nome: p.nome, muda: nivel >= teto ? `nível ${nivel}` : `nível ${nivel} → ${nivel + 1}`, valor: 1,
              ...(nivel >= teto ? { impede: 'Já está no nível máximo' } : {}) },
            conta(casa ? x.poder : x.poder_fora ?? x.poder, { NOVO: nivel + 1 }))
    }
  }

  const grupoDe = new Map((s.regras_tracos?.grupos ?? []).flatMap((g) => g.categorias.map((cat) => [cat, g.id] as const)))
  for (const t of s.tracos ?? []) {
    if ((t.custo === undefined && !t.custos_por_nivel?.length) || x.nao_compra?.includes(t.id)) continue
    const tem = atual.tracos_comprados?.[t.id]
    const g = (t.categoria && grupoDe.get(t.categoria)) || ''
    const porNivel = g ? x.grupos?.[g] : undefined
    if (tem !== undefined && tem < 0) {
      somar({ grupo: 'tirar', subgrupo: '', tipo: 'traco', alvo: t.id, nome: t.nome, muda: 'tirar', valor: 0 },
            conta(x.tirar_traco, { CUSTO: -tem }))
      continue
    }
    if (porNivel !== undefined) {
      // traço com níveis (ex.: Antecedentes): sobe um nível por vez
      if (tem === undefined && ((t.de?.length && !daCasa(t.de)) || (t.exceto?.length && daCasa(t.exceto)))) continue
      const custos = faixaCusto(t)
      const nivel = tem === undefined ? 0 : nivelDoTraco(t, tem) ?? 0
      const cheio = nivel >= custos.length
      somar({ grupo: 'traco', subgrupo: g, tipo: 'traco', alvo: t.id, nome: t.nome,
              muda: cheio ? `nível ${nivel}` : nivel ? `nível ${nivel} → ${nivel + 1}` : 'novo, nível 1',
              valor: custos[Math.min(nivel, custos.length - 1)], ...(cheio ? { impede: 'Já está no nível máximo' } : {}) },
            conta(porNivel, { NOVO: nivel + 1 }))
      continue
    }
    if (tem !== undefined || (t.de?.length && !daCasa(t.de)) || (t.exceto?.length && daCasa(t.exceto))) continue
    const custos = faixaCusto(t).filter((v) => v > 0)
    for (const v of custos)
      somar({ grupo: 'traco', subgrupo: g, tipo: 'traco', alvo: t.id, nome: t.nome, muda: custos.length > 1 ? `nova, ${v} pontos` : 'nova', valor: v },
            conta(x.traco, { CUSTO: v }))
  }
  return r
}

let seq = 0
const novoId = () => `${Date.now().toString(36)}${(seq++ % 1296).toString(36).padStart(2, '0')}${Math.floor(Math.random() * 1296).toString(36).padStart(2, '0')}`

/** Registra uma melhoria na ficha (muda a ficha recebida). Com XP, desconta o custo do contador. */
export function registrar(s: Sistema, f: Ficha, m: Omit<Melhoria, 'id' | 'quando'> & { quando?: number; id?: string }): Melhoria {
  const nova: Melhoria = { id: m.id ?? novoId(), quando: m.quando ?? Date.now(), tipo: m.tipo, alvo: m.alvo, valor: m.valor, meio: m.meio,
    ...(m.custo ? { custo: m.custo } : {}), ...(m.dias ? { dias: m.dias } : {}), ...(m.nota?.trim() ? { nota: m.nota.trim().slice(0, 200) } : {}) }
  if (nova.custo) mudarXp(s, f, -nova.custo)
  f.evolucao = [...(f.evolucao ?? []), nova]
  return nova
}

// ---- Crítico Natural numa mesa: o jogador pede, o Mestre confirma ----
const tirarPedido = (f: Ficha, id: string) => {
  const resto = (f.criticos ?? []).filter((x) => x.id !== id)
  if (resto.length) f.criticos = resto; else delete f.criticos
}
/** Guarda na ficha o pedido do ponto. Nada soma até o Mestre confirmar. */
export function pedirCritico(f: Ficha, tipo: CriticoPendente['tipo'], alvo: string): string {
  const id = novoId()
  f.criticos = [...(f.criticos ?? []), { id, quando: Date.now(), tipo, alvo }]
  return id
}
export const desistirDoCritico = tirarPedido
/** Confirma o ponto: sai dos pedidos e entra no histórico, com o mesmo id (confirmar duas vezes não soma em dobro). */
export function confirmarCritico(s: Sistema, f: Ficha, id: string): Melhoria | null {
  const p = f.criticos?.find((x) => x.id === id)
  const valor = regras(s).critico_natural
  tirarPedido(f, id)
  if (!p || !valor || f.evolucao?.some((m) => m.id === id)) return null
  return registrar(s, f, { id, tipo: p.tipo, alvo: p.alvo, valor, meio: 'critico' })
}

/** Soma (ou tira) XP do contador da ficha. */
export function mudarXp(s: Sistema, f: Ficha, quanto: number) {
  const id = regras(s).xp?.contador
  if (!id || !quanto) return
  const cs = ((f.estado ??= {}).contadores ??= {})
  const v = (cs[id] ?? 0) + quanto
  if (v) cs[id] = v; else delete cs[id]
}

/** Só a última melhoria de cada coisa pode ser desfeita: o custo das seguintes depende dela. */
export const podeDesfazer = (f: Ficha, m: Melhoria): boolean =>
  (f.evolucao ?? []).filter((x) => x.tipo === m.tipo && x.alvo === m.alvo).at(-1)?.id === m.id

/** Desfaz uma melhoria: tira do histórico e devolve o XP. */
export function desfazer(s: Sistema, f: Ficha, id: string): boolean {
  const m = f.evolucao?.find((x) => x.id === id)
  if (!m || !podeDesfazer(f, m)) return false
  const resto = f.evolucao!.filter((x) => x.id !== id)
  if (resto.length) f.evolucao = resto; else delete f.evolucao
  if (m.custo) mudarXp(s, f, m.custo)
  return true
}

/** O que a melhoria fez, em palavras (ex.: "Hacking +1", "Domínio +1 nível", "Aliados: novo"). */
export function descrever(s: Sistema, m: Melhoria): string {
  if (m.tipo === 'pericia') return `${s.pericias.find((p) => p.id === m.alvo)?.nome ?? m.alvo} +${m.valor}`
  if (m.tipo === 'atributo') return `${s.atributos.find((a) => a.sigla === m.alvo)?.nome ?? m.alvo} +${m.valor}`
  if (m.tipo === 'poder') return `${s.poderes?.find((p) => p.id === m.alvo)?.nome ?? m.alvo} +${m.valor} nível${m.valor === 1 ? '' : 's'}`
  const t = s.tracos?.find((x) => x.id === m.alvo)
  if (m.valor === 0) return `${t?.nome ?? m.alvo}: tirado`
  const n = t?.custos_por_nivel?.length ? nivelDoTraco(t, m.valor) : undefined
  return n ? `${t!.nome}: nível ${n}` : `${t?.nome ?? m.alvo}: novo`
}


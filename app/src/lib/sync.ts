// Sincronização das fichas com a conta na nuvem.
// Regra única: em cada ficha, a versão com "atualizada" mais nova vence.
// Esta parte é pura (sem rede), para poder ser testada.
import type { CriticoPendente, Ficha, Melhoria } from './motor/tipos'
import { NUVEM } from './nuvem/config'
import { anotarErro } from './relatos'

export { NUVEM }

type Estado = NonNullable<Ficha['estado']>

export interface FichaLocal {
  id: string
  atualizada: number
  dados: Ficha
  pendente?: boolean   // mudou neste aparelho e ainda não foi enviada
  /** Última versão vinda da nuvem: base para juntar mudanças feitas dos dois lados. */
  base?: { atualizada: number; estado?: Estado; evolucao?: string[]; criticos?: string[] }
  /** quando o Mestre da mesa mudou a ficha pela última vez (vem da nuvem) */
  mestreEm?: number
  /** até quando o dono já viu o aviso de que o Mestre mudou a ficha */
  mestreVisto?: number
}
export interface Apagada { id: string; atualizada: number }
export interface FichaRemota { id: string; atualizada: number; apagada: boolean; dados: Ficha | null; mestreEm?: number }

export interface Plano {
  fichas: FichaLocal[]          // como as fichas locais devem ficar
  enviar: FichaLocal[]          // mandar à nuvem (PUT)
  apagar: Apagada[]             // apagar na nuvem (DELETE)
}

/**
 * Junta mudanças de dano, agravado, energia, desgaste de armadura e contadores feitas dos dois lados desde a base.
 * Ex.: base 100 de dano; aqui virou 150 (+50); lá virou 400 (+300) → fica 450.
 */
export function mesclarEstado(base: Estado | undefined, aqui: Estado | undefined, la: Estado | undefined): Estado {
  const b = base ?? {}, a = aqui ?? {}, l = la ?? {}
  const r: Estado = {}
  for (const campo of ['dano', 'agravado', 'desgaste', 'contadores'] as const) {
    const membros = new Set([...Object.keys(b[campo] ?? {}), ...Object.keys(a[campo] ?? {}), ...Object.keys(l[campo] ?? {})])
    if (!membros.size && (campo === 'desgaste' || campo === 'contadores')) continue
    const m: Record<string, number> = {}
    for (const k of membros) {
      const v = (l[campo]?.[k] ?? 0) + (a[campo]?.[k] ?? 0) - (b[campo]?.[k] ?? 0)
      // contadores guardam a diferença do valor inicial e podem ser negativos
      if (campo === 'contadores' ? v !== 0 : v > 0) m[k] = v
    }
    r[campo] = m
  }
  // listas: vale a daqui se ela mudou desde a base; senão, a de lá
  for (const campo of ['consertos', 'intoxicacao'] as const) {
    const v = JSON.stringify(a[campo] ?? []) !== JSON.stringify(b[campo] ?? []) ? a[campo] : l[campo]
    if (v?.length) Object.assign(r, { [campo]: v })
  }
  r.energia_gasta = Math.max(0, (l.energia_gasta ?? 0) + (a.energia_gasta ?? 0) - (b.energia_gasta ?? 0))
  return r
}

/**
 * Junta os históricos de evolução dos dois lados: entra o que cada lado registrou desde a base e
 * sai o que um deles desfez. O XP gasto acompanha, porque os contadores também somam os dois lados.
 */
export const mesclarEvolucao = (base: string[] | undefined, aqui: Melhoria[] | undefined, la: Melhoria[] | undefined) => juntarPorId(base, aqui, la)
function juntarPorId<T extends { id: string; quando: number }>(base: string[] | undefined, aqui: T[] | undefined, la: T[] | undefined): T[] | undefined {
  const b = new Set(base ?? []), a = new Map((aqui ?? []).map((m) => [m.id, m])), l = new Map((la ?? []).map((m) => [m.id, m]))
  const r = [...new Map([...l, ...a]).values()].filter((m) => (a.has(m.id) && l.has(m.id)) || !b.has(m.id))
  return r.length ? r.sort((x, y) => x.quando - y.quando) : undefined
}
/** Os pedidos de Crítico Natural juntam como o histórico: o que um lado tirou (confirmou, recusou) sai dos dois. */
export const mesclarCriticos = (base: string[] | undefined, aqui: CriticoPendente[] | undefined, la: CriticoPendente[] | undefined) =>
  juntarPorId(base, aqui, la)
/** O que a sincronização guarda da última versão da nuvem, para juntar as mudanças depois. */
export const baseDe = (atualizada: number, d: Ficha): NonNullable<FichaLocal['base']> =>
  ({ atualizada, estado: d.estado, ...(d.evolucao?.length ? { evolucao: d.evolucao.map((m) => m.id) } : {}),
     ...(d.criticos?.length ? { criticos: d.criticos.map((m) => m.id) } : {}) })

const comBase = (r: FichaRemota): FichaLocal =>
  ({ id: r.id, atualizada: r.atualizada, dados: r.dados!, base: baseDe(r.atualizada, r.dados!) })

export function planejar(locais: FichaLocal[], apagadas: Apagada[], remotas: FichaRemota[]): Plano {
  const porId = new Map(locais.map((f) => [f.id, f]))
  const apagadaLocal = new Map(apagadas.map((a) => [a.id, a]))
  const enviar: FichaLocal[] = []
  const apagar: Apagada[] = []
  const vistas = new Set<string>()

  for (const r of remotas) {
    vistas.add(r.id)
    const l = porId.get(r.id)
    const a = apagadaLocal.get(r.id)
    if (a) {
      // apagada aqui: apaga lá também, a não ser que lá exista versão mais nova
      if (!r.apagada && r.atualizada > a.atualizada && r.dados) porId.set(r.id, comBase(r))
      else if (!r.apagada) apagar.push(a)
      continue
    }
    if (r.apagada) {
      if (l && l.pendente && l.atualizada > r.atualizada) enviar.push(l) // editada aqui depois de apagada lá
      else porId.delete(r.id)
      continue
    }
    if (!l) {
      porId.set(r.id, comBase(r))
    } else if (l.pendente && l.base && r.atualizada > l.base.atualizada && l.atualizada !== r.atualizada) {
      // mudou aqui e lá desde a última sincronização: junta.
      // O resto da ficha vem da versão mais nova; dano e energia somam os dois lados.
      const maisNova = l.atualizada > r.atualizada ? l.dados : r.dados!
      const dados: Ficha = { ...maisNova, estado: mesclarEstado(l.base.estado, l.dados.estado, r.dados!.estado) }
      const evolucao = mesclarEvolucao(l.base.evolucao, l.dados.evolucao, r.dados!.evolucao)
      if (evolucao) dados.evolucao = evolucao; else delete dados.evolucao
      const criticos = mesclarCriticos(l.base.criticos, l.dados.criticos, r.dados!.criticos)
      if (criticos) dados.criticos = criticos; else delete dados.criticos
      // o Mestre tirou a ficha da mesa enquanto ela mudava aqui: ela não volta sozinha
      if (r.mestreEm === r.atualizada && !r.dados!.ficha.mesa && dados.ficha.mesa) {
        const { mesa: _m, ...ficha } = dados.ficha
        dados.ficha = ficha
      }
      const junta: FichaLocal = { id: l.id, atualizada: Math.max(l.atualizada, r.atualizada) + 1, dados, pendente: true, base: l.base }
      porId.set(r.id, junta)
      enviar.push(junta)
    } else if (l.atualizada > r.atualizada) {
      enviar.push(l)
    } else if (r.atualizada > l.atualizada) {
      porId.set(r.id, comBase(r))
    } else if (l.pendente || !l.base) {
      porId.set(r.id, { ...l, pendente: false, base: baseDe(r.atualizada, r.dados!) })
    }
  }
  // o aviso de que o Mestre mudou a ficha passa pela sincronização, venha a versão de onde vier
  for (const r of remotas) {
    const f = porId.get(r.id)
    if (!f) continue
    const antes = locais.find((l) => l.id === r.id)
    const mestreEm = Math.max(r.mestreEm ?? 0, antes?.mestreEm ?? 0, f.mestreEm ?? 0)
    if (mestreEm || antes?.mestreVisto) porId.set(r.id, { ...f, ...(mestreEm ? { mestreEm } : {}), ...(antes?.mestreVisto ? { mestreVisto: antes.mestreVisto } : {}) })
  }
  // fichas que a nuvem ainda não conhece
  for (const l of porId.values()) if (!vistas.has(l.id)) enviar.push(l)

  // mantém a ordem local (mais recentes primeiro), com as novas da nuvem no topo
  const fichas = [...porId.values()].sort((x, y) => y.atualizada - x.atualizada)
  return { fichas, enviar, apagar }
}

// ---------------------------------------------------------------------
// Chamadas à nuvem
// ---------------------------------------------------------------------
/** servidor: sempre NUVEM (contas antigas guardavam o endereço de um servidor). */
export interface Conta { servidor: string; usuario: string; token: string; expira: number }

export class ErroServidor extends Error {
  constructor(public status: number, mensagem: string) { super(mensagem) }
}

/**
 * Todas as chamadas do app passam por aqui. As rotas são as do servidor antigo
 * (/api/fichas, /api/mesas…), atendidas dentro do app pelo Firebase (lib/nuvem).
 */
export async function chamar<T>(servidor: string, metodo: string, caminho: string,
                                corpo?: unknown, _token?: string): Promise<T> {
  if (servidor !== NUVEM)
    throw new ErroServidor(401, 'O SARP agora fica na nuvem. Entre de novo com o e-mail da sua conta.')
  const { chamarNuvem, ErroNuvem } = await import('./nuvem')
  try { return await chamarNuvem<T>(metodo, caminho, corpo) } catch (e) {
    // o que falhou fica anotado para um relato de problema (sem o corpo do pedido); ficar sem conexão, não
    const status = e instanceof ErroNuvem ? e.status : 500
    if (status) anotarErro(`${metodo} ${caminho.split('?')[0]} → ${status}: ${(e as Error).message}`)
    if (e instanceof ErroNuvem) throw new ErroServidor(e.status, e.message)
    throw e
  }
}

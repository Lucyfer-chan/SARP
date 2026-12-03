// Sincronização das fichas com o servidor da mesa.
// Regra única: em cada ficha, a versão com "atualizada" mais nova vence.
// Esta parte é pura (sem rede), para poder ser testada.
import type { Ficha } from './motor/tipos'
import { buscar } from './plataforma'
import { NUVEM } from './nuvem/config'

export { NUVEM }

type Estado = NonNullable<Ficha['estado']>

export interface FichaLocal {
  id: string
  atualizada: number
  dados: Ficha
  pendente?: boolean   // mudou neste aparelho e ainda não foi enviada
  /** Última versão vinda do servidor: base para juntar mudanças feitas dos dois lados. */
  base?: { atualizada: number; estado?: Estado }
}
export interface Apagada { id: string; atualizada: number }
export interface FichaRemota { id: string; atualizada: number; apagada: boolean; dados: Ficha | null }

export interface Plano {
  fichas: FichaLocal[]          // como as fichas locais devem ficar
  enviar: FichaLocal[]          // mandar ao servidor (PUT)
  apagar: Apagada[]             // apagar no servidor (DELETE)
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
  r.energia_gasta = Math.max(0, (l.energia_gasta ?? 0) + (a.energia_gasta ?? 0) - (b.energia_gasta ?? 0))
  return r
}

const comBase = (r: FichaRemota): FichaLocal =>
  ({ id: r.id, atualizada: r.atualizada, dados: r.dados!, base: { atualizada: r.atualizada, estado: r.dados!.estado } })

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
      const junta: FichaLocal = { id: l.id, atualizada: Math.max(l.atualizada, r.atualizada) + 1, dados, pendente: true, base: l.base }
      porId.set(r.id, junta)
      enviar.push(junta)
    } else if (l.atualizada > r.atualizada) {
      enviar.push(l)
    } else if (r.atualizada > l.atualizada) {
      porId.set(r.id, comBase(r))
    } else if (l.pendente || !l.base) {
      porId.set(r.id, { ...l, pendente: false, base: { atualizada: r.atualizada, estado: r.dados!.estado } })
    }
  }
  // fichas que o servidor ainda não conhece
  for (const l of porId.values()) if (!vistas.has(l.id)) enviar.push(l)

  // mantém a ordem local (mais recentes primeiro), com as novas do servidor no topo
  const fichas = [...porId.values()].sort((x, y) => y.atualizada - x.atualizada)
  return { fichas, enviar, apagar }
}

// ---------------------------------------------------------------------
// Cliente HTTP
// ---------------------------------------------------------------------
export interface Conta { servidor: string; usuario: string; token: string; expira: number }

export class ErroServidor extends Error {
  constructor(public status: number, mensagem: string) { super(mensagem) }
}

/**
 * Arruma o endereço do servidor digitado pela pessoa.
 * "192.168.0.10:2277" vira "http://192.168.0.10:2277". Sem o http://, o app
 * instalado trataria o endereço como um caminho dentro dele mesmo.
 */
export function normalizarServidor(endereco: string): string {
  let s = endereco.trim().replace(/\s+/g, '').replace(/\/+$/, '')
  if (!s || s === NUVEM) return s
  if (!/^https?:\/\//i.test(s)) s = 'http://' + s.replace(/^\/+/, '')
  return s
}

const NAO_E_SARP = 'Esse endereço não respondeu como um servidor do SARP. Confira o endereço que o servidor mostra ao ligar (ex.: http://192.168.0.10:2277).'

export async function chamar<T>(servidor: string, metodo: string, caminho: string,
                                corpo?: unknown, token?: string): Promise<T> {
  // SARP na nuvem: as mesmas rotas, atendidas dentro do app pelo Firestore
  if (servidor === NUVEM) {
    const { chamarNuvem, ErroNuvem } = await import('./nuvem')
    try { return await chamarNuvem<T>(metodo, caminho, corpo) } catch (e) {
      if (e instanceof ErroNuvem) throw new ErroServidor(e.status, e.message)
      throw e
    }
  }
  const base = normalizarServidor(servidor)
  let url: URL
  try { url = new URL(base + caminho) } catch { throw new ErroServidor(0, NAO_E_SARP) }
  let r: Response
  try {
    r = await buscar(url.href, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    })
  } catch {
    throw new ErroServidor(0, 'Não foi possível falar com o servidor. Confira o endereço, se ele está ligado e se o aparelho está na mesma rede.')
  }
  const texto = await r.text().catch(() => '')
  let json: unknown = undefined
  try { json = texto ? JSON.parse(texto) : undefined } catch { /* não é JSON */ }
  if (!r.ok) {
    const msg = (json as { erro?: string } | undefined)?.erro
    if (msg) throw new ErroServidor(r.status, msg)
    throw new ErroServidor(r.status, r.status === 404 || r.status === 405 ? NAO_E_SARP : `O servidor respondeu com erro ${r.status}.`)
  }
  // Resposta 200 que não é JSON (ex.: uma página HTML): não é o servidor do SARP.
  if (json === undefined || json === null || typeof json !== 'object') throw new ErroServidor(r.status, NAO_E_SARP)
  return json as T
}

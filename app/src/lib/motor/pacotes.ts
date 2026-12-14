// Carregar e mesclar pacotes. Mesmas regras do ferramentas/sarp.py.
import type { Pacote, Sistema } from './tipos'

type Obj = Record<string, unknown>
const ehObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)
const ehListaComId = (x: unknown): x is Obj[] =>
  Array.isArray(x) && x.every((i) => ehObj(i) && 'id' in i)

/**
 * Regras de herança:
 * - mapas: mescla chave por chave (o novo vence);
 * - listas de objetos com 'id': mescla por id; item com 'remover: true' sai;
 * - qualquer outra coisa: o novo substitui o antigo.
 */
export function mesclar(base: unknown, novo: unknown): unknown {
  if (ehObj(base) && ehObj(novo)) {
    const r: Obj = { ...base }
    for (const [k, v] of Object.entries(novo)) r[k] = k in base ? mesclar(base[k], v) : v
    return r
  }
  if (ehListaComId(base) && ehListaComId(novo)) {
    const r = new Map<unknown, Obj>(base.map((x) => [x.id, x]))
    for (const x of novo) {
      if (x.remover) r.delete(x.id)
      else if (r.has(x.id)) r.set(x.id, mesclar(r.get(x.id), x) as Obj)
      else r.set(x.id, x)
    }
    return [...r.values()]
  }
  return novo
}

function semMeta(p: Pacote): Obj {
  const { pacote: _ignorado, ...resto } = p
  return resto
}

/** Devolve o sistema completo de um pacote: Core + módulos + cenário. */
export function resolver(pid: string, catalogo: Map<string, Pacote>, visto: string[] = []): Sistema {
  if (visto.includes(pid)) throw new Error(`Herança circular: ${[...visto, pid].join(' → ')}`)
  const p = catalogo.get(pid)
  if (!p) throw new Error(`Pacote não encontrado: ${pid}`)
  const meta = p.pacote
  const pai = meta.herda ?? meta.requer
  let sistema: unknown = pai ? resolver(pai, catalogo, [...visto, pid]) : {}
  for (const mod of meta.modulos ?? []) {
    const m = catalogo.get(mod)
    if (!m) throw new Error(`Módulo não encontrado: ${mod}`)
    sistema = mesclar(sistema, semMeta(m))
  }
  sistema = mesclar(sistema, semMeta(p))
  // Os assets (NPCs prontos, depois mapas) são de cada pacote: os do pai não passam para o filho,
  // os módulos do pacote somam os deles, e cada um leva o id do pacote de onde veio.
  let assets: unknown = {}
  for (const mod of meta.modulos ?? []) assets = mesclar(assets, assetsProprios(catalogo.get(mod)!))
  assets = mesclar(assets, assetsProprios(p))
  return { ...(sistema as Obj), assets, pacote: meta } as Sistema
}

/** Os assets escritos no próprio pacote, cada um marcado com o pacote de origem. */
function assetsProprios(p: Pacote): Obj {
  const a = p.assets
  if (!ehObj(a)) return {}
  const r: Obj = {}
  for (const [tipo, lista] of Object.entries(a))
    r[tipo] = Array.isArray(lista) ? lista.map((x) => (ehObj(x) ? { ...x, origem: p.pacote.id } : x)) : lista
  return r
}

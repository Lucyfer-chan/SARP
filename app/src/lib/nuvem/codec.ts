// O Firestore não guarda lista dentro de lista ([[1, 2], [3]]) nem chaves vazias.
// Antes de gravar, cada lista que está dentro de outra vira {$lista: [...]} e cada chave
// vazia vira "$vazia"; ao ler, volta ao normal. O resto passa igual, para as regras
// conseguirem ler campos como dados.ficha.sistema e dados.estado.
const LISTA = '$lista'
const VAZIA = '$vazia'

export function paraFirestore(v: unknown, dentroDeLista = false): unknown {
  if (Array.isArray(v)) {
    const l = v.map((x) => paraFirestore(x, true))
    return dentroDeLista ? { [LISTA]: l } : l
  }
  if (v && typeof v === 'object') {
    const o: Record<string, unknown> = {}
    for (const [k, x] of Object.entries(v)) if (x !== undefined) o[k === '' ? VAZIA : k] = paraFirestore(x)
    return o
  }
  return v
}

export function deFirestore(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(deFirestore)
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    const chaves = Object.keys(o)
    if (chaves.length === 1 && chaves[0] === LISTA && Array.isArray(o[LISTA])) return deFirestore(o[LISTA])
    const r: Record<string, unknown> = {}
    for (const k of chaves) r[k === VAZIA ? '' : k] = deFirestore(o[k])
    return r
  }
  return v
}

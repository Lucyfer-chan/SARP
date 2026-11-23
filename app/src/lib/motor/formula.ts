// Avaliador de fórmulas: números, siglas de atributo, + - * /, parênteses
// e as funções min, max, arred_cima, arred_baixo. Nada além disso é aceito.

const FUNCOES: Record<string, (...a: number[]) => number> = {
  min: Math.min,
  max: Math.max,
  arred_cima: Math.ceil,
  arred_baixo: Math.floor,
}

export function avaliar(formula: string, vars: Record<string, number>): number {
  const tokens = String(formula).match(/\d+(?:\.\d+)?|[A-Za-z_][A-Za-z_0-9]*|[-+*/(),]/g) ?? []
  if (tokens.join('') !== String(formula).replace(/\s+/g, ''))
    throw new Error(`caractere não permitido em '${formula}'`)
  let i = 0
  const ver = () => tokens[i]
  const comer = (t?: string) => {
    const x = tokens[i++]
    if (t !== undefined && x !== t) throw new Error(`esperava '${t}' em '${formula}'`)
    return x
  }
  // expr := termo (('+'|'-') termo)*
  const expr = (): number => {
    let v = termo()
    while (ver() === '+' || ver() === '-') v = comer() === '+' ? v + termo() : v - termo()
    return v
  }
  // termo := fator (('*'|'/') fator)*
  const termo = (): number => {
    let v = fator()
    while (ver() === '*' || ver() === '/') v = comer() === '*' ? v * fator() : v / fator()
    return v
  }
  const fator = (): number => {
    const t = comer()
    if (t === undefined) throw new Error(`fórmula incompleta: '${formula}'`)
    if (t === '-') return -fator()
    if (t === '(') { const v = expr(); comer(')'); return v }
    if (/^\d/.test(t)) return parseFloat(t)
    if (ver() === '(') {
      const f = FUNCOES[t]
      if (!f) throw new Error(`função desconhecida '${t}' em '${formula}'`)
      comer('(')
      const args = [expr()]
      while (ver() === ',') { comer(','); args.push(expr()) }
      comer(')')
      return f(...args)
    }
    if (!(t in vars)) throw new Error(`variável desconhecida '${t}' em '${formula}'`)
    return vars[t]
  }
  const v = expr()
  if (i !== tokens.length) throw new Error(`sobrou texto em '${formula}'`)
  return v
}

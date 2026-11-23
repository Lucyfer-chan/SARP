// Validação de um sistema. Mesmas checagens do ferramentas/sarp.py.
import { GRAUS_LIMIAR } from './acerto'
import { avaliar } from './formula'
import { modelosNpc } from './npc'
import type { Sistema } from './tipos'

export function validar(s: Sistema): { erros: string[]; avisos: string[] } {
  const erros: string[] = []
  const avisos: string[] = []
  const siglas = new Set(s.atributos.map((a) => a.sigla))

  let esperado = s.teste.nivel_minimo
  for (const f of s.tabela_acerto.faixas) {
    if (f.de !== esperado) erros.push(`Tabela: esperava faixa começando em ${esperado}, achei ${f.de}`)
    const lim = [f.catastrofica_ate, ...GRAUS_LIMIAR.map((g) => f[g])]
    if (lim.some((v, i) => i > 0 && v <= lim[i - 1]))
      erros.push(`Tabela: limiares fora de ordem nos níveis ${f.de}-${f.ate}: ${lim.join(', ')}`)
    esperado = f.ate + 1
  }
  if (esperado - 1 !== s.teste.nivel_maximo)
    erros.push(`Tabela termina em ${esperado - 1}, não em ${s.teste.nivel_maximo}`)

  const teste = Object.fromEntries([...siglas].map((x) => [x, 10]))
  for (const d of s.derivados ?? []) {
    try { avaliar(d.formula, teste) } catch (e) { erros.push(`Derivado ${d.id}: ${(e as Error).message}`) }
  }

  for (const an of s.anatomias ?? []) {
    const n = parseInt(an.dado_localizacao.replace(/^d/, ''), 10)
    const faces = an.membros.flatMap((m) => m.localizacao).sort((a, b) => a - b)
    if (faces.join(',') !== Array.from({ length: n }, (_, i) => i + 1).join(','))
      erros.push(`Anatomia ${an.id}: faces ${faces.join(',')} não cobrem 1..${n}`)
  }

  const padrao = s.criacao.pontos_especie
  for (const esp of s.especies ?? []) {
    const alvo = esp.pontos_especie ?? padrao
    for (const sub of esp.subespecies?.length ? esp.subespecies : [esp]) {
      const b = sub.bonus ?? {}
      const fora = Object.keys(b).filter((k) => !siglas.has(k))
      if (fora.length) erros.push(`Espécie ${sub.id}: siglas desconhecidas ${fora.join(', ')}`)
      const soma = Object.values(b).reduce((a, v) => a + v, 0)
      if (soma !== alvo) erros.push(`Espécie ${sub.id}: bônus soma ${soma}, esperado ${alvo}`)
    }
  }

  const tiposDano = new Set(s.tipos_dano.map((t) => t.id))
  const membros = new Set((s.anatomias ?? []).flatMap((a) => a.membros.map((m) => m.id)))
  for (const it of s.itens ?? []) {
    const permitidos = new Set([...s.esquema_itens.comum, 'id', 'tipo', ...(s.esquema_itens[it.tipo ?? ''] ?? [])])
    const extras = Object.keys(it).filter((k) => !permitidos.has(k))
    if (extras.length) avisos.push(`Item ${it.id}: campos fora do esquema ${extras.sort().join(', ')}`)
    if (it.tipo_dano && !tiposDano.has(it.tipo_dano)) erros.push(`Item ${it.id}: tipo de dano '${it.tipo_dano}' não existe`)
    for (const t of Object.keys(it.resistencia ?? {}))
      if (!tiposDano.has(t)) erros.push(`Item ${it.id}: resistência a '${t}' não existe`)
    for (const m of it.membros ?? []) if (!membros.has(m)) erros.push(`Item ${it.id}: membro '${m}' não existe`)
  }

  const pericias = new Set(s.pericias.map((p) => p.id))
  const itens = new Set((s.itens ?? []).map((i) => i.id))
  for (const mo of modelosNpc(s)) {
    for (const x of mo.atributos ?? []) if (!siglas.has(x)) avisos.push(`Modelo de NPC ${mo.id}: atributo '${x}' não existe`)
    for (const x of mo.pericias ?? []) if (!pericias.has(x)) avisos.push(`Modelo de NPC ${mo.id}: perícia '${x}' não existe`)
    for (const x of mo.itens ?? []) if (!itens.has(x)) avisos.push(`Modelo de NPC ${mo.id}: item '${x}' não existe`)
  }
  return { erros, avisos }
}

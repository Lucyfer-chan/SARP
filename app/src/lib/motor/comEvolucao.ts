// A ficha como ela está hoje: os pontos da criação mais as melhorias de ficha.evolucao.
// Fica à parte de evolucao.ts porque o cálculo da ficha (ficha.ts) também usa.
import { poderDaFicha, type Ficha } from './tipos'

export function comEvolucao(f: Ficha): Ficha {
  if (!f.evolucao?.length) return f
  const r: Ficha = { ...f, atributos: { ...f.atributos }, pericias: { ...f.pericias }, poderes: { ...f.poderes },
                     tracos_comprados: { ...f.tracos_comprados } }
  for (const m of f.evolucao) {
    if (m.tipo === 'atributo') r.atributos[m.alvo] = (r.atributos[m.alvo] ?? 0) + m.valor
    else if (m.tipo === 'pericia') r.pericias![m.alvo] = (r.pericias![m.alvo] ?? 0) + m.valor
    else if (m.tipo === 'poder') {
      const p = poderDaFicha(r.poderes![m.alvo])
      r.poderes![m.alvo] = p.caminho ? { ...p, nivel: p.nivel + m.valor } : p.nivel + m.valor
    } else if (m.valor === 0) delete r.tracos_comprados![m.alvo]
    else r.tracos_comprados![m.alvo] = m.valor      // o valor é o custo que passa a valer na ficha
  }
  return r
}

// A ficha em PDF, para imprimir ou jogar sem o app: A4, em preto e branco, com os limiares de cada
// teste ao lado do total (não precisa da Tabela de Acerto) e espaço para anotar dano e gastos.
// O PDF é desenhado aqui mesmo, sem internet, e sai igual no site, no computador e no Android.
import type { jsPDF as JsPDF } from 'jspdf'
import { GRAUS_LIMIAR, nomeGrau } from './motor/acerto'
import type { FichaCalc, Linha } from './motor/ficha'
import { resumoOrigem } from './motor/origem'
import { ataquesDaFicha, nivelDoTraco } from './motor/ficha'
import { custoDoAtaque } from './motor/ataque'
import { comEvolucao } from './motor/comEvolucao'
import type { Ficha, Sistema } from './motor/tipos'

const L = 210, A = 297, M = 13          // A4 em mm e a margem
const TINTA = 25, CINZA = 105, FIO = 190, FUNDO = 238

/** As fontes do PDF só têm letras latinas: troca o que elas não têm por algo legível. */
export function paraPdf(t: string): string {
  return t.replace(/[\u2212\u2010\u2011]/g, '-').replace(/[→⟶]/g, '->').replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/≠/g, '!=')
    .replace(/[✓✔]/g, 'x').replace(/\u00a0|\u202f|\u2009/g, ' ')
    .replace(/[Α-Ωα-ω]/g, (c) => GREGAS[c.toUpperCase()] ?? '?')
    .normalize('NFC').replace(/[^\n\u0020-\u007e\u00a1-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2026\u2022\u20ac]/gu, '')
}
const GREGAS: Record<string, string> = { Α: 'Alfa ', Β: 'Beta ', Γ: 'Gama ', Δ: 'Delta ', Ε: 'Épsilon ', Σ: 'Sigma ', Ω: 'Ômega ' }
const num = (v: number) => (Math.round(v * 10) / 10).toLocaleString('pt-BR')

export interface OpcoesPdf {
  jogador?: string
  /** o retrato em JPEG (data URL), se houver */
  retrato?: string | null
  /** com as descrições dos traços e poderes (mais páginas) */
  descricoes?: boolean
}

export async function gerarFichaPdf(s: Sistema, f: Ficha, c: FichaCalc, op: OpcoesPdf = {}): Promise<ArrayBuffer> {
  const { jsPDF } = await import('jspdf')
  const d: JsPDF = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
  const nome = f.ficha.nome || 'Sem nome'
  d.setProperties({ title: paraPdf(`${nome} - ficha`), subject: paraPdf(s.pacote.nome), creator: 'SARP' })

  const fonte = (tam: number, estilo: 'normal' | 'bold' | 'italic' = 'normal', cor = TINTA) => { d.setFont('helvetica', estilo); d.setFontSize(tam); d.setTextColor(cor) }
  const escrever = (t: string, x: number, y: number, o?: Parameters<JsPDF['text']>[3]) => d.text(paraPdf(t), x, y, o)
  /** corta o texto para caber na largura, com reticências */
  const caber = (t: string, larg: number) => {
    let r = paraPdf(t)
    if (d.getTextWidth(r) <= larg) return r
    while (r.length > 1 && d.getTextWidth(r + '…') > larg) r = r.slice(0, -1)
    return r.trimEnd() + '…'
  }
  let y = M
  const novaPagina = () => {
    d.addPage(); y = M
    fonte(9, 'bold', CINZA); escrever(caber(nome, 120), M, y + 2)
    y += 8
  }
  const garantir = (alt: number) => { if (y + alt > A - M - 5) novaPagina() }
  const titulo = (t: string, x: number, larg: number, yy: number, nota = '') => {
    fonte(11, 'bold'); escrever(t, x, yy + 4)
    if (nota) { const lt = d.getTextWidth(paraPdf(t)); fonte(8, 'normal', CINZA); escrever(nota, x + lt + 2.5, yy + 4) }
    d.setDrawColor(TINTA); d.setLineWidth(0.4); d.line(x, yy + 5.4, x + larg, yy + 5.4)
    return yy + 7
  }

  // ---- cabeçalho ----
  let xNome = M
  if (op.retrato) {
    try { d.addImage(op.retrato, 'JPEG', M, y, 24, 24); xNome = M + 28 } catch { /* sem o retrato */ }
  }
  const direita = 58
  fonte(20, 'bold'); escrever(caber(nome, L - M - xNome - direita), xNome, y + 7)
  fonte(10, 'normal'); escrever(caber([s.pacote.nome, resumoOrigem(c.origem)].filter(Boolean).join(' · '), L - M - xNome - direita), xNome, y + 13)
  const dados = [f.ficha.povo, c.criacao.geracao && `${s.geracoes?.rotulo ?? 'Geração'} ${c.criacao.geracao.nome}`, f.ficha.idade && `${f.ficha.idade}${/^\d+$/.test(f.ficha.idade) ? ' anos' : ''}`, f.ficha.altura && `${f.ficha.altura} cm`,
    f.ficha.pele && `pele ${f.ficha.pele}`, f.ficha.olhos && `olhos ${f.ficha.olhos}`, f.ficha.cabelo && `cabelo ${f.ficha.cabelo}`].filter(Boolean).join(' · ')
  if (dados) { fonte(9, 'normal', CINZA); escrever(caber(dados, L - M - xNome), xNome, y + 18.5) }
  fonte(9, 'normal', CINZA)
  escrever(op.jogador ? caber(`Jogador: ${op.jogador}`, direita - 4) : 'Jogador: ______________________', L - M, y + 7, { align: 'right' })
  y += op.retrato && xNome > M ? 28 : dados ? 23 : 18

  // ---- duas colunas: à esquerda atributos, energia, saúde e contadores; à direita, perícias ----
  const vao = 7, col = (L - 2 * M - vao) / 2, x1 = M, x2 = M + col + vao
  const GRAUS_CURTO: Record<string, string> = { parcial: 'Par', moderado: 'Mod', sucesso: 'Suc', excepcional: 'Exc', critico: 'Crí' }
  const wLim = 7.2, wTot = 9
  const testes = (rotulo: string, linhas: Linha[], x: number, yy: number, alt: number) => {
    yy = titulo(rotulo, x, col, yy)
    const xLim = (i: number) => x + col - wLim * (GRAUS_LIMIAR.length - i) + wLim / 2
    const xTot = x + col - wLim * GRAUS_LIMIAR.length - wTot / 2 - 1
    fonte(7.5, 'normal', CINZA)
    escrever('Total', xTot, yy + 2, { align: 'center' })
    GRAUS_LIMIAR.forEach((g, i) => escrever(GRAUS_CURTO[g] ?? g.slice(0, 3), xLim(i), yy + 2, { align: 'center' }))
    yy += 3.2
    linhas.forEach((l, k) => {
      if (k % 2 === 0) { d.setFillColor(FUNDO, FUNDO, FUNDO); d.rect(x, yy, col, alt, 'F') }
      const base = yy + alt / 2 + 1.2
      fonte(9.5, 'normal'); escrever(caber(l.nome, col - wLim * GRAUS_LIMIAR.length - wTot - 3), x + 1, base)
      fonte(10.5, 'bold'); escrever(String(l.total), xTot, base, { align: 'center' })
      fonte(8.5, 'normal'); l.limiares.forEach((v, i) => escrever(String(v), xLim(i), base, { align: 'center' }))
      yy += alt
    })
    return yy
  }
  const topo = y
  let ye = testes('Atributos', c.atributos, x1, topo, 5.2) + 4

  ye = titulo('Energia', x1, col, ye)
  fonte(10, 'normal')
  escrever(`Máxima ${num(c.energia.maxima)}  ·  Inicial ${num(c.energia.inicial)}  ·  +${num(c.energia.porTurno)} por turno`, x1 + 1, ye + 3.5)
  d.setDrawColor(FIO); d.setLineWidth(0.25); d.rect(x1, ye + 5.5, col, 8)
  fonte(7.5, 'normal', CINZA); escrever('Gasta agora', x1 + 1.2, ye + 8.3)
  ye += 17

  if (c.saude.length) {
    ye = titulo('Saúde', x1, col, ye, 'anote o dano ao lado')
    for (const m of c.saude) {
      fonte(9.5, 'normal'); escrever(caber(m.nome, 33), x1 + 1, ye + 4)
      fonte(10.5, 'bold'); escrever(num(m.base), x1 + 46, ye + 4, { align: 'right' })
      d.setDrawColor(FIO); d.rect(x1 + 49, ye + 0.2, col - 49, 5.2)
      ye += 6
    }
    ye += 3
  }
  if (c.contadores.length) {
    ye = titulo('Contadores', x1, col, ye)
    for (const k of c.contadores) {
      fonte(9.5, 'normal'); escrever(caber(k.contador.nome, 33), x1 + 1, ye + 4)
      fonte(8.5, 'normal', CINZA); escrever(Number.isFinite(k.max) ? `${num(k.min)} a ${num(k.max)}` : '', x1 + 46, ye + 4, { align: 'right' })
      d.setDrawColor(FIO); d.rect(x1 + 49, ye + 0.2, col - 49, 5.2)
      fonte(8.5, 'normal', CINZA); escrever(`agora ${num(k.atual)}`, x1 + 50.2, ye + 3.8)
      ye += 6
    }
    ye += 3
  }

  const yd = testes('Perícias', c.pericias, x2, topo, c.pericias.length > 34 ? 4.6 : 5.2) + 1
  fonte(7.5, 'normal', CINZA)
  const legenda = d.splitTextToSize(paraPdf(`Ao lado do total, o menor d20 para cada grau: ${GRAUS_LIMIAR.map((g) => nomeGrau(s, g).replace('Sucesso ', '')).join(', ')}.`), col) as string[]
  legenda.forEach((l, i) => d.text(l, x2, yd + 2.5 + i * 3.2))
  y = Math.max(ye, yd + 4 + legenda.length * 3.2)

  // ---- daqui para baixo, na largura toda ----
  const larg = L - 2 * M
  /** tabela simples: a primeira coluna estica; as outras têm largura fixa */
  const tabela = (rot: string, cab: [string, number][], linhas: string[][], nota = '') => {
    if (!linhas.length) return
    garantir(20)
    y = titulo(rot, M, larg, y, nota)
    const fixas = cab.slice(1).reduce((a, [, w]) => a + w, 0)
    const larguras = [larg - fixas, ...cab.slice(1).map(([, w]) => w)]
    const xs = larguras.map((_, i) => M + larguras.slice(0, i).reduce((a, b) => a + b, 0))
    const cabecalho = () => { fonte(7.5, 'normal', CINZA); cab.forEach(([t], i) => escrever(t, xs[i] + 1, y + 2)); y += 3.2 }
    cabecalho()
    linhas.forEach((l, k) => {
      if (y + 5.2 > A - M - 5) { novaPagina(); cabecalho() }
      if (k % 2 === 0) { d.setFillColor(FUNDO, FUNDO, FUNDO); d.rect(M, y, larg, 5.2, 'F') }
      l.forEach((t, i) => { fonte(9.5, i ? 'normal' : 'bold'); escrever(caber(t, larguras[i] - 2), xs[i] + 1, y + 3.8) })
      y += 5.2
    })
    y += 4
  }
  const nomeDano = (id?: string) => s.tipos_dano.find((t) => t.id === id)?.nome ?? ''
  tabela('Armas', [['', 0], ['Energia', 15], ['Alcance', 26], ...GRAUS_LIMIAR.map((g): [string, number] => [GRAUS_CURTO[g] ?? g, 12]), ['Dano', 27]],
    ataquesDaFicha(c).map((a) => [a.item.nome, String(custoDoAtaque(s, a.item)),
      a.item.alcance_efetivo_m ? `${num(a.item.alcance_efetivo_m)}${a.item.alcance_maximo_m ? ` a ${num(a.item.alcance_maximo_m)}` : ''} m` : a.item.alcance_m ? `${num(a.item.alcance_m)} m` : 'corpo a corpo',
      ...a.porGrau.map(String), nomeDano(a.item.tipo_dano)]), 'dano por grau')
  tabela('Armaduras', [['', 0], ['Durabilidade', 24], ['Absorve até', 22], ['Protege', 80]],
    c.armaduras.map((a) => [a.item.nome, String(a.durabilidade), `${Math.round(a.teto * 100)}%`,
      (a.item.membros ?? []).map((m) => c.anatomia?.membros.find((x) => x.id === m)?.nome ?? m).join(', ')]))

  /** um item com nome em negrito e o texto embaixo, quebrado em linhas */
  const bloco = (nomeItem: string, lado: string, texto?: string) => {
    fonte(9.5, 'normal')
    const ls = texto?.trim() ? (d.splitTextToSize(paraPdf(texto.trim()), larg - 3) as string[]) : []
    garantir(Math.min(5 + ls.length * 4.1, 26))
    fonte(10, 'bold'); escrever(caber(nomeItem, larg - 40), M + 1, y + 3.6)
    const w = d.getTextWidth(caber(nomeItem, larg - 40))
    if (lado) { fonte(8.5, 'normal', CINZA); escrever(caber(lado, larg - w - 6), M + 3.5 + w, y + 3.6) }
    y += 4.9
    fonte(9.5, 'normal')
    for (const l of ls) { if (y + 4.1 > A - M - 5) { novaPagina(); fonte(9.5, 'normal') } d.text(l, M + 1, y + 3); y += 4.1 }
    y += 1.4
  }
  if (c.poderes.length) {
    garantir(36); y = titulo(s.regras_poderes?.nome ?? 'Poderes', M, larg, y)
    for (const p of c.poderes) {
      const per = p.pericia ? c.pericias.find((x) => x.id === p.pericia) : undefined
      const lado = [`nível ${p.nivel}`, p.caminho?.nome, per && `testa ${per.nome} ${per.total}`].filter(Boolean).join(' · ')
      bloco(p.poder.nome, lado, op.descricoes === false ? p.niveis.map((n) => n.nome).join(', ')
        : p.niveis.map((n) => `${n.nivel}. ${n.nome}${n.energia !== undefined ? ` (${n.energia} de Energia)` : ''}: ${n.efeito ?? ''}`).join('\n'))
    }
    y += 2
  }
  const hoje = comEvolucao(f)
  if (c.origem.tracos.length) {
    garantir(36); y = titulo('Traços', M, larg, y)
    const lado = (id: string, de: string) => {
      const custo = hoje.tracos_comprados?.[id]
      const t = s.tracos?.find((x) => x.id === id)
      return t?.custos_por_nivel?.length && custo !== undefined ? `nível ${nivelDoTraco(t, custo) ?? '?'}` : de === 'Comprado' ? t?.categoria ?? '' : de
    }
    if (op.descricoes === false) {
      fonte(9.5, 'normal')
      const ls = d.splitTextToSize(paraPdf(c.origem.tracos.map((t) => { const l = lado(t.traco.id, t.de); return t.traco.nome + (l.startsWith('nível') ? ` (${l})` : '') }).join(', ')), larg - 2) as string[]
      for (const l of ls) { garantir(4.3); fonte(9.5, 'normal'); d.text(l, M + 1, y + 3); y += 4.3 }
      y += 3
    } else for (const t of c.origem.tracos) bloco(t.traco.nome, lado(t.traco.id, t.de), t.traco.descricao)
    y += 2
  }
  const linguas = c.origem.linguas.map((l) => (typeof l === 'string' ? l : (l as { nome?: string; id: string }).nome ?? (l as { id: string }).id)).map((x) => s.linguas?.find((l) => l.id === x)?.nome ?? x)
  if (linguas.length) {
    garantir(16); y = titulo('Línguas', M, larg, y)
    fonte(9.5, 'normal'); for (const l of d.splitTextToSize(paraPdf(linguas.join(', ')), larg - 2) as string[]) { d.text(l, M + 1, y + 3); y += 4.3 }
    y += 4
  }

  const itens = new Map([...(s.itens ?? []), ...(f.itens_proprios ?? [])].map((i) => [i.id, i]))
  const dinheiro = Object.entries(f.dinheiro ?? {}).filter(([, v]) => v).map(([u, v]) => `${num(v)} ${u}`).join(', ')
  tabela('Equipamento', [['', 0], ['Quantos', 16], ['Peso (kg)', 18], ['Onde', 28]], (f.equipamento ?? []).map((e) => {
    const it = itens.get(e.item)
    return [it?.nome ?? e.item, String(e.quantidade ?? 1), it?.peso_kg ? num(it.peso_kg * (e.quantidade ?? 1)) : '-', e.guardado ? 'guardado' : e.equipado ? 'equipado' : 'carrega']
  }), [c.carga.limite > 0 ? `${num(c.pesoTotal)} de ${num(c.carga.limite)} kg` : '', dinheiro].filter(Boolean).join(' · '))

  if (f.anotacoes?.trim()) { garantir(36); y = titulo('Anotações', M, larg, y); bloco('', '', f.anotacoes) }
  // o resto da última página vira espaço para escrever
  if (A - M - 8 - y > 30) {
    y = titulo('Para anotar', M, larg, y)
    d.setDrawColor(FIO); d.setLineWidth(0.2)
    for (let yy = y + 7; yy < A - M - 7; yy += 7.5) d.line(M, yy, L - M, yy)
  }

  const n = d.getNumberOfPages()
  for (let i = 1; i <= n; i++) {
    d.setPage(i); fonte(7.5, 'normal', CINZA)
    escrever(`${s.pacote.nome} ${s.pacote.versao ?? ''}`.trim(), M, A - M + 3)
    escrever(`${i} de ${n}`, L - M, A - M + 3, { align: 'right' })
  }
  return d.output('arraybuffer')
}

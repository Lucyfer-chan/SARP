// Origem do personagem em camadas: espécie (o corpo) → cultura (a criação) → posição
// (o lugar na sociedade), mais os traços que elas dão. Cada camada é uma "concessão":
// bônus de atributo, bônus de perícia, traços, línguas, membros extras e escolhas.
// Mesmas contas do ferramentas/sarp.py.
import type { Concessao, Escolha, Ficha, Lingua, Membro, PontosPericia, Sistema, Traco } from './tipos'

export interface Fonte {
  chave: string          // usada nas escolhas da ficha: "<chave>/<id da escolha>"
  nome: string           // para mostrar de onde veio
  c: Concessao
}

/** Pontos de perícia de uma camada (cultura, antecedente) e como o jogador os distribuiu. */
export interface PoolPericia {
  chave: string; fonte: string; regra: PontosPericia
  distribuidos: Record<string, number>
  gastos: number; fora: number     // fora = pontos em perícias fora da lista
  restantes: number; erro?: string
}
/** Bônus de perícia que só vale sob uma condição (traits). */
export interface Condicional { pericia: string; valor: number; traco: Traco; de: string }

export interface EscolhaPendente { chave: string; fonte: string; escolha: Escolha; opcoes: string[]; feitas: string[] }

/** Um valor somado, com quanto veio de cada fonte. */
export interface Parte { de: string; valor: number }
export interface Somado { valor: number; de: string[]; partes: Parte[] }

export interface OrigemCalc {
  fontes: Fonte[]
  atributos: Record<string, Somado>
  pericias: Record<string, Somado>
  tracos: { traco: Traco; de: string }[]
  linguas: { id: string; nome: string; escrita?: string; de: string }[]
  membrosExtra: Membro[]
  proficiencias: { id: string; nome: string; de: string }[]
  pools: PoolPericia[]
  condicionais: Condicional[]
  escolhas: EscolhaPendente[]   // todas as escolhas, feitas ou não
  pendentes: number             // quantas opções ainda faltam escolher
  /** poderes liberados por caminho restrito, somando as camadas ("*" = qualquer) */
  poderesCaminho: Record<string, { poder: string; de: string }[]>
  /** pontos a mais para comprar traços, vindos da origem (pontos_tracos) */
  pontosTracos: number
  /** nível mínimo de traços pedido pelas camadas (o maior vale), com quem pediu */
  tracosMinimos: Record<string, { nivel: number; de: string }>
  erros: string[]
}

/** As opções válidas de uma escolha (grupos de atributo expandidos). */
export function opcoesDe(s: Sistema, e: Escolha): string[] {
  const o = e.opcoes ?? []
  switch (e.tipo) {
    case 'atributo': {
      if (!o.length) return s.atributos.map((a) => a.sigla)
      return o.flatMap((x) => {
        const grupo = s.atributos.filter((a) => a.grupo === x).map((a) => a.sigla)
        return grupo.length ? grupo : [x]
      })
    }
    case 'pericia': return o.length ? o : s.pericias.map((p) => p.id)
    case 'lingua': return o.length ? o : (s.linguas ?? []).map((l) => l.id)
    case 'traco': return o.length ? o : (s.tracos ?? []).map((t) => t.id)
    default: return o
  }
}

/** As camadas de origem de uma ficha, na ordem em que se somam. */
export function fontes(s: Sistema, f: Ficha): { lista: Fonte[]; erros: string[] } {
  const erros: string[] = []
  const lista: Fonte[] = []
  const h = f.ficha

  const esp = s.especies?.find((e) => e.id === h.especie)
  if (h.especie && !esp) erros.push(`Espécie não existe no sistema: ${h.especie}`)
  if (esp) {
    const { subespecies, variantes, ...base } = esp
    lista.push({ chave: 'especie', nome: esp.nome, c: base })
    if (subespecies?.length) {
      const sub = subespecies.find((x) => x.id === h.subespecie)
      if (sub) lista.push({ chave: 'subespecie', nome: sub.nome, c: sub })
      else if (h.subespecie) erros.push(`Subespécie não existe: ${h.subespecie}`)
    }
    if (h.variante) {
      const v = variantes?.find((x) => x.id === h.variante)
      if (v) lista.push({ chave: 'variante', nome: v.nome, c: v })
      else erros.push(`Variante não existe para ${esp.nome}: ${h.variante}`)
    }
  }

  const cult = s.culturas?.find((c) => c.id === h.cultura)
  if (h.cultura && !cult) erros.push(`Cultura não existe no sistema: ${h.cultura}`)
  if (cult) {
    const { opcoes, ...base } = cult
    lista.push({ chave: 'cultura', nome: cult.nome, c: base })
    if (opcoes?.length && h.cultura_opcao) {
      const op = opcoes.find((x) => x.id === h.cultura_opcao)
      if (op) lista.push({ chave: 'cultura_opcao', nome: `${cult.nome}: ${op.nome}`, c: op })
      else erros.push(`Opção de cultura não existe: ${h.cultura_opcao}`)
    }
  }

  // Origem + adoção: da cultura de origem vêm a língua base e um traço ou perícia
  const orig = h.cultura_origem && h.cultura_origem !== h.cultura ? s.culturas?.find((c) => c.id === h.cultura_origem) : undefined
  if (h.cultura_origem && h.cultura_origem !== h.cultura && !orig) erros.push(`Cultura de origem não existe: ${h.cultura_origem}`)
  if (orig) {
    const nl = s.adocao?.linguas_da_origem ?? 1
    const beneficios = [
      ...(orig.tracos ?? []).map((t) => `traco:${t}`),
      ...Object.keys(orig.pericias ?? {}).map((p) => `pericia:${p}`),
      ...(orig.escolhas ?? []).filter((e) => e.tipo === 'pericia').flatMap((e) => opcoesDe(s, e).map((p) => `pericia:${p}`)),
      ...(orig.opcoes ?? []).flatMap((o) => (o.tracos ?? []).map((t) => `traco:${t}`)),
    ]
    lista.push({
      chave: 'origem', nome: `Origem: ${orig.nome}`,
      c: {
        linguas: (orig.linguas ?? []).slice(0, nl),
        escolhas: [{ id: 'heranca', nome: `Herança de ${orig.nome}`, tipo: 'beneficio', valor: 5,
                     quantidade: s.adocao?.beneficios_da_origem ?? 1, opcoes: [...new Set(beneficios)] }],
      },
    })
  }

  const pos = s.posicoes?.find((p) => p.id === h.posicao)
  if (h.posicao && !pos) erros.push(`Posição não existe no sistema: ${h.posicao}`)
  if (pos) lista.push({ chave: 'posicao', nome: pos.nome, c: pos })

  return { lista, erros }
}

/** Soma as camadas: bônus, traços, línguas e as escolhas da ficha. */
export function calcularOrigem(s: Sistema, f: Ficha): OrigemCalc {
  // Escolhas com "substitui" tiram traços: primeiro descobre quais, depois calcula sem eles
  const primeira = calcularOrigemSem(s, f, new Set())
  const tirar = new Set(primeira.escolhas.filter((e) => e.feitas.length).flatMap((e) => e.escolha.substitui ?? []))
  if (!tirar.size) return primeira
  // a escolha deve ficar na mesma camada que dá o traço (ex.: na posição), não dentro do traço tirado
  return calcularOrigemSem(s, f, tirar)
}

function calcularOrigemSem(s: Sistema, f: Ficha, tirados: Set<string>): OrigemCalc {
  const { lista, erros } = fontes(s, f)
  const r: OrigemCalc = { fontes: [], atributos: {}, pericias: {}, tracos: [], linguas: [], membrosExtra: [],
                          proficiencias: [], pools: [], condicionais: [], escolhas: [], pendentes: 0, poderesCaminho: {}, pontosTracos: 0, tracosMinimos: {}, erros }
  const nomesProf = new Map((s.proficiencias ?? []).map((p) => [p.id, p.nome]))
  const darProf = (id: string, de: string) => {
    if (!r.proficiencias.some((p) => p.id === id)) r.proficiencias.push({ id, nome: nomesProf.get(id) ?? id, de })
  }
  for (const p of s.proficiencias_iniciais ?? []) darProf(p, 'Todo personagem')
  const tracos = new Map((s.tracos ?? []).map((t) => [t.id, t]))
  const linguas = new Map<string, Lingua>((s.linguas ?? []).map((l) => [l.id, l]))
  const siglas = new Set(s.atributos.map((a) => a.sigla))
  const pericias = new Set(s.pericias.map((p) => p.id))
  const tracosVistos = new Set<string>()
  const linguasVistas = new Set<string>()

  const somarAttr = (k: string, v: number, de: string) => {
    if (!siglas.has(k)) { erros.push(`${de}: atributo '${k}' não existe`); return }
    const a = (r.atributos[k] ??= { valor: 0, de: [], partes: [] })
    a.valor += v; a.de.push(de); if (v) a.partes.push({ de, valor: v })
  }
  const somarPer = (k: string, v: number, de: string) => {
    if (!pericias.has(k)) { erros.push(`${de}: perícia '${k}' não existe`); return }
    const a = (r.pericias[k] ??= { valor: 0, de: [], partes: [] })
    a.valor += v; a.de.push(de); if (v) a.partes.push({ de, valor: v })
  }
  const darLingua = (id: string, de: string) => {
    if (linguasVistas.has(id)) return
    linguasVistas.add(id)
    const l = linguas.get(id)
    r.linguas.push({ id, nome: l?.nome ?? id, escrita: l?.escrita, de })
  }
  const fila: Fonte[] = [...lista]
  const darTraco = (id: string, de: string) => {
    if (tracosVistos.has(id) || tirados.has(id)) return
    const t = tracos.get(id)
    if (!t) { erros.push(`${de}: traço '${id}' não existe`); return }
    tracosVistos.add(id)
    r.tracos.push({ traco: t, de })
    for (const [k, v] of Object.entries(t.condicional ?? {})) {
      if (!pericias.has(k)) erros.push(`${t.nome}: perícia '${k}' não existe`)
      else if (v) r.condicionais.push({ pericia: k, valor: v, traco: t, de })
    }
    fila.push({ chave: `traco:${id}`, nome: t.nome, c: t })   // o traço também pode dar bônus e escolhas
  }

  // traços comprados com pontos (Qualidades, Defeitos…) entram como os outros
  for (const id of Object.keys(f.tracos_comprados ?? {})) darTraco(id, 'Comprado')

  for (let i = 0; i < fila.length; i++) {
    const fo = fila[i]
    r.fontes.push(fo)
    const c = fo.c
    for (const [k, v] of Object.entries(c.bonus ?? {})) if (v) somarAttr(k, v, fo.nome)
    for (const [k, v] of Object.entries(c.pericias ?? {})) if (v) somarPer(k, v, fo.nome)
    for (const l of c.linguas ?? []) darLingua(l, fo.nome)
    for (const m of c.membros_extra ?? []) if (!r.membrosExtra.some((x) => x.id === m.id)) r.membrosExtra.push({ ...m, localizacao: m.localizacao ?? [] })
    for (const t of c.tracos ?? []) darTraco(t, fo.nome)
    for (const p of c.proficiencias ?? []) darProf(p, fo.nome)
    if (c.pontos_tracos) r.pontosTracos += c.pontos_tracos
    for (const [t, n] of Object.entries(c.tracos_minimos ?? {}))
      if (!r.tracosMinimos[t] || n > r.tracosMinimos[t].nivel) r.tracosMinimos[t] = { nivel: n, de: fo.nome }
    for (const [cam, ps] of Object.entries(c.poderes_caminho ?? {}))
      for (const poder of ps) (r.poderesCaminho[cam] ??= []).push({ poder, de: fo.nome })
    if (c.pontos_pericia) {
      const regra = c.pontos_pericia
      const distribuidos: Record<string, number> = {}
      let gastos = 0, fora = 0
      for (const [k, v] of Object.entries(f.pontos_origem?.[fo.chave] ?? {})) {
        if (!v || v < 0) continue
        if (!pericias.has(k)) { erros.push(`${fo.nome}: perícia '${k}' não existe`); continue }
        distribuidos[k] = v
        gastos += v
        if (!regra.pericias.includes(k)) fora += v
        somarPer(k, v, `${fo.nome} (pontos)`)
      }
      const erro = gastos > regra.pontos ? `Passou de ${regra.pontos} pontos`
        : fora > (regra.livres ?? 0) ? (regra.livres ? `Só ${regra.livres} pontos podem ir para perícias fora da lista` : 'Pontos em perícia fora da lista')
        : undefined
      r.pools.push({ chave: fo.chave, fonte: fo.nome, regra, distribuidos, gastos, fora, restantes: regra.pontos - gastos, erro })
    }

    for (const e of c.escolhas ?? []) {
      const chave = `${fo.chave}/${e.id}`
      const opcoes = opcoesDe(s, e)
      const qtd = e.quantidade ?? 1
      const feitas = [...new Set((f.escolhas?.[chave] ?? []).filter((x) => opcoes.includes(x) || (e.tipo === 'lingua' && !e.opcoes?.length)))]
        .slice(0, qtd)
      r.escolhas.push({ chave, fonte: fo.nome, escolha: e, opcoes, feitas })
      if (!e.opcional) r.pendentes += Math.max(0, Math.min(qtd, opcoes.length || qtd) - feitas.length)
      const de = `${fo.nome} (escolha)`
      for (const x of feitas) {
        if (e.tipo === 'atributo') somarAttr(x, e.valor ?? 0, de)
        else if (e.tipo === 'pericia') somarPer(x, e.valor ?? 0, de)
        else if (e.tipo === 'lingua') darLingua(x, de)
        else if (e.tipo === 'traco') darTraco(x, de)
        else if (e.tipo === 'proficiencia') darProf(x, de)
        else if (x.startsWith('traco:')) darTraco(x.slice(6), de)
        else if (x.startsWith('pericia:')) somarPer(x.slice(8), e.valor ?? 5, de)
      }
    }
  }
  for (const l of f.linguas_extras ?? []) darLingua(l, 'Aprendida')
  for (const p of f.proficiencias ?? []) darProf(p, 'Treinada')
  return r
}

/** Pontos de atributo que uma camada dá (bônus fixos + escolhas de atributo). */
export function pontosDeAtributo(c: Concessao): number {
  const fixos = Object.values(c.bonus ?? {}).reduce((a, b) => a + (b || 0), 0)
  const esc = (c.escolhas ?? []).filter((e) => e.tipo === 'atributo').reduce((a, e) => a + (e.valor ?? 0) * (e.quantidade ?? 1), 0)
  return fixos + esc
}

/** Completa as escolhas que faltam com opções sorteadas (usado nos NPCs). */
export function sortearEscolhas(s: Sistema, f: Ficha, rng: () => number = Math.random): Ficha {
  const r: Ficha = { ...f, escolhas: { ...(f.escolhas ?? {}) } }
  for (let volta = 0; volta < 5; volta++) {
    const o = calcularOrigem(s, r)
    let mudou = false
    for (const e of o.escolhas) {
      const falta = (e.escolha.quantidade ?? 1) - e.feitas.length
      const livres = e.opcoes.filter((x) => !e.feitas.includes(x))
      if (falta <= 0 || !livres.length) continue
      const novas = [...e.feitas]
      for (let i = 0; i < falta && livres.length; i++) novas.push(livres.splice(Math.floor(rng() * livres.length), 1)[0])
      r.escolhas![e.chave] = novas
      mudou = true
    }
    if (!mudou) break
  }
  return r
}

/** "Elfo Caudato · Elfos da Floresta: Rios · Xamã" — para cabeçalhos e listas. Com publico, sem as opções secretas: é o que os outros jogadores veem. */
export function resumoOrigem(o: OrigemCalc, publico = false): string {
  const n = (k: string) => o.fontes.find((f) => f.chave === k && !(publico && 'secreta' in f.c && f.c.secreta))?.nome
  const corpo = [n('especie'), n('subespecie') ?? n('variante')].filter(Boolean).join(' ')
  return [corpo, n('cultura_opcao') ?? n('cultura'), n('posicao')].filter(Boolean).join(' · ')
}

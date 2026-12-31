// Editor de sistemas: editar pacotes por formulário, sem escrever YAML.
//
// O pacote guarda só o que muda em relação ao que ele herda (Core, módulos).
// O editor mostra o sistema já mesclado e, ao salvar um item, escreve no
// pacote apenas os campos diferentes do herdado. Remover um item herdado
// grava {id, remover: true}; restaurar apaga a mudança do pacote.
import { resolver } from './motor/pacotes'
import type { Pacote, Sistema } from './motor/tipos'

type Obj = Record<string, unknown>
export type ItemSecao = Obj & { id: string; nome?: string }

export type TipoCampo =
  | 'texto' | 'texto_longo' | 'numero' | 'formula' | 'opcao' | 'sim_nao'
  | 'mapa_numeros'      // ex.: bônus por atributo, resistência por tipo de dano
  | 'marcar'            // vários valores de uma lista (ex.: membros cobertos)
  | 'numero_ou_texto'   // ex.: custo de ação: 5 ou "arma"

export interface Campo {
  chave: string
  rotulo: string
  tipo: TipoCampo
  opcoes?: { valor: string; nome: string }[]
  sugestoes?: string[]
  ajuda?: string
  obrigatorio?: boolean
}

export interface Secao {
  chave: string
  titulo: string
  singular: string
  fem?: boolean          // "Nova espécie" × "Novo item"
  explicacao: string
  campos: (s: Sistema, item?: ItemSecao) => Campo[]
  resumo?: (item: ItemSecao, s: Sistema) => string
  /** Espécies podem ter subespécies (lista dentro do item). */
  subitens?: { chave: string; singular: string; campos: (s: Sistema) => Campo[] }
}

const siglas = (s: Sistema) => s.atributos.map((a) => ({ valor: a.sigla, nome: a.sigla }))
const opPericias = (s: Sistema) => s.pericias.map((p) => ({ valor: p.id, nome: p.nome }))
const opTracos = (s: Sistema) => (s.tracos ?? []).map((t) => ({ valor: t.id, nome: t.nome }))
const opLinguas = (s: Sistema) => (s.linguas ?? []).map((l) => ({ valor: l.id, nome: l.nome }))
/** Campos comuns às camadas de origem (o que a camada dá). */
const camposConcessao = (s: Sistema): Campo[] => [
  { chave: 'pericias', rotulo: 'Bônus em perícias', tipo: 'mapa_numeros', opcoes: opPericias(s) },
  ...((s.tracos ?? []).length ? [{ chave: 'tracos', rotulo: 'Traços', tipo: 'marcar', opcoes: opTracos(s) } as Campo] : []),
  ...((s.linguas ?? []).length ? [{ chave: 'linguas', rotulo: 'Línguas', tipo: 'marcar', opcoes: opLinguas(s) } as Campo] : []),
  ...((s.proficiencias ?? []).length ? [{ chave: 'proficiencias', rotulo: 'Proficiências', tipo: 'marcar', opcoes: (s.proficiencias ?? []).map((p) => ({ valor: p.id, nome: p.nome })) } as Campo] : []),
]
const grupos = (lista: { grupo?: string }[]) => [...new Set(lista.map((x) => x.grupo).filter(Boolean) as string[])]
const fmtMapa = (m: unknown) =>
  Object.entries((m as Record<string, number>) ?? {}).filter(([, v]) => v).map(([k, v]) => `${k} ${v > 0 ? '+' : ''}${v}`).join(', ')

const NUMERICOS_ITEM = new Set(['peso_kg', 'mod_dano', 'energia', 'alcance_m', 'alcance_efetivo_m', 'alcance_maximo_m',
  'cartucho', 'disparos_por_turno', 'energia_recarga', 'mod_agilidade', 'durabilidade', 'mobilidade', 'preco', 'mp_minimo', 'mp_bonus'])
const ROTULOS_ITEM: Record<string, string> = {
  nome: 'Nome', peso_kg: 'Peso (kg)', raridade: 'Raridade', descricao: 'Descrição', mod_dano: 'Mod de dano',
  tipo_dano: 'Tipo de dano', alcance_m: 'Alcance (m)', alcance_efetivo_m: 'Alcance efetivo (m)',
  alcance_maximo_m: 'Alcance máximo (m)', energia: 'Energia por ataque', cartucho: 'Cartucho',
  disparos_por_turno: 'Disparos por turno', energia_recarga: 'Energia para recarregar',
  mod_agilidade: 'Mod de AGI (legado)', durabilidade: 'Durabilidade', mobilidade: 'Mobilidade (−5 por ponto)',
  classe: 'Classe de armadura', proficiencia: 'Exige proficiência', ignora_mp: 'Ignora o MP (mecanismo)', mp_minimo: 'MP mínimo (coice)', mp_bonus: 'Bônus de MP', cobre_membros_extras: 'Cobre os membros extras', sem_fadiga: 'Não pesa (implante, motorizado)', preco: 'Preço', membros: 'Membros cobertos', resistencia: 'Resistência',
}

function camposItem(s: Sistema, item?: ItemSecao): Campo[] {
  const tipos = Object.keys(s.esquema_itens ?? {}).filter((t) => t !== 'condicoes_uso')
  const tipo = String(item?.tipo ?? 'comum')
  const chaves = [...(s.esquema_itens?.comum ?? []), ...(tipo === 'comum' ? [] : s.esquema_itens?.[tipo] ?? [])]
  const membros = [...new Map((s.anatomias ?? []).flatMap((a) => a.membros).map((m) => [m.id, m.nome])).entries()]
  const campos: Campo[] = [{ chave: 'tipo', rotulo: 'Tipo', tipo: 'opcao', opcoes: tipos.map((t) => ({ valor: t, nome: t })) }]
  for (const k of chaves) {
    const rotulo = ROTULOS_ITEM[k] ?? k
    if (k === 'nome') campos.unshift({ chave: k, rotulo, tipo: 'texto', obrigatorio: true })
    else if (NUMERICOS_ITEM.has(k)) campos.push({ chave: k, rotulo, tipo: 'numero' })
    else if (k === 'descricao') campos.push({ chave: k, rotulo, tipo: 'texto_longo' })
    else if (k === 'raridade') campos.push({ chave: k, rotulo, tipo: 'opcao', opcoes: (s.raridades ?? []).map((r) => ({ valor: r, nome: r })) })
    else if (k === 'tipo_dano') campos.push({ chave: k, rotulo, tipo: 'opcao', opcoes: s.tipos_dano.map((t) => ({ valor: t.id, nome: t.nome })) })
    else if (k === 'membros') campos.push({ chave: k, rotulo, tipo: 'marcar', opcoes: membros.map(([valor, nome]) => ({ valor, nome })) })
    else if (k === 'classe') campos.push({ chave: k, rotulo, tipo: 'opcao', opcoes: Object.entries(s.armadura?.classes ?? {}).map(([valor, c]) => ({ valor, nome: `${c.nome ?? valor} (até ${Math.round(c.teto * 100)}%)` })) })
    else if (k === 'proficiencia') campos.push({ chave: k, rotulo, tipo: 'opcao', opcoes: (s.proficiencias ?? []).map((p) => ({ valor: p.id, nome: p.nome })) })
    else if (k === 'sem_fadiga' || k === 'cobre_membros_extras') campos.push({ chave: k, rotulo, tipo: 'sim_nao' })
    else if (k === 'ignora_mp') campos.push({ chave: k, rotulo, tipo: 'sim_nao' })
    else if (k === 'resistencia') campos.push({ chave: k, rotulo, tipo: 'mapa_numeros', opcoes: s.tipos_dano.map((t) => ({ valor: t.id, nome: t.nome })) })
    else campos.push({ chave: k, rotulo, tipo: 'texto' })
  }
  return campos
}

export const SECOES: Secao[] = [
  {
    chave: 'especies', titulo: 'Espécies', singular: 'espécie', fem: true,
    explicacao: 'O corpo: bônus de atributo, traços, idade e tamanho. A soma dos bônus (mais as escolhas) tem que dar os pontos de espécie (veja Regras). Escolhas e variantes (ex.: caudato) ainda se editam no YAML.',
    campos: (s) => [
      { chave: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true },
      { chave: 'pontos_especie', rotulo: 'Pontos de espécie', tipo: 'numero', ajuda: `Vazio = o padrão (${s.criacao?.pontos_especie ?? '?'})` },
      ...((s.especies ?? []).some((e) => 'tiefling' in e) ? [{ chave: 'tiefling', rotulo: 'Pode ser tiefling', tipo: 'sim_nao' } as Campo] : []),
      { chave: 'bonus', rotulo: 'Bônus de atributo', tipo: 'mapa_numeros', opcoes: siglas(s) },
      { chave: 'descricao', rotulo: 'Descrição', tipo: 'texto_longo' },
      { chave: 'idade', rotulo: 'Idade', tipo: 'texto' },
      { chave: 'tamanho', rotulo: 'Tamanho', tipo: 'texto' },
      ...camposConcessao(s),
    ],
    subitens: {
      chave: 'subespecies', singular: 'subespécie',
      campos: (s) => [
        { chave: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true },
        { chave: 'bonus', rotulo: 'Bônus', tipo: 'mapa_numeros', opcoes: siglas(s) },
      ],
    },
    resumo: (e) => {
      const subs = (e.subespecies as ItemSecao[] | undefined) ?? []
      return subs.length ? subs.map((x) => x.nome).join(', ') : fmtMapa(e.bonus)
    },
  },
  {
    chave: 'culturas', titulo: 'Culturas', singular: 'cultura', fem: true,
    explicacao: 'A criação do personagem: atributos, línguas, traços. Escolhas ("+2 em AGI ou EMP") e opções internas (ex.: orc da estepe ou da cidade) ainda se editam no YAML.',
    campos: (s) => [
      { chave: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true },
      { chave: 'bonus', rotulo: 'Bônus de atributo', tipo: 'mapa_numeros', opcoes: siglas(s) },
      { chave: 'letramento', rotulo: 'Letramento', tipo: 'texto' },
      { chave: 'religiao', rotulo: 'Religião', tipo: 'texto' },
      { chave: 'lacuna', rotulo: 'Lacuna', tipo: 'texto_longo' },
      { chave: 'descricao', rotulo: 'Descrição', tipo: 'texto_longo' },
      ...camposConcessao(s),
    ],
    resumo: (c) => [fmtMapa(c.bonus), ((c.opcoes as unknown[]) ?? []).length ? `${(c.opcoes as unknown[]).length} opções` : ''].filter(Boolean).join(' · '),
  },
  {
    chave: 'posicoes', titulo: 'Posições', singular: 'posição', fem: true,
    explicacao: 'O lugar na sociedade: recursos, uma perícia, contatos e obrigações.',
    campos: (s) => [
      { chave: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true },
      { chave: 'recursos', rotulo: 'Recursos', tipo: 'texto' },
      { chave: 'descricao', rotulo: 'O que ganha', tipo: 'texto' },
      { chave: 'contatos', rotulo: 'Contatos e obrigações', tipo: 'texto' },
      { chave: 'onde', rotulo: 'Onde existe', tipo: 'texto' },
      ...camposConcessao(s),
    ],
    resumo: (p) => String(p.recursos ?? ''),
  },
  {
    chave: 'tracos', titulo: 'Traços e talentos', singular: 'traço',
    explicacao: 'O que espécies, culturas e posições dão. Bônus que valem sempre vão em "Bônus em perícias"; os de situação ficam na descrição.',
    campos: (s) => [
      { chave: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true },
      { chave: 'descricao', rotulo: 'Descrição', tipo: 'texto_longo' },
      { chave: 'pericias', rotulo: 'Bônus em perícias', tipo: 'mapa_numeros', opcoes: opPericias(s) },
      { chave: 'bonus', rotulo: 'Bônus de atributo', tipo: 'mapa_numeros', opcoes: siglas(s) },
      ...((s.proficiencias ?? []).length ? [{ chave: 'proficiencias', rotulo: 'Proficiências', tipo: 'marcar', opcoes: (s.proficiencias ?? []).map((p) => ({ valor: p.id, nome: p.nome })) } as Campo] : []),
      { chave: 'a_definir', rotulo: 'Regra ainda a definir', tipo: 'sim_nao' },
    ],
    resumo: (t) => String(t.descricao ?? '').slice(0, 90),
  },
  {
    chave: 'linguas', titulo: 'Línguas', singular: 'língua', fem: true,
    explicacao: 'As línguas que culturas e posições dão.',
    campos: () => [
      { chave: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true },
      { chave: 'escrita', rotulo: 'Escrita', tipo: 'texto' },
      { chave: 'descricao', rotulo: 'Descrição', tipo: 'texto' },
    ],
    resumo: (l) => String(l.escrita ?? ''),
  },
  {
    chave: 'atributos', titulo: 'Atributos', singular: 'atributo',
    explicacao: 'A sigla é o que aparece nas fórmulas (ex.: AGI * 2.5). Mudar a sigla quebra fórmulas e fichas que a usam.',
    campos: (s) => [
      { chave: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true },
      { chave: 'sigla', rotulo: 'Sigla', tipo: 'texto', obrigatorio: true, ajuda: '3 letras maiúsculas' },
      { chave: 'grupo', rotulo: 'Grupo', tipo: 'texto', sugestoes: grupos(s.atributos) },
    ],
    resumo: (a) => `${a.sigla} · ${a.grupo ?? ''}`,
  },
  {
    chave: 'pericias', titulo: 'Perícias', singular: 'perícia', fem: true,
    explicacao: 'Toda perícia começa com o valor inicial (Regras) e recebe os pontos do jogador.',
    campos: (s) => [
      { chave: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true },
      { chave: 'grupo', rotulo: 'Grupo', tipo: 'texto', sugestoes: grupos(s.pericias) },
    ],
    resumo: (p) => String(p.grupo ?? ''),
  },
  {
    chave: 'itens', titulo: 'Itens', singular: 'item',
    explicacao: 'Os campos mudam com o tipo do item. O dano da arma é o dano base × Mod de dano.',
    campos: camposItem,
    resumo: (it, s) => [it.tipo, it.mod_dano !== undefined ? `Mod ${it.mod_dano} (${s.dano.base_por_mod * Number(it.mod_dano)})` : '',
      it.peso_kg !== undefined ? `${it.peso_kg} kg` : '', it.raridade].filter(Boolean).join(' · '),
  },
  {
    chave: 'derivados', titulo: 'Valores derivados', singular: 'valor derivado',
    explicacao: 'Calculados a partir dos atributos. Use as siglas, + − * /, parênteses e min, max, arred_cima, arred_baixo.',
    campos: (s) => [
      { chave: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true },
      { chave: 'formula', rotulo: 'Fórmula', tipo: 'formula', obrigatorio: true, ajuda: `Siglas: ${s.atributos.map((a) => a.sigla).join(', ')}` },
    ],
    resumo: (d) => String(d.formula ?? ''),
  },
  {
    chave: 'tipos_dano', titulo: 'Tipos de dano', singular: 'tipo de dano',
    explicacao: 'Usados pelas armas e pela resistência das armaduras.',
    campos: () => [{ chave: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true }],
  },
  {
    chave: 'acoes', titulo: 'Ações de combate', singular: 'ação', fem: true,
    explicacao: 'Custo em energia. Escreva "arma" para usar a energia da arma.',
    campos: () => [
      { chave: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true },
      { chave: 'custo', rotulo: 'Custo (energia)', tipo: 'numero_ou_texto', obrigatorio: true },
      { chave: 'custo_desarmado', rotulo: 'Custo desarmado', tipo: 'numero' },
    ],
    resumo: (a) => `custo ${a.custo}`,
  },
  {
    chave: 'modelos_npc', titulo: 'Modelos de NPC', singular: 'modelo de NPC',
    explicacao: 'O mestre gera NPCs prontos a partir destes modelos na tela da mesa. Os atributos marcados recebem mais pontos.',
    campos: (s) => [
      { chave: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true },
      { chave: 'atributos', rotulo: 'Atributos principais', tipo: 'marcar', opcoes: s.atributos.map((a) => ({ valor: a.sigla, nome: a.nome })) },
      { chave: 'pericias', rotulo: 'Perícias treinadas', tipo: 'marcar', opcoes: s.pericias.map((p) => ({ valor: p.id, nome: p.nome })) },
      { chave: 'itens', rotulo: 'Itens', tipo: 'marcar', opcoes: (s.itens ?? []).map((i) => ({ valor: i.id, nome: i.nome })) },
    ],
    resumo: (m, s) => [
      ((m.atributos as string[] | undefined) ?? []).join(', '),
      ((m.pericias as string[] | undefined) ?? []).map((id) => s.pericias.find((p) => p.id === id)?.nome ?? id).join(', '),
    ].filter(Boolean).join(' · '),
  },
  {
    chave: 'condicoes', titulo: 'Condições', singular: 'condição', fem: true,
    explicacao: 'Estados que o mestre aplica (inconsciente, inoperante…).',
    campos: () => [
      { chave: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true },
      { chave: 'descricao', rotulo: 'Descrição', tipo: 'texto_longo' },
    ],
    resumo: (c) => String(c.descricao ?? ''),
  },
]

/** Regras soltas (números) que o editor edita. */
export const REGRAS: { caminho: string; rotulo: string; ajuda?: string }[] = [
  { caminho: 'atributo_valor_inicial', rotulo: 'Valor inicial de atributo', ajuda: 'Somado a todo atributo (o +1 do SARP).' },
  { caminho: 'pericia_valor_inicial', rotulo: 'Valor inicial de perícia' },
  { caminho: 'criacao.pontos_especie', rotulo: 'Pontos de espécie (padrão)' },
  { caminho: 'criacao.pontos_cultura', rotulo: 'Pontos de cultura', ajuda: 'Vazio = a cultura não é conferida.' },
  { caminho: 'criacao.atributos.maximo_na_criacao', rotulo: 'Máximo de atributo na criação' },
  { caminho: 'criacao.pericias.pontos', rotulo: 'Pontos de perícia na criação' },
  { caminho: 'criacao.pericias.maximo_na_criacao', rotulo: 'Máximo de perícia na criação' },
  { caminho: 'dano.base_por_mod', rotulo: 'Dano base por Mod', ajuda: 'Dano da arma = este valor × Mod de dano.' },
]

/** Listas simples de palavras. */
export const LISTAS: { caminho: string; rotulo: string }[] = [
  { caminho: 'povos', rotulo: 'Povos' },
  { caminho: 'raridades', rotulo: 'Raridades' },
  { caminho: 'moedas.unidades', rotulo: 'Moedas (da maior para a menor)' },
]

// ---------------------------------------------------------------------
export function ler(obj: unknown, caminho: string): unknown {
  return caminho.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Obj)[k] : undefined), obj)
}

function escrever(obj: Obj, caminho: string, valor: unknown) {
  const ks = caminho.split('.')
  let o = obj
  for (const k of ks.slice(0, -1)) {
    if (!o[k] || typeof o[k] !== 'object' || Array.isArray(o[k])) o[k] = {}
    o = o[k] as Obj
  }
  const ult = ks[ks.length - 1]
  if (valor === undefined) delete o[ult]
  else o[ult] = valor
  // tira os mapas que ficaram vazios, de dentro para fora
  for (let i = ks.length - 1; i > 0; i--) {
    const dono = i === 1 ? obj : (ler(obj, ks.slice(0, i - 1).join('.')) as Obj)
    const m = dono?.[ks[i - 1]]
    if (m && typeof m === 'object' && !Array.isArray(m) && !Object.keys(m).length) delete dono[ks[i - 1]]
  }
}

export function idDe(nome: string): string {
  return nome.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'item'
}

/** id livre dentro de uma lista (acrescenta _2, _3… se precisar). */
export function idLivre(base: string, usados: Iterable<string>): string {
  const u = new Set(usados)
  if (!u.has(base)) return base
  let n = 2
  while (u.has(`${base}_${n}`)) n++
  return `${base}_${n}`
}

/** O sistema que o pacote herda, sem o conteúdo do próprio pacote. */
export function herdado(p: Pacote, catalogo: Map<string, Pacote>): Sistema | null {
  const pai = p.pacote.herda ?? p.pacote.requer
  if (!pai && !p.pacote.modulos?.length) return null
  const so = new Map(catalogo)
  so.set(p.pacote.id, { pacote: p.pacote })
  return resolver(p.pacote.id, so)
}

/** O sistema completo do pacote (herdado + o que ele muda). */
export function completo(p: Pacote, catalogo: Map<string, Pacote>): Sistema {
  const c = new Map(catalogo)
  c.set(p.pacote.id, p)
  return resolver(p.pacote.id, c)
}

export type Origem = 'herdado' | 'novo' | 'alterado' | 'removido'
export interface Linha { item: ItemSecao; origem: Origem }

/** Itens de uma seção, já mesclados, marcando de onde vieram. */
export function linhas(p: Pacote, base: Sistema | null, sistema: Sistema, chave: string): Linha[] {
  const proprios = new Map(((p[chave] as ItemSecao[] | undefined) ?? []).map((x) => [x.id, x]))
  const daBase = new Map((((base?.[chave] as ItemSecao[] | undefined) ?? [])).map((x) => [x.id, x]))
  const r: Linha[] = ((sistema[chave] as ItemSecao[] | undefined) ?? []).map((item) => ({
    item, origem: !proprios.has(item.id) ? 'herdado' : daBase.has(item.id) ? 'alterado' : 'novo',
  }))
  for (const [id, x] of proprios) if (x.remover && daBase.has(id)) r.push({ item: daBase.get(id)!, origem: 'removido' })
  return r
}

const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** O que precisa ir no pacote para que herdado + diferença = novo. */
export function diferenca(antes: Obj | undefined, novo: Obj): Obj {
  if (!antes) return limpar(novo)
  const d: Obj = { id: novo.id }
  for (const [k, v] of Object.entries(novo)) {
    if (k === 'id' || igual(antes[k], v)) continue
    const a = antes[k]
    if (a && v && typeof a === 'object' && typeof v === 'object' && !Array.isArray(a) && !Array.isArray(v)) {
      // mapa (ex.: bônus): a herança mescla chave por chave, então o que sumiu vira 0
      const m: Obj = {}
      for (const [kk, vv] of Object.entries(v as Obj)) if (!igual((a as Obj)[kk], vv)) m[kk] = vv
      for (const kk of Object.keys(a as Obj)) if (!(kk in (v as Obj))) m[kk] = 0
      d[k] = m
    } else d[k] = v
  }
  for (const k of Object.keys(antes)) if (!(k in novo) && antes[k] !== undefined) {
    // campo apagado: a herança não apaga, então zera/esvazia
    const a = antes[k]
    d[k] = typeof a === 'number' ? 0 : typeof a === 'string' ? '' : Array.isArray(a) ? [] : a && typeof a === 'object'
      ? Object.fromEntries(Object.keys(a as Obj).map((kk) => [kk, 0])) : null
  }
  return d
}

/** Tira campos vazios (undefined, '', null, mapas vazios). */
export function limpar(o: Obj): Obj {
  const r: Obj = {}
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined || v === null || v === '') continue
    if (Array.isArray(v)) { r[k] = v.map((x) => (x && typeof x === 'object' && !Array.isArray(x) ? limpar(x as Obj) : x)); continue }
    if (typeof v === 'object') {
      const m = Object.fromEntries(Object.entries(v as Obj).filter(([, x]) => x !== undefined && x !== null && x !== '' && x !== 0))
      if (Object.keys(m).length) r[k] = m
      continue
    }
    r[k] = v
  }
  return r
}

function trocarNaLista(p: Pacote, chave: string, id: string, novo: Obj | null): Pacote {
  const lista = ((p[chave] as Obj[] | undefined) ?? []).filter((x) => x.id !== id)
  if (novo) {
    const i = ((p[chave] as Obj[] | undefined) ?? []).findIndex((x) => x.id === id)
    if (i >= 0) lista.splice(i, 0, novo)
    else lista.push(novo)
  }
  const r: Pacote = { ...p }
  if (lista.length) r[chave] = lista
  else delete r[chave]
  return r
}

/** Grava um item: se for herdado, só a diferença; se for novo, inteiro. */
export function salvarItem(p: Pacote, base: Sistema | null, chave: string, item: ItemSecao): Pacote {
  const doPai = ((base?.[chave] as ItemSecao[] | undefined) ?? []).find((x) => x.id === item.id)
  const novo = limpar(item)
  const d = diferenca(doPai ? limpar(doPai) : undefined, novo)
  if (doPai && Object.keys(d).length === 1) return trocarNaLista(p, chave, item.id, null) // igual ao herdado
  return trocarNaLista(p, chave, item.id, d)
}

export function removerItem(p: Pacote, base: Sistema | null, chave: string, id: string): Pacote {
  const doPai = ((base?.[chave] as ItemSecao[] | undefined) ?? []).some((x) => x.id === id)
  return trocarNaLista(p, chave, id, doPai ? { id, remover: true } : null)
}

/** Desfaz o que o pacote mudou num item herdado. */
export function restaurarItem(p: Pacote, chave: string, id: string): Pacote {
  return trocarNaLista(p, chave, id, null)
}

/** Muda um valor solto (regra ou lista). Igual ao herdado = tira do pacote. */
export function definir(p: Pacote, base: Sistema | null, caminho: string, valor: unknown): Pacote {
  const r = structuredClone(p) as Obj
  const vazio = valor === undefined || valor === null || valor === '' || (Array.isArray(valor) && !valor.length && ler(base, caminho) === undefined)
  if (vazio || igual(ler(base, caminho), valor)) escrever(r, caminho, undefined)
  else escrever(r, caminho, valor)
  return r as Pacote
}

export function novoPacote(meta: { nome: string; tipo: 'cenario' | 'modulo'; herda: string; modulos?: string[] }, usados: Iterable<string>): Pacote {
  const id = idLivre(idDe(meta.nome).replace(/_/g, '-'), usados)
  return {
    pacote: {
      id, nome: meta.nome.trim(), versao: '0.1.0', tipo: meta.tipo,
      ...(meta.tipo === 'modulo' ? { requer: meta.herda } : { herda: meta.herda, modulos: meta.modulos ?? [] }),
    },
  }
}

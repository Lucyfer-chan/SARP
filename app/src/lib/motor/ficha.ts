// Cálculo da ficha a partir do sistema. Mesmas contas do ferramentas/sarp.py.
import { faixa, GRAUS_LIMIAR } from './acerto'
import { avaliar } from './formula'
import { comEvolucao } from './comEvolucao'
import { calcularOrigem, type OrigemCalc, type Parte } from './origem'
import { membrosDeImplante, saudeDoImplante, seConserta } from './membros'
import { poderDaFicha } from './tipos'
import type { RegraDescanso, Anatomia, CaminhoPoder, Contador, EstadoContador, NivelGeracao, TestePacote, Especie, FonteCor, Ficha, Item, NivelPoder, Poder, RegrasCores, Sistema, Subespecie } from './tipos'

export interface Linha {
  id: string
  nome: string
  entrada: number   // pontos distribuídos pelo jogador
  /** o número da caixa: a base do sistema mais os pontos (o máximo na criação vale para ele) */
  valor: number
  bonus: number     // bônus manuais da ficha
  extra: number     // espécie, cultura, posição, traços + equipamento
  total: number
  /** de onde vêm o bônus e o extra: origem, armadura, poderes, bônus da ficha (somam bonus + extra) */
  partes: Parte[]
  limiares: number[] // menor d20 para 25%, 50%, 75%, 100%, CRIT
  /** bônus que só valem sob uma condição (traits): não entram no total */
  condicionais?: { valor: number; nome: string; condicao?: string }[]
  aviso?: string    // ex.: "Acima do máximo (25)"
  evoluido?: number // pontos ganhos depois da criação (ficha.evolucao); já estão no total
  teto?: number     // perícias: maior atributo ligado × criacao.pericias.teto_atributo
}
/** Limites da criação, já com a geração da ficha. */
export interface CriacaoCalc {
  geracao?: NivelGeracao
  pontosAtributos?: number          // do método de compra
  /** método de compra: cada atributo parte de "base"; gastos = soma do que passa da base */
  compra?: { base: number; pontos: number; gastos: number }
  maximoAtributo?: number           // vale para base + pontos (a caixa), sem os bônus da origem
  pontosPericias: number
  periciasGastos: number            // pontos distribuídos nas perícias (o valor de cada uma menos a base)
  maximoPericia?: number            // idem
  niveisPoderes: { gratis: number; usados: number }  // níveis acima dos iniciais
  avisos: string[]                  // o que passa dos limites da criação
}

export interface CorCalc {
  regras: RegrasCores
  /** "dourado", "multicor: verde e preto", ou a cor da dieta comum */
  descricao: string
  fontes: {
    fonte: FonteCor
    nivel: string                          // toxicidade depois da redução
    teste?: { grau: string; nivel: number } // teste por estação, se houver
  }[]
  efeitos: { fonte: FonteCor; permanente: boolean }[]
}

export interface MembroCalc {
  id: string; nome: string; base: number; atual: number
  dano: number; agravado: number; estado: 'ok' | 'zerado' | 'destruido'
  ao_zerar?: string; ao_destruir?: string
  /** zerado ou destruído: o que isso causa ("como": a condição do Core equivalente) */
  condicao?: { id: string; nome: string; como: string }
  /** membro de implante: Durabilidade no lugar de vida, sem dano agravado; em 0, destruído */
  implante?: { nome: string; extra: boolean; junto?: string }
}

export const ID_DESARMADO = 'desarmado'
/** Tudo com que o personagem pode atacar: as armas e, por último, o golpe desarmado. */
export const ataquesDaFicha = (c: FichaCalc): ArmaCalc[] => (c.desarmado ? [...c.armas, c.desarmado] : c.armas)

export interface ArmaCalc {
  item: Item; base: number; porGrau: number[]
  mod: number               // o Mod que conta (limitado pelo MP)
  limitadaPeloMP: boolean   // Mod da arma acima do Modificador de Porte
  semProficiencia: boolean  // exige proficiência que o personagem não tem: ataca com Desvantagem
  coice: boolean            // arma de mecanismo com MP abaixo do mínimo: ataca com Desvantagem
}

export interface PoderCalc {
  poder: Poder; nivel: number
  atual?: NivelPoder        // o poder do nível alcançado, já com as regras gerais do nível (Energia, grau mínimo…)
  niveis: NivelPoder[]      // todos os níveis até o alcançado, idem
  caminho?: CaminhoPoder    // por onde o personagem tem o poder (dom, estudo…)
  pericia?: string          // perícia do teste: a do caminho ou a do poder
  teto?: number             // nível máximo permitido (regras_poderes.nivel_maximo)
  aviso?: string            // ex.: "exclusivo de outro clã", "acima do teto"
}
export interface ContadorCalc {
  contador: Contador; min: number; max: number; inicial: number; atual: number
  estado?: string                 // nome do estado atual (ex.: Faminto)
  efeito?: string                 // o que o estado atual faz
  nivelMaximoPoderes?: number     // neste estado, poderes só até este nível
  preso?: number                  // quanto do máximo os implantes prendem (já descontado de max)
}
/** Um implante instalado (ver Sistema.implantes). */
export interface ImplanteCalc {
  indice: number            // posição em f.equipamento
  item: Item
  onde: string              // lugar do corpo (campo "onde" do item), ou "Outros"
  antes: boolean            // marcado como instalado antes da marca
  ancorado: boolean         // ancorado por um traço (dentro do limite)
  para: boolean             // o item para nessas origens (ex.: para_no_abraco)
  funciona: boolean         // para = false, ou reativado
  preso: number             // quanto prende do contador
  quebrado?: boolean        // todos os membros dele foram destruídos
  lados?: string[]          // os membros que ele troca
}
export interface ImplantesCalc {
  lista: ImplanteCalc[]
  /** as marcas (antes, ancorado, funcionando) e o custo valem para esta ficha */
  marcas: boolean
  marcaAntes: string
  contador?: string         // id do contador preso
  custo: number             // por implante, já com os traços (ex.: Rejeição Violenta)
  ancorados: number         // quantos implantes os traços podem ancorar
  presos: number            // total preso
  avisos: string[]
}
/** Um teste do pacote já com o nível desta ficha. */
export interface TesteCalc {
  teste: TestePacote; nivel: number
  textoFalha?: string             // o que acontece na falha (já com {fórmulas} trocadas); vazio se falha_se der falso
}
/** Pontos de traços comprados de um total (o geral ou o de um grupo, como Antecedentes). */
export interface TotalTracos { id: string; nome: string; gastos: number; ganhos: number; disponiveis: number; passou: boolean }
export interface ArmaduraCalc {
  item: Item; durabilidade: number; gasta: number; restante: number
  teto: number              // fração máxima de cada golpe que ela absorve (classe)
  semProficiencia: boolean  // sem a proficiência na classe: peso em dobro na Fadiga, Desvantagem na Esquiva
}

export interface FichaCalc {
  especie?: Subespecie & Partial<Especie>
  origem: OrigemCalc
  atributos: Linha[]
  pericias: Linha[]
  totais: Record<string, number>
  derivados: { id: string; nome: string; valor: number }[]
  anatomia?: Anatomia
  saude: MembroCalc[]
  energia: { inicial: number; maxima: number; gasta: number; restante: number; porTurno: number }
  armas: ArmaCalc[]
  /** o golpe desarmado, se o sistema tem um (null também quando ele já está no equipamento) */
  desarmado: ArmaCalc | null
  poderes: PoderCalc[]
  contadores: ContadorCalc[]
  armaduras: ArmaduraCalc[]
  /** implantes que tiram dano de cada golpe depois da armadura, em todos os membros (ex.: Derme blindada) */
  reducoes: { nome: string; por: Record<string, number> }[]
  /** pontos de traços comprados: gastos (Qualidades) e ganhos (Defeitos) */
  tracosComprados: { gastos: number; ganhos: number; disponiveis: number; passou: boolean; grupos: TotalTracos[]
                     avisos: string[] }   // custos que não são um nível, mínimos que faltam
  criacao: CriacaoCalc
  /** testes do pacote que valem para esta ficha (ex.: Teste contra a Besta) */
  testes: TesteCalc[]
  /** limite de nível de poder imposto pelo estado de um contador (ex.: Fome 5 → até o nível 2) */
  limitePoderes?: { nivel: number; motivo: string }
  /** implantes instalados e quanto prendem (ex.: Vontade de um vampiro) */
  implantes: ImplantesCalc
  pesoTotal: number      // o que o personagem carrega (sem os itens guardados)
  pesoGuardado: number
  carga: { limite: number; carregado: number; sobrecarregado: boolean }
  /** Fadiga = peso carregado ÷ FORÇA (armadura sem proficiência conta em dobro); sai da recuperação de Energia */
  fadiga: { valor: number; peso: number; mult: number }
  /** Modificador de Porte com os bônus dos itens equipados */
  mp: number
  /** Mobilidade das armaduras: penalidade em Esquiva, Acrobacia, Furtividade, Atletismo */
  mobilidade: { pontos: number; penalidade: number; pericias: string[] }
  proficiencias: Set<string>
  esquivaComDesvantagem: boolean
  /** cor das escamas, quando o sistema tem a regra e a espécie a usa */
  cores?: CorCalc
  erros: string[]
}

export function acharEspecie(s: Sistema, f: Ficha): (Subespecie & Partial<Especie>) | undefined {
  const esp = s.especies?.find((e) => e.id === f.ficha.especie)
  if (!esp) return undefined
  if (esp.subespecies?.length) {
    const sub = esp.subespecies.find((x) => x.id === f.ficha.subespecie)
    return sub ? { ...sub, tiefling: esp.tiefling } : undefined
  }
  return esp
}

const somaBonus = (f: Ficha, alvo: string) =>
  (f.bonus ?? []).filter((b) => b.alvo === alvo).reduce((a, b) => a + b.valor, 0)

const limiares = (s: Sistema, nivel: number) => {
  const fx = faixa(s, nivel)
  return GRAUS_LIMIAR.map((g) => fx[g])
}

/** Itens do sistema + itens criados na própria ficha. */
export function itensDaFicha(s: Sistema, f: Ficha): Map<string, Item> {
  return new Map([...(s.itens ?? []), ...(f.itens_proprios ?? [])].map((i) => [i.id, i]))
}

/** Papéis de atributo do Core (ex.: vida → CON). Sem papel declarado, usa a sigla antiga. */
export const PAPEIS_PADRAO: Record<string, string> = { agilidade: 'AGI', folego: 'CON', vida: 'CON', forca: 'FOR', aprendizado: 'INT', social: 'SOC' }
export function siglaDoPapel(s: Sistema, papel: string): string {
  return s.papeis?.[papel] ?? PAPEIS_PADRAO[papel] ?? papel.toUpperCase()
}
/** A geração da ficha (ou a padrão do pacote). */
export function geracaoDaFicha(s: Sistema, f: Ficha): NivelGeracao | undefined {
  const g = s.geracoes
  if (!g?.niveis.length) return undefined
  const v = f.ficha.geracao ?? g.padrao ?? g.niveis[0].valor
  return g.niveis.find((n) => n.valor === v)
}

/** Nível de um traço comprado a partir do custo pago (com custos_por_nivel), ou o próprio custo. */
export function nivelDoTraco(t: { custos_por_nivel?: number[] } | undefined, custo: number): number | undefined {
  if (!t?.custos_por_nivel?.length) return custo
  const i = t.custos_por_nivel.indexOf(custo)
  return i < 0 ? undefined : i + 1
}

/** A ficha é de uma destas origens (espécie ou subespécie)? Lista vazia ou ausente = todas. */
export function daOrigem(f: Ficha, lista?: string[]): boolean {
  if (!lista?.length) return true
  return [f.ficha.especie, f.ficha.subespecie].some((x) => !!x && lista.includes(x))
}

/** Os bônus da ficha nesse alvo, com a origem que cada um guarda ("ficha": a coluna Bônus). */
const partesDaFicha = (f: Ficha, alvo: string): Parte[] => (f.bonus ?? []).filter((b) => b.alvo === alvo && b.valor)
  .map((b) => ({ de: !b.origem || b.origem === 'ficha' ? BONUS_DA_FICHA : b.origem, valor: b.valor }))
export const BONUS_DA_FICHA = 'Coluna Bônus, preenchida à mão'

/** As penalidades das linhas, juntas por fonte: a mais pesada primeiro. */
export function penalidades(linhas: Linha[]): { de: string; em: { nome: string; valor: number }[] }[] {
  const r = new Map<string, { nome: string; valor: number }[]>()
  for (const l of linhas) for (const p of l.partes) if (p.valor < 0) r.set(p.de, [...(r.get(p.de) ?? []), { nome: l.nome, valor: p.valor }])
  const pior = (em: { valor: number }[]) => Math.min(...em.map((x) => x.valor))
  return [...r].map(([de, em]) => ({ de, em })).sort((a, b) => pior(a.em) - pior(b.em))
}

/** A condição do Core com que esta se parece (ela mesma, se não disser). */
export const comoCondicao = (s: Sistema, id: string): string => s.condicoes?.find((c) => c.id === id)?.como ?? id

/** O bônus da origem que conta contra o teto da perícia. */
const origemNoTeto = (s: Sistema, o: OrigemCalc, pericia: string) =>
  s.criacao.pericias.teto_conta_origem === false ? 0 : o.pericias[pericia]?.valor ?? 0
/** Quanto da perícia conta contra o teto: a caixa, a evolução e, se o sistema quiser, a origem. */
export const contraOTeto = (s: Sistema, c: FichaCalc, l: Linha) => l.valor + (l.evoluido ?? 0) + origemNoTeto(s, c.origem, l.id)

/** Troca cada {fórmula} do texto pelo valor (ex.: "{VIDA * 5} de dano" → "60 de dano"). */
export function interpolar(texto: string, vars: Record<string, number>): string {
  return texto.replace(/\{([^{}]+)\}/g, (todo, expr: string) => {
    try { const v = avaliar(expr, vars); return String(Math.round(v * 100) / 100) } catch { return todo }
  })
}

/** Variáveis das fórmulas: as siglas e os papéis (AGILIDADE, VIDA, FORCA…). */
export function variaveisDeFormula(s: Sistema, totais: Record<string, number>): Record<string, number> {
  const vars: Record<string, number> = { ...totais }
  for (const papel of new Set([...Object.keys(PAPEIS_PADRAO), ...Object.keys(s.papeis ?? {})])) {
    const sigla = siglaDoPapel(s, papel)
    if (sigla in totais) vars[papel.toUpperCase()] = totais[sigla]
  }
  return vars
}

/**
 * Calcula a ficha. Com evolução, os totais contam as melhorias, e os limites da criação (pontos,
 * máximos, traços) continuam olhando só para o que foi distribuído ao criar.
 */
export function calcular(s: Sistema, f: Ficha): FichaCalc {
  if (!f.evolucao?.length) return calcularBase(s, f)
  const c = calcularBase(s, comEvolucao(f))
  const b = calcularBase(s, f)
  const juntar = (l: Linha, o: Linha, aviso?: string): Linha => {
    const { aviso: _a, ...resto } = l
    return { ...resto, entrada: o.entrada, valor: o.valor, ...(l.entrada !== o.entrada ? { evoluido: l.entrada - o.entrada } : {}),
             ...(aviso ? { aviso } : {}) }
  }
  return { ...c,
    // o máximo da geração vale sempre; o máximo do sistema, só na criação
    atributos: c.atributos.map((l, i) => juntar(l, b.atributos[i], b.criacao.geracao?.maximo_atributo !== undefined ? l.aviso : b.atributos[i].aviso)),
    pericias: c.pericias.map((l, i) => juntar(l, b.pericias[i], l.aviso)),
    criacao: b.criacao, tracosComprados: b.tracosComprados }
}

function calcularBase(s: Sistema, f: Ficha): FichaCalc {
  const erros: string[] = []
  const itens = itensDaFicha(s, f)
  const especie = acharEspecie(s, f)
  const origem = calcularOrigem(s, f)
  erros.push(...origem.erros)
  const implantes = calcularImplantes(s, f, origem, itens)
  const anatBase = s.anatomias?.find((a) => a.id === (f.ficha.anatomia ?? 'humanoide')) ?? s.anatomias?.[0]
  const doImplante = membrosDeImplante(f, anatBase?.membros ?? [], implantes.lista)
  implantes.avisos.push(...doImplante.avisos)
  for (const i of implantes.lista) {
    if (doImplante.quebrados.has(i.indice)) i.quebrado = true
    if (doImplante.lados.has(i.indice)) i.lados = doImplante.lados.get(i.indice)
  }
  const parados = new Set(implantes.lista.filter((i) => !i.funciona || i.quebrado).map((i) => i.indice))
  // um implante parado não dá nada (ex.: o MP de um braço que parou no Abraço)
  // um implante está sempre no corpo, marcado como equipado ou não
  const noCorpo = (e: { item: string; equipado?: boolean }) => e.equipado || itens.get(e.item)?.tipo === tipoImplante(s)
  const equipados = (f.equipamento ?? []).filter((e, i) => noCorpo(e) && !e.guardado && !parados.has(i)).map((e) => itens.get(e.item))

  // o mesmo item duas vezes conta uma vez, como nas armaduras
  const reducoes = [...new Set(equipados)].flatMap((it) => (it?.reducao ? [{ nome: it.nome, por: it.reducao }] : []))

  // Geração: troca os limites da criação (Cybervamp: 7ª = neófito … 1ª)
  const geracao = geracaoDaFicha(s, f)
  const maximoAtributo = geracao?.maximo_atributo ?? s.criacao.atributos.maximo_na_criacao

  // Atributos: 1 + base + bônus + espécie + armaduras equipadas
  const iniAttr = s.atributo_valor_inicial ?? 1
  const siglaAgi = siglaDoPapel(s, 'agilidade')
  const totais: Record<string, number> = {}
  const semEquipamento: Record<string, number> = {}   // atributos sem o equipamento (teto de perícia)
  const atributos: Linha[] = s.atributos.map((a) => {
    const entrada = f.atributos?.[a.sigla] ?? 0
    const bonus = somaBonus(f, a.sigla)
    let extra = origem.atributos[a.sigla]?.valor ?? 0
    // o máximo de atributo conta a origem e os bônus da ficha, não o equipamento
    const semEquip = iniAttr + entrada + bonus + extra
    semEquipamento[a.sigla] = semEquip
    const partes = [...(origem.atributos[a.sigla]?.partes ?? []), ...partesDaFicha(f, a.sigla)]
    if (a.sigla === siglaAgi) for (const it of equipados) if (it?.mod_agilidade) {
      extra += it.mod_agilidade
      partes.push({ de: it.nome, valor: it.mod_agilidade })
    }
    const total = iniAttr + entrada + bonus + extra
    totais[a.sigla] = total
    // o máximo da criação vale para a caixa (base + pontos); bônus da origem podem passar dele
    const valor = iniAttr + entrada
    const aviso = maximoAtributo !== undefined && valor > maximoAtributo ? `Acima do máximo (${maximoAtributo})` : undefined
    return { id: a.sigla, nome: a.nome, entrada, valor, bonus, extra, total, partes, limiares: limiares(s, total), aviso }
  })

  // Equipamento: peso, armaduras, Fadiga e Mobilidade (Core 1.7)
  const profs = new Set(origem.proficiencias.map((p) => p.id))
  const regrasArm = s.armadura ?? {}
  const classes = regrasArm.classes ?? {}
  let pesoTotal = 0
  let pesoGuardado = 0
  let pesoFadiga = 0
  let pontosMob = 0
  const armaduras: ArmaduraCalc[] = []
  for (const e of f.equipamento ?? []) {
    const it = itens.get(e.item)
    if (!it) { erros.push(`Item não existe no sistema: ${e.item}`); continue }
    const peso = (it.peso_kg ?? 0) * (e.quantidade ?? 1)
    if (e.guardado) { pesoGuardado += peso; continue }
    if (!it.sem_fadiga) { pesoTotal += peso; pesoFadiga += peso }   // implantes, exoesqueleto: não pesam
    const protege = it.tipo === 'armadura' || it.tipo === 'escudo'
    if (!protege || !e.equipado || armaduras.some((a) => a.item.id === it.id)) continue
    const semProficiencia = !!regrasArm.exige_proficiencia && !!it.classe && !profs.has(`armadura_${it.classe}`)
    if (semProficiencia && !it.sem_fadiga) pesoFadiga += peso   // conta em dobro
    pontosMob += it.mobilidade ?? 0
    const durabilidade = it.durabilidade ?? 0
    const gasta = Math.min(durabilidade, f.estado?.desgaste?.[it.id] ?? 0)
    const teto = it.classe && classes[it.classe] ? classes[it.classe].teto : regrasArm.teto_sem_classe ?? 0.5
    armaduras.push({ item: it, durabilidade, gasta, restante: durabilidade - gasta, teto, semProficiencia })
  }
  const forca = totais[siglaDoPapel(s, 'forca')] ?? 0
  // poderes com fadiga_mult (ex.: Potência corta a Fadiga pela metade)
  let multFadiga = 1
  for (const [id, nv] of Object.entries(f.poderes ?? {})) {
    const m = s.poderes?.find((x) => x.id === id)?.fadiga_mult
    if (poderDaFicha(nv).nivel > 0 && m !== undefined) multFadiga *= m
  }
  const fadiga = { valor: forca > 0 ? Math.round((pesoFadiga / forca) * multFadiga * 10) / 10 : 0,
                   peso: Math.round(pesoFadiga * 1000) / 1000, mult: multFadiga }
  const regraMob = regrasArm.mobilidade
  const mobilidade = { pontos: pontosMob, penalidade: regraMob ? pontosMob * regraMob.por_ponto : 0, pericias: regraMob?.pericias ?? [] }
  const esquivaComDesvantagem = armaduras.some((a) => a.semProficiencia)

  // Poderes: cada nível dá bônus na perícia ligada (a do caminho, se houver)
  const regrasPod = s.regras_poderes ?? {}
  const bonusPoder: Record<string, number> = {}
  const partesPoder: Record<string, Parte[]> = {}
  const poderes: PoderCalc[] = []
  const tracosDaFicha = new Set(origem.tracos.map((t) => t.traco.id))
  for (const [id, valor] of Object.entries(f.poderes ?? {})) {
    const pd = s.poderes?.find((x) => x.id === id)
    if (!pd) { erros.push(`Poder não existe no sistema: ${id}`); continue }
    const naFicha = poderDaFicha(valor)
    const nivel = Math.max(0, Math.min(naFicha.nivel, pd.niveis.length))
    const comRegras = (n: NivelPoder): NivelPoder => ({ ...(regrasPod.niveis?.[n.nivel - 1] ?? {}), ...n })
    const niveis = [...pd.niveis].sort((a, b) => a.nivel - b.nivel).filter((n) => n.nivel <= nivel).map(comRegras)
    const avisos: string[] = []
    let caminho: CaminhoPoder | undefined
    if (regrasPod.caminhos?.length) {
      const aceitos = regrasPod.caminhos.filter((c) => !pd.caminhos?.length || pd.caminhos.includes(c.id))
      caminho = aceitos.find((c) => c.id === naFicha.caminho)
      if (!naFicha.caminho) avisos.push(`Escolha o caminho (${aceitos.map((c) => c.nome).join(' ou ')})`)
      else if (!caminho) avisos.push(`${pd.nome} não aceita o caminho "${naFicha.caminho}"`)
    }
    if (caminho?.exige_traco?.length && !caminho.exige_traco.some((t) => tracosDaFicha.has(t))) {
      const nomes = caminho.exige_traco.map((t) => s.tracos?.find((x) => x.id === t)?.nome ?? t)
      avisos.push(`O caminho ${caminho.nome} exige o traço ${nomes.join(' ou ')}`)
    }
    if (caminho?.restrito) {
      const liberados = origem.poderesCaminho[caminho.id] ?? []
      if (!liberados.some((x) => x.poder === '*' || x.poder === pd.id))
        avisos.push(`Pelo ${caminho.nome}, sua origem não dá ${pd.nome}` +
          (liberados.length ? ` (dá ${[...new Set(liberados.map((x) => s.poderes?.find((p) => p.id === x.poder)?.nome ?? x.poder))].join(', ')})` : ''))
    }
    const pericia = caminho?.pericia ?? pd.pericia
    const doPoder = nivel * (pd.bonus_por_nivel ?? 5)
    if (pericia && doPoder) {
      const parte = { de: `${pd.nome} (nível ${nivel})`, valor: doPoder }
      if (regrasPod.bonus_pericia === 'maior') {
        if (!(pericia in bonusPoder) || doPoder > bonusPoder[pericia]) { bonusPoder[pericia] = doPoder; partesPoder[pericia] = [parte] }
      } else {
        bonusPoder[pericia] = (bonusPoder[pericia] ?? 0) + doPoder
        ;(partesPoder[pericia] ??= []).push(parte)
      }
    }
    if (!daOrigem(f, regrasPod.origens) && !(pd.origens?.length && daOrigem(f, pd.origens)))
      avisos.push(`Sua origem não pode ter ${pd.nome}`)
    const especie = f.ficha.especie
    if (pd.exclusivo && pd.de?.length && !(especie && pd.de.includes(especie))) avisos.push('Exclusivo de outra origem')
    poderes.push({ poder: pd, nivel, atual: niveis[niveis.length - 1], niveis, caminho, pericia,
                   aviso: avisos.join('; ') || undefined })
  }

  // Perícias: 1 + pontos + bônus + origem (cultura, traços…) + poderes
  const iniPer = s.pericia_valor_inicial ?? 1
  const tetoAtrib = s.criacao.pericias.teto_atributo
  // a penalidade de Mobilidade, peça por peça
  const partesMob: Parte[] = regraMob ? armaduras.filter((a) => a.item.mobilidade)
    .map((a) => ({ de: `${a.item.nome} (Mobilidade ${a.item.mobilidade})`, valor: a.item.mobilidade! * regraMob.por_ponto })) : []
  const pericias: Linha[] = s.pericias.map((p) => {
    const entrada = f.pericias?.[p.id] ?? 0
    const bonus = somaBonus(f, p.id)
    const extra = (origem.pericias[p.id]?.valor ?? 0) + (bonusPoder[p.id] ?? 0)
      + (mobilidade.pericias.includes(p.id) ? mobilidade.penalidade : 0)
    const total = iniPer + entrada + bonus + extra
    const partes = [...(origem.pericias[p.id]?.partes ?? []), ...(partesPoder[p.id] ?? []),
                    ...(mobilidade.pericias.includes(p.id) ? partesMob : []), ...partesDaFicha(f, p.id)]
    const condicionais = origem.condicionais.filter((c) => c.pericia === p.id)
      .map((c) => ({ valor: c.valor, nome: c.traco.nome, condicao: c.traco.descricao }))
    // Teto: o maior atributo ligado × teto_atributo, até o nível máximo. Contra ele contam os pontos
    // e, salvo com teto_conta_origem: false, os bônus da origem (espécie, cultura, posição, traços);
    // poderes, equipamento e Mobilidade nunca.
    let teto: number | undefined
    let aviso: string | undefined
    if (tetoAtrib && p.atributos?.length) {
      teto = Math.min(s.teste.nivel_maximo ?? 100, Math.max(...p.atributos.map((a) => semEquipamento[a] ?? 0)) * tetoAtrib)
      if (iniPer + entrada + origemNoTeto(s, origem, p.id) > teto) aviso = `Acima do teto (${teto})`
    }
    return { id: p.id, nome: p.nome, entrada, valor: iniPer + entrada, bonus, extra, total, partes, limiares: limiares(s, total),
             ...(condicionais.length ? { condicionais } : {}), ...(teto !== undefined ? { teto } : {}), ...(aviso ? { aviso } : {}) }
  })

  const vars: Record<string, number> = { ...variaveisDeFormula(s, totais), FADIGA: fadiga.valor, PESO: pesoTotal }

  // Contadores (Fome, Virtude…): o estado guarda a diferença em relação ao inicial.
  // O valor atual vira variável das fórmulas, pelo id em maiúsculas (ex.: FOME).
  const num = (x: number | string | undefined, padrao: number) => {
    if (x === undefined) return padrao
    if (typeof x === 'number') return x
    try { return avaliar(x, vars) } catch (e) { erros.push(`Contador: ${(e as Error).message}`); return padrao }
  }
  // contador de outra origem (ex.: Fome de mortal) não aparece e vale 0 nas fórmulas
  for (const c of s.contadores ?? []) if (!daOrigem(f, c.de)) vars[c.id.toUpperCase()] = 0
  const contadores: ContadorCalc[] = (s.contadores ?? []).filter((c) => daOrigem(f, c.de)).map((c) => {
    const min = num(c.min, 0)
    // implantes presos (ex.: Vontade de um vampiro) descontam do máximo, até o mínimo
    const preso = implantes.marcas && implantes.contador === c.id ? implantes.presos : 0
    const max = Math.max(min, num(c.max, Infinity) - preso)
    const inicial = Math.max(min, Math.min(max, num(c.inicial, min)))
    const atual = Math.max(min, Math.min(max, inicial + (f.estado?.contadores?.[c.id] ?? 0)))
    let est: EstadoContador | undefined
    for (const [k, v] of Object.entries(c.estados ?? {}).sort((a, b) => Number(a[0]) - Number(b[0])))
      if (atual >= Number(k)) est = typeof v === 'string' ? { nome: v } : v
    return { contador: c, min, max, inicial, atual, estado: est?.nome, efeito: est?.efeito,
             nivelMaximoPoderes: est?.nivel_maximo_poderes, ...(preso ? { preso } : {}) }
  })
  for (const c of contadores) vars[c.contador.id.toUpperCase()] = c.atual
  const derivados = (s.derivados ?? []).map((d) => {
    let valor = NaN
    try { valor = avaliar(d.formula, vars) } catch (e) { erros.push(`${d.nome}: ${(e as Error).message}`) }
    return { id: d.id, nome: d.nome, valor }
  })
  const dv = (id: string) => derivados.find((d) => d.id === id)?.valor ?? 0

  // Estado de contador que limita o nível dos poderes (ex.: Fome 5, Voraz: até o nível 2)
  let limitePoderes: FichaCalc['limitePoderes']
  for (const c of contadores) if (c.nivelMaximoPoderes !== undefined && (!limitePoderes || c.nivelMaximoPoderes < limitePoderes.nivel))
    limitePoderes = { nivel: c.nivelMaximoPoderes, motivo: `${c.contador.nome} ${c.atual}${c.estado ? ` (${c.estado})` : ''}` }

  // Testes do pacote (ex.: contra a Besta): nível por fórmula; enxergam atributos, contadores,
  // derivados e perícias pelo id
  const varsTeste: Record<string, number> = { ...vars }
  for (const d of derivados) if (!(d.id in varsTeste)) varsTeste[d.id] = d.valor
  for (const p of pericias) varsTeste[p.id] = p.total
  const testes: TesteCalc[] = []
  for (const t of s.testes ?? []) {
    if (!daOrigem(f, t.de)) continue
    let nivel = 0
    try { nivel = Math.round(typeof t.nivel === 'number' ? t.nivel : avaliar(t.nivel, varsTeste)) }
    catch (e) { erros.push(`Teste ${t.nome}: ${(e as Error).message}`); continue }
    let textoFalha = t.texto_falha ? interpolar(t.texto_falha, varsTeste) : undefined
    if (textoFalha && t.falha_se) {
      try { if (!avaliar(t.falha_se, varsTeste)) textoFalha = undefined }
      catch (e) { erros.push(`Teste ${t.nome}: ${(e as Error).message}`) }
    }
    testes.push({ teste: t, nivel, textoFalha })
  }

  // Poderes: teto de nível por fórmula e textos com {fórmula}. Aqui as fórmulas também
  // enxergam as perícias pelo id (ex.: arred_baixo(conviccao / 10)).
  if (poderes.length) {
    const varsPoder: Record<string, number> = { ...vars }
    for (const p of pericias) varsPoder[p.id] = p.total
    let teto: number | undefined
    const nm = regrasPod.nivel_maximo
    if (typeof nm === 'number') teto = nm
    else if (typeof nm === 'string') {
      try { teto = Math.floor(avaliar(nm, varsPoder)) } catch (e) { erros.push(`Nível máximo dos poderes: ${(e as Error).message}`) }
    }
    for (const p of poderes) {
      for (const n of p.niveis) if (n.teste_extra) n.teste_extra = { ...n.teste_extra, falha: interpolar(n.teste_extra.falha, varsPoder) }
      if (teto === undefined) continue
      p.teto = teto
      if (p.nivel > teto) p.aviso = [p.aviso, `Acima do nível máximo (${teto})`].filter(Boolean).join('; ')
    }
  }

  // membros extras da origem (ex.: cauda) entram na anatomia; sem "localizacao", o d6 não os sorteia
  const anatomia = anatBase && origem.membrosExtra.length
    ? { ...anatBase, membros: [...anatBase.membros, ...origem.membrosExtra.filter((m) => !anatBase.membros.some((x) => x.id === m.id))] }
    : anatBase
  // a origem pode mudar o que acontece com um membro (ex.: o tronco de um vampiro em 0 é torpor)
  const porOrigem = (id: string): { ao_zerar?: string; ao_destruir?: string } =>
    Object.assign({}, ...(s.membros_por_origem ?? []).filter((r) => daOrigem(f, r.de)).map((r) => r.membros[id]))
  const saude: MembroCalc[] = (anatomia?.membros ?? []).map((m) => {
    const trocado = doImplante.trocados.get(m.id)
    if (trocado) return saudeDoImplante(f, trocado)
    const original = (totais[siglaDoPapel(s, 'vida')] ?? 0) * m.fator
    const agravado = f.estado?.agravado?.[m.id] ?? 0
    const dano = f.estado?.dano?.[m.id] ?? 0
    const base = original - agravado
    const atual = base - dano
    const estado = agravado >= original ? 'destruido' : atual <= 0 ? 'zerado' : 'ok'
    const daOrig = porOrigem(m.id)
    return { id: m.id, nome: m.nome, base, atual, dano, agravado, estado,
             ao_zerar: daOrig.ao_zerar ?? m.ao_zerar, ao_destruir: daOrig.ao_destruir ?? m.ao_destruir }
  })
  for (const m of doImplante.extras) if (!saude.some((x) => x.id === m.id)) saude.push(saudeDoImplante(f, m))
  for (const m of saude) {
    const id = m.estado === 'destruido' ? m.ao_destruir : m.estado === 'zerado' ? m.ao_zerar : undefined
    if (id) m.condicao = { id, nome: s.condicoes?.find((c) => c.id === id)?.nome ?? id, como: comoCondicao(s, id) }
  }

  const maxima = dv('energia_maxima')
  const gasta = f.estado?.energia_gasta ?? 0
  // Sem 'energia_inicial' no sistema, o combate começa com a Energia máxima (regra antiga).
  const temInicial = derivados.some((d) => d.id === 'energia_inicial')
  const energia = { inicial: temInicial ? dv('energia_inicial') : maxima, maxima, gasta, restante: maxima - gasta,
                    porTurno: dv('energia_por_turno') }

  // Armas: dano = base × Mod; acima do Modificador de Porte, o Mod conta como o MP
  const mult = GRAUS_LIMIAR.map((g) => s.graus.find((x) => x.id === g)?.multiplicador ?? 0)
  const temMP = derivados.some((d) => d.id === 'modificador_porte')
  let mp = dv('modificador_porte')
  for (const it of equipados) mp += Number(it?.mp_bonus ?? 0)
  mp = Math.round(mp * 100) / 100
  const comoArma = (it: Item, modArma: number): ArmaCalc => {
    const limitadaPeloMP = temMP && !it.ignora_mp && modArma > mp
    const mod = limitadaPeloMP ? mp : modArma
    const base = Math.round(s.dano.base_por_mod * mod)
    return { item: it, base, porGrau: mult.map((m) => Math.round(base * m)), mod, limitadaPeloMP,
             semProficiencia: !!it.proficiencia && !profs.has(it.proficiencia),
             coice: !!s.mp?.coice && !!it.ignora_mp && temMP && it.mp_minimo !== undefined && mp < it.mp_minimo }
  }
  const armas: ArmaCalc[] = []
  for (const e of f.equipamento ?? []) {
    const it = itens.get(e.item)
    if (!it || e.guardado || it.tipo !== 'arma' || it.mod_dano === undefined || armas.some((a) => a.item.id === it.id)) continue
    armas.push(comoArma(it, it.mod_dano))
  }
  // O golpe desarmado fica à parte das armas: quem só tem ele apara com Desvantagem.
  const punho = itens.get(ID_DESARMADO) ?? (s.desarmado && { id: ID_DESARMADO, nome: 'Desarmado', tipo: 'arma', ...s.desarmado } as Item)
  const desarmado = punho?.mod_dano !== undefined && !armas.some((a) => a.item.id === ID_DESARMADO) ? comoArma(punho, punho.mod_dano) : null


  // Traços comprados: custo positivo gasta pontos; negativo (Defeito) dá pontos, até o limite
  // Categorias num grupo (ex.: Antecedentes) gastam do total do grupo, não do geral.
  const rt = s.regras_tracos ?? {}
  const grupoDe = new Map<string, string>()
  for (const g of rt.grupos ?? []) for (const c of g.categorias) grupoDe.set(c, g.id)
  const somas: Record<string, { gastos: number; ganhos: number }> = { '': { gastos: 0, ganhos: 0 } }
  for (const [id, v] of Object.entries(f.tracos_comprados ?? {})) {
    const cat = s.tracos?.find((t) => t.id === id)?.categoria
    const g = (cat && grupoDe.get(cat)) || ''
    const soma = (somas[g] ??= { gastos: 0, ganhos: 0 })
    if (v > 0) soma.gastos += v; else soma.ganhos -= v
  }
  const total = (id: string, nome: string, pontos: number, maxNeg?: number): TotalTracos => {
    const { gastos, ganhos } = somas[id] ?? { gastos: 0, ganhos: 0 }
    const disponiveis = pontos + Math.min(ganhos, maxNeg ?? Infinity)
    return { id, nome, gastos, ganhos, disponiveis, passou: gastos > disponiveis }
  }
  const geral = total('', rt.nome ?? 'Traços', (geracao?.pontos_tracos ?? rt.pontos ?? 0) + origem.pontosTracos, rt.maximo_negativos)
  // custos que não são um nível (custos_por_nivel) e mínimos pedidos pela origem (ex.: Recursos pela Classe)
  const avisosTracos: string[] = []
  const nomeTraco = (id: string) => s.tracos?.find((t) => t.id === id)?.nome ?? id
  for (const [id, v] of Object.entries(f.tracos_comprados ?? {})) {
    const t = s.tracos?.find((x) => x.id === id)
    if (t?.custos_por_nivel?.length && nivelDoTraco(t, v) === undefined)
      avisosTracos.push(`${t.nome}: o custo ${v} não é um nível (${t.custos_por_nivel.join(', ')})`)
  }
  for (const [id, m] of Object.entries(origem.tracosMinimos)) {
    const custo = f.tracos_comprados?.[id]
    const nivel = custo === undefined ? 0 : nivelDoTraco(s.tracos?.find((x) => x.id === id), custo) ?? 0
    if (nivel < m.nivel) avisosTracos.push(`${m.de} pede ${nomeTraco(id)} ${m.nivel} ou mais`)
  }
  const tracosComprados = { gastos: geral.gastos, ganhos: geral.ganhos, disponiveis: geral.disponiveis, passou: geral.passou,
    grupos: (rt.grupos ?? []).map((g) => total(g.id, g.nome, geracao?.grupos?.[g.id] ?? g.pontos, g.maximo_negativos)),
    avisos: avisosTracos }

  // Limites da criação (com a geração): pontos, máximos e níveis de poder de graça
  const especieF = s.especies?.find((e) => e.id === f.ficha.especie)
  const subF = especieF?.subespecies?.find((x) => x.id === f.ficha.subespecie)
  const avisosCriacao: string[] = []
  const gerPermitidas = subF?.geracoes?.length ? subF.geracoes : especieF?.geracoes
  if (geracao && gerPermitidas?.length && !gerPermitidas.includes(geracao.valor))
    avisosCriacao.push(`${subF?.nome ?? especieF?.nome} só pode ser da ${s.geracoes?.rotulo ?? 'geração'} ${gerPermitidas.join(', ')}`)
  if (f.ficha.geracao !== undefined && !geracao) avisosCriacao.push(`${s.geracoes?.rotulo ?? 'Geração'} ${f.ficha.geracao} não existe`)
  const metodoCompra = (s.criacao.atributos as { metodos?: { id: string; base?: number; pontos?: number }[] }).metodos?.find((m) => m.id === 'compra')
  const maximoPericia = geracao?.maximo_pericia ?? s.criacao.pericias.maximo_na_criacao
  // o máximo vale para o valor da perícia (a base 1 mais os pontos), não para os pontos
  for (const p of pericias) if (maximoPericia !== undefined && p.valor > maximoPericia)
    avisosCriacao.push(`${p.nome}: ${p.valor}, máximo ${maximoPericia} na criação`)
  const pontosCompra = geracao?.pontos_atributos ?? metodoCompra?.pontos
  const compra = metodoCompra && pontosCompra !== undefined
    ? { base: metodoCompra.base ?? iniAttr, pontos: pontosCompra,
        gastos: atributos.reduce((a, l) => a + l.valor - (metodoCompra.base ?? iniAttr), 0) }
    : undefined
  const iniciais = regrasPod.niveis_iniciais ?? 1
  const usados = poderes.reduce((a, p) => a + Math.max(0, p.nivel - iniciais), 0)
  const criacao: CriacaoCalc = {
    geracao, pontosAtributos: pontosCompra, ...(compra ? { compra } : {}), maximoAtributo,
    pontosPericias: geracao?.pontos_pericias ?? s.criacao.pericias.pontos, maximoPericia,
    periciasGastos: pericias.reduce((a, l) => a + l.entrada, 0),
    niveisPoderes: { gratis: geracao?.niveis_poderes ?? 0, usados }, avisos: avisosCriacao,
  }

  pesoTotal = Math.round(pesoTotal * 1000) / 1000
  pesoGuardado = Math.round(pesoGuardado * 1000) / 1000
  const limite = dv('carga_kg')
  const carga = { limite, carregado: pesoTotal, sobrecarregado: limite > 0 && pesoTotal > limite }

  const cores = calcularCores(s, f, origem, pericias)

  return { especie, origem, atributos, pericias, totais, derivados, anatomia, saude, energia, armas, desarmado,
           poderes, contadores, armaduras, reducoes, tracosComprados, criacao, testes, limitePoderes, pesoTotal, pesoGuardado, carga,
           fadiga, mp, mobilidade, proficiencias: profs, esquivaComDesvantagem, cores, implantes, erros }
}

/** O tipo de item que é implante neste sistema. */
export const tipoImplante = (s: Sistema) => s.implantes?.tipo ?? 'implante'

/**
 * Implantes da ficha: os itens do tipo implante no equipamento, com o lugar do corpo e, para as origens
 * da regra (ex.: os vampiros), as marcas e quanto cada um prende do contador. Ancorados além do que os
 * traços permitem não contam como ancorados (e dão aviso).
 */
export function calcularImplantes(s: Sistema, f: Ficha, origem: OrigemCalc, itens = itensDaFicha(s, f)): ImplantesCalc {
  const r = s.implantes
  const tipo = tipoImplante(s)
  const marcas = !!r && !!r.de?.length && daOrigem(f, r.de)
  let custo = r?.custo ?? 1
  let ancorados = 0
  for (const t of origem.tracos) {
    const im = t.traco.implantes
    if (!im) continue
    if (im.custo !== undefined) custo = Math.max(custo, im.custo)
    if (im.ancorados) {
      // comprado mais de uma vez: o custo pago é um múltiplo do custo do traço
      const pago = f.tracos_comprados?.[t.traco.id]
      const vezes = typeof pago === 'number' && typeof t.traco.custo === 'number' && t.traco.custo > 0
        ? Math.max(1, Math.floor(pago / t.traco.custo)) : 1
      ancorados += im.ancorados * vezes
    }
  }
  const campoPara = r?.para
  const lista: ImplanteCalc[] = []
  let usados = 0
  const avisos: string[] = []
  ;(f.equipamento ?? []).forEach((e, indice) => {
    const item = itens.get(e.item)
    if (!item || item.tipo !== tipo || e.guardado) return
    const antes = marcas && !!e.antes
    let ancorado = false
    if (marcas && !antes && e.ancorado) {
      if (usados < ancorados) { ancorado = true; usados++ }
      else avisos.push(`${item.nome}: marcado como ancorado, mas os traços só ancoram ${ancorados}`)
    }
    const para = marcas && !!campoPara && item[campoPara] === true
    const funciona = !para || !!e.funcionando
    const preso = marcas && r?.contador && !antes && !ancorado ? custo : 0
    lista.push({ indice, item, onde: typeof item.onde === 'string' && item.onde ? item.onde : 'Outros',
                 antes, ancorado, para, funciona, preso })
  })
  const presos = lista.reduce((t, i) => t + i.preso, 0)
  return { lista, marcas, marcaAntes: r?.marca_antes ?? 'Antes', contador: r?.contador, custo, ancorados, presos, avisos }
}

/** A regra de cor das escamas vale para esta ficha? */
export function temCores(s: Sistema, f: Ficha): boolean {
  const r = s.cores_escamas
  return !!r && (!r.especies?.length || (!!f.ficha.especie && r.especies.includes(f.ficha.especie)))
}

function calcularCores(s: Sistema, f: Ficha, origem: OrigemCalc, pericias: Linha[]): CorCalc | undefined {
  const r = s.cores_escamas
  if (!r || !temCores(s, f)) return undefined
  const porId = new Map(r.fontes.map((x) => [x.id, x]))
  const escolhidas = (f.ficha.cores ?? []).map((id) => porId.get(id)).filter((x): x is FonteCor => !!x)
  // traços que reduzem a toxicidade (e cujo bônus condicional entra no teste)
  const tracos = new Set(origem.tracos.map((t) => t.traco.id))
  const reducao = Math.max(0, ...Object.entries(r.reducao ?? {}).filter(([t]) => tracos.has(t)).map(([, n]) => n))
  const linha = pericias.find((p) => p.id === r.pericia)
  const bonusTeste = origem.condicionais
    .filter((c) => c.pericia === r.pericia && (r.reducao ?? {})[c.traco.id] !== undefined)
    .reduce((a, c) => a + c.valor, 0)
  const fontes = escolhidas.map((fonte) => {
    const i = Math.max(0, r.niveis.indexOf(fonte.toxicidade) - reducao)
    const nivel = r.niveis[i] ?? fonte.toxicidade
    const grau = r.testes[nivel]
    return { fonte, nivel, ...(grau ? { teste: { grau, nivel: (linha?.total ?? 0) + bonusTeste } } : {}) }
  })
  const cores = escolhidas.map((x) => x.cor)
  const descricao = !cores.length ? (r.sem_escolha ?? 'Sem consagração')
    : cores.length === 1 ? cores[0]
    : `multicor: ${cores.slice(0, -1).join(', ')} e ${cores[cores.length - 1]}`
  const efeitos = (f.estado?.intoxicacao ?? []).map((e) => ({ fonte: porId.get(e.fonte), permanente: !!e.permanente }))
    .filter((e): e is { fonte: FonteCor; permanente: boolean } => !!e.fonte)
  return { regras: r, descricao, fontes, efeitos }
}

/** Quanto os implantes tiram de cada golpe desse tipo, depois da armadura. */
export const reducaoContra = (c: FichaCalc, tipo: string) => c.reducoes.reduce((a, r) => a + Math.max(0, r.por[tipo] ?? 0), 0)

/**
 * Quanto a armadura absorve de um golpe num membro (Core 1.7): a Resistência
 * ao tipo, até o teto da classe (leve 25%, média 50%, pesada 60% do golpe) e
 * a Durabilidade que sobra. Peças no mesmo membro não se somam: vale a que mais
 * protege. Sem regra de classes, o teto é metade do golpe.
 */
export function absorverArmadura(s: Sistema, f: Ficha, membroId: string, valor: number, tipo: string):
  { passa: number; absorvido: number; reduzido: number; desgaste: Record<string, number> } {
  const calc = calcular(s, f)
  const semLimite = (s.armadura as { limite?: string } | undefined)?.limite === 'sem_limite'
  const extra = calc.saude.find((m) => m.id === membroId)?.implante?.extra
  let melhor: { id: string; r: number } | null = null
  for (const a of calc.armaduras) {
    if (a.item.tipo === 'escudo') continue   // escudo só pela reação de aparar
    if (extra ? !a.item.cobre_membros_extras : a.item.membros?.length && !a.item.membros.includes(membroId)) continue
    const teto = semLimite ? valor : Math.floor(valor * a.teto)
    const r = Math.min(a.item.resistencia?.[tipo] ?? 0, a.restante, teto)
    if (r > 0 && (!melhor || r > melhor.r)) melhor = { id: a.item.id, r }
  }
  const absorvido = melhor?.r ?? 0
  // depois da armadura: reduções que não têm teto nem se desgastam
  const reduzido = Math.min(valor - absorvido, reducaoContra(calc, tipo))
  return { passa: valor - absorvido - reduzido, absorvido, reduzido, desgaste: melhor ? { [melhor.id]: melhor.r } : {} }
}

/**
 * Aplica dano a um membro, separando o dano agravado (regra Core).
 * Com o tipo de dano, a armadura absorve primeiro e se desgasta.
 */
export function aplicarDano(s: Sistema, f: Ficha, membroId: string, valor: number, tipo?: string): Ficha {
  let golpe = valor
  const desgaste = { ...(f.estado?.desgaste ?? {}) }
  if (tipo) {
    const a = absorverArmadura(s, f, membroId, valor, tipo)
    golpe = a.passa
    for (const [k, v] of Object.entries(a.desgaste)) desgaste[k] = (desgaste[k] ?? 0) + v
  }
  const calc = calcular(s, f)
  const m = calc.saude.find((x) => x.id === membroId)
  if (!m) return f
  const restante = Math.max(m.atual, 0)
  const comum = Math.min(golpe, restante)
  const agravado = m.implante ? 0 : golpe - comum   // num implante, o excesso se perde
  const estado = { ...(f.estado ?? {}), dano: { ...(f.estado?.dano ?? {}) }, agravado: { ...(f.estado?.agravado ?? {}) },
                   energia_gasta: f.estado?.energia_gasta ?? 0, desgaste }
  if (!Object.keys(desgaste).length) delete (estado as { desgaste?: unknown }).desgaste
  estado.dano[membroId] = (estado.dano[membroId] ?? 0) + comum
  if (agravado > 0) {
    // o agravado reduz a saúde base; o membro fica em 0 sobre a base nova
    estado.agravado[membroId] = (estado.agravado[membroId] ?? 0) + agravado
    estado.dano[membroId] = m.base - agravado
  }
  return { ...f, estado }
}

/** Energia gasta para começar o combate com a Energia inicial (Core 1.7). */
export function gastaParaIniciarCombate(c: FichaCalc): number {
  return Math.max(0, c.energia.maxima - c.energia.inicial)
}

// ---------------------------------------------------------------------------
// Descanso: a cura de horas dormidas, conforme a origem (Combate → Saúde → Descansar)
// ---------------------------------------------------------------------------
/** A regra de descanso desta ficha: da subespécie, senão da espécie, senão do sistema. */
export function regraDescanso(s: Sistema, f: Ficha): { regra: RegraDescanso; de: string } | undefined {
  const esp = s.especies?.find((e) => e.id === f.ficha.especie)
  const sub = esp?.subespecies?.find((x) => x.id === f.ficha.subespecie)
  if (sub?.descanso) return { regra: sub.descanso, de: sub.nome }
  if (esp?.descanso) return { regra: esp.descanso, de: esp.nome }
  return s.descanso ? { regra: s.descanso, de: s.pacote.nome } : undefined
}

/** Os traços da ficha que mudam a cura do descanso. */
export function tracosDoDescanso(s: Sistema, f: Ficha): {
  id: string; nome: string; multiplicador: number; salvo_se?: string; contadores?: Record<string, number>
}[] {
  const calc = calcular(s, f)
  return calc.origem.tracos.filter((t) => t.traco.descanso)
    .map((t) => ({ id: t.traco.id, nome: t.traco.nome, ...t.traco.descanso!, multiplicador: t.traco.descanso!.multiplicador ?? 1 }))
}

export interface ResultadoDescanso {
  ficha: Ficha
  /** pontos de vida curados em cada parte do corpo */
  curado: Record<string, number>
  /** dano agravado que saiu de cada parte */
  agravado: Record<string, number>
  multiplicador: number
  /** contadores que mudaram ao despertar: o valor novo */
  contadores: Record<string, number>
  explicacao: string
}

/**
 * Descansa: cura o dano comum de cada parte conforme a regra da origem (o agravado, só se ela disser),
 * aplica os traços (metade, nada) e muda os contadores do despertar.
 *  - horas: as horas dormidas;
 *  - condicao: o jogador marcou a condição da regra "completo" (ex.: dormiu no sepulcro);
 *  - ressalvas: ids dos traços cuja ressalva vale (ex.: havia terra natal no sepulcro).
 */
export function descansar(s: Sistema, f: Ficha, op: { horas: number; condicao?: boolean; ressalvas?: string[] }): ResultadoDescanso {
  const r = regraDescanso(s, f)
  const calc = calcular(s, f)
  const horas = Math.max(0, op.horas || 0)
  const tracos = tracosDoDescanso(s, f)
  const multiplicador = tracos.filter((t) => !(t.salvo_se && op.ressalvas?.includes(t.id)))
    .reduce((m, t) => m * t.multiplicador, 1)
  const curado: Record<string, number> = {}
  const agravado: Record<string, number> = {}
  let completo = !r?.regra.horas || horas >= r.regra.horas   // vale como descanso completo?
  let explicacao = 'O sistema não define o descanso.'
  if (r) {
    const { regra } = r
    let porParte: (dano: number) => number = () => 0
    let doAgravado = 0
    const vars: Record<string, number> = { ...variaveisDeFormula(s, calc.totais), FADIGA: calc.fadiga.valor, PESO: calc.pesoTotal }
    for (const c of calc.contadores) vars[c.contador.id.toUpperCase()] = c.atual
    const conta = (x: string | number) => {
      try { return typeof x === 'number' ? x : avaliar(x, vars) } catch { return 0 }   // a validação do pacote avisa
    }
    if (regra.modo === 'por_hora') {
      const porHora = conta(regra.formula ?? '0')
      porParte = (dano) => Math.min(dano, Math.floor(porHora * horas * multiplicador))
      explicacao = `${Math.floor(porHora * multiplicador * 100) / 100} pontos por hora em cada parte, por ${horas} h`
    } else if (regra.modo === 'completo') {
      const vale = !regra.condicao || !!op.condicao
      porParte = (dano) => (vale ? Math.floor(dano * Math.min(1, multiplicador)) : 0)
      if (!vale) completo = false
      if (vale && regra.agravado !== undefined) doAgravado = Math.max(0, Math.floor(conta(regra.agravado) * Math.min(1, multiplicador)))
      explicacao = vale ? `o descanso cura o dano comum${doAgravado ? ` e até ${doAgravado} do agravado em cada parte` : ''}` : `sem a condição (${regra.condicao}), o descanso não cura`
    } else {
      explicacao = 'recarga: as horas não curam'
    }
    if (multiplicador !== 1 && regra.modo !== 'recarga')
      explicacao += multiplicador === 0 ? ' (zerada pelos traços)' : ` (× ${multiplicador} pelos traços)`
    for (const m of calc.saude) {
      if (m.implante || seConserta(s, f, m)) continue   // não sara: conserta-se
      const dano = f.estado?.dano?.[m.id] ?? 0
      const cura = dano > 0 ? porParte(dano) : 0
      if (cura > 0) curado[m.id] = cura
      const menos = m.estado === 'destruido' ? 0 : Math.min(m.agravado, doAgravado)
      if (menos > 0) agravado[m.id] = menos
    }
  }
  // quem descansa acorda com a Energia cheia
  const estado = { ...(f.estado ?? {}), dano: { ...(f.estado?.dano ?? {}) }, agravado: { ...(f.estado?.agravado ?? {}) },
                   energia_gasta: 0 }
  delete estado.consertos   // um novo dia, uma nova tentativa
  for (const [m, v] of Object.entries(curado)) {
    const resto = (estado.dano[m] ?? 0) - v
    if (resto > 0) estado.dano[m] = resto
    else delete estado.dano[m]
  }
  for (const [m, v] of Object.entries(agravado)) {
    const resto = estado.agravado[m] - v
    if (resto > 0) estado.agravado[m] = resto
    else delete estado.agravado[m]
  }
  // contadores ao despertar (ex.: Fome +1), os da regra da origem mais os dos traços
  // (ex.: Sede Constante, Fome +1 a mais), sem passar dos limites
  const contadores: Record<string, number> = {}
  const deltas = { ...(f.estado?.contadores ?? {}) }
  const somas: Record<string, number> = {}
  const aoMaximo = new Set<string>()
  for (const [id, v] of Object.entries(r?.regra.contadores ?? {})) if (v === 'max') { if (completo) aoMaximo.add(id) } else somas[id] = v
  for (const t of tracos) for (const [id, v] of Object.entries(t.contadores ?? {})) somas[id] = (somas[id] ?? 0) + v
  for (const id of aoMaximo) {
    const c = calc.contadores.find((x) => x.contador.id === id)
    delete somas[id]
    if (!c || !Number.isFinite(c.max) || c.atual >= c.max) continue
    deltas[id] = c.max - c.inicial
    contadores[id] = c.max
  }
  for (const [id, soma] of Object.entries(somas)) {
    const c = calc.contadores.find((x) => x.contador.id === id)
    if (!c || !soma) continue
    const novo = Math.max(c.min, Math.min(c.max, c.atual + soma))
    deltas[id] = novo - c.inicial
    contadores[id] = novo
  }
  const novoEstado = Object.keys(contadores).length ? { ...estado, contadores: deltas } : estado
  return { ficha: { ...f, estado: novoEstado }, curado, agravado, multiplicador, contadores, explicacao }
}

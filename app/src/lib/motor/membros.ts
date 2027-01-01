// Membros de implante: braços, pernas, caudas… que têm Durabilidade no lugar de pontos de vida.
//  - "traz_membros" num implante põe membros a mais na ficha, cada um preso a um da anatomia ("junto");
//  - "troca_membro" troca membros da anatomia (o Braço cibernético; as Pernas cibernéticas, as duas).
// O dano neles é sempre comum e o excesso se perde; em 0, o membro é destruído. Não saram: consertam-se
// com a regra membros_implante.conserto do sistema. As mesmas contas estão em ferramentas/sarp.py.
import { ORDEM_GRAUS } from './acerto'
import { calcular, daOrigem, itensDaFicha, tipoImplante, type FichaCalc, type MembroCalc } from './ficha'
import type { Ficha, Item, Membro, Sistema } from './tipos'

export interface MembroImplante {
  id: string; nome: string; durabilidade: number
  indice: number         // o implante, em f.equipamento
  item: Item
  extra: boolean         // a mais (true) ou no lugar do original
  junto?: string         // extra: o membro da anatomia a que está preso
  ao_destruir?: string
}
export interface MembrosDeImplante {
  trocados: Map<string, MembroImplante>
  extras: MembroImplante[]
  /** índice do implante → membros que ele ocupa (para gravar a escolha na ficha) */
  lados: Map<number, string[]>
  copias: Map<number, number>
  /** implantes com todos os membros destruídos: param de funcionar */
  quebrados: Set<number>
  avisos: string[]
}

export function membrosDeImplante(f: Ficha, anatomia: Membro[], lista: { indice: number; item: Item }[]): MembrosDeImplante {
  const r: MembrosDeImplante = { trocados: new Map(), extras: [], lados: new Map(), copias: new Map(), quebrados: new Set(), avisos: [] }
  const eq = f.equipamento ?? []
  const quantos = (item: Item) => item.troca_membro?.escolher ?? item.troca_membro?.membros.length ?? 0
  const porId = new Map(anatomia.map((m) => [m.id, m]))
  const trocas = lista.filter((x) => x.item.troca_membro)
  // primeiro os lados já escolhidos; depois, quem não escolheu fica com o primeiro livre
  const ocupado = new Set<string>()
  for (const x of trocas) {
    const lados = (eq[x.indice].lados ?? []).filter((m, i, l) => l.indexOf(m) === i && !ocupado.has(m) && porId.has(m) && x.item.troca_membro!.membros.includes(m))
      .slice(0, quantos(x.item))
    lados.forEach((m) => ocupado.add(m))
    r.lados.set(x.indice, lados)
  }
  for (const x of trocas) {
    const lados = r.lados.get(x.indice)!
    for (const m of x.item.troca_membro!.membros)
      if (lados.length < quantos(x.item) && porId.has(m) && !ocupado.has(m)) { lados.push(m); ocupado.add(m) }
    if (!lados.length) r.avisos.push(`${x.item.nome}: não há membro livre para trocar`)
    for (const id of lados) {
      const m = porId.get(id)!
      r.trocados.set(id, { id, nome: m.nome, durabilidade: x.item.troca_membro!.durabilidade, indice: x.indice, item: x.item, extra: false, ao_destruir: m.ao_destruir })
    }
  }
  // o mesmo implante duas vezes: a cópia tem outros ids, que não mudam se a primeira for removida
  const comMembros = lista.filter((x) => x.item.traz_membros?.length)
  const usadas = new Set(comMembros.flatMap((x) => (eq[x.indice].copia ? [`${x.item.id}/${eq[x.indice].copia}`] : [])))
  for (const x of comMembros) {
    let copia = eq[x.indice].copia ?? 0
    if (!copia) { copia = 1; while (usadas.has(`${x.item.id}/${copia}`)) copia++; usadas.add(`${x.item.id}/${copia}`) }
    r.copias.set(x.indice, copia)
    for (const m of x.item.traz_membros!)
      r.extras.push({ id: copia > 1 ? `${m.id}_${copia}` : m.id, nome: copia > 1 ? `${m.nome} (${copia})` : m.nome,
                      durabilidade: m.durabilidade, junto: m.junto, indice: x.indice, item: x.item, extra: true })
  }
  const vivos = new Map<number, boolean>()
  for (const m of [...r.trocados.values(), ...r.extras])
    vivos.set(m.indice, !!vivos.get(m.indice) || (f.estado?.dano?.[m.id] ?? 0) < m.durabilidade)
  for (const [i, vivo] of vivos) if (!vivo) r.quebrados.add(i)
  return r
}

/** O estado de um membro de implante, como os outros da lista de saúde. */
export function saudeDoImplante(f: Ficha, m: MembroImplante): MembroCalc {
  const dano = f.estado?.dano?.[m.id] ?? 0
  const atual = m.durabilidade - dano
  return { id: m.id, nome: m.nome, base: m.durabilidade, atual, dano, agravado: 0, estado: atual <= 0 ? 'destruido' : 'ok',
           ao_destruir: m.ao_destruir, implante: { nome: m.item.nome, extra: m.extra, ...(m.junto ? { junto: m.junto } : {}) } }
}

/**
 * Sorteia o local do golpe: o dado da anatomia e, se o membro tem extras presos a ele, uma segunda
 * rolagem entre ele e os extras. Um membro de implante destruído já não está lá para ser atingido.
 */
export function sortearLocal(c: FichaCalc, aleatorio: () => number = Math.random): { dado: number; membro?: MembroCalc } {
  const faces = parseInt(c.anatomia?.dado_localizacao.replace(/^d/, '') ?? '', 10) || 6
  const dado = 1 + Math.floor(aleatorio() * faces)
  const alvo = c.anatomia?.membros.find((m) => m.localizacao.includes(dado))
  const original = c.saude.find((m) => m.id === alvo?.id)
  if (!original) return { dado, membro: c.saude[0] }
  const extras = c.saude.filter((m) => m.implante?.junto === original.id && m.estado !== 'destruido')
  if (!extras.length) return { dado, membro: original }
  const opcoes = original.implante && original.estado === 'destruido' ? extras : [original, ...extras]
  return { dado, membro: opcoes[Math.floor(aleatorio() * opcoes.length)] }
}

/**
 * Depois de instalar, trocar ou remover um implante: grava o lado e a cópia de cada um, e limpa o dano
 * dos membros que mudaram de dono (um braço novo chega inteiro, e o que saiu leva o dano dele).
 */
export function acertarMembros(s: Sistema, antes: Ficha, f: Ficha) {
  const mapa = (x: Ficha) => {
    const itens = itensDaFicha(s, x)
    const lista = (x.equipamento ?? []).flatMap((e, indice) => {
      const item = itens.get(e.item)
      return item && !e.guardado && item.tipo === tipoImplante(s) && (item.troca_membro || item.traz_membros) ? [{ indice, item }] : []
    })
    const an = s.anatomias?.find((a) => a.id === (x.ficha.anatomia ?? 'humanoide')) ?? s.anatomias?.[0]
    return membrosDeImplante(x, an?.membros ?? [], lista)
  }
  const de = mapa(antes), para = mapa(f)
  for (const [i, lados] of para.lados) f.equipamento![i].lados = [...lados]
  for (const [i, copia] of para.copias) if (copia > 1) f.equipamento![i].copia = copia
  const fonte = (m: MembrosDeImplante) => new Map([...m.trocados.values(), ...m.extras].map((x) => [x.id, x.item.id]))
  const a = fonte(de), b = fonte(para)
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    if (a.get(id) === b.get(id)) continue
    if (f.estado?.dano) delete f.estado.dano[id]
    if (f.estado?.agravado) delete f.estado.agravado[id]
    if (f.estado?.consertos) f.estado.consertos = f.estado.consertos.filter((x) => x !== id)
  }
}

// ---------------------------------------------------------------------------
// Conserto (membros_implante.conserto)
// ---------------------------------------------------------------------------
/** O membro se conserta em vez de curar? Os de implante, e o corpo das origens de conserto.corpo. */
export const seConserta = (s: Sistema, f: Ficha, m: MembroCalc) => {
  const r = s.membros_implante?.conserto
  if (!r) return false
  if (m.implante) return true
  if (!r.corpo) return false
  if (Array.isArray(r.corpo)) return r.corpo.length > 0 && daOrigem(f, r.corpo)
  return Object.entries(r.corpo).some(([o, membros]) => daOrigem(f, [o]) && (membros === 'todos' || membros.includes(m.id)))
}

/** Por que não dá para consertar agora (undefined: dá). */
export function impedeConserto(f: Ficha, m: MembroCalc): string | undefined {
  if (m.estado === 'destruido') return 'Destruído: não tem conserto'
  if (m.dano + m.agravado <= 0) return 'Está inteiro'
  if (f.estado?.consertos?.includes(m.id)) return 'Já houve uma tentativa hoje'
}

/** A fração da Durabilidade que o grau devolve. Um sucesso fora da lista vale o maior abaixo dele. */
export function fracaoDoConserto(s: Sistema, grau: string): number {
  const graus = s.membros_implante?.conserto?.graus ?? {}
  if (grau in graus) return graus[grau]
  const ordem = ORDEM_GRAUS as readonly string[]
  for (let i = ordem.indexOf(grau); i >= ordem.indexOf('parcial'); i--) if (ordem[i] in graus) return graus[ordem[i]]
  return 0
}

/** Quantos pontos o membro ganha (ou perde) com esse grau: a fração do máximo dele, até ficar inteiro ou em 0. */
export const pontosDoConserto = (s: Sistema, m: MembroCalc, grau: string): number =>
  Math.max(-Math.max(0, m.atual), Math.min(m.dano + m.agravado, Math.round((m.base + m.agravado) * fracaoDoConserto(s, grau))))

/** Uma tentativa de conserto com esse grau, que tira primeiro o dano comum e depois o agravado: a ficha nova e quantos pontos voltaram (negativo: perdeu). */
export function consertarMembro(s: Sistema, f: Ficha, membro: string, grau: string): { ficha: Ficha; pontos: number } {
  const m = calcular(s, f).saude.find((x) => x.id === membro)
  if (!m || impedeConserto(f, m)) return { ficha: f, pontos: 0 }
  const pontos = pontosDoConserto(s, m, grau)
  const doComum = Math.min(m.dano, pontos)
  const dano = { ...(f.estado?.dano ?? {}), [membro]: m.dano - doComum }
  const agravado = { ...(f.estado?.agravado ?? {}), [membro]: m.agravado - Math.max(0, pontos - doComum) }
  if (!dano[membro]) delete dano[membro]
  if (!agravado[membro]) delete agravado[membro]
  return { ficha: { ...f, estado: { ...(f.estado ?? {}), dano, agravado, consertos: [...(f.estado?.consertos ?? []), membro] } }, pontos }
}

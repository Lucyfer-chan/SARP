// O "juiz" do mapa: o app do Mestre resolve as ações que os jogadores pedem no mapa.
//
// Sem servidor, só quem pode mudar a ficha do alvo e o desenho do mapa resolve: o Mestre.
// Quem ataca rola o próprio ataque (e gasta a própria Energia); o app do Mestre, aberto na
// mesa ou no mapa, pega o pedido, rola a reação do alvo, o local do golpe e a armadura, grava
// o dano na ficha do alvo e escreve o resultado no registro. Portas abrem e fecham do mesmo
// jeito. Sem o Mestre conectado, o pedido espera.
import { deltaDoEstado, resolverAtaque } from './motor/ataque'
import { nomeGrau } from './motor/acerto'
import { estado } from './estado.svelte'
import type { AcaoMapa } from './nuvem/mapa'

/** Troca uma porta e diz como ela ficou (null: a porta não existe mais). */
export type TrocarPorta = (mapa: string, parede: string) => Promise<'aberta' | 'fechada' | 'trancada' | null>

const emAndamento = new Set<string>()

/** Resolve as ações pendentes da lista (o Mestre chama a cada mudança no registro). */
export async function resolverPendentes(mesa: string, acoes: AcaoMapa[], porta?: TrocarPorta) {
  for (const a of acoes) {
    if (a.estado !== 'pendente' || emAndamento.has(a.id)) continue
    emAndamento.add(a.id)
    try { await resolverUma(mesa, a, porta) } catch { /* fica no registro; o Mestre vê o erro lá */ } finally { emAndamento.delete(a.id) }
  }
}

async function resolverUma(mesa: string, pedido: AcaoMapa, porta?: TrocarPorta) {
  const n = await import('./nuvem/mapa')
  const a = await n.pegarAcao(mesa, pedido.id)
  if (!a) return
  try {
    if (a.tipo === 'porta') {
      const r = porta ? await porta(a.mapa, a.alvo.parede ?? '') : await n.trocarPorta(mesa, a.mapa, a.alvo.parede ?? '')
      if (r === 'trancada') return await n.concluirAcao(mesa, a.id, 'recusado', `${a.ator.nome} tentou abrir: ${minuscula(a.alvo.nome)} está trancada.`)
      if (!r) return await n.concluirAcao(mesa, a.id, 'recusado', `${a.alvo.nome} não existe mais.`)
      return await n.concluirAcao(mesa, a.id, 'feito', `${a.ator.nome} ${r === 'aberta' ? 'abriu' : 'fechou'} ${minuscula(a.alvo.nome)}.`)
    }
    if (a.tipo === 'ataque' && a.ataque) {
      const at = a.ataque
      const fichas = (await estado.estadoMesa(mesa, 0)).fichas ?? []
      const alvo = a.alvo.ficha ? fichas.find((f) => f.dono === a.alvo.ficha!.dono && f.id === a.alvo.ficha!.id) : undefined
      const s = alvo ? estado.sistema(alvo.dados.ficha.sistema) : undefined
      const rolou = `${a.ator.nome} atacou ${a.alvo.nome} com ${at.arma} (${at.pericia} ${at.nivel}, d20 ${at.dados.join(' e ')}): ${s ? nomeGrau(s, at.grau) : at.grau}.`
      if (!alvo || !s)
        return await n.concluirAcao(mesa, a.id, 'feito', `${rolou} O alvo não tem ficha na mesa: o Mestre aplica o dano na mão.`)
      const r = resolverAtaque(s, alvo.dados, a.alvo.nome, at, { emCombate: at.emCombate })
      const delta = deltaDoEstado(alvo.dados, r.ficha)
      const mudou = delta.energia_gasta || Object.keys(delta.dano).length || Object.keys(delta.agravado).length || Object.keys(delta.desgaste).length
      if (mudou) await estado.mudarEstadoDaFicha(mesa, alvo.dono, alvo.id, delta)
      return await n.concluirAcao(mesa, a.id, 'feito', `${rolou} ${r.texto}`)
    }
    await n.concluirAcao(mesa, a.id, 'recusado', 'Ação desconhecida.')
  } catch (e) {
    await n.concluirAcao(mesa, a.id, 'recusado', `Não deu para resolver: ${(e as Error).message}`).catch(() => {})
  }
}

const minuscula = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

// Aviso de "é a sua vez" na iniciativa.
//
// Com o app aberto (em qualquer tela, até em segundo plano), o app vigia o combate das mesas onde
// a pessoa tem personagem. Quando chega a vez de um personagem dela (não de um NPC):
//   - mostra uma faixa no topo, com um som curto e, no celular, uma vibração;
//   - se o app estiver escondido e a pessoa tiver ligado os avisos do aparelho, manda uma
//     notificação do sistema (navegador, Windows/Linux ou Android).
// O plano grátis do Firebase não tem servidor para avisar com o app fechado.
import { estado } from './estado.svelte'
import { plataforma } from './plataforma'

export interface Participante { chave: string; nome: string; dono: string; npc: boolean }
export interface CombateVisto { rodada: number; vez: number; ordem: Participante[] }

export const avisoVez = $state({
  atual: null as { mesa: string; nomeMesa: string; personagem: string; rodada: number } | null,
  /** a pessoa quer notificações do sistema (e deu a permissão) */
  doAparelho: lerPreferencia(),
})

const CHAVE = 'sarp-aviso-vez-aparelho'
function lerPreferencia(): boolean { try { return localStorage.getItem(CHAVE) === 'sim' } catch { return false } }

/** É a vez de um personagem desta pessoa? Devolve o participante da vez, ou null. */
export function vezDe(combate: CombateVisto | null, usuario: string | undefined): Participante | null {
  const p = combate?.ordem?.[combate.vez]
  if (!p || p.npc || !usuario) return null
  return p.dono.toLowerCase() === usuario.toLowerCase() ? p : null
}

const avisadas = new Map<string, string>()     // mesa → "rodada:vez" já avisada

export function receberCombate(mesa: string, combate: CombateVisto | null) {
  const p = vezDe(combate, estado.conta?.usuario)
  if (!p || !combate) {
    if (avisoVez.atual?.mesa === mesa) avisoVez.atual = null      // a vez passou
    return
  }
  const marca = `${combate.rodada}:${combate.vez}`
  if (avisadas.get(mesa) === marca) return
  avisadas.set(mesa, marca)
  const nomeMesa = estado.mesas.find((m) => m.id === mesa)?.nome ?? 'a mesa'
  avisoVez.atual = { mesa, nomeMesa, personagem: p.nome, rodada: combate.rodada }
  chamarAtencao(`Vez de ${p.nome}`, `Rodada ${combate.rodada} em ${nomeMesa}.`)
}

function bipe() {
  try {
    const ctx = new AudioContext()
    const o = ctx.createOscillator(), g = ctx.createGain()
    o.type = 'sine'; o.frequency.value = 880
    g.gain.setValueAtTime(0.0001, ctx.currentTime)
    g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35)
    o.connect(g).connect(ctx.destination)
    o.start(); o.stop(ctx.currentTime + 0.4)
    o.onended = () => ctx.close()
  } catch { /* sem som neste aparelho */ }
}

async function notificar(titulo: string, corpo: string) {
  if (plataforma === 'desktop') {
    const n = await import('@tauri-apps/plugin-notification')
    if (await n.isPermissionGranted()) n.sendNotification({ title: titulo, body: corpo })
  } else if (plataforma === 'android') {
    const { LocalNotifications } = await import('@capacitor/local-notifications')
    await LocalNotifications.schedule({ notifications: [{ id: Date.now() % 2147483647, title: titulo, body: corpo }] })
  } else if ('Notification' in window && Notification.permission === 'granted') {
    new Notification(titulo, { body: corpo, tag: 'sarp-vez' })
  }
}

function chamarAtencao(titulo: string, corpo: string) {
  bipe()
  try { navigator.vibrate?.([200, 100, 200]) } catch { /* sem vibração */ }
  if (avisoVez.doAparelho && typeof document !== 'undefined' && document.hidden) notificar(titulo, corpo).catch((e) => console.warn('SARP: aviso do aparelho', e))
}

/** Liga ou desliga as notificações do sistema. Ligar pede a permissão (precisa de um toque da pessoa). */
export async function ligarAvisoDoAparelho(ligar: boolean): Promise<string | null> {
  if (!ligar) { guardar(false); return null }
  try {
    let ok = false
    if (plataforma === 'desktop') {
      const n = await import('@tauri-apps/plugin-notification')
      ok = (await n.isPermissionGranted()) || (await n.requestPermission()) === 'granted'
    } else if (plataforma === 'android') {
      const { LocalNotifications } = await import('@capacitor/local-notifications')
      ok = (await LocalNotifications.requestPermissions()).display === 'granted'
    } else if ('Notification' in window) {
      ok = Notification.permission === 'granted' || (await Notification.requestPermission()) === 'granted'
    }
    guardar(ok)
    return ok ? null : 'O aparelho não deu permissão para avisos. Dá para liberar nas configurações dele.'
  } catch (e) {
    guardar(false)
    return `Não deu para ligar os avisos: ${(e as Error).message}`
  }
}
function guardar(v: boolean) {
  avisoVez.doAparelho = v
  try { localStorage.setItem(CHAVE, v ? 'sim' : 'nao') } catch { /* sem armazenamento */ }
}

/** As mesas a vigiar: as que têm personagem desta pessoa, menos as em que ela é a mestre. */
export function mesasParaVigiar(): string[] {
  const minhas = new Set(estado.fichas.map((f) => f.dados.ficha.mesa).filter(Boolean) as string[])
  return estado.mesas.filter((m) => !m.souMestre && minhas.has(m.id)).map((m) => m.id)
}

let ligado = false
export function vigiarVez() {
  if (ligado) return
  ligado = true
  $effect.root(() => {
    $effect(() => {
      const ids = estado.conta ? mesasParaVigiar() : []
      import('./nuvem').then((n) => n.vigiarCombates(ids, receberCombate)).catch(() => { /* sem nuvem */ })
    })
  })
}

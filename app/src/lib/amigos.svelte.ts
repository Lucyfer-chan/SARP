// Amigos: a lista (com pedidos e conversas não lidas) e as ações, para as telas.
// Os dados ficam na nuvem (lib/nuvem/amigos.ts); a lista se atualiza sozinha enquanto há conta.
import { estado } from './estado.svelte'

export interface Amigo {
  par: string
  usuario: string; nome: string; cor: string | null; avatar: number | null
  estado: 'pedido' | 'aceita'
  /** o pedido foi meu (esperando a outra pessoa) */
  enviado: boolean
  criada: number
  ultima: { minha: boolean; quando: number; resumo: string } | null
  naoLida: boolean
}

export interface RolagemDM {
  teste: string; escolhido: number | string; personagem?: string; nivel?: number; grau?: string; grauNome?: string
  dados?: number[]; modo?: string; detalhe?: string
}
export interface MensagemDM {
  id: number; autor: string; quando: number; minha: boolean
  tipo: 'texto' | 'rolagem' | 'convite' | 'oficina'
  texto?: string
  rolagem?: RolagemDM
  convite?: { mesa: string; nome: string; codigo: string; sistema?: string }
  oficina?: { id: string; titulo: string; tipo: string }
}
export type NovaMensagemDM = Omit<MensagemDM, 'id' | 'autor' | 'quando' | 'minha'>

/** A conversa aberta agora (na página Amigos ou na janela de chat): o rolador de dados manda para ela. */
export const conversaAberta = $state({ par: null as string | null })

export const amigos = $state({
  lista: [] as Amigo[],
  carregado: false,
  erro: '',
})

/** Os amigos de verdade (pedido aceito), da conversa mais recente para a mais antiga. */
export const aceitos = () => amigos.lista.filter((a) => a.estado === 'aceita')
  .sort((a, b) => (b.ultima?.quando ?? b.criada) - (a.ultima?.quando ?? a.criada))
export const pedidosRecebidos = () => amigos.lista.filter((a) => a.estado === 'pedido' && !a.enviado)
export const pedidosEnviados = () => amigos.lista.filter((a) => a.estado === 'pedido' && a.enviado)
/** O número do menu: conversas não lidas mais pedidos esperando resposta. */
export const avisosDeAmigos = () => amigos.lista.filter((a) => a.naoLida).length + pedidosRecebidos().length

export async function carregarAmigos() {
  if (!estado.conta) { amigos.lista = []; return }
  try {
    amigos.lista = (await estado.apiAmigos<{ amigos: Amigo[] }>('GET', '/api/amigos')).amigos
    amigos.erro = ''
  } catch (e) { amigos.erro = (e as Error).message }
  amigos.carregado = true
}

export const pedirAmizade = async (usuario: string) => { await estado.apiAmigos('POST', '/api/amigos', { usuario }); await carregarAmigos() }
export const aceitarAmizade = async (par: string) => { await estado.apiAmigos('PUT', `/api/amigos/${par}`); await carregarAmigos() }
export const desfazerAmizade = async (par: string) => { await estado.apiAmigos('DELETE', `/api/amigos/${par}`); await carregarAmigos() }
export const bloquearPessoa = async (par: string) => { await estado.apiAmigos('POST', `/api/amigos/${par}/bloquear`); await carregarAmigos() }
export const mensagensDe = async (par: string) => (await estado.apiAmigos<{ mensagens: MensagemDM[] }>('GET', `/api/amigos/${par}/mensagens`)).mensagens
export const enviarMensagem = (par: string, m: NovaMensagemDM) => estado.apiAmigos('POST', `/api/amigos/${par}/mensagens`, m)
export const marcarLida = (par: string) => estado.apiAmigos('PUT', `/api/amigos/${par}/lido`).catch(() => { /* tenta de novo na próxima */ })

export const amigoPorUsuario = (usuario: string) => amigos.lista.find((a) => a.usuario.toLowerCase() === usuario.toLowerCase())

let ligado = false
export function vigiarAmigos() {
  if (ligado) return
  ligado = true
  $effect.root(() => {
    $effect(() => {
      if (!estado.conta) { amigos.lista = []; amigos.carregado = false; return }
      import('./nuvem').then((n) => n.quandoAmizadesMudarem(() => { carregarAmigos() })).catch(() => { /* sem nuvem */ })
    })
  })
}

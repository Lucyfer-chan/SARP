// Estado do app: fichas e pacotes importados, guardados no aparelho (localStorage).
import { parse, stringify } from 'yaml'
import { blobDeBase64, type AnexoPronto, type ImagemMensagem } from './anexos'
import { lerPacoteYaml, pacotesEmbutidos } from './motor/catalogo'
import { resolver } from './motor/pacotes'
import type { Ficha, Pacote, Sistema } from './motor/tipos'
import { validar } from './motor/validar'
import { plataforma } from './plataforma'
import { acertarItens, temItensDoComeco } from './motor/comeco'
import type { Resposta, Sessao } from './agenda'
import type { ModoResumo } from './resumos'
import type { NovoRelato, Relato } from './relatos'
import { ligarDestaque, type Destaque } from './perfil'
import {
  fichaParaPublicar, lerFicha, lerPacote, type ComentarioOficina, type DenunciaOficina, type InscricaoLocal, type ItemOficina,
  type TipoOficina, type VersaoOficina,
} from './oficina'
import { baseDe, chamar, ErroServidor, NUVEM, planejar, type Apagada, type Conta, type FichaLocal, type FichaRemota } from './sync'

const CHAVE_FICHAS = 'sarp.fichas.v1'
const CHAVE_PACOTES = 'sarp.pacotes.v1'
const CHAVE_CONTA = 'sarp.conta.v1'
const CHAVE_APAGADAS = 'sarp.apagadas.v1'
const CHAVE_MESAS = 'sarp.mesas.v1'
const CHAVE_PACOTES_MESA = 'sarp.pacotes-mesa.v1'
const CHAVE_FILA_ROLAGENS = 'sarp.fila-rolagens.v1'
const CHAVE_AVISO_NUVEM = 'sarp.aviso-nuvem.v1'
const CHAVE_PERFIL = 'sarp.perfil.v1'
const CHAVE_OFICINA = 'sarp.oficina.v1'

export interface Pessoa { nome: string; cor: string | null; avatar: number | null }
export interface Mesa {
  id: string; nome: string; mestre: string; souMestre: boolean; convite?: string; membros: string[]
  pessoas?: Record<string, Pessoa>
  /** o mapa que os jogadores veem (na nuvem) */
  mapaAtivo?: string | null
  /** o que os jogadores veem dos personagens uns dos outros (lib/resumos) */
  resumo?: ModoResumo
  /** a próxima sessão marcada pelo mestre, e a resposta de cada um (usuário → resposta) */
  sessao?: Sessao | null
  presencas?: Record<string, Resposta>
}
export interface Perfil {
  usuario: string; nome: string; cor: string | null; email: string | null; emailConfirmado: boolean
  avatar: number | null; admin: boolean; emailDisponivel: boolean
  pronomes?: string; bio?: string; destaques?: Destaque[]
}
export interface SessaoAparelho { id: string; aparelho: string; criada: number; ultimoUso: number; expira: number; atual: boolean }
export interface UsuarioAdmin {
  usuario: string; nome: string; email: string | null; emailConfirmado: boolean; admin: boolean; bloqueado: boolean
  criado: number; ultimoAcesso: number | null; fichas: number; eu: boolean
}
export interface ConviteCadastro { codigo: string; criado: number; expira: number; nota: string | null; usado_por: string | null }
export interface PacoteMesa { mesa: string; id: string; nome: string; texto: string; atualizado: number }
export interface FichaDaMesa { id: string; dono: string; atualizada: number; dados: Ficha }
/** imagens do chat já baixadas (mesa/anexo → endereço do blob) */
/** Uma imagem do chat já baixada: o endereço local, quando foi enviada e se o Mestre a fixou. */
export interface ImagemBaixada { url: string; quando: number; fixa: boolean }
const imagensChat = new Map<string, Promise<ImagemBaixada>>()

/** Uma mensagem do chat da mesa: canal 'mesa' (com as rolagens) ou 'off' (off topic). */
export interface Mensagem {
  id: number; canal: 'mesa' | 'off'; texto: string; quando: number; usuario: string; minha: boolean
  /** imagens anexadas (até 4); o arquivo vem à parte, por imagemDoChat */
  imagens?: ImagemMensagem[]
}
export interface Rolagem {
  id?: number; quando?: number; usuario?: string; secreta?: boolean
  personagem: string; teste: string; nivel: number; dados: number[]; escolhido: number
  grau: string; grauNome: string; modo: string
  /** Num ataque: o dano do grau (ex.: "600 de dano cortante"). */
  dano?: string
  /** Só na rolagem livre (modo 'livre'): os dados de cada parte da fórmula. */
  detalhe?: string
}
/** O uso da nuvem, contado pela manutenção diária (firebase/manutencao.mjs). */
export interface UsoNuvem {
  imagens: number; imagensFixadas: number; bytesImagens: number; bytesImagensGuardados: number
  contas: number; mesas: number; fichas: number; mensagens: number; rolagens: number; mapas: number; itensOficina: number
  cotaBytes: number; validadeDias: number; apagadasHoje: number; bytesApagadosHoje: number; atualizado: number
}
export interface PerfilPublico { usuario: string; nome: string; cor: string | null; avatar: number | null
  pronomes: string; bio: string; destaques: Destaque[] }
export type Ingresso = 'convite' | 'amigos' | 'pedido' | 'aberta'
export type Frequencia = 'semanal' | 'quinzenal' | 'mensal' | 'unica' | 'combinar'
/** O anúncio de uma mesa na vitrine, como o mestre o preenche. */
export interface NovaPublicacao {
  ingresso: Ingresso; sistema: string; sistemaNome: string; descricao: string
  /** aaaa-mm-dd, ou vazio */
  inicio: string; frequencia: Frequencia; horario: string
}
export interface Publicacao extends NovaPublicacao { nome: string; mestreUsuario: string; mestreNome: string; atualizada: number }
export interface MesaPublica extends NovaPublicacao {
  id: string; nome: string; mestre: string; mestreNome: string; atualizada: number
  souMestre: boolean; souMembro: boolean; amigoDoMestre: boolean; pedidoEnviado: boolean; entraDireto: boolean
}
export interface PedidoMesa { uid: string; usuario: string; mensagem: string; quando: number }
export interface ParticipanteCombate {
  chave: string; nome: string; dono: string; npc: boolean; grau: string; grauNome: string; d20: number; nivel: number
}
export interface Nota {
  id: number; titulo: string; texto: string; privada: boolean; fixada: boolean
  autor: string | null; criada: number; atualizada: number
}
export interface NovaNota { titulo: string; texto: string; privada?: boolean; fixada?: boolean }
export interface Combate { rodada: number; vez: number; ordem: ParticipanteCombate[] }
export type DeltaEstado = {
  dano?: Record<string, number>; agravado?: Record<string, number>; energia_gasta?: number
  desgaste?: Record<string, number>; contadores?: Record<string, number>
}

export type FichaSalva = FichaLocal
export type StatusSync = 'desligado' | 'sincronizando' | 'ok' | 'offline' | 'erro'
export interface PacoteSalvo { texto: string; importado: number }

function ler<T>(chave: string, padrao: T): T {
  try {
    const v = localStorage.getItem(chave)
    return v ? (JSON.parse(v) as T) : padrao
  } catch {
    return padrao
  }
}
function gravar(chave: string, valor: unknown): boolean {
  try {
    localStorage.setItem(chave, JSON.stringify(valor))
    return true
  } catch {
    return false
  }
}

const novoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7)

class Estado {
  fichas = $state<FichaSalva[]>(ler(CHAVE_FICHAS, []))
  importados = $state<PacoteSalvo[]>(ler(CHAVE_PACOTES, []))
  avisoGravacao = $state('')
  conta = $state<Conta | null>(ler(CHAVE_CONTA, null))
  apagadas = $state<Apagada[]>(ler(CHAVE_APAGADAS, []))
  status = $state<StatusSync>('desligado')
  mensagemSync = $state('')
  ultimaSync = $state<number | null>(null)
  mesas = $state<Mesa[]>(ler(CHAVE_MESAS, []))
  pacotesMesa = $state<PacoteMesa[]>(ler(CHAVE_PACOTES_MESA, []))
  /** Rolagens feitas sem conexão, esperando para subir ao histórico da mesa. */
  filaRolagens = $state<{ mesa: string; rolagem: Rolagem; secreta: boolean; quando: number }[]>(ler(CHAVE_FILA_ROLAGENS, []))
  /** A conta deste aparelho era de um servidor antigo: a tela de entrar explica a mudança para a nuvem. */
  avisoNuvem = $state<boolean>(ler(CHAVE_AVISO_NUVEM, false))
  /** Perfil da conta conectada (nome de exibição, cor, avatar, e-mail, admin). */
  perfil = $state<Perfil | null>(ler(CHAVE_PERFIL, null))
  /** Itens da Oficina em que a conta está inscrita, guardados no aparelho. */
  inscricoes = $state<InscricaoLocal[]>(ler(CHAVE_OFICINA, []))
  private timer: ReturnType<typeof setTimeout> | undefined
  private rodando = false
  private deNovo = false

  /** Todos os pacotes: embutidos + importados (importado com mesmo id substitui). */
  catalogo = $derived.by(() => {
    const m = new Map<string, Pacote>()
    for (const p of pacotesEmbutidos()) m.set(p.pacote.id, p)
    for (const i of this.inscricoes) {
      if (i.tipo !== 'sistema' && i.tipo !== 'modulo') continue
      try { const pk = lerPacoteYaml(i.texto); m.set(pk.pacote.id, pk) } catch { /* ignorado */ }
    }
    for (const p of this.pacotesMesa) {
      try { const pk = lerPacoteYaml(p.texto); m.set(pk.pacote.id, pk) } catch { /* ignorado */ }
    }
    for (const p of this.importados) {
      try { const pk = lerPacoteYaml(p.texto); m.set(pk.pacote.id, pk) } catch { /* ignorado */ }
    }
    return m
  })

  /** Sistemas jogáveis (core e cenários), com o resultado da validação. */
  sistemas = $derived.by(() => {
    const lista: { pacote: Pacote; sistema?: Sistema; erros: string[]; avisos: string[]; importado: boolean; mesa?: string; oficina?: string }[] = []
    const daOficina = new Map(this.inscricoes.filter((i) => i.pacoteId).map((i) => [i.pacoteId!, i.id]))
    const daMesa = new Map<string, string>()
    for (const p of this.pacotesMesa) {
      try { daMesa.set(lerPacoteYaml(p.texto).pacote.id, this.mesas.find((x) => x.id === p.mesa)?.nome ?? 'mesa') } catch { /* ignorado */ }
    }
    const idsImportados = new Set(this.importados.map((p) => { try { return lerPacoteYaml(p.texto).pacote.id } catch { return '' } }))
    for (const p of this.catalogo.values()) {
      try {
        const s = resolver(p.pacote.id, this.catalogo)
        const v = p.pacote.tipo === 'modulo' ? { erros: [], avisos: [] } : validar(s)
        lista.push({ pacote: p, sistema: s, ...v, importado: idsImportados.has(p.pacote.id), mesa: daMesa.get(p.pacote.id), oficina: daOficina.get(p.pacote.id) })
      } catch (e) {
        lista.push({ pacote: p, erros: [(e as Error).message], avisos: [], importado: idsImportados.has(p.pacote.id), mesa: daMesa.get(p.pacote.id), oficina: daOficina.get(p.pacote.id) })
      }
    }
    return lista
  })

  sistema(id: string): Sistema | undefined {
    return this.sistemas.find((s) => s.pacote.pacote.id === id)?.sistema
  }

  private salvarFichas(sincronizar = true) {
    this.avisoGravacao = gravar(CHAVE_FICHAS, this.fichas)
      ? '' : 'Não foi possível salvar neste aparelho. Exporte a ficha para não perder as mudanças.'
    gravar(CHAVE_APAGADAS, this.apagadas)
    if (sincronizar) this.agendarSync()
  }

  criarFicha(sistemaId: string): string {
    const s = this.sistema(sistemaId)
    const id = novoId()
    const dados: Ficha = {
      ficha: { sistema: sistemaId, nome: 'Novo personagem', anatomia: s?.anatomias?.[0]?.id ?? 'humanoide' },
      // com o método de compra, cada atributo começa na base dele (a ficha guarda o que passa do inicial)
      atributos: Object.fromEntries((s?.atributos ?? []).map((a) => [a.sigla, baseDeCompra(s) - (s?.atributo_valor_inicial ?? 1)])),
      bonus: [], pericias: {}, equipamento: [], estado: { dano: {}, agravado: {}, energia_gasta: 0 }, anotacoes: '',
    }
    if (s && temItensDoComeco(s)) acertarItens(s, dados)        // os itens com que todo personagem começa; os da origem entram ao escolhê-la
    this.fichas = [{ id, atualizada: Date.now(), dados, pendente: true }, ...this.fichas]
    this.salvarFichas()
    return id
  }

  atualizarFicha(id: string, dados: Ficha) {
    this.fichas = this.fichas.map((f) => (f.id === id ? { ...f, atualizada: Math.max(Date.now(), f.atualizada + 1), dados, pendente: true } : f))
    this.salvarFichas()
  }

  apagarFicha(id: string) {
    this.fichas = this.fichas.filter((f) => f.id !== id)
    if (this.conta) this.apagadas = [...this.apagadas.filter((a) => a.id !== id), { id, atualizada: Date.now() }]
    this.salvarFichas()
  }

  importarFicha(texto: string): string {
    const dados = parse(texto) as Ficha
    if (!dados?.ficha?.sistema) throw new Error('O arquivo não parece uma ficha do SARP (falta "ficha: sistema:").')
    if (!this.sistema(dados.ficha.sistema))
      throw new Error(`Esta ficha usa o sistema "${dados.ficha.sistema}", que não está instalado. Importe o pacote dele em Sistemas.`)
    const id = novoId()
    this.fichas = [{ id, atualizada: Date.now(), dados, pendente: true }, ...this.fichas]
    this.salvarFichas()
    return id
  }

  exportarFicha(id: string): { nome: string; texto: string } | undefined {
    const f = this.fichas.find((x) => x.id === id)
    if (!f) return undefined
    const nome = (f.dados.ficha.nome || 'ficha').toLowerCase().normalize('NFD')
      .replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    return { nome: `${nome || 'ficha'}.yaml`, texto: stringify(f.dados) }
  }

  /** ids dos pacotes que vêm com o app. */
  readonly idsEmbutidos = new Set(pacotesEmbutidos().map((p) => p.pacote.id))

  /** Grava um pacote editado no editor de sistemas (substitui o de mesmo id). */
  salvarPacote(p: Pacote) {
    this.importarPacote(stringify(p, { lineWidth: 0 }))
  }

  pacoteEmYaml(id: string): { nome: string; texto: string } | undefined {
    const p = this.catalogo.get(id)
    if (!p) return undefined
    const salvo = this.importados.find((x) => { try { return lerPacoteYaml(x.texto).pacote.id === id } catch { return false } })
    return { nome: `${id}.yaml`, texto: salvo?.texto ?? stringify(p, { lineWidth: 0 }) }
  }

  importarPacote(texto: string): string {
    const p = lerPacoteYaml(texto)
    const outros = this.importados.filter((x) => {
      try { return lerPacoteYaml(x.texto).pacote.id !== p.pacote.id } catch { return true }
    })
    this.importados = [...outros, { texto, importado: Date.now() }]
    gravar(CHAVE_PACOTES, this.importados)
    return p.pacote.nome
  }

  // -------------------------------------------------------------------
  // Backup completo: todas as fichas e os pacotes importados num arquivo só
  // -------------------------------------------------------------------
  exportarTudo(): { nome: string; texto: string } {
    const dia = new Date().toISOString().slice(0, 10)
    const dados = {
      sarp_backup: 1,
      criado: new Date().toISOString(),
      fichas: this.fichas.map((f) => ({ id: f.id, atualizada: f.atualizada, dados: $state.snapshot(f.dados) })),
      pacotes: this.importados.map((p) => p.texto),
    }
    return { nome: `sarp-backup-${dia}.yaml`, texto: stringify(dados) }
  }

  /** Restaura um backup. Ficha que já existe aqui só é trocada se a do backup for mais nova. */
  restaurarBackup(texto: string): { fichas: number; pacotes: number } {
    const b = parse(texto) as { sarp_backup?: number; fichas?: { id: string; atualizada: number; dados: Ficha }[]; pacotes?: string[] }
    if (!b?.sarp_backup) throw new Error('Este arquivo não é um backup do SARP. Para uma ficha só, use Importar ficha.')
    let nFichas = 0
    const lista = [...this.fichas]
    for (const f of b.fichas ?? []) {
      if (!f?.id || !f.dados?.ficha?.sistema) continue
      const i = lista.findIndex((x) => x.id === f.id)
      if (i === -1) { lista.push({ id: f.id, atualizada: f.atualizada, dados: f.dados, pendente: true }); nFichas++ }
      else if (f.atualizada > lista[i].atualizada) { lista[i] = { ...lista[i], atualizada: f.atualizada, dados: f.dados, pendente: true }; nFichas++ }
    }
    this.fichas = lista.sort((x, y) => y.atualizada - x.atualizada)
    this.salvarFichas()
    let nPacotes = 0
    for (const texto of b.pacotes ?? []) {
      try { this.importarPacote(texto); nPacotes++ } catch { /* pacote inválido: ignora */ }
    }
    return { fichas: nFichas, pacotes: nPacotes }
  }

  // -------------------------------------------------------------------
  // Conta e sincronização
  // -------------------------------------------------------------------
  async entrar(servidor: string, usuario: string, senha: string, lembrar: boolean, criar: boolean,
               extra: { email?: string; convite?: string } = {}) {
    // confere antes se a nuvem responde
    const saude = await chamar<{ nome?: string }>(servidor, 'GET', '/api/saude')
    if (saude.nome !== 'SARP') throw new ErroServidor(0, 'A nuvem do SARP não respondeu como esperado.')
    const r = await chamar<{ token: string; usuario: string; expira: number }>(
      servidor, 'POST', criar ? '/api/cadastro' : '/api/entrar',
      { usuario, senha, lembrar, aparelho: plataforma, ...(criar ? extra : {}) })
    this.conta = { servidor, usuario: r.usuario, token: r.token, expira: r.expira }
    gravar(CHAVE_CONTA, this.conta)
    this.avisoNuvem = false
    gravar(CHAVE_AVISO_NUVEM, false)
    // fichas que já estavam neste aparelho vão para a conta
    this.fichas = this.fichas.map((f) => ({ ...f, pendente: true }))
    this.salvarFichas(false)
    await this.atualizarPerfil().catch(() => {})
    await this.sincronizar()
  }

  /** O que a nuvem permite (cadastro aberto, por convite ou fechado), antes de entrar. */
  async infoServidor(servidor: string) {
    return chamar<{ nome: string; cadastro: 'aberto' | 'convite' | 'fechado'; emailDisponivel?: boolean }>(
      servidor, 'GET', '/api/saude')
  }
  esqueciSenha(servidor: string, usuario: string) {
    return chamar<{ ok: boolean; emailDisponivel: boolean }>(servidor, 'POST', '/api/senha/esqueci', { usuario })
  }

  // ---------------- minha conta ----------------
  private guardarPerfil(p: Perfil) { this.perfil = p; gravar(CHAVE_PERFIL, p) }
  async atualizarPerfil() { this.guardarPerfil(await this.api<Perfil>('GET', '/api/eu')) }
  async salvarPerfil(dados: { nome?: string; cor?: string | null; pronomes?: string; bio?: string; destaques?: Destaque[] }) {
    this.guardarPerfil(await this.api<Perfil>('PATCH', '/api/eu', dados))
  }
  /** Depois de publicar na Oficina: o destaque do perfil que veio daquele item ganha o link. */
  async ligarDestaqueNaOficina(origem: string, oficina: string) {
    const nova = ligarDestaque(this.perfil?.destaques ?? [], origem, oficina)
    if (nova) await this.salvarPerfil({ destaques: nova }).catch(() => {})
  }
  async mudarSenha(atual: string, nova: string) { await this.api('POST', '/api/eu/senha', { atual, nova }) }
  async mudarEmail(email: string, senha: string) { this.guardarPerfil(await this.api<Perfil>('POST', '/api/eu/email', { email, senha })) }
  async confirmarEmail(codigo: string) { this.guardarPerfil(await this.api<Perfil>('POST', '/api/eu/email/confirmar', { codigo })) }
  async reenviarCodigo() { await this.api('POST', '/api/eu/email/reenviar', {}) }
  async enviarAvatar(dataUrl: string) { this.guardarPerfil(await this.api<Perfil>('PUT', '/api/eu/avatar', { imagem: dataUrl })) }
  async removerAvatar() { this.guardarPerfil(await this.api<Perfil>('DELETE', '/api/eu/avatar')) }
  async sessoes() { return (await this.api<{ sessoes: SessaoAparelho[] }>('GET', '/api/eu/sessoes')).sessoes }
  async desconectarSessao(id: string) { await this.api('DELETE', `/api/eu/sessoes/${id}`) }
  async sairDosOutros() { await this.api('POST', '/api/eu/sessoes/sair-dos-outros', {}) }
  async dadosDaConta() { return this.api<unknown>('GET', '/api/eu/dados') }
  async excluirConta(senha: string) {
    await this.api('POST', '/api/eu/excluir', { senha })
    await this.sair(true)
  }

  /** Administração: quantos relatos esperam (o ponto no menu). Contado uma vez por abertura do app. */
  relatosAbertos = $state(0)
  /** Manda um relato de problema para a administração (lib/relatos.ts). */
  async relatar(r: NovoRelato) { await this.api('POST', '/api/relatos', r) }

  // ---------------- administração ----------------
  admin = {
    usuarios: async () => (await this.api<{ usuarios: UsuarioAdmin[] }>('GET', '/api/admin/usuarios')).usuarios,
    config: () => this.api<{ cadastro: 'aberto' | 'convite' | 'fechado'; emailDisponivel: boolean }>('GET', '/api/admin/config'),
    relatos: async () => (await this.api<{ relatos: Relato[] }>('GET', '/api/admin/relatos')).relatos,
    contarRelatos: async () => (await this.api<{ abertos: number }>('GET', '/api/admin/relatos/abertos')).abertos,
    resolverRelato: (id: string, resolvido: boolean) => this.api('PUT', `/api/admin/relatos/${id}`, { resolvido }),
    apagarRelato: (id: string) => this.api('DELETE', `/api/admin/relatos/${id}`),
    uso: async () => (await this.api<{ uso: UsoNuvem | null }>('GET', '/api/admin/uso')).uso,
    definirCadastro: (cadastro: string) => this.api('PUT', '/api/admin/config', { cadastro }),
    convites: async () => (await this.api<{ convites: ConviteCadastro[] }>('GET', '/api/admin/convites')).convites,
    criarConvite: (dias: number, nota: string) => this.api<{ codigo: string; expira: number }>('POST', '/api/admin/convites', { dias, nota }),
    apagarConvite: (codigo: string) => this.api('DELETE', `/api/admin/convites/${codigo}`),
    redefinirSenha: (u: string, nova: string) => this.api('POST', `/api/admin/usuarios/${encodeURIComponent(u)}/senha`, { nova }),
    bloquear: (u: string, bloqueado: boolean) => this.api('POST', `/api/admin/usuarios/${encodeURIComponent(u)}/bloquear`, { bloqueado }),
    tornarAdmin: (u: string, admin: boolean) => this.api('POST', `/api/admin/usuarios/${encodeURIComponent(u)}/admin`, { admin }),
    excluir: (u: string) => this.api('DELETE', `/api/admin/usuarios/${encodeURIComponent(u)}`),
  }

  /** Nome, cor e avatar de alguém que está numa das mesas (ou da própria conta). */
  pessoa(usuario: string, mesaId?: string): Pessoa {
    if (usuario === this.conta?.usuario && this.perfil)
      return { nome: this.perfil.nome, cor: this.perfil.cor, avatar: this.perfil.avatar }
    const mesas = mesaId ? this.mesas.filter((m) => m.id === mesaId) : this.mesas
    for (const m of mesas) { const p = m.pessoas?.[usuario]; if (p) return p }
    return { nome: usuario, cor: null, avatar: null }
  }

  async sair(manterFichas: boolean) {
    const c = this.conta
    if (c) chamar(c.servidor, 'POST', '/api/sair', {}, c.token).catch(() => { /* já sem sessão */ })
    this.conta = null
    this.apagadas = []
    this.mesas = []
    this.pacotesMesa = []
    this.perfil = null
    gravar(CHAVE_PERFIL, null)
    this.filaRolagens = []
    gravar(CHAVE_FILA_ROLAGENS, [])
    gravar(CHAVE_MESAS, [])
    gravar(CHAVE_PACOTES_MESA, [])
    // inscrições da Oficina são da conta: sem conta, só ficam se a pessoa quis manter as fichas
    if (!manterFichas) { this.inscricoes = []; this.gravarInscricoes() }
    this.status = 'desligado'
    this.mensagemSync = ''
    try { localStorage.removeItem(CHAVE_CONTA) } catch { /* sem armazenamento */ }
    if (!manterFichas) this.fichas = []
    this.salvarFichas(false)
  }

  private ouvindoFichas = false
  /** O dono viu o aviso de que o Mestre mudou a ficha. */
  verAvisoDoMestre(id: string) {
    const f = this.fichas.find((x) => x.id === id)
    if (!f?.mestreEm) return
    f.mestreVisto = f.mestreEm
    this.salvarFichas(false)
  }
  /** A ficha mudou pelo Mestre da mesa e o dono ainda não viu: quando foi. */
  avisoDoMestre(id: string): number | null {
    const f = this.fichas.find((x) => x.id === id)
    return f?.mestreEm && f.mestreEm > (f.mestreVisto ?? 0) ? f.mestreEm : null
  }
  agendarSync(espera = 1500) {
    if (!this.conta) return
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.sincronizar(), espera)
  }

  async sincronizar() {
    const c = this.conta
    if (!c) return
    if (this.rodando) { this.deNovo = true; return }
    if (c.expira < Date.now()) {
      this.status = 'erro'
      this.mensagemSync = 'A sessão expirou. Entre de novo para sincronizar.'
      return
    }
    this.rodando = true
    this.status = 'sincronizando'
    try {
      const { fichas: remotas } = await chamar<{ fichas: FichaRemota[] }>(c.servidor, 'GET', '/api/fichas', undefined, c.token)
      const inicioFichas = $state.snapshot(this.fichas) as FichaLocal[]
      const inicioApagadas = $state.snapshot(this.apagadas)
      const plano = planejar(inicioFichas, inicioApagadas, remotas)
      const resultado = new Map(plano.fichas.map((f) => [f.id, f]))
      for (const f of plano.enviar) {
        const r = await chamar<{ aceita: boolean; ficha: FichaRemota }>(
          c.servidor, 'PUT', `/api/fichas/${encodeURIComponent(f.id)}`, { atualizada: f.atualizada, dados: f.dados }, c.token)
        if (r.ficha.apagada || !r.ficha.dados) resultado.delete(f.id)
        else {
          const antes = resultado.get(f.id)
          resultado.set(f.id, { id: f.id, atualizada: r.ficha.atualizada, dados: r.ficha.dados,
                                base: baseDe(r.ficha.atualizada, r.ficha.dados),
                                ...(antes?.mestreEm ? { mestreEm: antes.mestreEm } : {}),
                                ...(antes?.mestreVisto ? { mestreVisto: antes.mestreVisto } : {}) })
        }
      }
      for (const a of plano.apagar)
        await chamar(c.servidor, 'DELETE', `/api/fichas/${encodeURIComponent(a.id)}`, { atualizada: a.atualizada }, c.token)

      // O que mudou neste aparelho enquanto a sincronização rodava continua pendente.
      const versaoInicial = new Map(inicioFichas.map((f) => [f.id, f.atualizada]))
      const mudouNoMeio = this.fichas.filter((f) => versaoInicial.get(f.id) !== f.atualizada)
      for (const f of mudouNoMeio) resultado.set(f.id, f)
      const apagadasNoMeio = this.apagadas.filter((a) => !inicioApagadas.some((b) => b.id === a.id && b.atualizada === a.atualizada))
      for (const a of apagadasNoMeio) resultado.delete(a.id)
      this.fichas = [...resultado.values()].sort((x, y) => y.atualizada - x.atualizada)
      this.apagadas = apagadasNoMeio
      if (mudouNoMeio.length || apagadasNoMeio.length) this.deNovo = true
      this.salvarFichas(false)
      await this.atualizarMesas()
      await this.atualizarPerfil().catch(() => {})
      await this.enviarFilaRolagens()
      await this.atualizarInscricoes().catch(() => {})
      this.status = 'ok'
      this.mensagemSync = ''
      this.ultimaSync = Date.now()
      // daqui em diante, uma mudança na nuvem (o Mestre mudou a ficha, outro aparelho) sincroniza logo
      if (!this.ouvindoFichas && c.servidor === NUVEM) {
        this.ouvindoFichas = true
        import('./nuvem').then((m) => m.quandoFichasMudarem(() => this.agendarSync(800))).catch(() => { this.ouvindoFichas = false })
      }
    } catch (e) {
      const err = e as ErroServidor
      if (err.status === 401) {
        this.status = 'erro'
        this.mensagemSync = err.message
      } else if (err.status === 0) {
        this.status = 'offline'
        this.mensagemSync = 'Sem conexão. As mudanças ficam guardadas aqui e sobem quando a internet voltar.'
      } else {
        this.status = 'erro'
        this.mensagemSync = err.message
      }
    } finally {
      this.rodando = false
      if (this.deNovo) { this.deNovo = false; this.agendarSync(300) }
    }
  }

  // -------------------------------------------------------------------
  // Mesas
  // -------------------------------------------------------------------
  /** Amigos e conversas privadas (lib/amigos.svelte.ts). */
  apiAmigos<T>(metodo: string, caminho: string, corpo?: unknown): Promise<T> {
    if (!caminho.startsWith('/api/amigos')) return Promise.reject(new Error('Rota inválida.'))
    return this.api<T>(metodo, caminho, corpo)
  }
  private api<T>(metodo: string, caminho: string, corpo?: unknown): Promise<T> {
    const c = this.conta
    if (!c) throw new ErroServidor(401, 'Entre na sua conta para usar mesas.')
    return chamar<T>(c.servidor, metodo, caminho, corpo, c.token)
  }

  // -------------------------------------------------------------------
  // Oficina
  // -------------------------------------------------------------------
  private gravarInscricoes() { gravar(CHAVE_OFICINA, this.inscricoes) }

  oficina = {
    listar: (filtros: Record<string, string | number | undefined>) => {
      const q = new URLSearchParams()
      for (const [k, v] of Object.entries(filtros)) if (v !== undefined && v !== '') q.set(k, String(v))
      return this.api<{ itens: ItemOficina[]; mais: boolean; pagina: number }>('GET', `/api/oficina?${q}`)
    },
    item: (id: string) => this.api<{ item: ItemOficina; versoes: VersaoOficina[]; comentarios: ComentarioOficina[]; admin: boolean }>(
      'GET', `/api/oficina/${id}`),
    conteudo: (id: string, versao?: number) => this.api<{ numero: number; rotulo: string; conteudo: string }>(
      'GET', `/api/oficina/${id}/conteudo${versao ? `?versao=${versao}` : ''}`),
    publicar: (d: { tipo: TipoOficina; titulo: string; descricao: string; tags: string; sistema?: string; pacoteId?: string
                    conteudo: string; rotulo: string; notas: string }) =>
      this.api<{ item: ItemOficina }>('POST', '/api/oficina', d).then((r) => r.item),
    novaVersao: (id: string, d: { conteudo: string; rotulo: string; notas: string; sistema?: string }) =>
      this.api<{ item: ItemOficina }>('POST', `/api/oficina/${id}/versoes`, d).then((r) => r.item),
    mudarInfo: (id: string, d: { titulo?: string; descricao?: string; tags?: string }) =>
      this.api<{ item: ItemOficina }>('PATCH', `/api/oficina/${id}`, d).then((r) => r.item),
    apagar: async (id: string) => {
      await this.api('DELETE', `/api/oficina/${id}`)
      this.esquecerVinculo(id)
    },
    avaliar: (id: string, nota: number | null) =>
      this.api<{ item: ItemOficina }>(nota ? 'PUT' : 'DELETE', `/api/oficina/${id}/avaliacao`, nota ? { nota } : undefined).then((r) => r.item),
    comentar: (id: string, texto: string) => this.api('POST', `/api/oficina/${id}/comentarios`, { texto }),
    apagarComentario: (id: string, cid: number) => this.api('DELETE', `/api/oficina/${id}/comentarios/${cid}`),
    ocultarComentario: (id: string, cid: number, oculto: boolean) =>
      this.api('POST', `/api/oficina/${id}/comentarios/${cid}/ocultar`, { oculto }),
    ocultar: (id: string, oculto: boolean, motivo = '') =>
      this.api<{ item: ItemOficina }>('POST', `/api/oficina/${id}/ocultar`, { oculto, motivo }).then((r) => r.item),
    denunciar: (itemId: string, motivo: string, comentario?: number) =>
      this.api('POST', '/api/oficina/denuncias', { alvo: comentario ? 'comentario' : 'item', itemId, id: comentario, motivo }),
    denuncias: () => this.api<{ denuncias: DenunciaOficina[] }>('GET', '/api/oficina/moderacao/denuncias').then((r) => r.denuncias),
    resolverDenuncia: (id: number) => this.api('POST', `/api/oficina/moderacao/denuncias/${id}/resolver`),
  }

  /** Inscreve e já baixa a versão atual para o aparelho. */
  async inscrever(item: ItemOficina): Promise<ItemOficina> {
    const r = await this.api<{ item: ItemOficina }>('POST', `/api/oficina/${item.id}/inscricao`)
    await this.baixarInscricao(r.item)
    return r.item
  }
  async desinscrever(id: string): Promise<ItemOficina | null> {
    const r = await this.api<{ item: ItemOficina }>('DELETE', `/api/oficina/${id}/inscricao`).catch((e: ErroServidor) => {
      if (e.status === 404) return null
      throw e
    })
    this.inscricoes = this.inscricoes.filter((i) => i.id !== id)
    this.gravarInscricoes()
    return r?.item ?? null
  }
  private async baixarInscricao(i: { id: string; tipo: TipoOficina; titulo: string; sistema: string | null; pacoteId: string | null; oculto?: boolean }) {
    const c = await this.oficina.conteudo(i.id)
    if (i.tipo === 'sistema' || i.tipo === 'modulo') lerPacote(c.conteudo)
    else lerFicha(c.conteudo)
    const nova: InscricaoLocal = { id: i.id, tipo: i.tipo, titulo: i.titulo, sistema: i.sistema, pacoteId: i.pacoteId,
      versao: c.numero, rotulo: c.rotulo, texto: c.conteudo, recebida: Date.now() }
    this.inscricoes = [...this.inscricoes.filter((x) => x.id !== i.id), nova]
    this.gravarInscricoes()
  }

  /** Traz as versões novas de tudo em que a conta está inscrita (roda junto com a sincronização). */
  async atualizarInscricoes(): Promise<number> {
    const { itens } = await this.api<{ itens: { id: string; tipo: TipoOficina; titulo: string; sistema: string | null
      pacoteId: string | null; versao: number; rotulo: string; oculto: boolean }[] }>('GET', '/api/oficina/inscricoes')
    let novas = 0
    const noServidor = new Set(itens.map((i) => i.id))
    for (const i of itens) {
      const local = this.inscricoes.find((x) => x.id === i.id)
      if (i.oculto) {
        if (local && !local.oculto) { this.inscricoes = this.inscricoes.map((x) => (x.id === i.id ? { ...x, oculto: true } : x)) }
        continue
      }
      if (!local || local.versao < i.versao) {
        try { await this.baixarInscricao(i); novas++ } catch { /* conteúdo inválido: fica a versão anterior */ }
      } else if (local.oculto || local.titulo !== i.titulo) {
        this.inscricoes = this.inscricoes.map((x) => (x.id === i.id ? { ...x, oculto: false, titulo: i.titulo } : x))
      }
    }
    // Saiu da lista: ou cancelou a inscrição em outro aparelho, ou o item foi apagado.
    for (const local of this.inscricoes.filter((x) => !noServidor.has(x.id) && !x.removido)) {
      const existe = await this.oficina.item(local.id).then(() => true).catch((e: ErroServidor) => (e.status === 404 ? false : null))
      if (existe === true) this.inscricoes = this.inscricoes.filter((x) => x.id !== local.id)
      else if (existe === false) this.inscricoes = this.inscricoes.map((x) => (x.id === local.id ? { ...x, removido: true } : x))
    }
    this.gravarInscricoes()
    return novas
  }

  /** Tira do aparelho uma inscrição que foi apagada da Oficina. */
  esquecerInscricao(id: string) {
    this.inscricoes = this.inscricoes.filter((i) => i.id !== id)
    this.gravarInscricoes()
  }

  /** Copia um item da Oficina para as suas fichas ou pacotes (vira seu, sem atualizações). */
  copiarDaOficina(tipo: TipoOficina, texto: string): string {
    if (tipo === 'sistema' || tipo === 'modulo') return this.importarPacote(texto)
    const f = lerFicha(texto)
    return this.importarFicha(stringify(f))
  }

  /** Item da Oficina ligado a uma ficha publicada por esta conta. */
  vincularFicha(fichaId: string, itemId: string) {
    const f = this.fichas.find((x) => x.id === fichaId)
    if (!f) return
    const dados = structuredClone($state.snapshot(f.dados)) as Ficha
    dados.ficha.publicada = itemId
    this.atualizarFicha(fichaId, dados)
  }
  private esquecerVinculo(itemId: string) {
    for (const f of this.fichas) if (f.dados.ficha.publicada === itemId) {
      const dados = structuredClone($state.snapshot(f.dados)) as Ficha
      delete dados.ficha.publicada
      this.atualizarFicha(f.id, dados)
    }
  }
  conteudoDaFicha(id: string): string | undefined {
    const f = this.fichas.find((x) => x.id === id)
    return f ? fichaParaPublicar($state.snapshot(f.dados) as Ficha) : undefined
  }

  /** Busca as mesas e os pacotes delas; guarda no aparelho para usar sem conexão. */
  async atualizarMesas() {
    const { mesas } = await this.api<{ mesas: Mesa[] }>('GET', '/api/mesas')
    const pacotes: PacoteMesa[] = []
    for (const m of mesas) {
      const r = await this.api<{ pacotes: Omit<PacoteMesa, 'mesa'>[] }>('GET', `/api/mesas/${m.id}/pacotes`)
      pacotes.push(...r.pacotes.map((p) => ({ ...p, mesa: m.id })))
    }
    this.mesas = mesas
    this.pacotesMesa = pacotes
    gravar(CHAVE_MESAS, mesas)
    gravar(CHAVE_PACOTES_MESA, pacotes)
  }

  async criarMesa(nome: string) {
    const m = await this.api<Mesa>('POST', '/api/mesas', { nome })
    await this.atualizarMesas()
    return m
  }
  /** O perfil público de alguém (página Perfil). */
  perfilDe(usuario: string) {
    return this.api<PerfilPublico>('GET', `/api/perfis/${encodeURIComponent(usuario)}`)
  }
  async renomearMesa(id: string, nome: string) {
    await this.api('PUT', `/api/mesas/${id}/nome`, { nome })
    await this.atualizarMesas()
  }
  /** Agenda: o mestre marca a próxima sessão; cada jogador responde se vai (lib/agenda.ts). */
  async mudarResumo(id: string, modo: ModoResumo) { await this.api('PUT', `/api/mesas/${id}/resumo`, { modo }); await this.atualizarMesas() }
  async marcarSessao(id: string, quando: number, nota: string) { await this.api('PUT', `/api/mesas/${id}/sessao`, { quando, nota }); await this.atualizarMesas() }
  async desmarcarSessao(id: string) { await this.api('DELETE', `/api/mesas/${id}/sessao`); await this.atualizarMesas() }
  async responderSessao(id: string, resposta: Resposta) { await this.api('PUT', `/api/mesas/${id}/presenca`, { resposta }); await this.atualizarMesas() }
  /** Vitrine de mesas: publicar, encontrar e entrar (lib/nuvem/mesasPublicas.ts). */
  vitrine = {
    listar: () => this.api<{ mesas: MesaPublica[] }>('GET', '/api/mesas/vitrine').then((r) => r.mesas),
    publicacao: (id: string) => this.api<{ publicacao: Publicacao | null }>('GET', `/api/mesas/${id}/publicacao`).then((r) => r.publicacao),
    publicar: (id: string, d: NovaPublicacao) => this.api<{ publicacao: Publicacao }>('PUT', `/api/mesas/${id}/publicacao`, d).then((r) => r.publicacao),
    despublicar: (id: string) => this.api('DELETE', `/api/mesas/${id}/publicacao`),
    entrar: async (id: string) => { await this.api('POST', `/api/mesas/${id}/entrar-direto`, {}); await this.atualizarMesas() },
    pedir: (id: string, mensagem: string) => this.api('POST', `/api/mesas/${id}/pedidos`, { mensagem }),
    cancelarPedido: (id: string) => this.api('DELETE', `/api/mesas/${id}/pedidos/meu`),
    pedidos: (id: string) => this.api<{ pedidos: PedidoMesa[] }>('GET', `/api/mesas/${id}/pedidos`).then((r) => r.pedidos),
    aceitar: async (id: string, uid: string) => { await this.api('POST', `/api/mesas/${id}/pedidos/${uid}/aceitar`, {}); await this.atualizarMesas() },
    recusar: (id: string, uid: string) => this.api('DELETE', `/api/mesas/${id}/pedidos/${uid}`),
  }
  async entrarMesa(convite: string) {
    const m = await this.api<Mesa>('POST', '/api/mesas/entrar', { convite })
    await this.atualizarMesas()
    return m
  }
  async sairMesa(id: string) {
    await this.api('POST', `/api/mesas/${id}/sair`, {})
    this.desligarFichasDaMesa(id)
    await this.atualizarMesas()
  }
  async apagarMesa(id: string) {
    await this.api('DELETE', `/api/mesas/${id}`)
    this.desligarFichasDaMesa(id)
    await this.atualizarMesas()
  }
  async novoConvite(id: string) {
    await this.api('POST', `/api/mesas/${id}/convite`, {})
    await this.atualizarMesas()
  }
  async removerMembro(id: string, usuario: string) {
    await this.api('DELETE', `/api/mesas/${id}/membros/${encodeURIComponent(usuario)}`)
    await this.atualizarMesas()
  }
  async enviarPacoteMesa(id: string, texto: string) {
    const p = lerPacoteYaml(texto)
    await this.api('PUT', `/api/mesas/${id}/pacotes/${encodeURIComponent(p.pacote.id)}`, { nome: p.pacote.nome, texto })
    await this.atualizarMesas()
    return p.pacote.nome
  }
  async removerPacoteMesa(id: string, pacoteId: string) {
    await this.api('DELETE', `/api/mesas/${id}/pacotes/${encodeURIComponent(pacoteId)}`)
    await this.atualizarMesas()
  }
  fichasDaMesa(id: string) {
    return this.api<{ agora: number; fichas: FichaDaMesa[] }>('GET', `/api/mesas/${id}/fichas`)
  }
  estadoMesa(id: string, desde: number) {
    return this.api<{ agora: number; rolagens: Rolagem[]; mensagens?: Mensagem[]; combate: Combate | null; fichas?: FichaDaMesa[]; pessoas?: Record<string, Pessoa>
                      notas?: { quantas: number; ultima: number } }>(
      'GET', `/api/mesas/${id}/estado?desde=${desde}`)
  }

  // ----- diário da mesa -----
  /** Notas da mesa. Sem conexão, devolve a última cópia guardada no aparelho. */
  async notasDaMesa(id: string): Promise<{ notas: Nota[]; offline: boolean }> {
    const chave = `sarp.notas.${id}`
    try {
      const { notas } = await this.api<{ notas: Nota[] }>('GET', `/api/mesas/${id}/notas`)
      gravar(chave, notas)
      return { notas, offline: false }
    } catch (e) {
      if (e instanceof ErroServidor && e.status > 0 && e.status !== 503) throw e
      return { notas: ler<Nota[]>(chave, []), offline: true }
    }
  }
  /** As rolagens e as mensagens de uma mesa desde uma hora, para o registro da sessão. */
  registroDaSessao(id: string, desde: number) {
    return this.api<{ rolagens: Rolagem[]; mensagens: Mensagem[] }>('GET', `/api/mesas/${id}/registro/${Math.floor(desde)}`)
  }
  async criarNota(id: string, n: NovaNota) {
    return (await this.api<{ nota: Nota }>('POST', `/api/mesas/${id}/notas`, n)).nota
  }
  /** base = "atualizada" da versão que a pessoa abriu; se mudou na nuvem, dá erro 409. */
  async mudarNota(id: string, nid: number, n: Partial<NovaNota>, base?: number) {
    return (await this.api<{ nota: Nota }>('PATCH', `/api/mesas/${id}/notas/${nid}`, { ...n, base })).nota
  }
  async enviarMensagem(id: string, canal: 'mesa' | 'off', texto: string, imagens: AnexoPronto[] = []) {
    await this.api('POST', `/api/mesas/${id}/mensagens`, { canal, texto, imagens })
  }
  /** Uma imagem do chat, como endereço para o <img>. Fica em memória: cada imagem é baixada uma vez. */
  imagemDoChat(mesa: string, aid: string): Promise<ImagemBaixada> {
    const chave = `${mesa}/${aid}`
    let p = imagensChat.get(chave)
    if (!p) {
      p = this.api<{ tipo: string; dados: string; quando: number; fixa: boolean }>('GET', `/api/mesas/${mesa}/anexos/${aid}`)
        .then((r) => ({ url: URL.createObjectURL(blobDeBase64(r.dados, r.tipo)), quando: r.quando, fixa: r.fixa }))
      p.catch(() => imagensChat.delete(chave))
      imagensChat.set(chave, p)
    }
    return p
  }
  /** O Mestre fixa uma imagem do chat (a manutenção não a apaga depois de 30 dias) ou desfaz. */
  async fixarImagem(mesa: string, aid: string, fixa: boolean) {
    await this.api('PUT', `/api/mesas/${mesa}/anexos/${aid}`, { fixa })
    const p = imagensChat.get(`${mesa}/${aid}`)
    if (p) imagensChat.set(`${mesa}/${aid}`, p.then((x) => ({ ...x, fixa })))
  }
  /** Uma ficha de jogador, vista pelo Mestre da mesa (vem do vigia da sala: não gasta leitura a cada pergunta). */
  async fichaDaMesa(mesa: string, dono: string, id: string): Promise<FichaDaMesa | null> {
    const r = await this.api<{ fichas: FichaDaMesa[] }>('GET', `/api/mesas/${mesa}/fichas`)
    return r.fichas.find((f) => f.dono === dono && f.id === id) ?? null
  }
  /** O Mestre grava a ficha inteira de um jogador (o estado junta os dois lados desde "base"). */
  gravarFichaDaMesa(mesa: string, dono: string, id: string, dados: Ficha, base: Ficha) {
    return this.api<{ atualizada: number; dados: Ficha }>('PUT',
      `/api/mesas/${mesa}/fichas/${encodeURIComponent(dono)}/${encodeURIComponent(id)}`, { dados, base })
  }
  /** O Mestre tira uma ficha da mesa, com os tokens dela; a ficha continua com o dono. */
  async tirarFichaDaMesa(mesa: string, dono: string, id: string) {
    const minha = dono === this.conta?.usuario ? this.fichas.find((f) => f.id === id) : undefined
    if (minha) {
      const d = $state.snapshot(minha.dados) as Ficha
      delete d.ficha.mesa
      delete d.ficha.encontro
      this.atualizarFicha(id, d)
      this.agendarSync(100)
    } else await this.api('DELETE', `/api/mesas/${mesa}/fichas/${encodeURIComponent(dono)}/${encodeURIComponent(id)}`)
    await (await import('./nuvem/mapa')).tirarTokensDaFicha(mesa, dono, id)
  }
  async apagarMensagem(id: string, mid: number) {
    await this.api('DELETE', `/api/mesas/${id}/mensagens/${mid}`)
  }
  async apagarNota(id: string, nid: number) {
    await this.api('DELETE', `/api/mesas/${id}/notas/${nid}`)
  }
  async publicarRolagem(mesaId: string, r: Rolagem, secreta = false) {
    if (!this.conta) return
    try {
      await this.api('POST', `/api/mesas/${mesaId}/rolagens`, { ...r, secreta })
    } catch (e) {
      // sem conexão: guarda e manda quando a internet voltar
      if ((e as ErroServidor).status === 0) {
        this.filaRolagens = [...this.filaRolagens, { mesa: mesaId, rolagem: r, secreta, quando: Date.now() }].slice(-200)
        gravar(CHAVE_FILA_ROLAGENS, this.filaRolagens)
      }
    }
  }
  private async enviarFilaRolagens() {
    while (this.filaRolagens.length) {
      const [x] = this.filaRolagens
      try {
        await this.api('POST', `/api/mesas/${x.mesa}/rolagens`, { ...x.rolagem, secreta: x.secreta, quando: x.quando })
      } catch (e) {
        if ((e as ErroServidor).status === 0) return // ainda sem conexão
        // mesa apagada ou rolagem recusada: descarta essa
      }
      this.filaRolagens = this.filaRolagens.slice(1)
      gravar(CHAVE_FILA_ROLAGENS, this.filaRolagens)
    }
  }
  async mudarEstadoDaFicha(mesaId: string, dono: string, fichaId: string, delta: DeltaEstado) {
    await this.api('POST', `/api/mesas/${mesaId}/fichas/${encodeURIComponent(dono)}/${encodeURIComponent(fichaId)}/estado`, { delta })
    if (dono === this.conta?.usuario) this.agendarSync(200) // NPC do próprio mestre: atualiza a cópia local
  }
  gravarCombate(mesaId: string, combate: Combate | null) {
    return combate
      ? this.api('PUT', `/api/mesas/${mesaId}/combate`, { combate })
      : this.api('DELETE', `/api/mesas/${mesaId}/combate`)
  }
  /** Cria uma ficha a partir de dados prontos (NPC novo ou duplicado). */
  criarFichaCom(dados: Ficha): string {
    const id = novoId()
    this.fichas = [{ id, atualizada: Date.now(), dados, pendente: true }, ...this.fichas]
    this.salvarFichas()
    return id
  }

  private desligarFichasDaMesa(id: string) {
    for (const f of this.fichas) {
      if (f.dados.ficha.mesa === id) {
        const d = $state.snapshot(f.dados) as Ficha
        delete d.ficha.mesa
        this.atualizarFicha(f.id, d)
      }
    }
  }

  /** Liga a sincronização automática: ao abrir, a cada 30 s, ao voltar a conexão e ao voltar para o app. */
  iniciarSync() {
    if (typeof window === 'undefined') return
    // Conta de um servidor antigo (antes da nuvem): sai dela e mantém as fichas no aparelho.
    // Ao entrar na nuvem, elas sobem para a conta, e a versão mais nova de cada uma vence.
    if (this.conta && this.conta.servidor !== NUVEM) {
      this.sair(true)
      this.avisoNuvem = true
      gravar(CHAVE_AVISO_NUVEM, true)
    }
    setInterval(() => this.sincronizar(), 30_000)
    window.addEventListener('online', () => this.sincronizar())
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') this.sincronizar() })
    this.sincronizar()
  }

  removerPacote(id: string) {
    this.importados = this.importados.filter((x) => {
      try { return lerPacoteYaml(x.texto).pacote.id !== id } catch { return false }
    })
    gravar(CHAVE_PACOTES, this.importados)
  }
}

export const estado = new Estado()

export { salvarArquivo } from './plataforma'

export function lerArquivo(): Promise<string | null> {
  return new Promise((ok) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.yaml,.yml,text/yaml'
    input.onchange = () => {
      const f = input.files?.[0]
      if (!f) return ok(null)
      f.text().then(ok, () => ok(null))
    }
    input.click()
  })
}

/** O valor em que cada atributo começa na criação: a base da compra, se o sistema tiver; senão, o inicial. */
function baseDeCompra(s: Sistema | undefined): number {
  const compra = (s?.criacao.atributos as { metodos?: { id: string; base?: number }[] } | undefined)?.metodos?.find((m) => m.id === 'compra')
  return compra?.base ?? s?.atributo_valor_inicial ?? 1
}

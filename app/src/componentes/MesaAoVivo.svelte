<script lang="ts">
  // Tela da mesa: iniciativa e histórico de rolagens para todos;
  // para o mestre, também os personagens com ações de dano, cura e energia.
  // Atualiza a cada 3 segundos.
  import { onDestroy, onMount } from 'svelte'
  import ImagemChat from './ImagemChat.svelte'
  import Retrato from './Retrato.svelte'
  import { calcularVisao, pontoVisivel } from '../lib/mapa/visao'
  import type { Mapa, Token } from '../lib/mapa/geometria'
  import { imagensDe, MAX_IMAGENS, prepararAnexo, type AnexoPronto } from '../lib/anexos'
  import { estado, type Combate, type DeltaEstado, type FichaDaMesa, type Mensagem, type Pessoa, type Rolagem } from '../lib/estado.svelte'
  import { nomeGrau, rolar as rolarD20, type AlvoRolagem } from '../lib/motor/acerto'
  import { calcular, gastaParaIniciarCombate, type FichaCalc } from '../lib/motor/ficha'
  import { gerarNpc, modelosNpc, nomesEmGrupo, NIVEIS_NPC } from '../lib/motor/npc'
  import { lerFicha } from '../lib/oficina'
  import type { CriticoPendente, Ficha, NpcDoCenario, Sistema } from '../lib/motor/tipos'
  import Avatar from './Avatar.svelte'
  import LinkPerfil from './LinkPerfil.svelte'
  import CartaoFicha from './CartaoFicha.svelte'
  import Rolador from './Rolador.svelte'
  import Encontros from './Encontros.svelte'
  import AtualizarResumos from './AtualizarResumos.svelte'
  import ResumoPersonagens from './ResumoPersonagens.svelte'
  import { chaveResumo, modoDe, resumir, type Resumo } from '../lib/resumos'
  import CriticosPendentes from './CriticosPendentes.svelte'
  import { confirmarCritico, descrever, desistirDoCritico } from '../lib/motor/evolucao'
  import SessaoMesa from './SessaoMesa.svelte'

  let { id, irPara }: { id: string; irPara: (rota: string) => void } = $props()

  const mesa = $derived(estado.mesas.find((m) => m.id === id))
  const souMestre = $derived(!!mesa?.souMestre)
  // Com a mesa aberta, o app do Mestre também resolve os ataques e as portas pedidos no mapa
  // (lib/juiz.ts), mesmo sem a tela do mapa aberta.
  $effect(() => {
    if (!souMestre) return
    let parar = () => {}
    let parado = false
    import('../lib/nuvem/mapa').then((n) => {
      if (parado) return
      parar = n.ouvirAcoes(id, (l) => {
        if (l.some((x) => x.estado === 'pendente')) import('../lib/juiz').then((j) => j.resolverPendentes(id, l))
      })
    })
    return () => { parado = true; parar() }
  })

  let fichas = $state<FichaDaMesa[]>([])
  let rolagens = $state<Rolagem[]>([])

  // ---- chat: a aba Mesa junta mensagens e rolagens; a Off topic, só conversa ----
  let mensagens = $state<Mensagem[]>([])
  let aba = $state<'mesa' | 'off'>('mesa')
  let textoChat = $state('')
  let enviando = $state(false)
  let erroChat = $state('')
  let listaChat = $state<HTMLOListElement>()
  type ItemChat = { tipo: 'msg'; m: Mensagem; quando: number; chave: string } | { tipo: 'rol'; r: Rolagem; quando: number; chave: string }
  const itensChat = $derived.by((): ItemChat[] => {
    const msgs: ItemChat[] = mensagens.filter((m) => m.canal === aba).map((m) => ({ tipo: 'msg', m, quando: m.quando, chave: `m${m.id}` }))
    const rols: ItemChat[] = aba === 'mesa' ? rolagens.map((r) => ({ tipo: 'rol', r, quando: r.quando ?? 0, chave: `r${r.id}` })) : []
    return [...msgs, ...rols].sort((a, b) => a.quando - b.quando).slice(-150)
  })
  // não lidas: o que chegou na outra aba desde que ela foi vista pela última vez
  let vistoAte = $state<Record<'mesa' | 'off', number>>({ mesa: Date.now(), off: Date.now() })
  const ultimoDe = (c: 'mesa' | 'off') => Math.max(0, ...mensagens.filter((m) => m.canal === c && !m.minha).map((m) => m.quando),
    ...(c === 'mesa' ? rolagens.filter((r) => r.usuario !== estado.conta?.usuario).map((r) => r.quando ?? 0) : []))
  const naoLidas = (c: 'mesa' | 'off') => mensagens.filter((m) => m.canal === c && !m.minha && m.quando > vistoAte[c]).length
    + (c === 'mesa' ? rolagens.filter((r) => r.usuario !== estado.conta?.usuario && (r.quando ?? 0) > vistoAte.mesa).length : 0)
  $effect(() => { const u = ultimoDe(aba); if (u > vistoAte[aba]) vistoAte[aba] = u })
  // desce para a última mensagem quando chega algo novo (se a pessoa já estava lá embaixo)
  let estavaNoFim = true
  $effect.pre(() => {
    void itensChat.length
    const l = listaChat
    if (l) estavaNoFim = l.scrollHeight - l.scrollTop - l.clientHeight < 60
  })
  $effect(() => {
    void itensChat.length; void aba
    if (listaChat && estavaNoFim) listaChat.scrollTop = listaChat.scrollHeight
  })
  // ---- imagens no chat: botão, colar (Ctrl+V) e arrastar ----
  interface Pendente { chave: number; nome: string; previa: string; pronto?: AnexoPronto; erro?: string }
  let pendentes = $state<Pendente[]>([])
  let arrastando = $state(false)
  let campoArquivo = $state<HTMLInputElement>()
  let seqAnexo = 0
  const preparando = $derived(pendentes.some((p) => !p.pronto && !p.erro))
  async function anexar(arquivos: File[]) {
    erroChat = ''
    const imagens = arquivos.filter((f) => f.type.startsWith('image/'))
    if (arquivos.length && !imagens.length) { erroChat = 'Só imagens: PNG, JPEG, WebP ou GIF.'; return }
    const cabem = MAX_IMAGENS - pendentes.length
    if (imagens.length > cabem) erroChat = `No máximo ${MAX_IMAGENS} imagens por mensagem.`
    for (const f of imagens.slice(0, Math.max(0, cabem))) {
      const p: Pendente = { chave: ++seqAnexo, nome: f.name || 'imagem', previa: URL.createObjectURL(f) }
      pendentes = [...pendentes, p]
      prepararAnexo(f)
        .then((pronto) => { pendentes = pendentes.map((x) => (x.chave === p.chave ? { ...x, pronto } : x)) })
        .catch((e) => { pendentes = pendentes.map((x) => (x.chave === p.chave ? { ...x, erro: (e as Error).message } : x)) })
    }
  }
  function tirar(chave: number) {
    const p = pendentes.find((x) => x.chave === chave)
    if (p) URL.revokeObjectURL(p.previa)
    pendentes = pendentes.filter((x) => x.chave !== chave)
  }
  function colar(e: ClipboardEvent) {
    const fs = imagensDe(e.clipboardData)
    if (fs.length) { e.preventDefault(); anexar(fs) }
  }
  function soltar(e: DragEvent) {
    e.preventDefault(); arrastando = false
    anexar([...(e.dataTransfer?.files ?? [])])
  }
  function sobre(e: DragEvent) {
    if (![...(e.dataTransfer?.types ?? [])].includes('Files')) return
    e.preventDefault(); arrastando = true
  }

  async function enviarChat(e?: Event) {
    e?.preventDefault()
    const texto = textoChat.trim()
    const prontos = pendentes.filter((p) => p.pronto).map((p) => p.pronto!)
    if ((!texto && !prontos.length) || enviando || preparando) return
    if (pendentes.some((p) => p.erro)) { erroChat = 'Tire as imagens com problema antes de enviar.'; return }
    enviando = true; erroChat = ''
    try {
      await estado.enviarMensagem(id, aba, texto, prontos)
      textoChat = ''
      for (const p of pendentes) URL.revokeObjectURL(p.previa)
      pendentes = []
      estavaNoFim = true
      await buscar()
    } catch (err) { erroChat = (err as Error).message }
    enviando = false
  }
  function teclaChat(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); enviarChat() }
  }
  async function apagarMensagem(m: Mensagem) {
    try { await estado.apagarMensagem(id, m.id); mensagens = mensagens.filter((x) => x.id !== m.id) }
    catch (err) { erroChat = (err as Error).message }
  }
  let pessoas = $state<Record<string, Pessoa>>({})

  // ---- "Na mesa": os personagens e NPCs do mapa ativo que eu vejo, com os retratos ----
  // (os jogadores não leem as fichas dos outros: o retrato vem do token, copiado pelo app do Mestre)
  let mapaAtivo = $state<string | null>(null)
  let mapaDoc = $state<Mapa | null>(null)
  let tokensMapa = $state<Token[]>([])
  $effect(() => {
    if (!estado.conta) return
    let pararMapa = () => {}
    let parar = () => {}
    let vivo = true
    import('../lib/nuvem/mapa').then((n) => {
      if (!vivo) return
      parar = n.ouvirMapaAtivo(id, (m) => {
        pararMapa(); mapaAtivo = m; mapaDoc = null; tokensMapa = []
        if (m) pararMapa = n.ouvirMapa(id, m, { mapa: (x) => (mapaDoc = x), tokens: (t) => (tokensMapa = t) })
      })
    })
    return () => { vivo = false; parar(); pararMapa() }
  })
  // ---- resumo dos personagens: o que os jogadores veem uns dos outros (lib/resumos.ts) ----
  let resumos = $state<Resumo[]>([])
  $effect(() => {
    if (!estado.conta) return
    let parar = () => {}
    let vivo = true
    import('../lib/nuvem/resumos').then((n) => { if (vivo) parar = n.ouvirResumos(id, (l) => (resumos = l)) })
    return () => { vivo = false; parar() }
  })
  const comResumo = $derived(new Set(resumos.map((r) => r.id)))
  async function mostrarNpc(f: FichaDaMesa, c: FichaCalc, sim: boolean) {
    const n = await import('../lib/nuvem/resumos')
    if (sim) await n.gravarResumo(id, resumir($state.snapshot(f) as FichaDaMesa, c, true, modoDe(mesa)))
    else await n.apagarResumo(id, chaveResumo(f))
  }
  const tokensNaMesa = $derived.by(() => {
    const eu = estado.conta?.usuario ?? ''
    const visiveis = tokensMapa.filter((t) => !t.oculto)
    if (!mapaDoc?.nevoa) return visiveis
    const olhos = visiveis.filter((t) => !!t.ficha && !t.npc)
    const v = calcularVisao(mapaDoc, mapaDoc.visaoCompartilhada ? olhos : olhos.filter((t) => t.ficha?.dono === eu))
    return visiveis.filter((t) => t.ficha?.dono === eu || pontoVisivel(v, [t.x, t.y], t.tamanho))
  })
  /** quem está no mapa e não tem cartão no resumo */
  const semResumo = $derived(tokensNaMesa.filter((t) => !t.ficha || !comResumo.has(chaveResumo(t.ficha))))
  async function originalDoToken(t: Token): Promise<string | null> {
    if (!t.original || !mapaAtivo) return t.imagem ?? null
    return (await (await import('../lib/nuvem/mapa')).lerOriginal(id, mapaAtivo, t.id)) ?? t.imagem ?? null
  }
  const pessoa = (u: string): Pessoa => (u === estado.conta?.usuario ? estado.pessoa(u) : pessoas[u] ?? estado.pessoa(u, id))
  let combate = $state<Combate | null>(null)
  let resumoNotas = $state<{ quantas: number; ultima: number } | null>(null)
  let ultimoId = 0
  let erro = $state('')
  let carregou = $state(false)
  let recuperarEnergia = $state(true)
  let iniciarComEnergiaInicial = $state(true)
  let ocupado = $state(false)

  let buscando = false
  let buscarDeNovo = false
  async function buscar() {
    if (buscando) { buscarDeNovo = true; return }
    buscando = true
    try {
      const r = await estado.estadoMesa(id, ultimoId)
      if (r.rolagens.length) {
        ultimoId = Math.max(ultimoId, ...r.rolagens.map((x) => x.id ?? 0))
        const vistos = new Set(rolagens.map((x) => x.id))
        rolagens = [...r.rolagens.filter((x) => !vistos.has(x.id)), ...rolagens].slice(0, 100)
      }
      if (r.mensagens) mensagens = r.mensagens
      combate = r.combate
      if (r.pessoas) pessoas = r.pessoas
      if (r.fichas) fichas = r.fichas
      if (r.notas) resumoNotas = r.notas
      erro = ''
    } catch (e) {
      erro = (e as Error).message
    } finally {
      carregou = true
      buscando = false
      if (buscarDeNovo) { buscarDeNovo = false; buscar() }
    }
  }
  let timer: ReturnType<typeof setInterval>
  onMount(() => { buscar(); timer = setInterval(buscar, 3000) })
  onDestroy(() => clearInterval(timer))

  const cartoes = $derived(fichas.map((f) => {
    const s = estado.sistema(f.dados.ficha.sistema)
    return { f, s, c: s ? calcular(s, f.dados) : null, chave: `${f.dono}/${f.id}`, npc: f.dono === mesa?.mestre }
  }).sort((a, b) => Number(a.npc) - Number(b.npc) ||
    a.f.dados.ficha.nome.localeCompare(b.f.dados.ficha.nome, 'pt-BR', { numeric: true })))
  const daVez = $derived(combate?.ordem[combate.vez]?.chave)

  // ---- rolagens feitas pelo mestre no painel ----
  let alvo = $state<AlvoRolagem | null>(null)
  let alvoPersonagem = ''
  let sistemaRolagem = $state<Sistema | null>(null)
  function rolarPor(s: Sistema, personagem: string, teste: string, nivel: number, extra?: Partial<AlvoRolagem>) {
    sistemaRolagem = s
    alvoPersonagem = personagem
    alvo = { ...extra, nome: `${personagem}: ${teste}`, nivel }
  }
  function publicar(r: { dados: number[]; escolhido: number; grau: string }, info: { modo: string; secreta: boolean; grauNome: string }) {
    if (!alvo) return
    const teste = alvo.nome.slice(alvoPersonagem.length + 2)
    estado.publicarRolagem(id, { personagem: alvoPersonagem, teste, nivel: alvo.nivel, dados: r.dados, escolhido: r.escolhido,
      grau: r.grau, grauNome: info.grauNome, modo: info.modo }, info.secreta).then(buscar)
  }

  // ---- dano, cura e energia ----
  async function mudarEstado(f: FichaDaMesa, delta: DeltaEstado) {
    await estado.mudarEstadoDaFicha(id, f.dono, f.id, delta)
    await buscar()
  }

  // ---- XP da sessão: soma para os personagens marcados e avisa no chat da mesa ----
  let dandoXp = $state(false)
  let quantoXp = $state<number | null>(null)
  let motivoXp = $state('')
  let foraDoXp = $state<Record<string, boolean>>({})
  let avisoXp = $state('')
  /** os personagens dos jogadores cujo sistema usa XP */
  const comXp = $derived(cartoes.filter((x) => !x.npc && x.s?.evolucao?.xp && x.c))
  async function darXp() {
    const n = Math.trunc(quantoXp ?? 0)
    const quem = comXp.filter((x) => !foraDoXp[x.chave])
    if (n < 1 || !quem.length || ocupado) return
    ocupado = true; avisoXp = ''
    const deram: string[] = [], falharam: string[] = []
    for (const x of quem) {
      try {
        await estado.mudarEstadoDaFicha(id, x.f.dono, x.f.id, { contadores: { [x.s!.evolucao!.xp!.contador]: n } })
        deram.push(x.f.dados.ficha.nome)
      } catch { falharam.push(x.f.dados.ficha.nome) }
    }
    if (deram.length) await estado.enviarMensagem(id, 'mesa', `XP da sessão: +${n} para ${deram.join(', ')}.${motivoXp.trim() ? ` ${motivoXp.trim()}` : ''}`).catch(() => {})
    avisoXp = [deram.length ? `+${n} XP para ${deram.join(', ')}.` : '', falharam.length ? `Não deu para ${falharam.join(', ')}: tente de novo só com eles.` : ''].filter(Boolean).join(' ')
    // quem falhou fica marcado; quem recebeu, não, para um segundo toque não somar de novo
    if (falharam.length) foraDoXp = Object.fromEntries(comXp.map((x) => [x.chave, !falharam.includes(x.f.dados.ficha.nome)]))
    else { quantoXp = null; motivoXp = ''; dandoXp = false }
    ocupado = false
    await buscar()
  }

  // ---- iniciativa ----
  const ORDEM_GRAUS = ['catastrofica', 'falha', 'parcial', 'moderado', 'sucesso', 'excepcional', 'critico']
  async function rolarIniciativa() {
    ocupado = true
    const ordem = []
    for (const { f, s, c, chave, npc } of cartoes) {
      if (!s || !c) continue
      const nivel = c.pericias.find((p) => p.id === 'iniciativa')?.total ?? 1
      const r = rolarD20(s, nivel)
      const grauNome = nomeGrau(s, r.grau)
      ordem.push({ chave, nome: f.dados.ficha.nome, dono: f.dono, npc, grau: r.grau, grauNome, d20: r.escolhido, nivel })
      // Core 1.7: todos entram no combate com a Energia inicial
      if (iniciarComEnergiaInicial) {
        const delta = gastaParaIniciarCombate(c) - c.energia.gasta
        if (delta) await estado.mudarEstadoDaFicha(id, f.dono, f.id, { energia_gasta: delta })
      }
      await estado.publicarRolagem(id, { personagem: f.dados.ficha.nome, teste: 'Iniciativa', nivel, dados: r.dados,
        escolhido: r.escolhido, grau: r.grau, grauNome, modo: 'normal' })
    }
    // maior grau primeiro; empate: maior d20; depois maior nível
    ordem.sort((a, b) => ORDEM_GRAUS.indexOf(b.grau) - ORDEM_GRAUS.indexOf(a.grau) || b.d20 - a.d20 || b.nivel - a.nivel)
    await salvarCombate({ rodada: 1, vez: 0, ordem })
    if (iniciarComEnergiaInicial) await buscar()
    ocupado = false
  }
  async function salvarCombate(c: Combate | null) {
    try { await estado.gravarCombate(id, c); combate = c; erro = '' } catch (e) { erro = (e as Error).message }
  }
  async function proximaVez() {
    if (!combate?.ordem.length) return
    ocupado = true
    let { vez, rodada } = combate
    vez += 1
    if (vez >= combate.ordem.length) { vez = 0; rodada += 1 }
    await salvarCombate({ ...combate, vez, rodada })
    // Core 1.7: no 1º turno ninguém recupera; a recuperação começa na 2ª rodada
    if (recuperarEnergia && rodada > 1) {
      const quem = cartoes.find((x) => x.chave === combate!.ordem[vez].chave)
      if (quem?.c && quem.c.energia.gasta > 0)
        await mudarEstado(quem.f, { energia_gasta: -Math.min(quem.c.energia.gasta, quem.c.energia.porTurno) })
    }
    ocupado = false
  }

  // ---- NPCs ----
  const jogaveis = $derived(estado.sistemas.filter((x) => x.pacote.pacote.tipo !== 'modulo' && x.sistema && !x.erros.length))
  /** O sistema da mesa: o das fichas dos jogadores (o mais comum primeiro); sem jogadores, o das fichas do Mestre;
   *  sem fichas, o dos pacotes enviados à mesa. Só entram sistemas instalados e jogáveis. */
  const sistemasDaMesa = $derived.by(() => {
    const instalados = new Set(jogaveis.map((j) => j.pacote.pacote.id))
    const contar = (ids: string[]) => {
      const n = new Map<string, number>()
      for (const x of ids) if (instalados.has(x)) n.set(x, (n.get(x) ?? 0) + 1)
      return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([x]) => x)
    }
    const dosJogadores = contar(fichas.filter((f) => f.dono !== mesa?.mestre).map((f) => f.dados.ficha.sistema))
    if (dosJogadores.length) return dosJogadores
    const deTodas = contar(fichas.map((f) => f.dados.ficha.sistema))
    if (deTodas.length) return deTodas
    return contar(estado.pacotesMesa.filter((p) => p.mesa === id).map((p) => p.id))
  })
  /** Sistemas que se pode escolher para NPCs: os da mesa; se a mesa ainda não tem nenhum, todos os instalados. */
  const opcoesNpc = $derived(sistemasDaMesa.length
    ? jogaveis.filter((j) => sistemasDaMesa.includes(j.pacote.pacote.id)).sort((a, b) => sistemasDaMesa.indexOf(a.pacote.pacote.id) - sistemasDaMesa.indexOf(b.pacote.pacote.id))
    : jogaveis)
  let sistemaNpc = $state('')
  $effect(() => {
    if (sistemaNpc && opcoesNpc.some((j) => j.pacote.pacote.id === sistemaNpc)) return
    const j = sistemasDaMesa.length ? opcoesNpc[0] : (opcoesNpc.find((x) => x.pacote.pacote.tipo === 'cenario') ?? opcoesNpc[0])
    if (j) sistemaNpc = j.pacote.pacote.id
  })
  let nomeNpc = $state('')
  let modeloNpc = $state('')
  let nivelNpc = $state('comum')
  let especieNpc = $state('')
  let qtdNpc = $state(1)
  let gerando = $state(false)
  const sistemaDoNpc = $derived(sistemaNpc ? estado.sistema(sistemaNpc) : undefined)
  const modelos = $derived(sistemaDoNpc ? modelosNpc(sistemaDoNpc) : [])
  /** NPCs da Oficina em que a conta está inscrita, do mesmo sistema. */
  const npcsOficina = $derived(estado.inscricoes.filter((i) => i.tipo === 'npc' && i.sistema === sistemaNpc && !i.removido))
  const daOficina = $derived(modeloNpc.startsWith('oficina:') ? npcsOficina.find((i) => i.id === modeloNpc.slice(8)) : undefined)
  $effect(() => { void sistemaNpc; modeloNpc = ''; especieNpc = '' })
  function novoNpc() {
    const sid = sistemaNpc || opcoesNpc[0]?.pacote.pacote.id
    const s = sid ? estado.sistema(sid) : undefined
    if (!s) return
    const qtd = Math.max(1, Math.min(20, Math.floor(qtdNpc) || 1))
    const molde = daOficina ? lerFicha(daOficina.texto) : null
    const base = nomeNpc.trim() || molde?.ficha.nome || modelos.find((m) => m.id === modeloNpc)?.nome || 'NPC'
    const nomes = qtd === 1 && !modeloNpc ? [base] : nomesEmGrupo(base, qtd, fichas.map((x) => x.dados.ficha.nome))
    let ultimo = ''
    for (const nome of nomes) {
      if (molde) {
        const f = structuredClone(molde)
        f.ficha.nome = nome
        f.ficha.mesa = id
        ultimo = estado.criarFichaCom(f)
      } else ultimo = estado.criarFichaCom(gerarNpc(s, { nome, modelo: modeloNpc, nivel: nivelNpc, especie: especieNpc, mesa: id }))
    }
    nomeNpc = ''
    if (!modeloNpc && qtd === 1) { irPara(`#/ficha/${ultimo}/atributos`); return }
    gerando = false
    estado.agendarSync(100)
    setTimeout(buscar, 1500)
  }
  // ---- NPCs do cenário: as fichas prontas que o pacote traz (assets.npcs) ----
  let doCenario = $state(false)
  let encontros = $state(false)
  const abrirPainel = (qual: 'cenario' | 'npc' | 'encontros') => {
    doCenario = qual === 'cenario' && !doCenario; gerando = qual === 'npc' && !gerando; encontros = qual === 'encontros' && !encontros
  }
  /** Os NPCs recolhidos saem também da ordem do combate. */
  async function recolhidos(ids: string[]) {
    await sairDoCombate(ids.map((x) => `${mesa?.mestre}/${x}`))
    setTimeout(buscar, 1500)
  }
  /** Tira da ordem; a vez continua com quem estava. */
  async function sairDoCombate(chaves: string[]) {
    if (combate?.ordem.length) {
      const saiu = (chave: string) => chaves.includes(chave)
      const ordem = combate.ordem.filter((p) => !saiu(p.chave))
      if (ordem.length !== combate.ordem.length) {
        const antes = combate.ordem.slice(0, combate.vez).filter((p) => !saiu(p.chave)).length
        await salvarCombate(ordem.length ? { ...combate, ordem, vez: antes % ordem.length } : null)
      }
    }
  }
  // ---- tirar uma ficha da mesa: ela continua com o dono ----
  async function tirarDaMesa(f: FichaDaMesa, npc: boolean) {
    const nome = f.dados.ficha.nome || 'Sem nome'
    if (!confirm(`Tirar ${nome} da mesa? ${npc ? 'A ficha continua na sua lista de Fichas.' : `A ficha continua com ${pessoa(f.dono).nome ?? f.dono}, que segue na mesa.`} Os tokens dela saem dos mapas.`)) return
    try {
      await estado.tirarFichaDaMesa(id, f.dono, f.id)
      fichas = fichas.filter((x) => !(x.dono === f.dono && x.id === f.id))
      await sairDoCombate([`${f.dono}/${f.id}`])
    } catch (e) { erro = (e as Error).message }
    setTimeout(buscar, 1500)
  }
  // ---- Crítico Natural: o ponto só entra quando o Mestre confirma ----
  async function responderCritico(f: FichaDaMesa, s: Sistema, p: CriticoPendente, aceitar: boolean) {
    const base = $state.snapshot(f.dados) as Ficha
    const nova = structuredClone(base)
    const m = aceitar ? confirmarCritico(s, nova, p.id) : (desistirDoCritico(nova, p.id), null)
    const local = f.dono === estado.conta?.usuario ? estado.fichas.find((x) => x.id === f.id) : undefined
    if (local) estado.atualizarFicha(f.id, nova)
    else await estado.gravarFichaDaMesa(id, f.dono, f.id, nova, base)
    fichas = fichas.map((x) => (x.dono === f.dono && x.id === f.id ? { ...x, dados: nova } : x))
    if (m) await estado.enviarMensagem(id, 'mesa', `Crítico Natural confirmado: ${nova.ficha.nome}, ${descrever(s, m)}.`).catch(() => {})
    await buscar()
  }
  /** Onde abrir uma ficha pelo nome: a minha, no editor; a de um jogador, para o Mestre, na mesa. */
  function rotaDaChave(chave: string): string | undefined {
    const [dono, ...resto] = chave.split('/'), fid = resto.join('/')
    if (dono === estado.conta?.usuario) return estado.fichas.some((x) => x.id === fid) ? `#/ficha/${fid}/personagem` : undefined
    return souMestre && fichas.some((x) => x.dono === dono && x.id === fid) ? `#/mesa/${id}/ficha/${encodeURIComponent(dono)}/${encodeURIComponent(fid)}/personagem` : undefined
  }
  let buscaCenario = $state('')
  let grupoCenario = $state('')
  let avisoCenario = $state('')
  const npcsDoCenario = $derived(sistemaDoNpc?.assets?.npcs ?? [])
  const gruposCenario = $derived([...new Set(npcsDoCenario.map((n) => n.grupo || 'Sem grupo'))].sort((a, b) => a.localeCompare(b, 'pt-BR')))
  $effect(() => { void sistemaNpc; grupoCenario = ''; buscaCenario = '' })
  const sem = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  /** A lista filtrada pela busca e pelo grupo, separada por grupo. */
  const listaCenario = $derived.by(() => {
    const q = sem(buscaCenario.trim())
    const filtrados = npcsDoCenario.filter((n) => (!grupoCenario || (n.grupo || 'Sem grupo') === grupoCenario)
      && (!q || sem(`${n.ficha.ficha.nome} ${n.papel ?? ''} ${n.grupo ?? ''}`).includes(q)))
    const porGrupo = new Map<string, NpcDoCenario[]>()
    for (const n of filtrados) {
      const g = n.grupo || 'Sem grupo'
      porGrupo.set(g, [...(porGrupo.get(g) ?? []), n])
    }
    return [...porGrupo.entries()].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'))
  })
  const naMesa = (n: NpcDoCenario) => fichas.some((f) => f.dados.ficha.nome === n.ficha.ficha.nome)
  function trazer(n: NpcDoCenario) {
    if (!sistemaNpc) return
    const base = n.ficha.ficha.nome
    if (naMesa(n) && !confirm(`${base} já está na mesa. Trazer outro?`)) return
    const nome = nomesEmGrupo(base, 1, fichas.map((x) => x.dados.ficha.nome))[0]
    const f = structuredClone($state.snapshot(n.ficha)) as Ficha
    f.ficha = { ...f.ficha, sistema: sistemaNpc, nome, mesa: id }
    f.atributos ??= {}
    f.estado = { dano: {}, agravado: {}, energia_gasta: 0 }
    estado.criarFichaCom(f)
    avisoCenario = `${nome} entrou na mesa.`
    estado.agendarSync(100)
    setTimeout(buscar, 1500)
  }

  function duplicar(f: FichaDaMesa) {
    const base = f.dados.ficha.nome.replace(/\s+\d+$/, '')
    const usados = fichas.map((x) => x.dados.ficha.nome)
    let n = 2
    while (usados.includes(`${base} ${n}`)) n++
    const dados = $state.snapshot(f.dados) as Ficha
    dados.ficha.nome = `${base} ${n}`
    dados.estado = { dano: {}, agravado: {}, energia_gasta: 0 }
    estado.criarFichaCom(dados)
    estado.agendarSync(100)
    setTimeout(buscar, 1500)
  }
  const localDe = (f: FichaDaMesa) => estado.fichas.find((x) => x.id === f.id && f.dono === estado.conta?.usuario)

  const hora = (t?: number) => (t ? new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '')
</script>

<header>
  <button class="sutil voltar" onclick={() => irPara('#/mesas')} aria-label="Voltar para as mesas">←</button>
  <div class="titulo">
    <h1>{mesa?.nome ?? 'Mesa'}</h1>
    <p class="mudo pequeno">{#if souMestre}Você é o mestre{:else if mesa}Mestre: <LinkPerfil usuario={mesa.mestre} nome={pessoa(mesa.mestre).nome} foto={false} />{:else}Mestre: ?{/if}{erro ? '' : ' · ao vivo'}</p>
  </div>
  <a class="botao" href="#/mesa/{id}/mapa">Mapa</a>
  <a class="botao" href="#/mesa/{id}/diario">Diário{resumoNotas?.quantas ? ` (${resumoNotas.quantas})` : ''}</a>
  {#if souMestre}<a class="botao" href="#/mesas/{id}/configuracoes" title="Configurações da mesa">⚙ Configurações</a>{/if}
</header>
{#if erro}<p class="erro" role="alert">{erro}</p>{/if}

<!-- sessão e iniciativa: uma linha cada, lado a lado quando cabe -->
<div class="faixas">
{#if mesa}<SessaoMesa {mesa} />{/if}
<section class="combate painel" class:ativo={!!combate?.ordem.length} aria-label="Iniciativa">
  {#if combate && combate.ordem.length}
    <div class="comb-topo">
      <h2>Rodada {combate.rodada}</h2>
      {#if souMestre}
        <div class="botoes">
          <details class="pequeno opcoes"><summary>Opções</summary>
          <label class="check pequeno"><input type="checkbox" bind:checked={recuperarEnergia} /> Recuperar energia no começo da vez (a partir da 2ª rodada)</label>
          <label class="check pequeno"><input type="checkbox" bind:checked={iniciarComEnergiaInicial} /> Rolar iniciativa põe todos na Energia inicial</label></details>
          <button class="primario" onclick={proximaVez} disabled={ocupado}>Próxima vez</button>
          <button class="sutil" onclick={() => salvarCombate(null)}>Encerrar combate</button>
        </div>
      {/if}
    </div>
    <ol class="ordem">
      {#each combate.ordem as p, i (p.chave)}
        {@const pe = pessoa(p.dono)}
        <li class:atual={i === combate.vez} class="g-{p.grau}">
          <span class="nome">{#if p.npc}<Avatar usuario={p.dono} nome={pe.nome} cor={pe.cor} versao={pe.avatar} tamanho={18} />{:else}<LinkPerfil usuario={p.dono} nome={pe.nome} cor={pe.cor} versao={pe.avatar} tamanho={18} texto={false} />{/if} {#if rotaDaChave(p.chave)}<a href={rotaDaChave(p.chave)}>{p.nome}</a>{:else}{p.nome}{/if}</span>
          <span class="pequeno">{p.grauNome} · {p.d20}</span>
        </li>
      {/each}
    </ol>
  {:else}
    <div class="comb-topo">
      <p class="mudo pequeno">Sem combate agora.</p>
      {#if souMestre}
        <button class="primario" onclick={rolarIniciativa} title="Rola para todos os personagens da mesa e monta a ordem" disabled={ocupado || !cartoes.length}>Rolar iniciativa</button>
      {/if}
    </div>
  {/if}
</section>
</div>

{#if souMestre}<AtualizarResumos {id} />{:else if resumos.length}<ResumoPersonagens {resumos} {pessoa} vez={daVez} rota={rotaDaChave} />{/if}

{#if !souMestre && semResumo.length}
  <section class="na-mesa" aria-label="Na mesa">
    <h2 class="pequeno mudo">{resumos.length ? 'Também no mapa' : 'Na mesa'}</h2>
    <ul>
      {#each semResumo as t (t.id)}
        <li>
          <Retrato src={t.imagem ?? null} nome={t.nome} tamanho={40} ampliar={t.imagem ? () => originalDoToken(t) : undefined} />
          <span class="nome-token"><strong>{t.nome}</strong>
            <span class="pequeno mudo">{#if t.npc}NPC{:else if t.ficha}<LinkPerfil usuario={t.ficha.dono} nome={pessoa(t.ficha.dono).nome ?? t.ficha.dono} foto={false} />{/if}</span></span>
        </li>
      {/each}
    </ul>
  </section>
{/if}

<div class="corpo" class:com-fichas={souMestre}>
  {#if souMestre}
    <section>
      <div class="sec-topo">
        <h2>Personagens</h2>
        <div class="botoes-topo">
          {#if comXp.length}<button onclick={() => { dandoXp = !dandoXp; avisoXp = '' }} aria-expanded={dandoXp}>Dar XP</button>{/if}
          <button onclick={() => abrirPainel('encontros')} aria-expanded={encontros}>Encontros</button>
          <button onclick={() => abrirPainel('cenario')} aria-expanded={doCenario}>NPCs do cenário</button>
          <button onclick={() => abrirPainel('npc')} aria-expanded={gerando}>Novo NPC</button>
        </div>
      </div>
      {#if dandoXp}
        <form class="painel dar-xp" onsubmit={(e) => { e.preventDefault(); darXp() }}>
          <label class="campo qtd"><span>XP para cada um</span>
            <input type="number" inputmode="numeric" min="1" max="99" bind:value={quantoXp} placeholder="ex.: 3" /></label>
          <label class="campo motivo"><span>Recado (opcional)</span>
            <input bind:value={motivoXp} maxlength="200" placeholder="vai junto no chat da mesa" /></label>
          <fieldset>
            <legend class="pequeno mudo">Para quem</legend>
            {#each comXp as x (x.chave)}
              <label class="check"><input type="checkbox" checked={!foraDoXp[x.chave]} onchange={(e) => (foraDoXp[x.chave] = !e.currentTarget.checked)} /> {x.f.dados.ficha.nome}</label>
            {/each}
          </fieldset>
          <div class="botoes">
            <button class="primario" type="submit" disabled={ocupado || !quantoXp || comXp.every((x) => foraDoXp[x.chave])}>{ocupado ? 'Somando…' : 'Dar XP'}</button>
            <button class="sutil" type="button" onclick={() => (dandoXp = false)}>Cancelar</button>
          </div>
        </form>
      {/if}
      {#if avisoXp}<p class="pequeno" role="status">{avisoXp}</p>{/if}
      {#if encontros}
        <Encontros mesa={id} sistemas={opcoesNpc.map((j) => ({ id: j.pacote.pacote.id, nome: j.pacote.pacote.nome }))} sistemaPadrao={sistemaNpc}
          nomesNaMesa={fichas.map((x) => x.dados.ficha.nome)} {mapaAtivo} aoTrazer={() => setTimeout(buscar, 1500)} aoRecolher={recolhidos} />
      {/if}
      {#if doCenario}
        <div class="painel cenario">
          <div class="filtros">
            {#if opcoesNpc.length > 1}
              <label class="campo"><span>Sistema</span>
                <select bind:value={sistemaNpc} aria-label="Sistema dos NPCs do cenário">
                  {#each opcoesNpc as j (j.pacote.pacote.id)}<option value={j.pacote.pacote.id}>{j.pacote.pacote.nome}</option>{/each}
                </select></label>
            {/if}
            {#if npcsDoCenario.length}
              <label class="campo"><span>Buscar</span>
                <input type="search" bind:value={buscaCenario} placeholder="Nome, papel ou grupo" aria-label="Buscar NPC do cenário" /></label>
              {#if gruposCenario.length > 1}
                <label class="campo"><span>Grupo</span>
                  <select bind:value={grupoCenario} aria-label="Grupo">
                    <option value="">Todos ({npcsDoCenario.length})</option>
                    {#each gruposCenario as g (g)}<option value={g}>{g}</option>{/each}
                  </select></label>
              {/if}
            {/if}
          </div>
          {#if !npcsDoCenario.length}
            <p class="mudo">{sistemaDoNpc?.pacote.nome ?? 'Este sistema'} não traz NPCs prontos. Eles ficam no pacote, em <code>assets: npcs</code>.</p>
          {:else if !listaCenario.length}
            <p class="mudo">Nenhum NPC com "{buscaCenario}".</p>
          {:else}
            {#each listaCenario as [grupo, lista] (grupo)}
              <h3 class="grupo">{grupo}</h3>
              <ul class="npcs-cenario">
                {#each lista as n (n.id)}
                  <li>
                    <div>
                      <strong>{n.ficha.ficha.nome}</strong>
                      {#if naMesa(n)}<span class="pequeno ja">na mesa</span>{/if}
                      {#if n.papel}<br /><span class="pequeno mudo">{n.papel}</span>{/if}
                    </div>
                    <button onclick={() => trazer(n)}>Trazer à mesa</button>
                  </li>
                {/each}
              </ul>
            {/each}
          {/if}
          {#if avisoCenario}<p class="pequeno" role="status">{avisoCenario}</p>{/if}
          <p class="pequeno mudo">A mesa recebe uma cópia da ficha: ajustes e dano ficam nela, e o cenário não muda. Só você vê esta lista.</p>
        </div>
      {/if}
      {#if gerando}
        <form class="painel novo-npc" onsubmit={(e) => { e.preventDefault(); novoNpc() }}>
          <label class="campo"><span>Nome</span>
            <input bind:value={nomeNpc} placeholder={modelos.find((m) => m.id === modeloNpc)?.nome ?? 'NPC'} aria-label="Nome do NPC" /></label>
          {#if opcoesNpc.length > 1}
            <label class="campo"><span>Sistema</span>
              <select bind:value={sistemaNpc} aria-label="Sistema do NPC">
                {#each opcoesNpc as j (j.pacote.pacote.id)}<option value={j.pacote.pacote.id}>{j.pacote.pacote.nome}</option>{/each}
              </select></label>
          {/if}
          <label class="campo"><span>Modelo</span>
            <select bind:value={modeloNpc} aria-label="Modelo do NPC">
              <option value="">Em branco (preencher à mão)</option>
              {#each modelos as m (m.id)}<option value={m.id}>{m.nome}</option>{/each}
              {#if npcsOficina.length}
                <optgroup label="Da Oficina (inscrições)">
                  {#each npcsOficina as n (n.id)}<option value="oficina:{n.id}">{n.titulo}</option>{/each}
                </optgroup>
              {/if}
            </select></label>
          {#if modeloNpc && !daOficina}
            <label class="campo"><span>Nível</span>
              <select bind:value={nivelNpc} aria-label="Nível do NPC">
                {#each NIVEIS_NPC as n}<option value={n.id}>{n.nome}</option>{/each}
              </select></label>
          {/if}
          {#if sistemaDoNpc?.especies?.length && !daOficina}
            <label class="campo"><span>Espécie</span>
              <select bind:value={especieNpc} aria-label="Espécie do NPC">
                <option value="">Nenhuma</option>
                <option value="*">Sorteada</option>
                {#each sistemaDoNpc.especies as e (e.id)}<option value={e.id}>{e.nome}</option>{/each}
              </select></label>
          {/if}
          <label class="campo qtd"><span>Quantos</span>
            <input type="number" min="1" max="20" bind:value={qtdNpc} aria-label="Quantos NPCs" /></label>
          <div class="botoes">
            <button class="primario" type="submit">{qtdNpc > 1 ? `Criar ${qtdNpc} NPCs` : 'Criar NPC'}</button>
            <button class="sutil" type="button" onclick={() => (gerando = false)}>Cancelar</button>
          </div>
          <p class="pequeno mudo largo">{modeloNpc
            ? 'Os pontos seguem a criação de personagem do sistema, multiplicados pelo nível. Dá para ajustar depois em Editar.'
            : 'Em branco: a ficha abre para você preencher.'}</p>
        </form>
      {/if}
      {#if carregou && !cartoes.length}
        <p class="mudo">Nenhuma ficha nesta mesa ainda. Os jogadores entram com o código
          {#if mesa?.convite}<strong>{mesa.convite}</strong>{/if} e escolhem esta mesa na aba Personagem da ficha.</p>
      {/if}
      <CriticosPendentes {cartoes} responder={responderCritico} />
      <div class="grade">
        {#each cartoes as { f, s, c, chave, npc } (chave)}
          {#if s && c}
            {@const local = npc ? localDe(f) : undefined}
            <CartaoFicha {f} {s} {c} {npc} vez={daVez === chave} dono={pessoa(f.dono)}
              rolar={(teste, nivel, extra) => rolarPor(s, f.dados.ficha.nome, teste, nivel, extra)}
              mudarEstado={(d) => mudarEstado(f, d)}
              editar={local ? () => irPara(`#/ficha/${local.id}/atributos`)
                : !npc ? () => irPara(`#/mesa/${id}/ficha/${encodeURIComponent(f.dono)}/${encodeURIComponent(f.id)}/personagem`) : undefined}
              duplicar={npc ? () => duplicar(f) : undefined} tirar={() => tirarDaMesa(f, npc)}
              mostrado={comResumo.has(chaveResumo(f))} mostrar={npc ? (sim) => mostrarNpc(f, c, sim) : undefined} />
          {:else}
            <article class="painel"><h2>{f.dados.ficha.nome}</h2>
              <p class="erro pequeno">Usa o sistema "{f.dados.ficha.sistema}", que não está instalado neste aparelho.</p>
              <button class="sutil pequeno" onclick={() => tirarDaMesa(f, npc)}>Tirar da mesa</button></article>
          {/if}
        {/each}
      </div>
    </section>
  {/if}

  <section class="chat" aria-label="Chat da mesa">
    <div class="abas-chat" role="tablist" aria-label="Canais do chat">
      {#each [['mesa', 'Mesa'], ['off', 'Off topic']] as [c, nome] (c)}
        {@const n = aba === c ? 0 : naoLidas(c as 'mesa' | 'off')}
        <button role="tab" aria-selected={aba === c} class:ativa={aba === c} onclick={() => (aba = c as 'mesa' | 'off')}>
          {nome}{#if n}<span class="badge" aria-label="{n} nova{n === 1 ? '' : 's'}">{n > 99 ? '99+' : n}</span>{/if}
        </button>
      {/each}
    </div>
    <div role="tabpanel" aria-label={aba === 'mesa' ? 'Mesa: conversa e rolagens' : 'Off topic'}>
    <ol bind:this={listaChat} aria-live="polite">
      {#if !itensChat.length}
        <li class="vazio mudo pequeno">{aba === 'mesa'
          ? 'Nada ainda. A conversa do jogo e as rolagens das fichas desta mesa aparecem aqui para todos.'
          : 'Nada ainda. Aqui é a conversa de fora do jogo.'}</li>
      {/if}
      {#each itensChat as it (it.chave)}
        {#if it.tipo === 'rol'}
          {@const r = it.r}
          {@const pe = pessoa(r.usuario ?? '')}
          <li class="rolagem" style="--cor-pessoa: {pe.cor ?? 'var(--linha)'}">
            <span class="dado g-{r.grau}">{r.escolhido}</span>
            <span class="texto">
              <span><strong>{r.personagem}</strong> · {r.teste}{r.nivel ? ` (${r.nivel})` : ''}</span>
              {#if r.modo === 'livre'}
              <span class="pequeno detalhe">{r.detalhe || r.grauNome}</span>
              {:else}
              <span class="pequeno">{r.grauNome}{#if r.dano} · <strong>{r.dano}</strong>{/if}{r.dados.length > 1 ? ` · ${r.modo}: ${r.dados.join(' e ')}` : r.modo && r.modo !== 'normal' ? ` · com ${r.modo}` : ''}</span>
              {/if}
              <span class="pequeno mudo quem"><LinkPerfil usuario={r.usuario ?? ''} nome={pe.nome} cor={pe.cor} versao={pe.avatar} tamanho={16} />
                · {hora(r.quando)}{r.secreta ? ' · secreta' : ''}</span>
            </span>
          </li>
        {:else}
          {@const m = it.m}
          {@const pe = pessoa(m.usuario)}
          <li class="mensagem" class:minha={m.minha} style="--cor-pessoa: {pe.cor ?? 'var(--linha)'}">
            <span class="pequeno mudo quem"><strong><LinkPerfil usuario={m.usuario} nome={pe.nome} cor={pe.cor} versao={pe.avatar} tamanho={16} /></strong>
              · {hora(m.quando)}
              {#if m.minha || souMestre}<button class="sutil apagar" onclick={() => apagarMensagem(m)} aria-label="Apagar a mensagem de {pe.nome}">Apagar</button>{/if}</span>
            {#if m.texto}<span class="fala">{m.texto}</span>{/if}
            {#if m.imagens?.length}
              <div class="imagens" class:varias={m.imagens.length > 1}>
                {#each m.imagens as img (img.id)}<ImagemChat mesa={id} imagem={img} autor={pe.nome} {souMestre} />{/each}
              </div>
            {/if}
          </li>
        {/if}
      {/each}
    </ol>
    </div>
    <form class="escrever" class:arrastando onsubmit={enviarChat} ondragover={sobre} ondragleave={() => (arrastando = false)} ondrop={soltar}>
      {#if pendentes.length}
        <ul class="pendentes" aria-label="Imagens para enviar">
          {#each pendentes as p (p.chave)}
            <li class:erro={!!p.erro}>
              <img src={p.previa} alt={p.nome} />
              <span class="estado pequeno">{p.erro ?? (p.pronto ? '' : 'Preparando…')}</span>
              <button type="button" class="sutil tirar" onclick={() => tirar(p.chave)} aria-label="Tirar {p.nome}">✕</button>
            </li>
          {/each}
        </ul>
      {/if}
      <div class="linha">
        <button type="button" class="sutil anexo" onclick={() => campoArquivo?.click()} disabled={pendentes.length >= MAX_IMAGENS}
                aria-label="Anexar imagem ou GIF" title="Anexar imagem ou GIF (até {MAX_IMAGENS}, 2,5 MB cada)">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="1.8" /><circle cx="9" cy="10" r="1.8" fill="currentColor" /><path d="m4 18 5-5 3 3 3-4 5 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" /></svg>
        </button>
        <input bind:this={campoArquivo} type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden
               onchange={(e) => { anexar([...(e.currentTarget.files ?? [])]); e.currentTarget.value = '' }} />
        <textarea bind:value={textoChat} onkeydown={teclaChat} onpaste={colar} rows="2" maxlength="1000"
          placeholder={aba === 'mesa' ? 'Fale na mesa…' : 'Conversa de fora do jogo…'} aria-label="Mensagem para {aba === 'mesa' ? 'a mesa' : 'o off topic'}"></textarea>
        <button class="primario" disabled={(!textoChat.trim() && !pendentes.some((p) => p.pronto)) || enviando || preparando}>{enviando && pendentes.length ? 'Enviando…' : 'Enviar'}</button>
      </div>
    </form>
    {#if erroChat}<p class="erro pequeno" role="alert">{erroChat}</p>{/if}
    <p class="pequeno mudo dica">Enter envia; Shift+Enter quebra a linha. Cole, arraste ou anexe imagens e GIFs (até {MAX_IMAGENS}, 2,5 MB cada).</p>
  </section>
</div>

{#if sistemaRolagem}
  <Rolador sistema={sistemaRolagem} {alvo} fechar={() => (alvo = null)} aoRolar={publicar} podeSegredo />
{/if}

<style>
  header { display: flex; align-items: center; gap: 0.75rem; padding: 1rem 0; flex-wrap: wrap; }
  .titulo { flex: 1 1 13rem; min-width: 0; }
  .botao { border: 1px solid var(--linha); border-radius: var(--raio); padding: 0.45rem 0.85rem; text-decoration: none;
           color: var(--tinta); background: var(--papel); min-height: 2.5rem; display: inline-flex; align-items: center; }
  .voltar { font-size: 1.3rem; padding: 0.3rem 0.7rem; }
  .faixas { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 1rem; align-items: stretch; }
  .faixas > :global(section) { flex: 1 1 20rem; margin: 0; min-width: 0; }
  .combate { display: grid; gap: 0.4rem; align-content: center; padding: 0.35rem 0.7rem; }
  .faixas > .combate.ativo { flex-basis: 100%; padding-bottom: 0.5rem; }
  .combate p, .combate h2 { margin: 0; }
  .combate h2 { font-size: 1.05rem; }
  .combate button { min-height: 2rem; padding: 0.15rem 0.7rem; }
  .opcoes { position: relative; }
  .opcoes summary { cursor: pointer; color: var(--tinta-2); }
  .opcoes[open] { flex-basis: 100%; }
  .ordem .nome a { color: inherit; text-decoration: none; }
  .ordem .nome a:hover { text-decoration: underline; }
  .comb-topo { display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; flex-wrap: wrap; }
  .botoes { display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; }
  .check { display: flex; gap: 0.4rem; align-items: center; }
  .ordem { list-style: none; margin: 0; padding: 0; display: flex; gap: 0.4rem; overflow-x: auto; }
  .ordem li {
    flex: none; display: grid; padding: 0.25rem 0.6rem; border-radius: var(--raio);
    border: 1px solid var(--linha); background: var(--papel); border-top: 4px solid var(--cor, var(--linha));
  }
  .ordem li.atual { outline: 3px solid var(--tinta); outline-offset: -1px; }
  .ordem .nome { font-weight: 700; display: inline-flex; gap: 0.35rem; align-items: center; }
  .chat li { border-left: 4px solid var(--cor-pessoa); }
  .quem { display: inline-flex; gap: 0.35rem; align-items: center; }
  .corpo { display: grid; gap: 1.5rem; }
  .corpo.com-fichas { grid-template-columns: minmax(0, 1fr) 20rem; align-items: start; }
  @media (max-width: 900px) { .corpo.com-fichas { grid-template-columns: minmax(0, 1fr); } }
  .sec-topo { display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; flex-wrap: wrap; margin-bottom: 0.75rem; }
  .botoes-topo { display: flex; gap: 0.4rem; flex-wrap: wrap; }
  .cenario { margin-bottom: 0.75rem; display: grid; gap: 0.4rem; }
  .cenario .filtros { display: flex; flex-wrap: wrap; gap: 0.6rem; align-items: end; }
  .cenario .grupo { margin: 0.4rem 0 0; font-size: 0.95rem; }
  .npcs-cenario { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.3rem; }
  .npcs-cenario li { display: flex; justify-content: space-between; align-items: center; gap: 0.75rem;
                     padding: 0.35rem 0.5rem; background: var(--papel); border: 1px solid var(--linha); border-radius: var(--raio); }
  .npcs-cenario .ja { margin-left: 0.4rem; padding: 0 0.35rem; border-radius: 3px; background: var(--g-moderado); color: #fff; }
  .novo-npc { display: grid; grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr)); gap: 0.6rem; align-items: end; margin-bottom: 0.75rem; }
  .novo-npc .botoes { display: flex; gap: 0.4rem; }
  .novo-npc .largo { grid-column: 1 / -1; }
  .grade { display: grid; grid-template-columns: repeat(auto-fill, minmax(18rem, 1fr)); gap: 0.75rem; }
  .chat { display: grid; gap: 0.4rem; position: sticky; top: 0.5rem; }
  .abas-chat { display: flex; gap: 0.25rem; border-bottom: 1px solid var(--linha); }
  .abas-chat button { border: none; background: none; border-bottom: 3px solid transparent; border-radius: 0; padding: 0.4rem 0.7rem;
                      font-weight: 600; color: var(--tinta-2); display: inline-flex; gap: 0.35rem; align-items: center; }
  .abas-chat button.ativa { color: var(--tinta); border-bottom-color: var(--tinta); }
  .badge { background: var(--perigo); color: #fff; border-radius: 999px; font-size: 0.72rem; padding: 0 0.4rem; line-height: 1.3rem; min-width: 1.3rem; }
  .chat ol { list-style: none; margin: 0; padding: 0 0.15rem 0 0; display: grid; gap: 0.35rem; align-content: start;
             height: min(60vh, 34rem); overflow-y: auto; }
  .chat li { background: var(--papel); border: 1px solid var(--linha); border-radius: var(--raio); padding: 0.45rem 0.55rem; }
  .chat li.vazio { border-left-color: var(--linha); }
  .chat li.rolagem { display: grid; grid-template-columns: 2.4rem 1fr; gap: 0.6rem; align-items: start; }
  .chat li.mensagem { display: grid; gap: 0.15rem; }
  .chat li.minha { background: color-mix(in srgb, var(--papel) 85%, var(--cor-pessoa)); }
  .chat .texto { display: grid; }
  .fala { white-space: pre-wrap; overflow-wrap: anywhere; }
  .na-mesa { margin-bottom: 0.75rem; }
  .na-mesa h2 { margin: 0 0 0.35rem; font-weight: 600; }
  .na-mesa ul { list-style: none; margin: 0; padding: 0 0 0.25rem; display: flex; gap: 0.5rem; overflow-x: auto; }
  .na-mesa li { display: flex; align-items: center; gap: 0.45rem; padding: 0.3rem 0.6rem 0.3rem 0.3rem; flex: none;
                background: var(--papel); border: 1px solid var(--linha); border-radius: var(--raio); }
  .nome-token { display: grid; line-height: 1.2; }
  .apagar { margin-left: auto; font-size: 0.75rem; padding: 0 0.3rem; min-height: 0; opacity: 0.6; }
  .apagar:hover, .apagar:focus-visible { opacity: 1; }
  .escrever { display: grid; gap: 0.4rem; border-radius: var(--raio); }
  .escrever.arrastando { outline: 2px dashed var(--acento); outline-offset: 3px; }
  .escrever .linha { display: grid; grid-template-columns: auto 1fr auto; gap: 0.4rem; align-items: end; }
  .anexo { min-height: 2.6rem; padding: 0 0.5rem; }
  .pendentes { list-style: none; margin: 0; padding: 0; display: flex; gap: 0.4rem; flex-wrap: wrap; }
  .pendentes li { position: relative; width: 4.5rem; height: 4.5rem; border: 1px solid var(--linha); border-radius: var(--raio); overflow: hidden; padding: 0; background: var(--fundo); }
  .pendentes li.erro { border-color: var(--perigo); }
  .pendentes img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .pendentes .estado { position: absolute; inset: auto 0 0 0; background: rgba(0, 0, 0, 0.6); color: #fff; font-size: 0.65rem; padding: 0.1rem 0.2rem; line-height: 1.2; }
  .pendentes .estado:empty { display: none; }
  .tirar { position: absolute; top: 0.1rem; right: 0.1rem; min-height: 0; padding: 0 0.3rem; background: rgba(0, 0, 0, 0.6); color: #fff; border-radius: 999px; font-size: 0.75rem; }
  .imagens { display: grid; gap: 0.3rem; margin-top: 0.15rem; }
  .imagens.varias { grid-template-columns: repeat(2, minmax(0, 7.5rem)); }
  .escrever textarea { resize: vertical; min-height: 2.6rem; max-height: 10rem; font: inherit; }
  .dica { margin: 0; }
  .detalhe { overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
  .dado.g-livre { background: var(--forte); color: var(--sobre-forte); }
  .dado { height: 2.4rem; display: grid; place-items: center; border-radius: var(--raio); font-weight: 700; font-size: 1.1rem; color: #fff; background: var(--tinta-2); }
  .g-catastrofica { --cor: var(--g-catastrofica); } .dado.g-catastrofica { background: var(--g-catastrofica); }
  .g-falha { --cor: var(--g-falha); } .dado.g-falha { background: var(--g-falha); color: var(--tinta); }
  .g-parcial { --cor: var(--g-parcial); } .dado.g-parcial { background: var(--g-parcial); color: var(--tinta); }
  .g-moderado { --cor: var(--g-moderado); } .dado.g-moderado { background: var(--g-moderado); }
  .g-sucesso { --cor: var(--g-sucesso); } .dado.g-sucesso { background: var(--g-sucesso); }
  .g-excepcional { --cor: var(--g-excepcional); } .dado.g-excepcional { background: var(--g-excepcional); }
  .g-critico { --cor: var(--g-critico); } .dado.g-critico { background: var(--g-critico); }
  .dar-xp { display: flex; gap: 0.6rem 0.9rem; align-items: end; flex-wrap: wrap; margin-bottom: 1rem; }
  .dar-xp .motivo { flex: 1 1 14rem; }
  .dar-xp fieldset { flex-basis: 100%; border: 0; padding: 0; margin: 0; display: flex; gap: 0.3rem 1rem; flex-wrap: wrap; }
</style>

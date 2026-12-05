<script lang="ts">
  // Tela do mapa da mesa. O Mestre cria mapas, desenha (paredes, portas, janelas, formas,
  // itens), põe tokens e escolhe qual mapa os jogadores veem. Os jogadores veem o mapa ativo,
  // ao vivo, e cada jogador arrasta o token da própria ficha: fora de combate, mover é livre;
  // em combate, só na vez da ficha, e cada casa (1,5 m) custa a Energia da ação "Mover" do
  // sistema (2 no Core). O caminho desvia de paredes, portas fechadas e terreno bloqueado.
  // Com a névoa ligada, o jogador só vê o que os tokens dele enxergam (paredes e portas fechadas
  // bloqueiam a visão) e as casas que o Mestre revelou com o pincel; tokens e itens cobertos não
  // aparecem para ele. O Mestre vê tudo, com a névoa meio transparente.
  // (O ataque e a interação chegam na próxima etapa.)
  import { onDestroy, untrack } from 'svelte'
  import { estado, type FichaDaMesa } from '../lib/estado.svelte'
  import { escolherImagem, prepararFundo } from '../lib/imagem'
  import {
    LIMITES, novoIdMapa, tamanhoDoMapa, type Forma, type ItemMapa, type Mapa, type Parede, type Ponto, type TipoGrade, type Token,
  } from '../lib/mapa/geometria'
  import type { Fundo, ResumoMapa } from '../lib/nuvem/mapa'
  import { planejarMovimento, prepararTerreno, type Plano } from '../lib/mapa/movimento'
  import {
    calcularVisao, caminhoReveladas, gravarRevelado, lerRevelado, pintarCasas, pontoVisivel, preencherCasas,
  } from '../lib/mapa/visao'
  import { calcular } from '../lib/motor/ficha'
  import type { CombateNoMapa } from '../lib/nuvem/mapa'
  import Tabuleiro, { type Alvo, type DesenhoNevoa, type Ferramenta } from './mapa/Tabuleiro.svelte'

  let { id, irPara }: { id: string; irPara: (rota: string) => void } = $props()

  const nuvem = import('../lib/nuvem/mapa')
  const mesa = $derived(estado.mesas.find((m) => m.id === id))
  const souMestre = $derived(!!mesa?.souMestre)

  let erro = $state('')
  let aviso = $state('')
  const falhou = (e: unknown) => { erro = (e as Error).message }

  // ---- qual mapa ----
  let mapaAtivo = $state<string | null>(null)
  let mapas = $state<ResumoMapa[]>([])
  let escolhido = $state<string | null>(null)   // o mapa aberto (o Mestre pode abrir outro que não o ativo)
  const aberto = $derived(souMestre ? escolhido ?? mapaAtivo ?? mapas[0]?.id ?? null : mapaAtivo)

  const paradas: (() => void)[] = []
  nuvem.then((n) => {
    paradas.push(n.ouvirMapaAtivo(id, (a) => (mapaAtivo = a), falhou))
    paradas.push(n.ouvirCombate(id, (c) => (combate = c), falhou))
  }, falhou)
  $effect(() => {
    if (!souMestre) return
    let parar = () => {}
    nuvem.then((n) => { parar = n.ouvirMapas(id, (l) => (mapas = l), falhou) })
    return () => parar()
  })
  onDestroy(() => { for (const p of paradas) p(); salvarJa() })

  // ---- o mapa aberto, ao vivo ----
  let doServidor = $state<Mapa | null>(null)
  let rascunho = $state<Mapa | null>(null)
  let tokens = $state<Token[]>([])
  let fundo = $state<Fundo | null>(null)
  let carregando = $state(true)
  const fundoUrl = $derived(fundo ? `data:${fundo.tipo};base64,${fundo.dados}` : null)
  $effect(() => {
    const mapaId = aberto
    untrack(() => { rascunho = doServidor = null; tokens = []; fundo = null; selecionado = null; historico = []; carregando = !!mapaId })
    if (!mapaId) return
    let parar = () => {}
    nuvem.then((n) => {
      parar = n.ouvirMapa(id, mapaId, {
        mapa: (m) => {
          doServidor = m
          carregando = false
          // o que chega da nuvem só substitui o rascunho se não há mudança local esperando
          if (!pendente) rascunho = m ? structuredClone(m) : null
        },
        tokens: (t) => (tokens = t),
        fundo: (f) => (fundo = f),
        erro: falhou,
      })
    })
    return () => parar()
  })

  // ---- edição (Mestre) ----
  let ferramenta = $state<Ferramenta>('selecionar')
  let selecionado = $state<Alvo | null>(null)
  let espessura = $state<1 | 2 | 3>(2)
  let corForma = $state('#6b8e4e')
  let historico = $state<Mapa[]>([])
  let pendente = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let salvando = $state(false)
  const editavel = $derived(souMestre && !!rascunho)

  /** Muda o rascunho, guarda o passo para desfazer e agenda a gravação. */
  function mudar(f: (m: Mapa) => void) {
    if (!rascunho) return
    historico = [...historico.slice(-49), structuredClone($state.snapshot(rascunho) as Mapa)]
    f(rascunho)
    agendar()
  }
  function agendar() {
    pendente = true
    clearTimeout(timer)
    timer = setTimeout(salvarJa, 600)
  }
  async function salvarJa() {
    clearTimeout(timer)
    if (!pendente || !rascunho || !aberto) return
    const copia = $state.snapshot(rascunho) as Mapa
    pendente = false
    salvando = true
    try { await (await nuvem).salvarMapa(id, aberto, copia) } catch (e) { pendente = true; falhou(e) } finally { salvando = false }
  }
  function desfazer() {
    const anterior = historico.at(-1)
    if (!anterior) return
    historico = historico.slice(0, -1)
    rascunho = anterior
    selecionado = null
    agendar()
  }

  function addParede(a: Ponto, b: Ponto) {
    if (rascunho && rascunho.paredes.length >= LIMITES.paredes) { aviso = `O mapa já tem ${LIMITES.paredes} paredes, o máximo.`; return }
    const tipo = ferramenta as Parede['tipo']
    mudar((m) => m.paredes.push({ id: novoIdMapa(), a, b, tipo, espessura, ...(tipo !== 'parede' ? { estado: 'fechada' as const } : {}) }))
  }
  function addForma(f: Omit<Forma, 'id' | 'cor' | 'opacidade'>) {
    const nova: Forma = { ...f, id: novoIdMapa(), cor: corForma, opacidade: 0.6 }
    mudar((m) => m.formas.push(nova))
    selecionado = { tipo: 'forma', id: nova.id }
  }
  function addItem(p: Ponto) {
    const novo: ItemMapa = { id: novoIdMapa(), x: p[0], y: p[1], nome: 'Item', icone: '★', cor: '#b8860b', descricao: '' }
    mudar((m) => m.itens.push(novo))
    selecionado = { tipo: 'item', id: novo.id }
    ferramenta = 'selecionar'
  }

  // ---- tokens: das fichas da mesa ou livres ----
  let fichasDaMesa = $state<FichaDaMesa[]>([])
  $effect(() => {
    if (!souMestre) return
    estado.estadoMesa(id, 0).then((r) => (fichasDaMesa = r.fichas ?? []), () => {})
  })
  let origemToken = $state('')        // '' livre, ou "dono/fichaId"
  let tamanhoToken = $state<1 | 2 | 3>(1)
  const CORES = ['#c0392b', '#2f5d8c', '#27ae60', '#8e44ad', '#d35400', '#16a085', '#7f8c8d']
  async function addToken(p: Ponto) {
    if (!aberto) return
    const f = fichasDaMesa.find((x) => `${x.dono}/${x.id}` === origemToken)
    const npc = !f || f.dono === mesa?.mestre
    const cor = f ? (estado.pessoa(f.dono, id).cor ?? CORES[tokens.length % CORES.length]) : '#7f8c8d'
    const t: Token = {
      id: novoIdMapa(), x: p[0], y: p[1], nome: f?.dados.ficha.nome ?? `Token ${tokens.length + 1}`,
      cor: npc ? '#7a2e2e' : cor, tamanho: tamanhoToken, npc,
      ficha: f ? { dono: f.dono, id: f.id } : null,
    }
    try { await (await nuvem).gravarToken(id, aberto, t); selecionado = { tipo: 'token', id: t.id } } catch (e) { falhou(e) }
  }
  async function mudarToken(t: Token, patch: Partial<Token>) {
    if (!aberto) return
    try { await (await nuvem).gravarToken(id, aberto, { ...t, ...patch }) } catch (e) { falhou(e) }
  }

  // ---- movimento dos jogadores ----
  let combate = $state<CombateNoMapa | null>(null)
  const emCombate = $derived(!!combate?.ordem.length)
  const daVez = $derived(emCombate ? combate!.ordem[combate!.vez] : undefined)
  const meuUsuario = $derived(estado.conta?.usuario ?? '')
  const terreno = $derived(rascunho ? prepararTerreno(rascunho) : null)
  const meusTokens = $derived(souMestre ? [] : tokens.filter((t) => t.ficha?.dono === meuUsuario && !t.oculto))
  const podeMover = (t: Token) => !souMestre && !!meuUsuario && t.ficha?.dono === meuUsuario && !t.oculto
  const vezDe = (t: Token) => !emCombate || daVez?.chave === `${t.ficha?.dono}/${t.ficha?.id}`

  // ---- névoa ----
  /** De onde se enxerga: os tokens do jogador (ou de todos os jogadores, com visão compartilhada; para o Mestre, sempre). */
  const olhos = $derived.by(() => {
    if (!rascunho?.nevoa) return []
    const dosJogadores = tokens.filter((t) => !!t.ficha && !t.npc && !t.oculto)
    return souMestre || rascunho.visaoCompartilhada ? dosJogadores : dosJogadores.filter((t) => t.ficha?.dono === meuUsuario)
  })
  const visao = $derived(rascunho?.nevoa ? calcularVisao(rascunho, olhos) : null)
  const desenhoNevoa = $derived<DesenhoNevoa | null>(visao && rascunho
    ? { poligonos: visao.poligonos, reveladas: caminhoReveladas(rascunho.grade, visao.bits), opacidade: souMestre ? 0.45 : 1 }
    : null)
  /** O que o jogador vê: os próprios tokens sempre; o resto, só à vista. O Mestre vê tudo. */
  const tokensVistos = $derived(souMestre || !visao ? tokens
    : tokens.filter((t) => t.ficha?.dono === meuUsuario || pontoVisivel(visao, [t.x, t.y], t.tamanho)))
  const mapaVisto = $derived(souMestre || !visao || !rascunho ? rascunho
    : { ...rascunho, itens: rascunho.itens.filter((i) => pontoVisivel(visao, [i.x, i.y])) })

  let raioPincel = $state(1)
  function pintar(casa: [number, number], revelar: boolean, inicio: boolean) {
    if (!rascunho) return
    if (inicio) historico = [...historico.slice(-49), structuredClone($state.snapshot(rascunho) as Mapa)]
    const bits = lerRevelado(rascunho.grade, rascunho.revelado)
    pintarCasas(rascunho.grade, bits, casa, raioPincel, revelar)
    rascunho.revelado = gravarRevelado(rascunho.grade, bits)
    agendar()
  }
  const revelarTudo = (revelar: boolean) => mudar((m) => { m.revelado = preencherCasas(m.grade, revelar) })

  /** A ficha do token neste aparelho, com a Energia e o custo de mover 1,5 m no sistema dela. */
  function energiaDo(t: Token): { restante: number; porCasa: number; ficha: (typeof estado.fichas)[number] } | null {
    const f = t.ficha ? estado.fichas.find((x) => x.id === t.ficha!.id) : undefined
    const s = f ? estado.sistema(f.dados.ficha.sistema) : undefined
    if (!f || !s) return null
    const andar = s.acoes?.find((a) => a.id === 'andar')?.custo
    return { restante: calcular(s, f.dados).energia.restante, porCasa: typeof andar === 'number' ? andar : 2, ficha: f }
  }

  function planejar(t: Token, destino: Ponto): Plano | null {
    if (!terreno) return null
    const e = emCombate ? energiaDo(t) : null
    const plano = planejarMovimento(terreno, t, destino, tokensVistos, e, false)
    if (emCombate && !vezDe(t)) return { ...plano, ok: false, motivo: `Não é a sua vez: agora é ${daVez?.nome ?? 'outro personagem'}.` }
    if (emCombate && !e) return { ...plano, ok: false, motivo: 'A ficha deste token não está neste aparelho.' }
    return plano
  }

  async function moverMeu(t: Token, p: Ponto) {
    const plano = planejar(t, p)
    if (!plano || !aberto) return
    if (!plano.ok) { aviso = plano.motivo ?? 'Não dá para ir até aí.'; return }
    aviso = ''
    try {
      await (await nuvem).moverToken(id, aberto, t.id, p[0], p[1])
    } catch (e) { falhou(e); return }
    // em combate, a Energia sai da ficha (que é do jogador)
    const e = plano.custo ? energiaDo(t) : null
    if (e && plano.custo) {
      const dados = structuredClone($state.snapshot(e.ficha.dados))
      dados.estado ??= {}
      dados.estado.energia_gasta = (dados.estado.energia_gasta ?? 0) + plano.custo
      estado.atualizarFicha(e.ficha.id, dados)
    }
  }

  function mover(a: Alvo, p: Ponto) {
    if (!souMestre) {
      const t = a.tipo === 'token' ? tokens.find((x) => x.id === a.id) : undefined
      if (t && podeMover(t)) moverMeu(t, p)
      return
    }
    if (a.tipo === 'item') mudar((m) => { const i = m.itens.find((x) => x.id === a.id); if (i) { i.x = p[0]; i.y = p[1] } })
    if (a.tipo === 'token') { const t = tokens.find((x) => x.id === a.id); if (t) mudarToken(t, { x: p[0], y: p[1] }) }
  }

  function apagarSelecionado() {
    const s = selecionado
    if (!s) return
    selecionado = null
    if (s.tipo === 'token') { if (aberto) nuvem.then((n) => n.apagarToken(id, aberto!, s.id)).catch(falhou); return }
    mudar((m) => {
      if (s.tipo === 'parede') m.paredes = m.paredes.filter((x) => x.id !== s.id)
      if (s.tipo === 'forma') m.formas = m.formas.filter((x) => x.id !== s.id)
      if (s.tipo === 'item') m.itens = m.itens.filter((x) => x.id !== s.id)
    })
  }
  function tecla(e: KeyboardEvent) {
    if (!editavel || (e.target as HTMLElement)?.closest('input, textarea, select')) return
    if ((e.key === 'Delete' || e.key === 'Backspace') && selecionado) { e.preventDefault(); apagarSelecionado() }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); desfazer() }
  }

  const parede = $derived(selecionado?.tipo === 'parede' ? rascunho?.paredes.find((x) => x.id === selecionado!.id) : undefined)
  const forma = $derived(selecionado?.tipo === 'forma' ? rascunho?.formas.find((x) => x.id === selecionado!.id) : undefined)
  const item = $derived(selecionado?.tipo === 'item' ? rascunho?.itens.find((x) => x.id === selecionado!.id) : undefined)
  const token = $derived(selecionado?.tipo === 'token' ? tokens.find((x) => x.id === selecionado!.id) : undefined)
  /** Mudança num campo do selecionado: o campo já mudou no rascunho (bind); só grava. */
  const campoMudou = () => agendar()

  // ---- criar, configurar e apagar mapas ----
  let criando = $state(false)
  let novoNome = $state('')
  let novoTipo = $state<TipoGrade>('quadrado')
  let novasColunas = $state(30)
  let novasLinhas = $state(20)
  async function criar(e: SubmitEvent) {
    e.preventDefault()
    try {
      const n = await nuvem
      const mapaId = await n.criarMapa(id, novoNome.trim() || `Mapa ${mapas.length + 1}`,
        { tipo: novoTipo, colunas: limitar(novasColunas, 1, LIMITES.colunas), linhas: limitar(novasLinhas, 1, LIMITES.linhas) })
      if (!mapaAtivo) await n.ativarMapa(id, mapaId)
      escolhido = mapaId
      criando = false; novoNome = ''
    } catch (err) { falhou(err) }
  }
  const limitar = (v: number, a: number, b: number) => Math.max(a, Math.min(b, Math.round(Number(v) || a)))
  let configurando = $state(false)
  async function ativar() {
    if (!aberto) return
    try { await (await nuvem).ativarMapa(id, mapaAtivo === aberto ? null : aberto) } catch (e) { falhou(e) }
  }
  async function apagarMapa() {
    if (!aberto || !rascunho || !confirm(`Apagar o mapa "${rascunho.nome}", com os tokens? Não dá para desfazer.`)) return
    try { await (await nuvem).apagarMapa(id, aberto, mapaAtivo === aberto); escolhido = null } catch (e) { falhou(e) }
  }
  async function trocarFundo() {
    if (!aberto || !rascunho) return
    const arq = await escolherImagem()
    if (!arq) return
    try {
      aviso = 'Preparando a imagem…'
      const { dataUrl, largura, altura } = await prepararFundo(arq)
      await (await nuvem).gravarFundo(id, aberto, dataUrl)
      // a imagem cobre a largura do mapa, com a proporção dela
      const t = tamanhoDoMapa(rascunho.grade)
      mudar((m) => { m.fundo = { x: 0, y: 0, largura: t.largura, altura: (t.largura * altura) / largura, versao: Date.now() } })
      aviso = ''
    } catch (e) { aviso = ''; falhou(e) }
  }
  async function tirarFundo() {
    if (!aberto) return
    try { await (await nuvem).gravarFundo(id, aberto, null); mudar((m) => { m.fundo = null }) } catch (e) { falhou(e) }
  }
  /** Linhas para o grid cobrir a imagem inteira. */
  function gridNaImagem() {
    if (!rascunho?.fundo) return
    const f = rascunho.fundo
    mudar((m) => {
      if (m.grade.tipo === 'quadrado') m.grade.linhas = limitar(Math.ceil(f.y + f.altura), 1, LIMITES.linhas)
      else m.grade.linhas = limitar(Math.ceil((f.y + f.altura - 2 / Math.sqrt(3)) / (1.5 / Math.sqrt(3))) + 1, 1, LIMITES.linhas)
    })
  }

  const FERRAMENTAS: { id: Ferramenta; nome: string; icone: string }[] = [
    { id: 'selecionar', nome: 'Selecionar e mover', icone: '↖' },
    { id: 'mao', nome: 'Arrastar a vista', icone: '✋' },
    { id: 'parede', nome: 'Parede', icone: '▬' },
    { id: 'porta', nome: 'Porta', icone: '🚪' },
    { id: 'janela', nome: 'Janela', icone: '🪟' },
    { id: 'retangulo', nome: 'Retângulo', icone: '▭' },
    { id: 'circulo', nome: 'Círculo', icone: '◯' },
    { id: 'poligono', nome: 'Polígono', icone: '⬠' },
    { id: 'item', nome: 'Item', icone: '★' },
    { id: 'token', nome: 'Token', icone: '●' },
    { id: 'revelar', nome: 'Revelar névoa', icone: '☀' },
    { id: 'cobrir', nome: 'Cobrir névoa', icone: '☁' },
  ]
  const DICA: Partial<Record<Ferramenta, string>> = {
    parede: 'Clique em cada canto; a parede continua do último. Duplo clique ou Esc para parar. Alt solta do grid.',
    porta: 'Clique nas duas pontas da porta. Esc para parar.',
    janela: 'Clique nas duas pontas da janela. Esc para parar.',
    retangulo: 'Arraste de um canto ao outro.',
    circulo: 'Arraste do centro até a borda.',
    poligono: 'Clique em cada ponta; clique na primeira, Enter ou duplo clique para fechar.',
    item: 'Clique onde o item fica.',
    token: 'Escolha de quem é o token e clique no mapa.',
    revelar: 'Pinte as casas que os jogadores passam a ver, mesmo longe dos tokens. Ctrl+Z desfaz a pincelada.',
    cobrir: 'Pinte as casas reveladas para cobri-las de novo. O que os tokens enxergam continua à vista.',
    selecionar: 'Clique para escolher; arraste tokens e itens; Delete apaga; Ctrl+Z desfaz.',
  }
</script>

<svelte:window onkeydown={tecla} />

<div class="tela">
  <header>
    <button class="sutil voltar" onclick={() => irPara(`#/mesa/${id}`)} aria-label="Voltar para a mesa">←</button>
    <div class="titulo">
      <h1>{rascunho?.nome ?? 'Mapa'}</h1>
      <p class="mudo pequeno">{mesa?.nome ?? ''}{souMestre && aberto ? (aberto === mapaAtivo ? ' · os jogadores veem este mapa' : ' · os jogadores não veem este mapa') : ''}{emCombate ? ` · rodada ${combate!.rodada}, vez de ${daVez?.nome ?? '?'}` : ''}{salvando ? ' · salvando…' : ''}</p>
    </div>
    {#if souMestre}
      {#if mapas.length}
        <label class="escolha"><span class="visivel-so-leitor">Mapa aberto</span>
          <select value={aberto ?? ''} onchange={(e) => { salvarJa(); escolhido = (e.target as HTMLSelectElement).value || null }}>
            {#each mapas as m (m.id)}<option value={m.id}>{m.nome}{m.id === mapaAtivo ? ' (ativo)' : ''}</option>{/each}
          </select>
        </label>
      {/if}
      <button onclick={() => (criando = !criando)} aria-expanded={criando}>Novo mapa</button>
    {/if}
  </header>

  {#if erro}<p class="erro" role="alert">{erro} <button class="sutil" onclick={() => (erro = '')}>Fechar</button></p>{/if}
  {#if aviso}<p class="aviso" aria-live="polite">{aviso}</p>{/if}

  {#if criando}
    <form class="painel criar" onsubmit={criar}>
      <label class="campo"><span>Nome</span><input bind:value={novoNome} placeholder="Taverna do Porto" /></label>
      <fieldset class="campo"><legend>Grid</legend>
        <label class="check"><input type="radio" bind:group={novoTipo} value="quadrado" /> Quadrados</label>
        <label class="check"><input type="radio" bind:group={novoTipo} value="hex" /> Hexágonos</label>
      </fieldset>
      <label class="campo num"><span>Colunas</span><input type="number" min="1" max={LIMITES.colunas} bind:value={novasColunas} /></label>
      <label class="campo num"><span>Linhas</span><input type="number" min="1" max={LIMITES.linhas} bind:value={novasLinhas} /></label>
      <p class="pequeno mudo largo">Cada casa vale 1,5 m. {novasColunas} × {novasLinhas} casas são {(novasColunas * 1.5).toLocaleString('pt-BR')} × {(novasLinhas * 1.5).toLocaleString('pt-BR')} m.</p>
      <div class="botoes"><button class="primario">Criar mapa</button><button type="button" class="sutil" onclick={() => (criando = false)}>Cancelar</button></div>
    </form>
  {/if}

  {#if !aberto}
    <div class="vazio painel">
      {#if souMestre}
        <p>Nenhum mapa nesta mesa ainda. Crie um em <strong>Novo mapa</strong>: grid de quadrados ou hexágonos, paredes, portas, janelas, itens e os tokens dos personagens.</p>
      {:else}
        <p>O Mestre ainda não abriu um mapa para a mesa. Quando abrir, ele aparece aqui.</p>
      {/if}
    </div>
  {:else if carregando}
    <p class="mudo">Abrindo o mapa…</p>
  {:else if !rascunho}
    <p class="mudo">Este mapa não existe mais.</p>
  {:else}
    <div class="area" class:com-painel={souMestre}>
      {#if souMestre}
        <div class="ferramentas" role="toolbar" aria-label="Ferramentas do mapa">
          {#each FERRAMENTAS as f (f.id)}
            <button class:ativa={ferramenta === f.id} aria-pressed={ferramenta === f.id} title={f.nome}
                    onclick={() => (ferramenta = f.id)}><span aria-hidden="true">{f.icone}</span><span class="rotulo">{f.nome}</span></button>
          {/each}
          <button onclick={desfazer} disabled={!historico.length} title="Desfazer (Ctrl+Z)"><span aria-hidden="true">↶</span><span class="rotulo">Desfazer</span></button>
        </div>
      {/if}

      {#if !souMestre}
        <div class="meu-turno" aria-live="polite">
          {#if !meusTokens.length}
            <p class="mudo">Você ainda não tem um token neste mapa. O Mestre põe o do seu personagem.</p>
          {:else}
            {#each meusTokens as t (t.id)}
              {@const e = emCombate ? energiaDo(t) : null}
              <p>
                <strong>{t.nome}</strong>:
                {#if !emCombate}fora de combate, mover é livre. Arraste o token.
                {:else if !vezDe(t)}vez de {daVez?.nome ?? 'outro personagem'}. Você move na sua vez.
                {:else if e}<span class="sua-vez">sua vez</span>, {e.restante} de Energia. Cada casa (1,5 m) custa {e.porCasa}.
                {:else}sua vez, mas a ficha deste token não está neste aparelho.{/if}
              </p>
            {/each}
          {/if}
        </div>
      {/if}

      <div class="quadro">
        <Tabuleiro mapa={mapaVisto!} tokens={tokensVistos} {fundoUrl} {ferramenta} {editavel} {selecionado}
          tokensOcultosVisiveis={souMestre} tamanhoNovoToken={tamanhoToken} {podeMover} planejar={souMestre ? undefined : planejar}
          nevoa={desenhoNevoa} pincel={raioPincel} aoPintar={pintar}
          aoParede={addParede} aoForma={addForma} aoItem={addItem} aoToken={addToken}
          aoSelecionar={(a) => (selecionado = a)} aoMover={mover} />
      </div>

      {#if souMestre}
        <aside class="lado">
          {#if DICA[ferramenta]}<p class="pequeno mudo dica">{DICA[ferramenta]}</p>{/if}

          {#if ferramenta === 'parede' || ferramenta === 'porta' || ferramenta === 'janela'}
            <fieldset class="campo"><legend>Espessura</legend>
              <label class="check"><input type="radio" bind:group={espessura} value={1} /> Fina</label>
              <label class="check"><input type="radio" bind:group={espessura} value={2} /> Média</label>
              <label class="check"><input type="radio" bind:group={espessura} value={3} /> Grossa</label>
            </fieldset>
          {/if}
          {#if ferramenta === 'retangulo' || ferramenta === 'circulo' || ferramenta === 'poligono'}
            <label class="campo"><span>Cor da forma</span><input type="color" bind:value={corForma} /></label>
          {/if}
          {#if ferramenta === 'revelar' || ferramenta === 'cobrir'}
            {#if !rascunho.nevoa}
              <p class="pequeno aviso-nevoa">A névoa está desligada neste mapa: os jogadores veem tudo.
                <button class="sutil" onclick={() => mudar((m) => { m.nevoa = true })}>Ligar a névoa</button></p>
            {/if}
            <fieldset class="campo"><legend>Pincel</legend>
              <label class="check"><input type="radio" bind:group={raioPincel} value={0} /> 1 casa</label>
              <label class="check"><input type="radio" bind:group={raioPincel} value={1} /> 3 casas</label>
              <label class="check"><input type="radio" bind:group={raioPincel} value={3} /> 7 casas</label>
            </fieldset>
            <div class="botoes">
              <button onclick={() => revelarTudo(true)}>Revelar tudo</button>
              <button onclick={() => revelarTudo(false)}>Cobrir tudo</button>
            </div>
          {/if}
          {#if ferramenta === 'token'}
            <label class="campo"><span>De quem é</span>
              <select bind:value={origemToken}>
                <option value="">Token livre</option>
                {#each fichasDaMesa as f (`${f.dono}/${f.id}`)}
                  <option value="{f.dono}/{f.id}">{f.dados.ficha.nome}{f.dono === mesa?.mestre ? ' (NPC)' : ` (${f.dono})`}</option>
                {/each}
              </select></label>
            <fieldset class="campo"><legend>Tamanho</legend>
              <label class="check"><input type="radio" bind:group={tamanhoToken} value={1} /> 1 casa</label>
              <label class="check"><input type="radio" bind:group={tamanhoToken} value={2} /> 2 casas</label>
              <label class="check"><input type="radio" bind:group={tamanhoToken} value={3} /> 3 casas</label>
            </fieldset>
          {/if}

          <!-- o que está selecionado -->
          {#if parede}
            <h2>{parede.tipo === 'parede' ? 'Parede' : parede.tipo === 'porta' ? 'Porta' : 'Janela'}</h2>
            <label class="campo"><span>Tipo</span>
              <select bind:value={parede.tipo} onchange={() => { if (parede && parede.tipo !== 'parede' && !parede.estado) parede.estado = 'fechada'; campoMudou() }}>
                <option value="parede">Parede</option><option value="porta">Porta</option><option value="janela">Janela</option>
              </select></label>
            <label class="campo"><span>Espessura</span>
              <select bind:value={parede.espessura} onchange={campoMudou}>
                <option value={1}>Fina</option><option value={2}>Média</option><option value={3}>Grossa</option>
              </select></label>
            {#if parede.tipo !== 'parede'}
              <label class="campo"><span>Estado</span>
                <select bind:value={parede.estado} onchange={campoMudou}>
                  <option value="fechada">Fechada</option><option value="aberta">Aberta</option><option value="trancada">Trancada</option>
                </select></label>
            {/if}
            <button class="perigo" onclick={apagarSelecionado}>Apagar</button>
          {:else if forma}
            <h2>Forma</h2>
            <label class="campo"><span>Nome (opcional)</span><input bind:value={forma.nome} oninput={campoMudou} placeholder="Rio, rocha, mesa…" /></label>
            <label class="campo"><span>Cor</span><input type="color" bind:value={forma.cor} oninput={campoMudou} /></label>
            <label class="campo"><span>Opacidade</span><input type="range" min="0.1" max="1" step="0.05" bind:value={forma.opacidade} oninput={campoMudou} /></label>
            <label class="check"><input type="checkbox" bind:checked={forma.bloqueia} onchange={campoMudou} /> Não deixa passar (rocha, rio fundo)</label>
            <button class="perigo" onclick={apagarSelecionado}>Apagar</button>
          {:else if item}
            <h2>Item</h2>
            <label class="campo"><span>Nome</span><input bind:value={item.nome} oninput={campoMudou} /></label>
            <div class="linha">
              <label class="campo"><span>Ícone</span><input bind:value={item.icone} oninput={campoMudou} maxlength="2" class="icone" /></label>
              <label class="campo"><span>Cor</span><input type="color" bind:value={item.cor} oninput={campoMudou} /></label>
            </div>
            <label class="campo"><span>Descrição (todos veem)</span><textarea rows="3" bind:value={item.descricao} oninput={campoMudou}></textarea></label>
            <label class="campo"><span>Ao interagir (quem interage vê)</span><textarea rows="3" bind:value={item.interacao} oninput={campoMudou}
              placeholder="Ex.: Dentro do baú há 30 moedas e um mapa rasgado."></textarea></label>
            <button class="perigo" onclick={apagarSelecionado}>Apagar</button>
          {:else if token}
            <h2>Token</h2>
            <label class="campo"><span>Nome</span><input value={token.nome} onchange={(e) => mudarToken(token!, { nome: (e.target as HTMLInputElement).value.slice(0, 80) })} /></label>
            <label class="campo"><span>Cor</span><input type="color" value={token.cor} onchange={(e) => mudarToken(token!, { cor: (e.target as HTMLInputElement).value })} /></label>
            <label class="campo"><span>Tamanho</span>
              <select value={token.tamanho} onchange={(e) => mudarToken(token!, { tamanho: Number((e.target as HTMLSelectElement).value) as 1 | 2 | 3 })}>
                <option value={1}>1 casa</option><option value={2}>2 casas</option><option value={3}>3 casas</option>
              </select></label>
            <label class="check"><input type="checkbox" checked={!!token.oculto} onchange={(e) => mudarToken(token!, { oculto: (e.target as HTMLInputElement).checked })} /> Escondido dos jogadores</label>
            {#if token.ficha}<p class="pequeno mudo">Ficha: {token.ficha.dono}</p>{/if}
            <button class="perigo" onclick={apagarSelecionado}>Tirar do mapa</button>
          {/if}

          <details class="config" bind:open={configurando}>
            <summary>Este mapa</summary>
            <label class="campo"><span>Nome</span><input bind:value={rascunho.nome} oninput={campoMudou} maxlength="80" /></label>
            <p class="pequeno mudo">Grid de {rascunho.grade.tipo === 'hex' ? 'hexágonos' : 'quadrados'}.</p>
            <div class="linha">
              <label class="campo num"><span>Colunas</span><input type="number" min="1" max={LIMITES.colunas} bind:value={rascunho.grade.colunas}
                onchange={() => { rascunho!.grade.colunas = limitar(rascunho!.grade.colunas, 1, LIMITES.colunas); campoMudou() }} /></label>
              <label class="campo num"><span>Linhas</span><input type="number" min="1" max={LIMITES.linhas} bind:value={rascunho.grade.linhas}
                onchange={() => { rascunho!.grade.linhas = limitar(rascunho!.grade.linhas, 1, LIMITES.linhas); campoMudou() }} /></label>
            </div>
            <h3>Imagem de fundo</h3>
            <div class="botoes">
              <button onclick={trocarFundo}>{fundo ? 'Trocar imagem' : 'Escolher imagem'}</button>
              {#if fundo}<button class="sutil" onclick={tirarFundo}>Tirar</button>{/if}
            </div>
            {#if rascunho.fundo}
              <div class="linha">
                <label class="campo num"><span>X</span><input type="number" step="0.5" bind:value={rascunho.fundo.x} oninput={campoMudou} /></label>
                <label class="campo num"><span>Y</span><input type="number" step="0.5" bind:value={rascunho.fundo.y} oninput={campoMudou} /></label>
                <label class="campo num"><span>Largura</span><input type="number" step="0.5" min="1" value={rascunho.fundo.largura}
                  oninput={(e) => { const f = rascunho!.fundo!; const nova = Math.max(1, Number((e.target as HTMLInputElement).value) || 1); f.altura = f.altura * nova / f.largura; f.largura = nova; campoMudou() }} /></label>
              </div>
              <p class="pequeno mudo">Em casas. A altura acompanha a proporção da imagem.</p>
              <button class="sutil" onclick={gridNaImagem}>Linhas do grid até o fim da imagem</button>
            {/if}
            <h3>Névoa de guerra</h3>
            <label class="check"><input type="checkbox" checked={!!rascunho.nevoa}
              onchange={(e) => mudar((m) => { m.nevoa = (e.target as HTMLInputElement).checked })} /> Ligada: os jogadores só veem o que os tokens deles enxergam e o que você revelar</label>
            {#if rascunho.nevoa}
              <label class="check"><input type="checkbox" checked={!!rascunho.visaoCompartilhada}
                onchange={(e) => mudar((m) => { m.visaoCompartilhada = (e.target as HTMLInputElement).checked })} /> Cada jogador vê também o que os outros personagens enxergam</label>
              <p class="pequeno mudo">Paredes e portas fechadas bloqueiam a visão; janelas, não. Para revelar ou cobrir uma área, use os pincéis ☀ e ☁.</p>
            {/if}
            <h3>Para os jogadores</h3>
            <button class:primario={aberto !== mapaAtivo} onclick={ativar}>{aberto === mapaAtivo ? 'Esconder dos jogadores' : 'Mostrar aos jogadores'}</button>
            <button class="perigo" onclick={apagarMapa}>Apagar este mapa</button>
          </details>
        </aside>
      {/if}
    </div>
  {/if}
</div>

<style>
  .tela { display: flex; flex-direction: column; gap: 0.5rem; height: calc(100dvh - 1.5rem); }
  header { display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; padding-top: 0.5rem; }
  .titulo { flex: 1; min-width: 10rem; }
  .titulo h1 { margin: 0; }
  .titulo p { margin: 0; }
  .voltar { font-size: 1.3rem; padding: 0.3rem 0.7rem; }
  .escolha select { max-width: 14rem; }
  .criar { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: flex-end; }
  .criar .largo { flex-basis: 100%; margin: 0; }
  .num input { width: 5.5rem; }
  fieldset.campo { border: 0; padding: 0; margin: 0; display: flex; gap: 0.75rem; flex-wrap: wrap; }
  fieldset.campo legend { font-weight: 600; margin-bottom: 0.25rem; }
  .vazio { max-width: 40rem; }
  .area { flex: 1; min-height: 0; display: grid; gap: 0.5rem; grid-template-columns: 1fr; grid-template-rows: auto 1fr auto; }
  .area.com-painel { grid-template-columns: auto 1fr 17rem; grid-template-rows: 1fr; }
  .quadro { min-height: 22rem; }
  .ferramentas { display: flex; flex-direction: column; gap: 0.25rem; }
  .ferramentas button { display: flex; align-items: center; gap: 0.4rem; padding: 0.35rem 0.55rem; text-align: left; }
  .ferramentas button.ativa { background: var(--tinta); color: #fff; }
  .rotulo { font-size: 0.85rem; }
  .lado { overflow-y: auto; display: flex; flex-direction: column; gap: 0.6rem; }
  .lado h2 { font-size: 1.05rem; margin: 0.25rem 0 0; }
  .lado h3 { font-size: 0.95rem; margin: 0.5rem 0 0; }
  .dica { margin: 0; }
  .linha { display: flex; gap: 0.5rem; flex-wrap: wrap; }
  .icone { width: 3.5rem; text-align: center; font-size: 1.1rem; }
  .config { border-top: 1px solid var(--linha); padding-top: 0.5rem; display: flex; flex-direction: column; gap: 0.5rem; }
  .config[open] { display: flex; }
  .config summary { font-weight: 700; cursor: pointer; }
  .config > :global(*) + :global(*) { margin-top: 0.4rem; }
  .aviso { margin: 0; color: var(--tinta-2); }
  .meu-turno p { margin: 0; }
  .aviso-nevoa { margin: 0; }
  .sua-vez { font-weight: 700; color: var(--g-moderado); }
  .visivel-so-leitor { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  @media (max-width: 52rem) {
    .tela { height: auto; }
    .area.com-painel { grid-template-columns: 1fr; grid-template-rows: auto 60dvh auto; }
    .ferramentas { flex-direction: row; overflow-x: auto; }
    .ferramentas .rotulo { display: none; }
    .quadro { height: 60dvh; }
  }
</style>

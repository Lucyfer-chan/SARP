<script lang="ts">
  // Tela da mesa: iniciativa e histórico de rolagens para todos;
  // para o mestre, também os personagens com ações de dano, cura e energia.
  // Atualiza a cada 3 segundos.
  import { onDestroy, onMount } from 'svelte'
  import { estado, type Combate, type DeltaEstado, type FichaDaMesa, type Pessoa, type Rolagem } from '../lib/estado.svelte'
  import { nomeGrau, rolar as rolarD20, type AlvoRolagem } from '../lib/motor/acerto'
  import { calcular, gastaParaIniciarCombate } from '../lib/motor/ficha'
  import { gerarNpc, modelosNpc, nomesEmGrupo, NIVEIS_NPC } from '../lib/motor/npc'
  import { lerFicha } from '../lib/oficina'
  import type { Ficha, NpcDoCenario, Sistema } from '../lib/motor/tipos'
  import Avatar from './Avatar.svelte'
  import CartaoFicha from './CartaoFicha.svelte'
  import Rolador from './Rolador.svelte'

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
  let pessoas = $state<Record<string, Pessoa>>({})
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
  let sistemaNpc = $state('')
  $effect(() => { if (!sistemaNpc && jogaveis.length) sistemaNpc = (jogaveis.find((j) => j.pacote.pacote.tipo === 'cenario') ?? jogaveis[0]).pacote.pacote.id })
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
    const sid = sistemaNpc || jogaveis[0]?.pacote.pacote.id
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
    <p class="mudo pequeno">{souMestre ? 'Você é o mestre' : `Mestre: ${mesa?.mestre ?? '?'}`}{erro ? '' : ' · ao vivo'}</p>
  </div>
  <a class="botao" href="#/mesa/{id}/mapa">Mapa</a>
  <a class="botao" href="#/mesa/{id}/diario">Diário{resumoNotas?.quantas ? ` (${resumoNotas.quantas})` : ''}</a>
</header>
{#if erro}<p class="erro" role="alert">{erro}</p>{/if}

<section class="combate painel" aria-label="Iniciativa">
  {#if combate && combate.ordem.length}
    <div class="comb-topo">
      <h2>Rodada {combate.rodada}</h2>
      {#if souMestre}
        <div class="botoes">
          <label class="check pequeno"><input type="checkbox" bind:checked={recuperarEnergia} /> Recuperar energia no começo da vez (a partir da 2ª rodada)</label>
          <label class="check pequeno"><input type="checkbox" bind:checked={iniciarComEnergiaInicial} /> Rolar iniciativa põe todos na Energia inicial</label>
          <button class="primario" onclick={proximaVez} disabled={ocupado}>Próxima vez</button>
          <button class="sutil" onclick={() => salvarCombate(null)}>Encerrar combate</button>
        </div>
      {/if}
    </div>
    <ol class="ordem">
      {#each combate.ordem as p, i (p.chave)}
        {@const pe = pessoa(p.dono)}
        <li class:atual={i === combate.vez} class="g-{p.grau}">
          <span class="nome"><Avatar usuario={p.dono} nome={pe.nome} cor={pe.cor} versao={pe.avatar} tamanho={18} /> {p.nome}</span>
          <span class="pequeno">{p.grauNome} · {p.d20}</span>
        </li>
      {/each}
    </ol>
  {:else}
    <div class="comb-topo">
      <p class="mudo">{souMestre ? 'Sem combate agora. Rolar iniciativa rola para todos os personagens da mesa e monta a ordem.' : 'Sem combate agora.'}</p>
      {#if souMestre}
        <button class="primario" onclick={rolarIniciativa} disabled={ocupado || !cartoes.length}>Rolar iniciativa</button>
      {/if}
    </div>
  {/if}
</section>

<div class="corpo" class:com-fichas={souMestre}>
  {#if souMestre}
    <section>
      <div class="sec-topo">
        <h2>Personagens</h2>
        <div class="botoes-topo">
          <button onclick={() => { doCenario = !doCenario; gerando = false }} aria-expanded={doCenario}>NPCs do cenário</button>
          <button onclick={() => { gerando = !gerando; doCenario = false }} aria-expanded={gerando}>Novo NPC</button>
        </div>
      </div>
      {#if doCenario}
        <div class="painel cenario">
          <div class="filtros">
            {#if jogaveis.length > 1}
              <label class="campo"><span>Sistema</span>
                <select bind:value={sistemaNpc} aria-label="Sistema dos NPCs do cenário">
                  {#each jogaveis as j (j.pacote.pacote.id)}<option value={j.pacote.pacote.id}>{j.pacote.pacote.nome}</option>{/each}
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
          {#if jogaveis.length > 1}
            <label class="campo"><span>Sistema</span>
              <select bind:value={sistemaNpc} aria-label="Sistema do NPC">
                {#each jogaveis as j (j.pacote.pacote.id)}<option value={j.pacote.pacote.id}>{j.pacote.pacote.nome}</option>{/each}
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
      <div class="grade">
        {#each cartoes as { f, s, c, chave, npc } (chave)}
          {#if s && c}
            {@const local = npc ? localDe(f) : undefined}
            <CartaoFicha {f} {s} {c} {npc} vez={daVez === chave} dono={pessoa(f.dono)}
              rolar={(teste, nivel, extra) => rolarPor(s, f.dados.ficha.nome, teste, nivel, extra)}
              mudarEstado={(d) => mudarEstado(f, d)}
              editar={local ? () => irPara(`#/ficha/${local.id}/atributos`) : undefined}
              duplicar={npc ? () => duplicar(f) : undefined} />
          {:else}
            <article class="painel"><h2>{f.dados.ficha.nome}</h2>
              <p class="erro pequeno">Usa o sistema "{f.dados.ficha.sistema}", que não está instalado neste aparelho.</p></article>
          {/if}
        {/each}
      </div>
    </section>
  {/if}

  <section class="historico" aria-label="Histórico de rolagens">
    <h2>Rolagens</h2>
    {#if !rolagens.length}
      <p class="mudo pequeno">Nenhuma rolagem ainda. As rolagens das fichas desta mesa aparecem aqui para todos.</p>
    {/if}
    <ol aria-live="polite">
      {#each rolagens as r (r.id)}
        {@const pe = pessoa(r.usuario ?? '')}
        <li style="--cor-pessoa: {pe.cor ?? 'var(--linha)'}">
          <span class="dado g-{r.grau}">{r.escolhido}</span>
          <span class="texto">
            <span><strong>{r.personagem}</strong> · {r.teste}{r.nivel ? ` (${r.nivel})` : ''}</span>
            <span class="pequeno">{r.grauNome}{r.dados.length > 1 ? ` · ${r.modo}: ${r.dados.join(' e ')}` : r.modo && r.modo !== 'normal' ? ` · com ${r.modo}` : ''}</span>
            <span class="pequeno mudo quem"><Avatar usuario={r.usuario ?? ''} nome={pe.nome} cor={pe.cor} versao={pe.avatar} tamanho={16} />
              {pe.nome} · {hora(r.quando)}{r.secreta ? ' · secreta' : ''}</span>
          </span>
        </li>
      {/each}
    </ol>
  </section>
</div>

{#if sistemaRolagem}
  <Rolador sistema={sistemaRolagem} {alvo} fechar={() => (alvo = null)} aoRolar={publicar} podeSegredo />
{/if}

<style>
  header { display: flex; align-items: center; gap: 0.75rem; padding: 1rem 0; }
  .titulo { flex: 1; }
  .botao { border: 1px solid var(--linha); border-radius: var(--raio); padding: 0.45rem 0.85rem; text-decoration: none;
           color: var(--tinta); background: var(--papel); min-height: 2.5rem; display: inline-flex; align-items: center; }
  .voltar { font-size: 1.3rem; padding: 0.3rem 0.7rem; }
  .combate { margin-bottom: 1.25rem; display: grid; gap: 0.75rem; }
  .comb-topo { display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; flex-wrap: wrap; }
  .botoes { display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; }
  .check { display: flex; gap: 0.4rem; align-items: center; }
  .ordem { list-style: none; margin: 0; padding: 0; display: flex; gap: 0.4rem; overflow-x: auto; }
  .ordem li {
    flex: none; display: grid; padding: 0.45rem 0.7rem; border-radius: var(--raio);
    border: 1px solid var(--linha); background: var(--papel); border-top: 4px solid var(--cor, var(--linha));
  }
  .ordem li.atual { outline: 3px solid var(--tinta); outline-offset: -1px; }
  .ordem .nome { font-weight: 700; display: inline-flex; gap: 0.35rem; align-items: center; }
  .historico li { border-left: 4px solid var(--cor-pessoa); }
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
  .historico h2 { margin-bottom: 0.5rem; }
  .historico ol { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.35rem; max-height: 70vh; overflow-y: auto; }
  .historico li { display: grid; grid-template-columns: 2.4rem 1fr; gap: 0.6rem; align-items: start;
                  background: var(--papel); border: 1px solid var(--linha); border-radius: var(--raio); padding: 0.45rem 0.55rem; }
  .historico .texto { display: grid; }
  .dado { height: 2.4rem; display: grid; place-items: center; border-radius: var(--raio); font-weight: 700; font-size: 1.1rem; color: #fff; background: var(--tinta-2); }
  .g-catastrofica { --cor: var(--g-catastrofica); } .dado.g-catastrofica { background: var(--g-catastrofica); }
  .g-falha { --cor: var(--g-falha); } .dado.g-falha { background: var(--g-falha); color: var(--tinta); }
  .g-parcial { --cor: var(--g-parcial); } .dado.g-parcial { background: var(--g-parcial); color: var(--tinta); }
  .g-moderado { --cor: var(--g-moderado); } .dado.g-moderado { background: var(--g-moderado); }
  .g-sucesso { --cor: var(--g-sucesso); } .dado.g-sucesso { background: var(--g-sucesso); }
  .g-excepcional { --cor: var(--g-excepcional); } .dado.g-excepcional { background: var(--g-excepcional); }
  .g-critico { --cor: var(--g-critico); } .dado.g-critico { background: var(--g-critico); }
</style>

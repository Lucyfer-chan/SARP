<script lang="ts">
  // A conversa privada com um amigo: texto, rolagens e cartões (convite de mesa, criação da Oficina).
  import { onDestroy, onMount, tick } from 'svelte'
  import { estado } from '../lib/estado.svelte'
  import { conversaAberta, enviarMensagem, marcarLida, mensagensDe, type Amigo, type MensagemDM } from '../lib/amigos.svelte'
  import { nomeTipo, type ItemOficina } from '../lib/oficina'
  import LinkPerfil from './LinkPerfil.svelte'

  let { amigo, voltar, sair, compacto = false }: {
    amigo: Amigo; voltar: () => void; sair: (bloquear: boolean) => void
    /** dentro da janela de chat: ocupa a altura dela e sempre mostra o botão de voltar */
    compacto?: boolean
  } = $props()

  let lista = $state<MensagemDM[]>([])
  let carregando = $state(true)
  let erro = $state('')
  let texto = $state('')
  let enviando = $state(false)
  let caixa = $state<HTMLElement>()
  let pararDeOuvir = () => {}

  async function atualizar(rolar = false) {
    try {
      const novo = await mensagensDe(amigo.par)
      const chegou = novo.length !== lista.length || novo.at(-1)?.id !== lista.at(-1)?.id
      lista = novo
      erro = ''
      if (chegou || rolar) { await tick(); caixa?.scrollTo({ top: caixa.scrollHeight }) }
      if (amigo.naoLida || (chegou && !document.hidden)) marcarLida(amigo.par)
    } catch (e) { erro = (e as Error).message }
    carregando = false
  }
  onMount(async () => {
    conversaAberta.par = amigo.par
    await atualizar(true)
    const n = await import('../lib/nuvem')
    pararDeOuvir = n.quandoConversaMudar(amigo.par, () => atualizar())
  })
  onDestroy(() => { pararDeOuvir(); if (conversaAberta.par === amigo.par) conversaAberta.par = null })

  async function mandar(e?: Event) {
    e?.preventDefault()
    const t = texto.trim()
    if (!t || enviando) return
    enviando = true; erro = ''
    try { await enviarMensagem(amigo.par, { tipo: 'texto', texto: t }); texto = ''; await atualizar(true) }
    catch (x) { erro = (x as Error).message } finally { enviando = false }
  }
  function teclas(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); mandar() }
  }

  // ---- compartilhar: convite de uma mesa minha (sou mestre) ou criação da Oficina ----
  let compartilhando = $state(false)
  let daOficina = $state<ItemOficina[] | null>(null)
  const minhasMesas = $derived(estado.mesas.filter((m) => m.souMestre && m.convite))
  async function abrirCompartilhar() {
    compartilhando = !compartilhando
    if (compartilhando && !daOficina) {
      try {
        const [meus, inscritos] = await Promise.all([estado.oficina.listar({ meus: 1 }), estado.oficina.listar({ inscritos: 1 })])
        const vistos = new Set<string>()
        daOficina = [...meus.itens, ...inscritos.itens].filter((i) => !vistos.has(i.id) && vistos.add(i.id))
      } catch { daOficina = [] }
    }
  }
  async function compartilhar(m: Parameters<typeof enviarMensagem>[1]) {
    erro = ''
    try { await enviarMensagem(amigo.par, m); compartilhando = false; await atualizar(true) }
    catch (x) { erro = (x as Error).message }
  }

  // ---- cartões recebidos ----
  let entrando = $state('')
  const jaNaMesa = (mid: string) => estado.mesas.some((m) => m.id === mid)
  async function entrar(m: MensagemDM) {
    if (!m.convite) return
    entrando = m.convite.mesa; erro = ''
    try { await estado.entrarMesa(m.convite.codigo); location.hash = '#/mesas' }
    catch (x) { erro = (x as Error).message } finally { entrando = '' }
  }

  const hora = (t: number) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  const dia = (t: number) => new Date(t).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })
  const novoDia = (i: number) => i === 0 || dia(lista[i - 1].quando) !== dia(lista[i].quando)
  const abrirDados = () => window.dispatchEvent(new CustomEvent('sarp:abrir-dados'))
</script>

<div class="conversa painel" class:compacto>
  <header class="cabeca">
    <button class="sutil voltar" onclick={voltar} aria-label="Voltar aos amigos">←</button>
    <LinkPerfil usuario={amigo.usuario} nome={amigo.nome} cor={amigo.cor} versao={amigo.avatar} tamanho={36} texto={false} />
    <div class="quem"><strong><LinkPerfil usuario={amigo.usuario} nome={amigo.nome} foto={false} /></strong> <span class="mudo pequeno">{amigo.usuario}</span></div>
    <details class="mais">
      <summary class="sutil" aria-label="Mais opções">⋯</summary>
      <div class="menu-mais">
        <button class="sutil" onclick={() => sair(false)}>Deixar de ser amigo</button>
        <button class="sutil perigo" onclick={() => sair(true)}>Bloquear</button>
      </div>
    </details>
  </header>

  <div class="mensagens" bind:this={caixa} aria-live="polite">
    {#if carregando}
      <p class="mudo pequeno centro">Carregando…</p>
    {:else if !lista.length}
      <p class="mudo centro">Comece a conversa. Dá para rolar dados aqui (botão Dados) e mandar convites de mesa e criações da Oficina.</p>
    {/if}
    {#each lista as m, i (m.id)}
      {#if novoDia(i)}<p class="dia pequeno mudo">{dia(m.quando)}</p>{/if}
      <div class="msg" class:minha={m.minha}>
        {#if m.tipo === 'texto'}
          <p class="bolha">{m.texto}</p>
        {:else if m.tipo === 'rolagem' && m.rolagem}
          <div class="bolha cartao rolagem">
            <span class="pequeno mudo">🎲 {m.rolagem.personagem ? `${m.rolagem.personagem} · ` : ''}{m.rolagem.teste}{m.rolagem.nivel ? `, nível ${m.rolagem.nivel}` : ''}</span>
            <strong class="valor">{m.rolagem.escolhido}</strong>
            {#if m.rolagem.grauNome}<span class="grau g-{m.rolagem.grau}">{m.rolagem.grauNome}</span>{/if}
            {#if m.rolagem.detalhe}<span class="pequeno mudo">{m.rolagem.detalhe}</span>{/if}
          </div>
        {:else if m.tipo === 'convite' && m.convite}
          <div class="bolha cartao">
            <span class="pequeno mudo">Convite para a mesa</span>
            <strong>{m.convite.nome}</strong>
            {#if m.convite.sistema}<span class="pequeno">{m.convite.sistema}</span>{/if}
            {#if m.minha}
              <span class="pequeno mudo">Código {m.convite.codigo}</span>
            {:else if jaNaMesa(m.convite.mesa)}
              <a class="botao" href="#/mesa/{m.convite.mesa}">Você já está nesta mesa: abrir</a>
            {:else}
              <button class="primario" disabled={entrando === m.convite.mesa} onclick={() => entrar(m)}>
                {entrando === m.convite.mesa ? 'Entrando…' : 'Entrar na mesa'}</button>
            {/if}
          </div>
        {:else if m.tipo === 'oficina' && m.oficina}
          <div class="bolha cartao">
            <span class="pequeno mudo">Da Oficina · {nomeTipo(m.oficina.tipo)}</span>
            <strong>{m.oficina.titulo}</strong>
            <a class="botao" href="#/oficina/item/{m.oficina.id}">Ver na Oficina</a>
          </div>
        {/if}
        <span class="hora pequeno mudo">{hora(m.quando)}</span>
      </div>
    {/each}
  </div>

  {#if compartilhando}
    <div class="compartilhar">
      <p class="pequeno rotulo">Convidar para uma mesa sua</p>
      {#if minhasMesas.length}
        <div class="opcoes">
          {#each minhasMesas as m (m.id)}
            <button onclick={() => compartilhar({ tipo: 'convite', convite: { mesa: m.id, nome: m.nome, codigo: m.convite! } })}>{m.nome}</button>
          {/each}
        </div>
      {:else}
        <p class="pequeno mudo">Você não é mestre de nenhuma mesa.</p>
      {/if}
      <p class="pequeno rotulo">Da Oficina (suas criações e inscrições)</p>
      {#if daOficina === null}
        <p class="pequeno mudo">Carregando…</p>
      {:else if daOficina.length}
        <div class="opcoes">
          {#each daOficina as o (o.id)}
            <button onclick={() => compartilhar({ tipo: 'oficina', oficina: { id: o.id, titulo: o.titulo, tipo: o.tipo } })}>{o.titulo} <span class="mudo pequeno">{nomeTipo(o.tipo)}</span></button>
          {/each}
        </div>
      {:else}
        <p class="pequeno mudo">Nada seu ou em que você se inscreveu. Na página de uma criação da Oficina, o botão "Mandar para um amigo" também funciona.</p>
      {/if}
    </div>
  {/if}

  {#if erro}<p class="erro pequeno">{erro}</p>{/if}
  <form class="escrever" onsubmit={mandar}>
    <textarea bind:value={texto} onkeydown={teclas} rows="1" maxlength={2000} placeholder="Mensagem para {amigo.nome}" aria-label="Mensagem para {amigo.nome}"></textarea>
    <div class="botoes">
      <button type="button" class="sutil" onclick={abrirDados} title="Rolar dados nesta conversa">🎲 Dados</button>
      <button type="button" class="sutil" onclick={abrirCompartilhar} aria-expanded={compartilhando}>Compartilhar</button>
      <button class="primario" type="submit" disabled={enviando || !texto.trim()}>Enviar</button>
    </div>
  </form>
</div>

<style>
  .conversa { display: grid; grid-template-rows: auto minmax(0, 1fr) auto auto auto; height: min(78dvh, 48rem); padding: 0; overflow: hidden; }
  .cabeca { display: flex; gap: 0.6rem; align-items: center; padding: 0.6rem 0.9rem; border-bottom: 1px solid var(--linha); }
  .cabeca .quem { flex: 1; min-width: 0; }
  .voltar { display: none; }
  .compacto .voltar { display: inline-flex; }
  .conversa.compacto { height: 100%; border: none; border-radius: 0; box-shadow: none; }
  @media (max-width: 760px) { .voltar { display: inline-flex; } .conversa { height: calc(100dvh - 8rem); } }
  .mais { position: relative; }
  .mais summary { list-style: none; cursor: pointer; padding: 0.25rem 0.6rem; border-radius: var(--raio); font-size: 1.2rem; }
  .mais summary::-webkit-details-marker { display: none; }
  .menu-mais { position: absolute; right: 0; top: 100%; z-index: 5; display: grid; background: var(--papel); border: 1px solid var(--linha);
               border-radius: var(--raio); padding: 0.3rem; min-width: 12rem; box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18); }
  .menu-mais button { text-align: left; }
  .perigo { color: var(--perigo); }
  .mensagens { overflow-y: auto; padding: 0.75rem 0.9rem; display: flex; flex-direction: column; gap: 0.35rem; }
  .centro { text-align: center; margin: auto; max-width: 28rem; }
  .dia { text-align: center; margin: 0.6rem 0 0.2rem; }
  .msg { display: flex; flex-direction: column; align-items: flex-start; max-width: min(34rem, 85%); }
  .msg.minha { align-self: flex-end; align-items: flex-end; }
  .bolha { margin: 0; padding: 0.45rem 0.75rem; border-radius: 1rem; background: var(--zebra); white-space: pre-wrap; overflow-wrap: anywhere; }
  .minha .bolha { background: var(--forte); color: var(--sobre-forte); }
  .minha .bolha .mudo { color: inherit; opacity: 0.8; }
  .cartao { display: grid; gap: 0.25rem; justify-items: start; border: 1px solid var(--linha); background: var(--papel); }
  .minha .cartao { background: var(--papel); color: var(--tinta); }
  .minha .cartao .mudo { color: var(--tinta-2); opacity: 1; }
  .rolagem .valor { font-size: 1.6rem; line-height: 1.1; }
  .hora { margin: 0.1rem 0.4rem 0; font-size: 0.72rem; }
  .compartilhar { border-top: 1px solid var(--linha); padding: 0.6rem 0.9rem; display: grid; gap: 0.35rem; max-height: 14rem; overflow-y: auto; }
  .rotulo { margin: 0.2rem 0 0; font-weight: 700; }
  .opcoes { display: flex; flex-wrap: wrap; gap: 0.4rem; }
  .erro { margin: 0.3rem 0.9rem 0; }
  .escrever { display: grid; gap: 0.4rem; padding: 0.6rem 0.9rem 0.8rem; border-top: 1px solid var(--linha); }
  .escrever textarea { resize: none; min-height: 2.6rem; max-height: 8rem; field-sizing: content; }
  .botoes { display: flex; gap: 0.4rem; justify-content: flex-end; flex-wrap: wrap; }
  .botao { display: inline-flex; align-items: center; padding: 0.4rem 0.8rem; border-radius: var(--raio); border: 1px solid var(--linha);
           text-decoration: none; color: var(--tinta); background: var(--papel); }
</style>

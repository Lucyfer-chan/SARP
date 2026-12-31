<script lang="ts">
  // A próxima sessão da mesa: a data, quem vai e a resposta de cada um. O mestre marca, muda e
  // desmarca (na tela da mesa). No cartão da lista de mesas, a versão "curta".
  import { dataDaSessao, MAX_NOTA_SESSAO, momento, paraCampo, RESPOSTAS, sugestao, type Resposta } from '../lib/agenda'
  import { estado, type Mesa } from '../lib/estado.svelte'

  let { mesa, curta = false }: { mesa: Mesa; curta?: boolean } = $props()

  // refaz as contas a cada minuto (hoje → agora → passou)
  let agora = $state(Date.now())
  $effect(() => { const t = setInterval(() => (agora = Date.now()), 60_000); return () => clearInterval(t) })

  const s = $derived(mesa.sessao ?? null)
  const quando = $derived(s ? momento(s, agora) : null)
  const eu = $derived(estado.conta?.usuario ?? '')
  const jogadores = $derived(mesa.membros.filter((u) => u !== mesa.mestre))
  const respostas = $derived(mesa.presencas ?? {})
  const quem = (r: Resposta) => jogadores.filter((u) => respostas[u] === r).map((u) => estado.pessoa(u, mesa.id).nome)
  const semResposta = $derived(jogadores.filter((u) => !respostas[u]).map((u) => estado.pessoa(u, mesa.id).nome))
  const resumo = $derived([
    ...RESPOSTAS.map((r) => { const n = quem(r.id).length; return n ? `${n} ${r.id === 'sim' ? (n === 1 ? 'vai' : 'vão') : r.id === 'talvez' ? 'talvez' : n === 1 ? 'não vai' : 'não vão'}` : '' }),
    semResposta.length ? `${semResposta.length} sem resposta` : '',
  ].filter(Boolean).join(' · '))

  let erro = $state('')
  let ocupado = $state(false)
  async function fazer(f: () => Promise<unknown>) {
    ocupado = true; erro = ''
    try { await f() } catch (e) { erro = (e as Error).message } finally { ocupado = false }
  }

  // ---- marcar (mestre) ----
  let editando = $state(false)
  let campo = $state('')
  let nota = $state('')
  let avisar = $state(true)
  function abrir() {
    campo = paraCampo(s && quando === 'futura' ? s.quando : sugestao(s))
    nota = s && quando === 'futura' ? s.nota : ''
    erro = ''; editando = true
  }
  function salvar() {
    const t = new Date(campo).getTime()
    if (!Number.isFinite(t)) { erro = 'Escolha o dia e a hora.'; return }
    fazer(async () => {
      await estado.marcarSessao(mesa.id, t, nota)
      editando = false
      if (avisar) await estado.enviarMensagem(mesa.id, 'mesa', `Próxima sessão: ${dataLonga(t)}.${nota.trim() ? ` ${nota.trim()}` : ''}`).catch(() => {})
    })
  }
  // no chat a mensagem fica: a data vai inteira, sem "amanhã"
  const dataLonga = (t: number) => new Date(t).toLocaleString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
</script>

{#if curta}
  {#if s && quando !== 'passou'}
    <div class="curta">
      <p class="pequeno"><span class="rotulo">{quando === 'agora' ? 'Sessão agora' : 'Próxima sessão'}</span> <strong>{dataDaSessao(s.quando, agora)}</strong></p>
      {#if mesa.souMestre}
        {#if resumo}<p class="mudo pequeno">{resumo}</p>{/if}
      {:else}
        {@render responder()}
      {/if}
    </div>
  {/if}
{:else if s || mesa.souMestre}
  <section class="painel sessao" aria-label="Próxima sessão">
    {#if editando}
      <form onsubmit={(e) => { e.preventDefault(); salvar() }}>
        <label class="campo"><span>Dia e hora</span><input type="datetime-local" bind:value={campo} min={paraCampo(agora)} required /></label>
        <label class="campo nota"><span>Recado (opcional)</span>
          <input bind:value={nota} maxlength={MAX_NOTA_SESSAO} placeholder="ex.: online, pelo Discord" /></label>
        <label class="check pequeno"><input type="checkbox" bind:checked={avisar} /> Avisar no chat da mesa</label>
        <div class="botoes">
          <button class="primario" disabled={ocupado}>Marcar sessão</button>
          <button type="button" class="sutil" onclick={() => (editando = false)}>Cancelar</button>
        </div>
      </form>
    {:else if s && quando !== 'passou'}
      <div class="info">
        <p><span class="rotulo">{quando === 'agora' ? 'Sessão agora' : 'Próxima sessão'}</span> <strong class="data">{dataDaSessao(s.quando, agora)}</strong></p>
        {#if s.nota}<span class="pequeno">{s.nota}</span>{/if}
        {#each RESPOSTAS as r (r.id)}
          {#if quem(r.id).length}<span class="pequeno"><strong>{r.nome}:</strong> {quem(r.id).join(', ')}</span>{/if}
        {/each}
        {#if semResposta.length}<span class="pequeno mudo">Sem resposta: {semResposta.join(', ')}</span>{/if}
      </div>
      <div class="lado">
        {#if mesa.souMestre}
          <button onclick={abrir}>Mudar</button>
          <button class="sutil" disabled={ocupado} onclick={() => confirm('Desmarcar a sessão? As respostas somem.') && fazer(() => estado.desmarcarSessao(mesa.id))}>Desmarcar</button>
        {:else}{@render responder()}{/if}
      </div>
    {:else}
      <p class="mudo pequeno" title={s ? `A última sessão foi ${dataDaSessao(s.quando, agora)}.` : undefined}>Nenhuma sessão marcada.</p>
      {#if mesa.souMestre}<button onclick={abrir}>Marcar sessão</button>{/if}
    {/if}
    {#if erro}<p class="erro pequeno" role="alert">{erro}</p>{/if}
  </section>
{/if}

{#snippet responder()}
  <div class="respostas" role="radiogroup" aria-label="Você vai à sessão de {mesa.nome}?">
    {#each RESPOSTAS as r (r.id)}
      <button type="button" role="radio" aria-checked={respostas[eu] === r.id} class:ativo={respostas[eu] === r.id} disabled={ocupado}
              onclick={() => fazer(() => estado.responderSessao(mesa.id, r.id))}>{r.nome}</button>
    {/each}
  </div>
  {#if curta && erro}<p class="erro pequeno" role="alert">{erro}</p>{/if}
{/snippet}

<style>
  .sessao { display: flex; align-items: center; justify-content: space-between; gap: 0.3rem 0.75rem; flex-wrap: wrap; padding: 0.35rem 0.7rem; }
  .sessao :is(.lado, .respostas) button, .sessao > button { min-height: 2rem; padding: 0.15rem 0.7rem; }
  .sessao p, .curta p { margin: 0; }
  .info { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.1rem 0.9rem; flex: 1 1 14rem; min-width: 0; overflow-wrap: anywhere; }
  .rotulo { color: var(--tinta-2); }
  .lado, .botoes { display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; }
  form { display: flex; gap: 0.6rem 0.9rem; align-items: end; flex-wrap: wrap; width: 100%; }
  form .campo { flex: 0 1 14rem; }
  form .nota { flex: 1 1 14rem; }
  form .check { flex-basis: 100%; }
  .erro { flex-basis: 100%; }
  .respostas { display: inline-flex; border: 1px solid var(--linha); border-radius: var(--raio); overflow: hidden; }
  .respostas button { border: 0; border-radius: 0; background: var(--papel); min-height: 2.25rem; padding: 0.3rem 0.8rem; font-size: 0.9rem; }
  .respostas button + button { border-left: 1px solid var(--linha); }
  .respostas .ativo { background: var(--forte); color: var(--sobre-forte); }
  .respostas button:focus-visible { outline: 2px solid var(--acento); outline-offset: -2px; }
  .curta { display: grid; gap: 0.35rem; justify-items: start; }
</style>

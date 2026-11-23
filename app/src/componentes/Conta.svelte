<script lang="ts">
  import { onMount } from 'svelte'
  import { estado } from '../lib/estado.svelte'
  import { chamar } from '../lib/sync'

  let { irPara }: { irPara: (rota: string) => void } = $props()

  let servidor = $state(estado.ultimoServidor)
  let usuario = $state('')
  let senha = $state('')
  let lembrar = $state(true)
  let criar = $state(false)
  let ocupado = $state(false)
  let erro = $state('')
  let cadastroFechado = $state(false)
  let confirmarSair = $state(false)

  // Se o app foi aberto pelo próprio servidor, o endereço já é este.
  onMount(async () => {
    if (estado.conta) return
    if (!location.protocol.startsWith('http')) return
    try {
      const r = await chamar<{ nome: string; cadastro: string }>(location.origin, 'GET', '/api/saude')
      if (r.nome === 'SARP') {
        if (!servidor) servidor = location.origin
        cadastroFechado = r.cadastro === 'fechado'
      }
    } catch { /* aberto fora do servidor */ }
  })

  async function enviar(e: SubmitEvent) {
    e.preventDefault()
    erro = ''
    ocupado = true
    try {
      await estado.entrar(servidor, usuario, senha, lembrar, criar)
      senha = ''
      irPara('#/')
    } catch (err) {
      erro = (err as Error).message
    } finally {
      ocupado = false
    }
  }

  const quando = (t: number | null) => (t ? new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '')
  const pendentes = $derived(estado.fichas.filter((f) => f.pendente).length + estado.apagadas.length)
</script>

<header>
  <button class="sutil voltar" onclick={() => irPara('#/')} aria-label="Voltar para as fichas">←</button>
  <h1>{estado.conta ? 'Conta' : criar ? 'Criar conta' : 'Entrar'}</h1>
</header>

{#if estado.conta}
  <section class="painel">
    <p>Conectada como <strong>{estado.conta.usuario}</strong> em <span class="mudo">{estado.conta.servidor}</span></p>
    <p class="estado est-{estado.status}">
      {#if estado.status === 'sincronizando'}Sincronizando…
      {:else if estado.status === 'ok'}Tudo sincronizado às {quando(estado.ultimaSync)}.
      {:else}{estado.mensagemSync || 'Ainda não sincronizou.'}{/if}
    </p>
    {#if pendentes > 0}<p class="mudo pequeno">{pendentes} mudança{pendentes > 1 ? 's' : ''} esperando para subir.</p>{/if}
    <div class="acoes">
      <button class="primario" onclick={() => estado.sincronizar()} disabled={estado.status === 'sincronizando'}>Sincronizar agora</button>
      {#if estado.status === 'erro' && estado.mensagemSync.includes('Entre')}
        <button onclick={() => estado.sair(true)}>Entrar de novo</button>
      {/if}
    </div>
  </section>

  <section class="sair">
    {#if confirmarSair}
      <p>As fichas deste aparelho continuam salvas no servidor. O que fazer com a cópia daqui?</p>
      <div class="acoes">
        <button onclick={() => { estado.sair(true); confirmarSair = false }}>Sair e manter as fichas aqui</button>
        <button class="perigo" onclick={() => { estado.sair(false); confirmarSair = false; irPara('#/') }}>Sair e tirar as fichas deste aparelho</button>
        <button class="sutil" onclick={() => (confirmarSair = false)}>Cancelar</button>
      </div>
      {#if pendentes > 0}
        <p class="erro pequeno">Atenção: {pendentes} mudança{pendentes > 1 ? 's ainda não subiram' : ' ainda não subiu'}. Sincronize antes de tirar as fichas daqui.</p>
      {/if}
    {:else}
      <button onclick={() => (confirmarSair = true)}>Sair da conta</button>
    {/if}
  </section>
{:else}
  <form class="painel" onsubmit={enviar}>
    <p class="mudo">
      Com uma conta, suas fichas ficam no servidor da mesa e aparecem em todos os seus aparelhos.
      Sem conta, elas ficam só neste aparelho.
    </p>
    <label class="campo"><span>Endereço do servidor</span>
      <input bind:value={servidor} required inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false"
             placeholder="192.168.0.10:2277" />
      <span class="pequeno mudo">O endereço que o servidor mostra ao ligar. O <code>http://</code> é opcional.</span>
    </label>
    <label class="campo"><span>Usuário</span>
      <input bind:value={usuario} required autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false" />
    </label>
    <label class="campo"><span>Senha</span>
      <input type="password" bind:value={senha} required minlength="6"
             autocomplete={criar ? 'new-password' : 'current-password'} />
    </label>
    <label class="check"><input type="checkbox" bind:checked={lembrar} /> Salvar senha neste aparelho (fica conectada por 90 dias)</label>
    {#if erro}<p class="erro" role="alert">{erro}</p>{/if}
    <button class="primario" type="submit" disabled={ocupado}>{ocupado ? 'Aguarde…' : criar ? 'Criar conta' : 'Entrar'}</button>
    {#if !cadastroFechado}
      <button type="button" class="sutil" onclick={() => { criar = !criar; erro = '' }}>
        {criar ? 'Já tenho conta: entrar' : 'Não tenho conta: criar uma'}
      </button>
    {/if}
    {#if estado.fichas.length}
      <p class="mudo pequeno">As {estado.fichas.length} fichas deste aparelho vão para a conta ao entrar.</p>
    {/if}
  </form>
{/if}

<style>
  header { display: flex; align-items: center; gap: 0.75rem; padding: 1rem 0; }
  .voltar { font-size: 1.3rem; padding: 0.3rem 0.7rem; }
  form { display: grid; gap: 0.9rem; max-width: 30rem; }
  section { display: grid; gap: 0.6rem; max-width: 40rem; }
  .sair { margin-top: 2rem; justify-items: start; }
  .acoes { display: flex; gap: 0.5rem; flex-wrap: wrap; }
  .check { display: flex; gap: 0.5rem; align-items: center; }
  .estado { font-weight: 700; }
  .est-ok { color: var(--g-moderado); }
  .est-offline { color: var(--tinta-2); font-weight: 400; }
  .est-erro { color: var(--perigo); }
</style>

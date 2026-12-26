<script lang="ts">
  // Amigos: adicionar pelo nome de usuário, responder pedidos e conversar em privado. A conversa
  // aceita texto, rolagens (pelo botão Dados, com a conversa aberta) e cartões de convite de mesa
  // e de criação da Oficina.
  import { estado } from '../lib/estado.svelte'
  import {
    aceitarAmizade, aceitos, amigoPorUsuario, amigos, bloquearPessoa, desfazerAmizade, pedidosEnviados, pedidosRecebidos,
    pedirAmizade, type Amigo,
  } from '../lib/amigos.svelte'
  import Avatar from './Avatar.svelte'
  import Conversa from './Conversa.svelte'

  let { usuario = null, irPara }: { usuario?: string | null; irPara: (r: string) => void } = $props()

  let novo = $state('')
  let erro = $state('')
  let aviso = $state('')
  let ocupado = $state(false)
  async function fazer(f: () => Promise<void>, ok = '') {
    ocupado = true; erro = ''; aviso = ''
    try { await f(); aviso = ok } catch (e) { erro = (e as Error).message } finally { ocupado = false }
  }

  const aberto = $derived(usuario ? amigoPorUsuario(usuario) : undefined)
  const quando = (t: number) => {
    const d = new Date(t), hoje = new Date()
    return d.toDateString() === hoje.toDateString()
      ? d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
      : d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })
  }
  function sair(a: Amigo, bloquear = false) {
    const pergunta = bloquear
      ? `Bloquear ${a.usuario}? A amizade acaba e ${a.usuario} não consegue mais te mandar pedidos.`
      : `Deixar de ser amigo de ${a.usuario}? A conversa some para os dois até vocês voltarem a ser amigos.`
    if (!confirm(pergunta)) return
    fazer(async () => { await (bloquear ? bloquearPessoa(a.par) : desfazerAmizade(a.par)); irPara('#/amigos') })
  }
</script>

{#if !estado.conta}
  <h1>Amigos</h1>
  <div class="painel vazio">
    <p>Amigos precisam de uma conta: é por ela que vocês se acham e conversam.</p>
    <a class="botao primario" href="#/conta">Entrar ou criar conta</a>
  </div>
{:else}
  <div class="amigos" class:com-conversa={!!usuario}>
    <aside class="lado">
      <h1>Amigos</h1>
      <form class="adicionar" onsubmit={(e) => { e.preventDefault(); const u = novo; fazer(async () => { await pedirAmizade(u); novo = '' }, `Pedido enviado para ${u.replace(/^@/, '')}.`) }}>
        <label class="campo"><span>Adicionar pelo nome de usuário</span>
          <span class="linha">
            <input bind:value={novo} placeholder="ex.: bia" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="33" />
            <button class="primario" type="submit" disabled={ocupado || !novo.trim()}>Adicionar</button>
          </span></label>
      </form>
      {#if erro}<p class="erro" role="alert">{erro}</p>{/if}
      {#if aviso}<p class="ok" aria-live="polite">{aviso}</p>{/if}

      {#if pedidosRecebidos().length}
        <h2>Pedidos para você</h2>
        <ul class="lista">
          {#each pedidosRecebidos() as a (a.par)}
            <li class="pedido">
              <Avatar usuario={a.usuario} nome={a.nome} cor={a.cor} versao={a.avatar} tamanho={36} />
              <span class="quem"><strong>{a.nome}</strong> <span class="mudo pequeno">{a.usuario}</span></span>
              <button class="primario" disabled={ocupado} onclick={() => fazer(() => aceitarAmizade(a.par), `Agora você e ${a.usuario} são amigos.`)}>Aceitar</button>
              <button class="sutil" disabled={ocupado} onclick={() => fazer(() => desfazerAmizade(a.par))}>Recusar</button>
            </li>
          {/each}
        </ul>
      {/if}

      <h2>Conversas</h2>
      {#if !amigos.carregado}
        <p class="mudo pequeno">Carregando…</p>
      {:else if !aceitos().length}
        <p class="mudo">Nenhum amigo ainda. Adicione alguém pelo nome de usuário: ele aparece na página Minha conta da pessoa e nas mesas.</p>
      {:else}
        <ul class="lista">
          {#each aceitos() as a (a.par)}
            <li>
              <a class="amigo" href="#/amigos/{a.usuario}" aria-current={aberto?.par === a.par ? 'page' : undefined}>
                <Avatar usuario={a.usuario} nome={a.nome} cor={a.cor} versao={a.avatar} tamanho={36} />
                <span class="quem">
                  <span class="topo"><strong>{a.nome}</strong>{#if a.ultima}<span class="mudo pequeno">{quando(a.ultima.quando)}</span>{/if}</span>
                  <span class="resumo pequeno" class:mudo={!a.naoLida}>{a.ultima ? `${a.ultima.minha ? 'Você: ' : ''}${a.ultima.resumo}` : a.usuario}</span>
                </span>
                {#if a.naoLida}<span class="nao-lida" aria-label="mensagem nova"></span>{/if}
              </a>
            </li>
          {/each}
        </ul>
      {/if}

      {#if pedidosEnviados().length}
        <h2>Esperando resposta</h2>
        <ul class="lista">
          {#each pedidosEnviados() as a (a.par)}
            <li class="pedido">
              <Avatar usuario={a.usuario} nome={a.nome} cor={a.cor} versao={a.avatar} tamanho={30} />
              <span class="quem">{a.nome} <span class="mudo pequeno">{a.usuario}</span></span>
              <button class="sutil" disabled={ocupado} onclick={() => fazer(() => desfazerAmizade(a.par))}>Cancelar</button>
            </li>
          {/each}
        </ul>
      {/if}
      {#if amigos.erro}<p class="erro pequeno">{amigos.erro}</p>{/if}
    </aside>

    <section class="principal">
      {#if aberto && aberto.estado === 'aceita'}
        {#key aberto.par}
          <Conversa amigo={aberto} voltar={() => irPara('#/amigos')} sair={(b) => sair(aberto, b)} />
        {/key}
      {:else if usuario && amigos.carregado}
        <div class="painel vazio"><p>{usuario} não está na sua lista de amigos.</p><a href="#/amigos">Voltar aos amigos</a></div>
      {:else if !usuario}
        <div class="painel vazio largo"><p class="mudo">Escolha uma conversa ao lado.</p></div>
      {/if}
    </section>
  </div>
{/if}

<style>
  .amigos { display: grid; grid-template-columns: minmax(16rem, 22rem) minmax(0, 1fr); gap: 1.5rem; align-items: start; }
  @media (max-width: 760px) {
    .amigos { grid-template-columns: 1fr; }
    .amigos.com-conversa .lado { display: none; }
    .amigos:not(.com-conversa) .principal { display: none; }
    .largo { display: none; }
  }
  h1 { margin-top: 0; }
  h2 { font-size: 1rem; margin: 1.25rem 0 0.5rem; }
  .linha { display: flex; gap: 0.5rem; }
  .linha input { flex: 1; min-width: 0; }
  .lista { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.25rem; }
  .pedido { display: flex; gap: 0.6rem; align-items: center; padding: 0.4rem 0.25rem; }
  .pedido .quem { flex: 1; min-width: 0; }
  .amigo { display: flex; gap: 0.6rem; align-items: center; padding: 0.5rem; border-radius: var(--raio); color: inherit; text-decoration: none; }
  .amigo:hover { background: var(--zebra); }
  .amigo[aria-current='page'] { background: var(--zebra); outline: 1px solid var(--linha); }
  .amigo .quem { flex: 1; min-width: 0; display: grid; }
  .topo { display: flex; justify-content: space-between; gap: 0.5rem; }
  .resumo { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .resumo:not(.mudo) { font-weight: 700; }
  .nao-lida { width: 10px; height: 10px; border-radius: 50%; background: var(--acento); flex: none; }
  .vazio { display: grid; gap: 0.75rem; justify-items: start; }
</style>

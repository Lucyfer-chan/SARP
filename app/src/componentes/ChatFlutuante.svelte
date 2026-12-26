<script lang="ts">
  // Botão de chat no canto (acima do botão de dados), em qualquer tela: abre uma janela com as
  // conversas com os amigos (e a conversa inteira ali mesmo) e atalhos para o chat de cada mesa.
  import { estado } from '../lib/estado.svelte'
  import { aceitos, amigos, desfazerAmizade, bloquearPessoa, pedidosRecebidos, type Amigo } from '../lib/amigos.svelte'
  import Avatar from './Avatar.svelte'
  import Conversa from './Conversa.svelte'

  let aberto = $state(false)
  let par = $state<string | null>(null)
  let botao = $state<HTMLButtonElement>()
  const atual = $derived(par ? amigos.lista.find((a) => a.par === par && a.estado === 'aceita') : undefined)
  const naoLidas = $derived(amigos.lista.filter((a) => a.naoLida).length)
  const avisos = $derived(naoLidas + pedidosRecebidos().length)

  function fechar() { aberto = false; par = null; botao?.focus() }
  function teclas(e: KeyboardEvent) { if (e.key === 'Escape' && aberto) { e.stopPropagation(); fechar() } }
  async function sair(a: Amigo, bloquear: boolean) {
    if (!confirm(bloquear ? `Bloquear ${a.usuario}?` : `Deixar de ser amigo de ${a.usuario}?`)) return
    await (bloquear ? bloquearPessoa(a.par) : desfazerAmizade(a.par))
    par = null
  }
  const quando = (t: number) => {
    const d = new Date(t)
    return d.toDateString() === new Date().toDateString()
      ? d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
      : d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })
  }
</script>

<svelte:window onkeydown={teclas} />

{#if estado.conta}
  {#if !aberto}
    <button class="abrir-chat" bind:this={botao} onclick={() => (aberto = true)} aria-haspopup="dialog"
            title="Chat" aria-label={avisos ? `Chat (${avisos} novos)` : 'Chat'}>
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path d="M4 5h16v11H9l-5 4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" />
      </svg>
      <span>Chat</span>
      {#if avisos}<span class="contador">{avisos}</span>{/if}
    </button>
  {:else}
    <div class="janela-chat" role="dialog" aria-label="Chat">
      {#if atual}
        <Conversa amigo={atual} compacto voltar={() => (par = null)} sair={(b) => sair(atual, b)} />
        <button class="sutil fechar fechar-sobre" onclick={fechar} aria-label="Fechar o chat">✕</button>
      {:else}
        <header>
          <h2>Chat</h2>
          <button class="sutil fechar" onclick={fechar} aria-label="Fechar o chat">✕</button>
        </header>
        <div class="corpo">
          {#if pedidosRecebidos().length}
            <a class="pedidos" href="#/amigos" onclick={fechar}>{pedidosRecebidos().length === 1 ? '1 pedido de amizade' : `${pedidosRecebidos().length} pedidos de amizade`} esperando →</a>
          {/if}
          <h3>Conversas</h3>
          {#if !aceitos().length}
            <p class="mudo pequeno">Nenhum amigo ainda. <a href="#/amigos" onclick={fechar}>Adicione em Amigos</a> ou pelo perfil de alguém da sua mesa.</p>
          {:else}
            <ul class="lista">
              {#each aceitos() as a (a.par)}
                <li>
                  <button class="amigo" onclick={() => (par = a.par)}>
                    <Avatar usuario={a.usuario} nome={a.nome} cor={a.cor} versao={a.avatar} tamanho={32} />
                    <span class="quem">
                      <span class="topo"><strong>{a.nome}</strong>{#if a.ultima}<span class="mudo pequeno">{quando(a.ultima.quando)}</span>{/if}</span>
                      <span class="resumo pequeno" class:mudo={!a.naoLida}>{a.ultima ? `${a.ultima.minha ? 'Você: ' : ''}${a.ultima.resumo}` : 'Comece a conversa'}</span>
                    </span>
                    {#if a.naoLida}<span class="nao-lida" aria-label="mensagem nova"></span>{/if}
                  </button>
                </li>
              {/each}
            </ul>
          {/if}
          {#if estado.mesas.length}
            <h3>Chat das mesas</h3>
            <ul class="lista mesas">
              {#each estado.mesas as m (m.id)}
                <li><a href="#/mesa/{m.id}" onclick={fechar}>{m.nome} <span class="mudo pequeno">{m.souMestre ? 'mestre' : ''}</span></a></li>
              {/each}
            </ul>
          {/if}
        </div>
        <footer><a href="#/amigos" onclick={fechar}>Abrir Amigos</a></footer>
      {/if}
    </div>
  {/if}
{/if}

<style>
  .abrir-chat {
    position: fixed; z-index: 40;
    right: max(1rem, env(safe-area-inset-right)); bottom: calc(max(1rem, env(safe-area-inset-bottom)) + 3.4rem);
    display: inline-flex; align-items: center; gap: 0.45rem; padding: 0.55rem 0.95rem;
    border-radius: 999px; border: 1px solid var(--forte);
    background: var(--forte); color: var(--sobre-forte); font-weight: 600;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.22);
  }
  .abrir-chat:hover { background: var(--forte-hover); }
  .contador { display: inline-grid; place-items: center; min-width: 1.2rem; height: 1.2rem; padding: 0 0.3rem; border-radius: 999px;
              background: var(--perigo); color: #fff; font-size: 0.72rem; font-weight: 700; }
  .janela-chat {
    position: fixed; z-index: 45;
    right: max(0.75rem, env(safe-area-inset-right)); bottom: max(0.75rem, env(safe-area-inset-bottom));
    width: min(24rem, calc(100vw - 1.5rem)); height: min(36rem, calc(100dvh - 6rem));
    display: grid; grid-template-rows: auto minmax(0, 1fr) auto; overflow: hidden;
    background: var(--papel); border: 1px solid var(--linha); border-radius: calc(var(--raio) * 2);
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.28);
  }
  .janela-chat:has(> :global(.conversa)) { grid-template-rows: minmax(0, 1fr); }
  header { display: flex; justify-content: space-between; align-items: center; padding: 0.6rem 0.9rem; border-bottom: 1px solid var(--linha); }
  header h2 { margin: 0; font-size: 1.05rem; }
  .fechar { padding: 0.2rem 0.55rem; }
  .fechar-sobre { position: absolute; top: 0.55rem; right: 0.5rem; z-index: 2; }
  .janela-chat :global(.conversa .mais) { margin-right: 2.2rem; }
  .corpo { overflow-y: auto; padding: 0.4rem 0.6rem 0.75rem; }
  h3 { font-size: 0.85rem; color: var(--tinta-2); margin: 0.75rem 0.3rem 0.3rem; }
  .pedidos { display: block; margin: 0.4rem 0.3rem 0; font-weight: 700; color: var(--acento); }
  .lista { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.1rem; }
  .amigo { all: unset; box-sizing: border-box; width: 100%; display: flex; gap: 0.6rem; align-items: center; padding: 0.45rem 0.4rem;
           border-radius: var(--raio); cursor: pointer; }
  .amigo:hover, .amigo:focus-visible { background: var(--zebra); }
  .amigo:focus-visible { outline: 2px solid var(--acento); }
  .quem { flex: 1; min-width: 0; display: grid; }
  .topo { display: flex; justify-content: space-between; gap: 0.5rem; }
  .resumo { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .resumo:not(.mudo) { font-weight: 700; }
  .nao-lida { width: 10px; height: 10px; border-radius: 50%; background: var(--acento); flex: none; }
  .mesas a { display: block; padding: 0.4rem; border-radius: var(--raio); color: inherit; text-decoration: none; }
  .mesas a:hover { background: var(--zebra); }
  footer { border-top: 1px solid var(--linha); padding: 0.5rem 0.9rem; font-size: 0.9rem; }
</style>

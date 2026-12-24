<script lang="ts">
  // Uma imagem do chat da mesa: miniatura na mensagem; um toque abre grande. O arquivo é baixado
  // uma vez (estado.imagemDoChat guarda em memória) e só quando a mensagem aparece na tela.
  import { estado } from '../lib/estado.svelte'
  import type { ImagemMensagem } from '../lib/anexos'

  let { mesa, imagem, autor }: { mesa: string; imagem: ImagemMensagem; autor: string } = $props()

  let url = $state('')
  let erro = $state('')
  let aberta = $state(false)
  let caixa = $state<HTMLElement>()
  let dialogo = $state<HTMLDialogElement>()
  const nome = $derived(imagem.tipo === 'image/gif' ? `GIF de ${autor}` : `Imagem de ${autor}`)

  // só baixa quando a miniatura chega perto da tela
  $effect(() => {
    if (!caixa || url || erro) return
    const carregar = () => estado.imagemDoChat(mesa, imagem.id).then((u) => (url = u)).catch((e) => (erro = (e as Error).message || 'Não carregou.'))
    if (typeof IntersectionObserver === 'undefined') { carregar(); return }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); carregar() } }, { rootMargin: '200px' })
    io.observe(caixa)
    return () => io.disconnect()
  })
  $effect(() => {
    if (aberta && dialogo && !dialogo.open) dialogo.showModal()
  })
  function fechar() { aberta = false; dialogo?.close() }
</script>

<button type="button" class="miniatura" bind:this={caixa} style="aspect-ratio: {imagem.largura} / {imagem.altura}"
        onclick={() => url && (aberta = true)} disabled={!url} aria-label="{nome}: abrir grande">
  {#if url}
    <img src={url} alt={nome} width={imagem.largura} height={imagem.altura} />
  {:else if erro}
    <span class="pequeno mudo">{erro}</span>
  {:else}
    <span class="pequeno mudo">Carregando…</span>
  {/if}
</button>

{#if aberta}
  <dialog bind:this={dialogo} class="grande" aria-label={nome} onclose={() => (aberta = false)}
          onclick={(e) => { if (e.target === dialogo) fechar() }}>
    <img src={url} alt={nome} />
    <div class="barra">
      <a href={url} download="sarp-{imagem.id}.{imagem.tipo.split('/')[1]}" class="botao">Baixar</a>
      <button type="button" class="primario" onclick={fechar}>Fechar</button>
    </div>
  </dialog>
{/if}

<style>
  .miniatura {
    display: block; padding: 0; border: 1px solid var(--linha); border-radius: var(--raio); overflow: hidden;
    background: var(--fundo); cursor: zoom-in; max-width: min(100%, 15rem); max-height: 12rem; width: 100%;
    display: grid; place-items: center;
  }
  .miniatura:disabled { cursor: default; }
  .miniatura img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .grande {
    max-width: min(96vw, 1400px); max-height: 94dvh; padding: 0.5rem; border: none; border-radius: var(--raio);
    background: var(--papel); color: var(--tinta);
  }
  .grande::backdrop { background: rgba(0, 0, 0, 0.75); }
  .grande img { display: block; max-width: 100%; max-height: calc(94dvh - 4rem); margin: 0 auto; object-fit: contain; }
  .barra { display: flex; justify-content: flex-end; gap: 0.5rem; margin-top: 0.5rem; }
  .botao { display: inline-flex; align-items: center; padding: 0.4rem 0.8rem; border: 1px solid var(--linha); border-radius: var(--raio);
           color: var(--tinta); text-decoration: none; }
</style>

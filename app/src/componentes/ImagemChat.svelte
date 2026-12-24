<script lang="ts">
  // Uma imagem do chat da mesa: miniatura na mensagem; um toque abre grande. O arquivo é baixado
  // uma vez (estado.imagemDoChat guarda em memória) e só quando a mensagem aparece na tela.
  import { estado } from '../lib/estado.svelte'
  import type { ImagemMensagem } from '../lib/anexos'
  import VerImagem from './VerImagem.svelte'

  let { mesa, imagem, autor }: { mesa: string; imagem: ImagemMensagem; autor: string } = $props()

  let url = $state('')
  let erro = $state('')
  let aberta = $state(false)
  let caixa = $state<HTMLElement>()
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
  <VerImagem src={url} titulo={nome} baixar="sarp-{imagem.id}.{imagem.tipo.split('/')[1]}" fechar={() => (aberta = false)} />
{/if}

<style>
  .miniatura {
    display: block; padding: 0; border: 1px solid var(--linha); border-radius: var(--raio); overflow: hidden;
    background: var(--fundo); cursor: zoom-in; max-width: min(100%, 15rem); max-height: 12rem; width: 100%;
    display: grid; place-items: center;
  }
  .miniatura:disabled { cursor: default; }
  .miniatura img { width: 100%; height: 100%; object-fit: cover; display: block; }
</style>

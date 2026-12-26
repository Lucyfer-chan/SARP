<script lang="ts">
  // Uma imagem do chat da mesa: miniatura na mensagem; um toque abre grande. O arquivo é baixado
  // uma vez (estado.imagemDoChat guarda em memória) e só quando a mensagem aparece na tela.
  // As imagens ficam 30 dias na nuvem; o Mestre pode fixar uma para ela ficar guardada.
  import { estado } from '../lib/estado.svelte'
  import { diasRestantes, type ImagemMensagem } from '../lib/anexos'
  import VerImagem from './VerImagem.svelte'

  let { mesa, imagem, autor, souMestre = false }: { mesa: string; imagem: ImagemMensagem; autor: string; souMestre?: boolean } = $props()

  let url = $state('')
  let quando = $state(0)
  let fixa = $state(false)
  let fixando = $state(false)
  let erroFixar = $state('')
  const dias = $derived(diasRestantes(quando))
  async function alternarFixa() {
    fixando = true; erroFixar = ''
    try { await estado.fixarImagem(mesa, imagem.id, !fixa); fixa = !fixa }
    catch (e) { erroFixar = (e as Error).message || 'Não deu certo.' }
    finally { fixando = false }
  }
  let erro = $state('')
  let aberta = $state(false)
  let caixa = $state<HTMLElement>()
  const nome = $derived(imagem.tipo === 'image/gif' ? `GIF de ${autor}` : `Imagem de ${autor}`)

  // só baixa quando a miniatura chega perto da tela
  $effect(() => {
    if (!caixa || url || erro) return
    const carregar = () => estado.imagemDoChat(mesa, imagem.id).then((r) => { url = r.url; quando = r.quando; fixa = r.fixa }).catch((e) => (erro = (e as Error).message || 'Não carregou.'))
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
  <VerImagem src={url} titulo={nome} baixar="sarp-{imagem.id}.{imagem.tipo.split('/')[1]}" fechar={() => (aberta = false)}>
    {#snippet extra()}
      <span class="pequeno mudo validade">
        {#if erroFixar}{erroFixar}
        {:else if fixa}Fixada pelo mestre: fica guardada.
        {:else if quando}{dias === 0 ? 'Sai da nuvem hoje.' : `Fica na nuvem por mais ${dias} dia${dias > 1 ? 's' : ''}.`}{/if}
      </span>
      {#if souMestre}
        <button type="button" onclick={alternarFixa} disabled={fixando}>{fixa ? 'Desafixar' : 'Fixar'}</button>
      {/if}
    {/snippet}
  </VerImagem>
{/if}

<style>
  .miniatura {
    display: block; padding: 0; border: 1px solid var(--linha); border-radius: var(--raio); overflow: hidden;
    background: var(--fundo); cursor: zoom-in; max-width: min(100%, 15rem); max-height: 12rem; width: 100%;
    display: grid; place-items: center;
  }
  .miniatura:disabled { cursor: default; }
  .validade { margin-right: 0.25rem; }
  .miniatura img { width: 100%; height: 100%; object-fit: cover; display: block; }
</style>

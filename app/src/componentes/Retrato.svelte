<script lang="ts">
  // O retrato do personagem (ficha.retrato), ou as iniciais do nome num quadrado de cantos redondos.
  // Com "ampliar", um toque abre a imagem grande: a original (sem recorte), se houver; senão, o recorte.
  // "ampliar" também pode ser uma função que busca a original só na hora (ex.: a de um token do mapa).
  import VerImagem from './VerImagem.svelte'

  let { src = null, nome = '', tamanho = 48, ampliar }: {
    src?: string | null; nome?: string; tamanho?: number
    ampliar?: string | null | boolean | (() => Promise<string | null>)
  } = $props()
  const iniciais = $derived(nome.trim().split(/\s+/).slice(0, 2).map((x) => x[0]?.toUpperCase() ?? '').join('') || '?')
  const clicavel = $derived(!!src && ampliar !== undefined && ampliar !== false)

  let grande = $state<string | null>(null)
  let buscando = $state(false)
  async function abrir() {
    if (typeof ampliar === 'function') {
      buscando = true
      try { grande = (await ampliar()) || src } catch { grande = src } finally { buscando = false }
    } else grande = (typeof ampliar === 'string' && ampliar) || src
  }
</script>

{#if clicavel}
  <button type="button" class="retrato clicavel" style:width="{tamanho}px" style:height="{tamanho}px"
          onclick={abrir} disabled={buscando} aria-label="Ver o retrato de {nome || 'personagem'} grande" title="Ver grande">
    <img {src} alt="" />
  </button>
{:else}
  <span class="retrato" style:width="{tamanho}px" style:height="{tamanho}px" style:font-size="{Math.round(tamanho * 0.38)}px">
    {#if src}<img {src} alt="Retrato de {nome || 'personagem'}" />{:else}<span aria-hidden="true">{iniciais}</span>{/if}
  </span>
{/if}
{#if grande}
  <VerImagem src={grande} titulo="Retrato de {nome || 'personagem'}" fechar={() => (grande = null)} />
{/if}

<style>
  .retrato { display: inline-grid; place-items: center; flex: none; overflow: hidden; border-radius: 22%;
             background: var(--linha); color: var(--tinta-2); font-weight: 700; border: 1px solid var(--linha); }
  .clicavel { padding: 0; min-height: 0; cursor: zoom-in; }
  .clicavel:hover { border-color: var(--tinta-2); }
  .clicavel:focus-visible { outline: 2px solid var(--acento); outline-offset: 2px; }
  .clicavel:disabled { cursor: progress; opacity: 0.8; }
  img { width: 100%; height: 100%; object-fit: cover; display: block; }
</style>

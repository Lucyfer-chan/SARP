<script lang="ts">
  // Uma imagem em tamanho grande, numa janela por cima da tela (Esc ou um toque fora fecha).
  // Serve para as imagens do chat e para os retratos (a imagem original, sem recorte).
  let { src, titulo, baixar, fechar }: {
    src: string; titulo: string
    /** nome do arquivo para o botão Baixar (sem ele, não há botão) */
    baixar?: string
    fechar: () => void
  } = $props()

  let dialogo = $state<HTMLDialogElement>()
  $effect(() => { if (dialogo && !dialogo.open) dialogo.showModal() })
</script>

<dialog bind:this={dialogo} class="grande" aria-label={titulo} onclose={fechar}
        onclick={(e) => { if (e.target === dialogo) dialogo?.close() }}>
  <img {src} alt={titulo} />
  <div class="barra">
    <span class="pequeno mudo legenda">{titulo}</span>
    {#if baixar}<a href={src} download={baixar} class="botao">Baixar</a>{/if}
    <button type="button" class="primario" onclick={() => dialogo?.close()}>Fechar</button>
  </div>
</dialog>

<style>
  .grande {
    max-width: min(96vw, 1400px); max-height: 94dvh; padding: 0.5rem; border: none; border-radius: var(--raio);
    background: var(--papel); color: var(--tinta);
  }
  .grande::backdrop { background: rgba(0, 0, 0, 0.75); }
  .grande img { display: block; max-width: 100%; max-height: calc(94dvh - 4rem); margin: 0 auto; object-fit: contain; }
  .barra { display: flex; align-items: center; justify-content: flex-end; gap: 0.5rem; margin-top: 0.5rem; }
  .legenda { margin-right: auto; overflow-wrap: anywhere; }
  .botao { display: inline-flex; align-items: center; padding: 0.4rem 0.8rem; border: 1px solid var(--linha); border-radius: var(--raio);
           color: var(--tinta); text-decoration: none; }
</style>

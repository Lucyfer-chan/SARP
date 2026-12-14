<script lang="ts">
  // O retrato do personagem (ficha.retrato), ou as iniciais do nome num quadrado de cantos redondos.
  let { src = null, nome = '', tamanho = 48 }: { src?: string | null; nome?: string; tamanho?: number } = $props()
  const iniciais = $derived(nome.trim().split(/\s+/).slice(0, 2).map((x) => x[0]?.toUpperCase() ?? '').join('') || '?')
</script>

<span class="retrato" style:width="{tamanho}px" style:height="{tamanho}px" style:font-size="{Math.round(tamanho * 0.38)}px">
  {#if src}<img {src} alt="Retrato de {nome || 'personagem'}" />{:else}<span aria-hidden="true">{iniciais}</span>{/if}
</span>

<style>
  .retrato { display: inline-grid; place-items: center; flex: none; overflow: hidden; border-radius: 22%;
             background: var(--linha); color: var(--tinta-2); font-weight: 700; border: 1px solid var(--linha); }
  img { width: 100%; height: 100%; object-fit: cover; display: block; }
</style>

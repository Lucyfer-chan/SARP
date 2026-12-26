<script lang="ts">
  // Os itens em destaque de um perfil: cartões com o tipo, o nome e o detalhe; com link para a
  // Oficina quando o item está publicado lá.
  import { NOME_DESTAQUE, type Destaque } from '../lib/perfil'

  let { destaques }: { destaques: Destaque[] } = $props()
  const ICONE: Record<Destaque['tipo'], string> = {
    personagem: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 8c0-3.3 3.1-6 7-6s7 2.7 7 6',
    mapa: 'M4 6l5-2 6 2 5-2v14l-5 2-6-2-5 2zM9 4v14M15 6v14',
    sistema: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11',
    modulo: 'M4 8l8-4 8 4-8 4zM4 12l8 4 8-4M4 16l8 4 8-4',
  }
</script>

<ul class="destaques">
  {#each destaques as d (d.origem)}
    <li>
      <svelte:element this={d.oficina ? 'a' : 'div'} class="item tipo-{d.tipo}" href={d.oficina ? `#/oficina/item/${d.oficina}` : undefined}>
        {#if d.imagem}<img class="retrato" src={d.imagem} alt="" width="56" height="56" />{:else}<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d={ICONE[d.tipo]} fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" /></svg>{/if}
        <span class="texto">
          <span class="tipo">{NOME_DESTAQUE[d.tipo]}</span>
          <strong>{d.titulo}</strong>
          {#if d.detalhe}<span class="mudo pequeno">{d.detalhe}</span>{/if}
          {#if d.oficina}<span class="oficina pequeno">Ver na Oficina</span>{/if}
        </span>
      </svelte:element>
    </li>
  {/each}
</ul>

<style>
  .destaques { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr)); gap: 0.6rem; }
  .item { height: 100%; box-sizing: border-box; display: flex; gap: 0.7rem; align-items: flex-start; padding: 0.75rem 0.85rem;
          border: 1px solid var(--linha); border-radius: var(--raio); background: var(--papel); color: var(--tinta); text-decoration: none; }
  a.item:hover { border-color: var(--acento); }
  a.item:focus-visible { outline: 2px solid var(--acento); outline-offset: 2px; }
  .retrato { flex: none; width: 56px; height: 56px; border-radius: var(--raio); object-fit: cover; border: 1px solid var(--linha); }
  svg { flex: none; color: var(--acento); margin-top: 0.1rem; }
  .texto { display: grid; gap: 0.1rem; min-width: 0; }
  .texto strong { overflow-wrap: anywhere; }
  .tipo { font-size: 0.78rem; color: var(--tinta-2); }
  .oficina { color: var(--acento); font-weight: 600; margin-top: 0.15rem; }
</style>

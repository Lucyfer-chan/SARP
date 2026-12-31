<script lang="ts">
  // O que está tirando pontos da ficha, por fonte (ex.: a armadura), acima da tabela de testes.
  import { penalidades, type Linha } from '../lib/motor/ficha'
  let { linhas }: { linhas: Linha[] } = $props()
  const lista = $derived(penalidades(linhas))
</script>

{#if lista.length}
  <section aria-label="Penalidades">
    <strong>Penalidades</strong>
    <ul>
      {#each lista as p (p.de)}
        <li><strong>{p.de}:</strong> {p.em.map((x) => `${x.nome} −${-x.valor}`).join(', ')}</li>
      {/each}
    </ul>
    <p class="pequeno mudo">Toque no número da coluna Outros para ver tudo o que soma em cada teste.</p>
  </section>
{/if}

<style>
  section { padding: 0.75rem 1rem; margin: 0.5rem 0; border: 1px solid var(--linha); border-radius: var(--raio); background: var(--papel); }
  ul { margin: 0.35rem 0; padding-left: 1.1rem; }
  p { margin: 0; }
</style>

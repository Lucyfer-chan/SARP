<script lang="ts">
  // Novidades: o que mudou em cada versão do SARP (app/NOVIDADES.md). Abrir a página marca tudo como visto.
  import { emHtml, marcarVistas, novidades } from '../lib/novidades.svelte'
  import { ehNativo } from '../lib/plataforma'

  const versaoDoApp = __VERSAO__
  $effect(() => { marcarVistas() })
</script>

<header>
  <h1>Novidades</h1>
  <p class="mudo">O que mudou em cada versão. Você está na versão <strong>{versaoDoApp}</strong>{ehNativo ? ' (app instalado)' : ''}. Algo deu errado? <a href="#/relatar">Relate um problema</a>.</p>
</header>

{#each novidades as v, i (v.versao)}
  <article class="versao" class:atual={v.versao === versaoDoApp} aria-labelledby="v-{v.versao}">
    <div class="cabeca">
      <h2 id="v-{v.versao}">Versão {v.versao}</h2>
      {#if v.data}<span class="mudo pequeno">{v.data}</span>{/if}
      {#if v.versao === versaoDoApp}<span class="etiqueta">a sua</span>{:else if i === 0}<span class="etiqueta nova">mais nova</span>{/if}
    </div>
    {#if v.resumo}<p class="resumo">{v.resumo}</p>{/if}
    {#if v.itens.length}
      <ul>
        {#each v.itens as it, j (j)}<li>{@html emHtml(it)}</li>{/each}
      </ul>
    {/if}
  </article>
{/each}

<p class="pequeno mudo rodape">
  Os instaladores de cada versão ficam em
  <a href="https://github.com/Lucyfer-chan/SARP/releases" target="_blank" rel="noopener">Releases</a>{ehNativo ? '' : '; o site se atualiza sozinho'}.
</p>

<style>
  header { padding: 1.25rem 0 0.5rem; }
  header h1 { margin: 0 0 0.25rem; }
  header p { margin: 0; }
  .versao { background: var(--papel); border: 1px solid var(--linha); border-radius: var(--raio); padding: 0.9rem 1.1rem; margin-top: 0.9rem; max-width: 52rem; }
  .versao.atual { border-left: 6px solid var(--forte); }
  .cabeca { display: flex; align-items: baseline; gap: 0.6rem; flex-wrap: wrap; }
  h2 { margin: 0; font-size: 1.15rem; }
  .etiqueta { font-size: 0.75rem; padding: 0.05rem 0.45rem; border: 1px solid var(--linha); border-radius: 999px; color: var(--tinta-2); }
  .etiqueta.nova { border-color: var(--acento); color: var(--acento); }
  .resumo { margin: 0.35rem 0 0; font-weight: 600; }
  ul { margin: 0.5rem 0 0; padding-left: 1.2rem; display: grid; gap: 0.35rem; line-height: 1.5; }
  li :global(code) { font-size: 0.9em; }
  .rodape { margin-top: 1.25rem; }
</style>

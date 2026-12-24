<script lang="ts">
  // Aviso de versão nova nos apps instalados (desktop e Android), no topo da tela.
  import { adiarAtualizacao, atualizador, instalarAtualizacao, lerNotas } from '../lib/atualizador.svelte'
  import { emHtml } from '../lib/novidades.svelte'

  const nova = $derived(atualizador.nova)
  const notas = $derived(nova ? lerNotas(nova.notas) : { resumo: '', itens: [] })
  const ocupado = $derived(atualizador.fase === 'baixando' || atualizador.fase === 'instalando')
</script>

{#if nova}
  <div class="aviso" role="status">
    <div class="linha">
      <span>
        {#if atualizador.fase === 'baixando'}
          Baixando a versão {nova.versao}{atualizador.progresso !== null ? ` (${atualizador.progresso}%)` : ''}…
        {:else if atualizador.fase === 'instalando'}
          Instalando a versão {nova.versao}. O SARP vai fechar e abrir de novo.
        {:else if atualizador.fase === 'erro'}
          A versão {nova.versao} não foi instalada: {atualizador.erro}
        {:else}
          <strong>Versão {nova.versao} disponível.</strong>
          {nova.modo === 'instalar' ? 'O SARP baixa, instala e abre de novo.' : 'Baixe o instalador novo e abra para atualizar.'}
        {/if}
      </span>
      {#if ocupado}
        <!-- baixando ou instalando: nada a clicar -->
      {:else if nova.modo === 'instalar'}
        <button class="primario" onclick={instalarAtualizacao}>
          {atualizador.fase === 'erro' ? 'Tentar de novo' : 'Atualizar'}
        </button>
      {:else}
        <a class="botao" href={nova.url} target="_blank" rel="noopener">Baixar</a>
      {/if}
      {#if !ocupado}<button onclick={adiarAtualizacao}>Depois</button>{/if}
    </div>
    {#if (notas.resumo || notas.itens.length) && !ocupado}
      <details>
        <summary>O que mudou</summary>
        {#if notas.resumo}<p>{notas.resumo}</p>{/if}
        {#if notas.itens.length}
          <ul>{#each notas.itens as item}<li>{@html emHtml(item)}</li>{/each}</ul>
        {/if}
      </details>
    {/if}
    {#if atualizador.fase === 'baixando' && atualizador.progresso !== null}
      <progress max="100" value={atualizador.progresso}></progress>
    {/if}
  </div>
{/if}

<style>
  .aviso {
    position: sticky; top: 0; z-index: 50;
    padding: 0.5rem max(1rem, env(safe-area-inset-left));
    padding-top: max(0.5rem, env(safe-area-inset-top));
    background: var(--papel); border-bottom: 1px solid var(--linha);
  }
  .linha { display: flex; gap: 0.75rem; align-items: center; justify-content: center; flex-wrap: wrap; }
  .botao {
    display: inline-flex; align-items: center; min-height: 2.5rem; padding: 0.5rem 0.9rem;
    border-radius: var(--raio); text-decoration: none;
    background: var(--forte); color: var(--sobre-forte); border: 1px solid var(--forte);
  }
  .botao:hover { background: var(--forte-hover); }
  details { max-width: 640px; margin: 0.4rem auto 0; max-height: 45vh; overflow-y: auto; }
  summary { cursor: pointer; text-align: center; color: var(--tinta-2); }
  details p { margin: 0.5rem 0 0.25rem; }
  ul { margin: 0.25rem 0 0.25rem; padding-left: 1.25rem; }
  li { margin: 0.2rem 0; }
  progress { accent-color: var(--acento); display: block; width: min(360px, 100%); margin: 0.4rem auto 0; }
</style>

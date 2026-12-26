<script lang="ts">
  // Dois botões, Lista e Grade, que mudam como a tela mostra os itens (lib/exibicao).
  import { exibicao, mudarExibicao, type Modo, type TelaExibicao } from '../lib/exibicao.svelte'

  let { tela }: { tela: TelaExibicao } = $props()
  const MODOS: { id: Modo; nome: string; icone: string }[] = [
    { id: 'lista', nome: 'Lista', icone: 'M4 6h16M4 12h16M4 18h16' },
    { id: 'grade', nome: 'Grade', icone: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z' },
  ]
</script>

<div class="alternar" role="radiogroup" aria-label="Exibir em">
  {#each MODOS as m (m.id)}
    <button type="button" role="radio" aria-checked={exibicao[tela] === m.id} class:ativo={exibicao[tela] === m.id}
            onclick={() => mudarExibicao(tela, m.id)} aria-label={m.nome} title="Exibir em {m.nome.toLowerCase()}">
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d={m.icone} fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" /></svg>
      <span>{m.nome}</span>
    </button>
  {/each}
</div>

<style>
  .alternar { display: inline-flex; border: 1px solid var(--linha); border-radius: var(--raio); overflow: hidden; background: var(--papel); flex: none; }
  button { display: inline-flex; align-items: center; gap: 0.35rem; border: 0; border-radius: 0; background: transparent; color: var(--tinta-2);
           padding: 0.3rem 0.65rem; min-height: 2rem; font-size: 0.85rem; }
  button + button { border-left: 1px solid var(--linha); }
  button.ativo { background: var(--forte); color: var(--sobre-forte); }
  button:focus-visible { outline: 2px solid var(--acento); outline-offset: -2px; }
  @media (max-width: 420px) { button span { display: none; } button { padding: 0.3rem 0.55rem; } }
</style>

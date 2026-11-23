<script lang="ts">
  // A "régua": os 20 resultados do d20 para um nível, pintados pelo grau.
  // É a coluna da Tabela de Acerto da planilha, deitada.
  import { grau, nomeGrau } from '../lib/motor/acerto'
  import type { Sistema } from '../lib/motor/tipos'

  let { sistema, nivel, destaque = null }: { sistema: Sistema; nivel: number; destaque?: number | null } = $props()
  const celulas = $derived(Array.from({ length: 20 }, (_, i) => ({ d: i + 1, g: grau(sistema, nivel, i + 1) })))
</script>

<div class="regua" role="img"
     aria-label={`Nível ${nivel}: ` + celulas.filter((c, i) => i === 0 || c.g !== celulas[i - 1].g)
       .map((c) => `${nomeGrau(sistema, c.g)} a partir de ${c.d}`).join(', ')}>
  {#each celulas as c (c.d)}
    <span class="c g-{c.g}" class:alvo={destaque === c.d}>{c.d}</span>
  {/each}
</div>

<style>
  .regua {
    display: grid;
    grid-template-columns: repeat(20, 1fr);
    gap: 1px;
    border-radius: 3px;
    overflow: hidden;
    min-width: 0;
  }
  .c {
    height: 1.4rem;
    font-size: 0.68rem;
    display: grid;
    place-items: center;
    color: rgba(255, 255, 255, 0.85);
    user-select: none;
  }
  .g-catastrofica { background: var(--g-catastrofica); }
  .g-falha { background: var(--g-falha); color: rgba(27, 36, 48, 0.55); }
  .g-parcial { background: var(--g-parcial); color: rgba(27, 36, 48, 0.7); }
  .g-moderado { background: var(--g-moderado); }
  .g-sucesso { background: var(--g-sucesso); }
  .g-excepcional { background: var(--g-excepcional); }
  .g-critico { background: var(--g-critico); }
  .alvo {
    outline: 3px solid var(--tinta);
    outline-offset: -3px;
    font-weight: 700;
    color: #fff;
    box-shadow: inset 0 0 0 5px #fff;
  }
  @media (max-width: 520px) {
    .c { font-size: 0; height: 0.9rem; }
    .alvo { font-size: 0.6rem; box-shadow: inset 0 0 0 2px #fff; }
  }
</style>

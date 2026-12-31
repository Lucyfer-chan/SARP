<script lang="ts">
  // Os personagens da mesa como os jogadores os veem: retrato, nome, estado e, se o Mestre deixar, os números.
  import type { Pessoa } from '../lib/estado.svelte'
  import { ESTADOS, type Resumo } from '../lib/resumos'
  import LinkPerfil from './LinkPerfil.svelte'
  import Retrato from './Retrato.svelte'

  let { resumos, pessoa, vez, rota }: { resumos: Resumo[]; pessoa: (u: string) => Pessoa; vez?: string
    /** onde abrir a ficha pelo nome (só a do próprio jogador) */
    rota?: (chave: string) => string | undefined } = $props()
  const pc = (a: number, b: number) => (b > 0 ? Math.min(100, (a / b) * 100) : 0)
  const n = (x: number) => x.toLocaleString('pt-BR', { maximumFractionDigits: 1 })
</script>

<section class="resumos" aria-label="Personagens da mesa">
  <h2>Personagens</h2>
  <ul>
    {#each resumos as r (r.id)}
      <li class="painel" class:vez={vez === r.id.replace('~', '/')}>
        <div class="cab">
          <Retrato src={r.retrato} nome={r.nome} tamanho={48} ampliar={true} />
          <div>
            <strong>{#if rota?.(r.id.replace('~', '/'))}<a class="nome" href={rota(r.id.replace('~', '/'))}>{r.nome}</a>{:else}{r.nome}{/if}</strong>
            <p class="pequeno mudo">{#if r.npc}NPC{:else}<LinkPerfil usuario={r.dono} nome={pessoa(r.dono).nome ?? r.dono} foto={false} />{r.origem ? ` · ${r.origem}` : ''}{/if}</p>
          </div>
          <span class="estado e-{r.estado}">{ESTADOS[r.estado] ?? r.estado}</span>
        </div>
        {#if r.saude}
          <dl>
            {#each r.saude as m (m.nome)}
              <div><dt>{m.nome}</dt><dd>{n(m.atual)}/{n(m.base)}</dd><span class="barra" aria-hidden="true"><span style="width: {pc(m.atual, m.base)}%"></span></span></div>
            {/each}
            {#if r.energia}
              <div class="energia"><dt>Energia</dt><dd>{n(r.energia.atual)}/{n(r.energia.maxima)}</dd><span class="barra" aria-hidden="true"><span style="width: {pc(r.energia.atual, r.energia.maxima)}%"></span></span></div>
            {/if}
          </dl>
        {/if}
      </li>
    {/each}
  </ul>
</section>

<style>
  .resumos { margin-bottom: 0.75rem; }
  h2 { margin: 0 0 0.4rem; font-size: 1.05rem; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 19rem), 1fr)); gap: 0.6rem; align-items: start; }
  li { display: grid; gap: 0.6rem; padding: 0.6rem 0.75rem; }
  li.vez { border-color: var(--acento); }
  .cab { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 0.6rem; align-items: center; }
  .cab strong { overflow-wrap: anywhere; }
  .cab p { margin: 0; }
  .nome { color: inherit; text-decoration: none; }
  .nome:hover { text-decoration: underline; }
  .estado { font-size: 0.85rem; font-weight: 700; padding: 0.15rem 0.55rem; border: 1px solid var(--linha); border-radius: 999px; }
  .e-ferido { border-color: var(--g-parcial); }
  .e-grave, .e-inconsciente, .e-morrendo, .e-morto { border-color: var(--perigo); color: var(--perigo); }
  dl { margin: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 0.35rem 0.9rem; font-size: 0.85rem; }
  dl div { display: grid; grid-template-columns: minmax(0, 1fr) auto; column-gap: 0.4rem; }
  dt { color: var(--tinta-2); }
  dd { margin: 0; font-variant-numeric: tabular-nums; }
  .energia { grid-column: 1 / -1; }
  .barra { grid-column: 1 / -1; height: 0.3rem; background: var(--g-falha); border-radius: 2px; overflow: hidden; }
  .barra span { display: block; height: 100%; background: var(--g-moderado); }
  .energia .barra span { background: var(--g-sucesso); }
</style>

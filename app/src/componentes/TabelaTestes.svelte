<script lang="ts">
  // Tabela de atributos ou perícias: Nome | Valor | Bônus | Total | régua.
  // O valor é a base do sistema mais os pontos do jogador (a ficha guarda os pontos).
  // Tocar no total abre a rolagem.
  import type { Linha } from '../lib/motor/ficha'
  import type { Sistema } from '../lib/motor/tipos'
  import Regua from './Regua.svelte'

  let { sistema, linhas, mudarEntrada, mudarBonus, rolar, rotuloExtra = 'Espécie', verRegra }: {
    sistema: Sistema
    linhas: Linha[]
    mudarEntrada: (id: string, v: number) => void
    mudarBonus: (id: string, v: number) => void
    rolar: (l: Linha) => void
    rotuloExtra?: string
    /** com ele, o nome vira um botão que abre a regra no livro */
    verRegra?: (nome: string) => void
  } = $props()

  const num = (e: Event) => {
    const v = parseInt((e.currentTarget as HTMLInputElement).value, 10)
    return Number.isFinite(v) ? v : 0
  }
  const temExtra = $derived(linhas.some((l) => l.extra !== 0))
</script>

<div class="tabela" class:com-extra={temExtra}>
  <div class="cab mudo pequeno" aria-hidden="true">
    <span class="nome"></span><span class="entrada">Valor</span><span class="bonus">Bônus</span>
    {#if temExtra}<span class="extra">{rotuloExtra}</span>{/if}
    <span class="total-cab">Total</span><span class="regua cab-regua">Resultado do d20, de 1 a 20</span>
  </div>
  {#each linhas as l (l.id)}
    <div class="linha">
      <span class="nome" title={l.teto !== undefined ? `Teto ${l.teto}` : undefined}>{#if verRegra}<button type="button" class="regra" onclick={() => verRegra(l.nome)}
          aria-label="{l.nome}: ver a regra no livro">{l.nome}</button>{:else}{l.nome}{/if}
        {#each l.condicionais ?? [] as c}
          <span class="cond pequeno mudo" title={c.condicao}>+{c.valor} ({c.nome})</span>
        {/each}
        {#if l.evoluido}<span class="cond pequeno mudo" title="Ganho depois da criação (aba Evolução); já está no total">{l.evoluido > 0 ? '+' : ''}{l.evoluido} de evolução</span>{/if}
        {#if l.aviso}<span class="erro pequeno">{l.aviso}</span>{/if}
      </span>
      <input class="entrada" type="number" inputmode="numeric" min={l.valor - l.entrada} max="100" value={l.valor}
             aria-label="Valor de {l.nome}" onchange={(e) => mudarEntrada(l.id, num(e) - (l.valor - l.entrada))} />
      <input class="bonus" type="number" inputmode="numeric" value={l.bonus}
             aria-label="Bônus em {l.nome}" onchange={(e) => mudarBonus(l.id, num(e))} />
      {#if temExtra}<span class="extra mudo">{l.extra > 0 ? '+' : ''}{l.extra || ''}</span>{/if}
      <button class="total" onclick={() => rolar(l)} aria-label="Rolar {l.nome}, nível {l.total}">{l.total}</button>
      <div class="regua"><Regua {sistema} nivel={l.total} /></div>
    </div>
  {/each}
</div>

<style>
  .tabela { display: grid; gap: 0.15rem; }
  .cab, .linha {
    display: grid; align-items: center; gap: 0.5rem;
    grid-template-columns: minmax(8rem, 1.2fr) 4.2rem 4.2rem 3.2rem minmax(12rem, 2.4fr);
  }
  .com-extra .cab, .com-extra .linha {
    grid-template-columns: minmax(8rem, 1.2fr) 4.2rem 4.2rem 3.2rem 3.2rem minmax(12rem, 2.4fr);
  }
  .cab { padding: 0 0.5rem; }
  .cab > :not(:first-child) { text-align: right; }
  .cab .cab-regua { text-align: left; }
  .linha { padding: 0.35rem 0.5rem; border-radius: var(--raio); }
  .linha:nth-child(odd) { background: var(--zebra); }
  .nome { font-weight: 700; }
  .cond { display: block; font-weight: 400; line-height: 1.2; cursor: help; }
  .extra { text-align: right; }
  input { min-height: 2.25rem; padding: 0.3rem 0.45rem; }
  .total {
    font-weight: 700; font-size: 1.15rem; min-height: 2.25rem; padding: 0.2rem 0.4rem;
    background: var(--forte); color: var(--sobre-forte); border-color: var(--forte); text-align: center;
  }
  .total:hover { background: var(--forte-hover); }

  .total-cab { text-align: center !important; }
  @media (max-width: 760px) {
    .cab .cab-regua { display: none; }
    .cab, .linha, .com-extra .linha {
      grid-template-columns: 1fr 3.8rem 3.8rem 3.2rem;
      grid-template-areas: 'nome entrada bonus total' 'regua regua regua regua';
      row-gap: 0.35rem;
    }
    .com-extra .cab, .com-extra .linha { grid-template-columns: 1fr 3.6rem 3.6rem 2.4rem 3.2rem;
      grid-template-areas: 'nome entrada bonus extra total' 'regua regua regua regua regua'; }
    .cab { grid-template-areas: 'nome entrada bonus total'; }
    .com-extra .cab { grid-template-areas: 'nome entrada bonus extra total'; }
    .nome { grid-area: nome; }
    .entrada { grid-area: entrada; }
    .bonus { grid-area: bonus; }
    .total-cab { grid-area: total; }
    .regua { grid-area: regua; }
    .total { grid-area: total; }
    .extra { grid-area: extra; }
  }
  .regra { all: unset; cursor: help; text-decoration: underline dotted var(--tinta-2); text-underline-offset: 0.2em; }
  .regra:hover { text-decoration-color: var(--tinta); }
  .regra:focus-visible { outline: 2px solid var(--acento); outline-offset: 2px; border-radius: 2px; }
</style>

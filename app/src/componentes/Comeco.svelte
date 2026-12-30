<script lang="ts">
  // O começo do personagem, na aba Itens: os itens de todos e da origem, e o dinheiro inicial (motor/comeco.ts).
  import { acertarItens, darDinheiro, desfazerDinheiro, dinheiroDoComeco, escolherItem, itensDoComeco, lerDado, moedaDoComeco, rolarDado } from '../lib/motor/comeco'
  import type { Ficha, Sistema } from '../lib/motor/tipos'

  let { sistema, ficha, mudar }: { sistema: Sistema; ficha: Ficha; mudar: (fn: (f: Ficha) => void) => void } = $props()

  const n = (x: number) => x.toLocaleString('pt-BR')
  const nome = (id: string) => sistema.itens?.find((i) => i.id === id)?.nome ?? id
  const itens = $derived(itensDoComeco(sistema, ficha))
  const grupos = $derived([...new Set(itens.map((x) => x.de))].map((de) => [de, itens.filter((x) => x.de === de)] as const))
  const dados = $derived(!!ficha.inicio?.itens)

  const regra = $derived(sistema.moedas?.inicial)
  const dado = $derived(regra ? lerDado(regra.dado) : null)
  const moeda = $derived(moedaDoComeco(sistema) ?? '')
  const recebido = $derived(ficha.inicio?.dinheiro)
  const min = $derived(dado?.n ?? 1), max = $derived(dado ? dado.n * dado.faces : 1)
  /** a origem ou os traços mudaram depois da rolagem: quanto seria agora, com o mesmo dado */
  const agora = $derived(recebido ? dinheiroDoComeco(sistema, ficha, recebido.dado) : null)
  // alguma posição dá dinheiro, e a ficha ainda não tem nenhuma
  const faltaPosicao = $derived(!ficha.ficha.posicao && !!sistema.posicoes?.some((p) => p.dinheiro))
  let digitado = $state<number | null>(null)
  const vale = $derived(digitado !== null && Number.isInteger(digitado) && digitado >= min && digitado <= max)
  const usar = (v: number) => { mudar((f) => darDinheiro(sistema, f, v)); digitado = null }
  // aberta enquanto a ficha nova ainda não recebeu o dinheiro; depois, recolhida
  const aberta = $derived(dados && !!dado && !recebido)
</script>

{#if itens.length || dado}
  <details class="painel" open={aberta}>
    <summary>Começo do personagem</summary>
    {#if itens.length}
      <div class="bloco">
        <h3>Itens iniciais</h3>
        {#each grupos as [de, lista] (de)}
          <p class="linha"><span class="mudo">{de}:</span>
            {#each lista as x, i (x.chave)}{#if x.opcoes.length > 1}<select aria-label="Item à escolha ({de})" value={x.item}
                  onchange={(e) => { const v = e.currentTarget.value; mudar((f) => escolherItem(sistema, f, x.chave, v)) }}>
                  {#each x.opcoes as o (o)}<option value={o}>{nome(o)}</option>{/each}
                </select>{:else}<span>{x.quantidade > 1 ? `${x.quantidade} × ` : ''}{nome(x.item)}{i < lista.length - 1 ? ',' : ''}</span>{/if}
            {/each}</p>
        {/each}
        {#if dados}
          <p class="pequeno mudo">Já estão na ficha. Se você trocar a origem, os itens dela trocam junto.</p>
        {:else}
          <button onclick={() => mudar((f) => acertarItens(sistema, f))}>Pôr na ficha</button>
          <p class="pequeno mudo">O que a ficha já tem não vem em dobro.</p>
        {/if}
      </div>
    {/if}
    {#if dado && regra}
      <div class="bloco">
        <h3>{sistema.moedas?.nome ?? 'Dinheiro'}: valor inicial</h3>
        {#if recebido}
          <p>Recebeu <strong>{n(recebido.total)}</strong> {moeda}, com {recebido.dado} no {regra.dado}.</p>
          {#if agora !== null && agora !== recebido.total}
            <p class="pequeno">Com a origem e os traços de agora, seriam {n(agora)}.</p>
          {/if}
          <div class="botoes">
            {#if agora !== null && agora !== recebido.total}<button onclick={() => usar(recebido.dado)}>Ajustar para {n(agora)}</button>{/if}
            <button class="sutil" onclick={() => mudar((f) => desfazerDinheiro(sistema, f))}>Desfazer</button>
          </div>
        {:else}
          {#if faltaPosicao}<p class="pequeno aviso">Escolha antes {sistema.rotulos?.posicao ? `"${sistema.rotulos.posicao}"` : 'a posição'} na aba Personagem: ela entra na conta.</p>{/if}
          <p>De {n(dinheiroDoComeco(sistema, ficha, min) ?? 0)} a {n(dinheiroDoComeco(sistema, ficha, max) ?? 0)} {moeda}.</p>
          <div class="botoes">
            <button class="primario" onclick={() => usar(rolarDado(regra.dado))}>Rolar {regra.dado}</button>
            <form onsubmit={(e) => { e.preventDefault(); if (vale) usar(digitado!) }}>
              <label class="digitar">ou digite o dado
                <input type="number" inputmode="numeric" {min} {max} bind:value={digitado} /></label>
              <button disabled={!vale}>Usar</button>
            </form>
          </div>
        {/if}
      </div>
    {/if}
  </details>
{/if}

<style>
  details { margin-bottom: 1.5rem; }
  summary { cursor: pointer; font-weight: 700; }
  .bloco { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.5rem; justify-items: start; margin-top: 0.9rem; }
  h3, p { margin: 0; }
  h3 { font-size: 1rem; }
  .linha { display: flex; flex-wrap: wrap; gap: 0.25rem 0.4rem; align-items: center; }
  .linha select { width: auto; max-width: 100%; }
  .botoes, form { display: flex; flex-wrap: wrap; gap: 0.5rem 0.75rem; align-items: center; }
  .digitar { display: inline-flex; gap: 0.5rem; align-items: center; }
  .digitar input { width: 5rem; }
  .aviso { color: var(--perigo); }
</style>

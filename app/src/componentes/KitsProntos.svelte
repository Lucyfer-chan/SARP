<script lang="ts">
  // Kits prontos do cenário: um conjunto de itens com preço fechado, pago com o dinheiro da ficha.
  import { comprarKit, devolverKit, faltaParaKit, itensDoKit, moedaDoKit } from '../lib/motor/comeco'
  import { emMoeda } from '../lib/motor/comercio'
  import type { Ficha, KitPronto, Sistema } from '../lib/motor/tipos'

  let { sistema, ficha, mudar }: { sistema: Sistema; ficha: Ficha; mudar: (fn: (f: Ficha) => void) => void } = $props()

  const n = (x: number) => x.toLocaleString('pt-BR')
  const nome = (id: string) => sistema.itens?.find((i) => i.id === id)?.nome ?? id
  let escolhas = $state<Record<string, string>>({})
  let ultimo = $state<{ kit: KitPronto; escolhas: Record<string, string> } | null>(null)
  function comprar(k: KitPronto) {
    const e = $state.snapshot(escolhas)
    let ok = false
    mudar((f) => { ok = comprarKit(sistema, f, k, e) })
    if (ok) ultimo = { kit: k, escolhas: e }
  }
  function devolver() {
    const u = ultimo
    if (u) mudar((f) => devolverKit(sistema, f, u.kit, u.escolhas))
    ultimo = null
  }
</script>

{#if sistema.kits?.length}
  <details class="kits">
    <summary>Kits prontos ({sistema.kits.length})</summary>
    {#if ultimo}<p class="comprado" role="status">{ultimo.kit.nome} comprado por {n(ultimo.kit.preco)}. <button class="sutil" onclick={devolver}>Desfazer</button></p>{/if}
    <ul>
      {#each sistema.kits as k (k.id)}
        {@const falta = faltaParaKit(sistema, ficha, k)}
        <li>
          <div class="info">
            <p><strong>{k.nome}</strong> <span class="mudo">{emMoeda(sistema, k.preco, moedaDoKit(sistema, k))}</span></p>
            {#if k.descricao}<p class="pequeno">{k.descricao}</p>{/if}
            <p class="pequeno mudo">{itensDoKit(k).filter((x) => x.opcoes.length === 1).map((x) => (x.quantidade > 1 ? `${x.quantidade} × ` : '') + nome(x.item)).join(', ')}</p>
            {#each itensDoKit(k, escolhas).filter((x) => x.opcoes.length > 1) as x (x.chave)}
              <select aria-label="Item à escolha ({k.nome})" value={x.item} onchange={(e) => (escolhas[x.chave] = e.currentTarget.value)}>
                {#each x.opcoes as o (o)}<option value={o}>{nome(o)}</option>{/each}
              </select>
            {/each}
          </div>
          <div class="acao">
            <button aria-label="Comprar o kit {k.nome}" disabled={falta > 0} onclick={() => comprar(k)}>Comprar</button>
            {#if falta > 0}<span class="pequeno mudo">Faltam {n(falta)}</span>{/if}
          </div>
        </li>
      {/each}
    </ul>
  </details>
{/if}

<style>
  summary { cursor: pointer; font-weight: 700; padding: 0.2rem 0; }
  ul { list-style: none; margin: 0.5rem 0 0; padding: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.5rem; }
  li { display: flex; justify-content: space-between; gap: 0.5rem 1rem; align-items: center; background: var(--papel); border: 1px solid var(--linha); border-radius: var(--raio); padding: 0.65rem 0.85rem; }
  p { margin: 0; }
  .info { display: grid; gap: 0.2rem; min-width: 0; }
  .info select { width: auto; max-width: 100%; justify-self: start; }
  .acao { display: grid; gap: 0.2rem; justify-items: end; flex: none; }
  .comprado { margin-top: 0.5rem; }
</style>

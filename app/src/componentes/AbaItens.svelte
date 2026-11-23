<script lang="ts">
  import type { FichaCalc } from '../lib/motor/ficha'
  import type { Ficha, Item, Sistema } from '../lib/motor/tipos'

  let { sistema, ficha, calc, mudar }: {
    sistema: Sistema; ficha: Ficha; calc: FichaCalc; mudar: (fn: (f: Ficha) => void) => void
  } = $props()

  const itens = $derived(new Map((sistema.itens ?? []).map((i) => [i.id, i])))
  const carga = $derived(calc.derivados.find((d) => d.id === 'carga_kg')?.valor ?? 0)
  const equipavel = (it?: Item) => !!it && ['arma', 'armadura', 'escudo'].includes(it.tipo ?? '')
  let novo = $state('')

  const fmt = (n: number) => (Number.isInteger(n) ? n.toString() : n.toFixed(2).replace(/0$/, '').replace('.', ','))

  function resumo(it: Item): string {
    const partes: string[] = []
    if (it.mod_dano !== undefined) partes.push(`Mod ${fmt(it.mod_dano)} (${fmt(sistema.dano.base_por_mod * it.mod_dano)})`)
    if (it.tipo_dano) partes.push(it.tipo_dano)
    if (it.alcance_m !== undefined) partes.push(`alcance ${fmt(it.alcance_m)} m`)
    if (it.alcance_efetivo_m !== undefined) partes.push(`${fmt(it.alcance_efetivo_m)}/${fmt(it.alcance_maximo_m ?? 0)} m`)
    if (it.cartucho) partes.push(`cartucho ${it.cartucho}`)
    if (it.energia) partes.push(`energia ${it.energia}`)
    if (it.mod_agilidade) partes.push(`AGI ${it.mod_agilidade}`)
    if (it.durabilidade) partes.push(`durabilidade ${it.durabilidade}`)
    if (it.resistencia) partes.push('resiste ' + Object.entries(it.resistencia).map(([k, v]) => `${k} ${v}`).join(', '))
    if (it.raridade) partes.push(it.raridade)
    return partes.join(' · ')
  }
</script>

<div class="topo">
  <p>Peso carregado: <strong>{fmt(calc.pesoTotal)} kg</strong> <span class="mudo">de {fmt(carga)} kg</span></p>
  <div class="adicionar">
    <select bind:value={novo} aria-label="Item para adicionar">
      <option value="">Adicionar item…</option>
      {#each sistema.itens ?? [] as it}<option value={it.id}>{it.nome}</option>{/each}
    </select>
    <button class="primario" disabled={!novo} onclick={() => {
      mudar((f) => {
        f.equipamento ??= []
        const ja = f.equipamento.find((e) => e.item === novo)
        if (ja) ja.quantidade = (ja.quantidade ?? 1) + 1
        else f.equipamento.push({ item: novo })
      })
      novo = ''
    }}>Adicionar</button>
  </div>
</div>

{#if !(ficha.equipamento ?? []).length}
  <p class="mudo vazio">Nenhum item ainda. Escolha um na lista acima.</p>
{:else}
  <ul>
    {#each ficha.equipamento ?? [] as e, i (e.item)}
      {@const it = itens.get(e.item)}
      <li>
        <div>
          <strong>{it?.nome ?? e.item}</strong>
          {#if (e.quantidade ?? 1) > 1}<span class="mudo"> × {e.quantidade}</span>{/if}
          {#if it}<p class="pequeno mudo">{resumo(it)}{it.peso_kg ? ` · ${fmt(it.peso_kg)} kg` : ''}</p>
          {:else}<p class="pequeno erro">Este item não existe no sistema da ficha.</p>{/if}
        </div>
        <div class="acoes">
          {#if equipavel(it)}
            <label class="check"><input type="checkbox" checked={!!e.equipado}
              onchange={(ev) => mudar((f) => { f.equipamento![i].equipado = ev.currentTarget.checked })} /> Equipado</label>
          {/if}
          <button class="sutil" aria-label="Remover {it?.nome ?? e.item}" onclick={() => mudar((f) => {
            const q = f.equipamento![i].quantidade ?? 1
            if (q > 1) f.equipamento![i].quantidade = q - 1
            else f.equipamento!.splice(i, 1)
          })}>Remover</button>
        </div>
      </li>
    {/each}
  </ul>
{/if}

<style>
  .topo { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; margin-bottom: 1rem; }
  .adicionar { display: flex; gap: 0.5rem; flex: 1 1 18rem; max-width: 28rem; }
  ul { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.5rem; }
  li { display: flex; justify-content: space-between; gap: 1rem; align-items: center; background: var(--papel);
       border: 1px solid var(--linha); border-radius: var(--raio); padding: 0.65rem 0.85rem; flex-wrap: wrap; }
  .acoes { display: flex; gap: 0.5rem; align-items: center; }
  .check { display: flex; gap: 0.4rem; align-items: center; }
  .vazio { padding: 2rem 0; }
</style>

<script lang="ts">
  import { estado } from '../lib/estado.svelte'
  import type { FichaCalc } from '../lib/motor/ficha'
  import type { Ficha, Sistema } from '../lib/motor/tipos'

  let { sistema, ficha, calc, mudar }: {
    sistema: Sistema; ficha: Ficha; calc: FichaCalc; mudar: (fn: (f: Ficha) => void) => void
  } = $props()

  const especie = $derived(sistema.especies?.find((e) => e.id === ficha.ficha.especie))
  const compra = $derived(
    ((sistema.criacao.atributos as { metodos?: { id: string; base?: number; pontos?: number }[] }).metodos ?? [])
      .find((m) => m.id === 'compra'))
  const refAtributos = $derived(compra ? (compra.base ?? 0) * sistema.atributos.length + (compra.pontos ?? 0) : null)
  const somaAtributos = $derived(calc.atributos.reduce((a, l) => a + l.entrada, 0))
  const somaPericias = $derived(calc.pericias.reduce((a, l) => a + l.entrada, 0))
  const limitePericias = $derived(sistema.criacao.pericias.pontos)

  const texto = (campo: 'nome' | 'idade' | 'pele' | 'olhos' | 'cabelo' | 'povo') => (e: Event) =>
    mudar((f) => { f.ficha[campo] = (e.currentTarget as HTMLInputElement).value })
</script>

<div class="grade">
  <label class="campo largo"><span>Nome do personagem</span>
    <input value={ficha.ficha.nome} oninput={texto('nome')} />
  </label>

  {#if sistema.especies?.length}
    <label class="campo"><span>Espécie</span>
      <select value={ficha.ficha.especie ?? ''} onchange={(e) => mudar((f) => {
        f.ficha.especie = e.currentTarget.value || undefined
        f.ficha.subespecie = undefined
        f.ficha.tiefling = false
      })}>
        <option value="">Escolha…</option>
        {#each sistema.especies as esp}<option value={esp.id}>{esp.nome}</option>{/each}
      </select>
    </label>
    {#if especie?.subespecies?.length}
      <label class="campo"><span>Subespécie</span>
        <select value={ficha.ficha.subespecie ?? ''} onchange={(e) => mudar((f) => { f.ficha.subespecie = e.currentTarget.value || undefined })}>
          <option value="">Escolha…</option>
          {#each especie.subespecies as sub}<option value={sub.id}>{sub.nome}</option>{/each}
        </select>
      </label>
    {/if}
    {#if especie?.tiefling}
      <label class="check"><input type="checkbox" checked={!!ficha.ficha.tiefling}
        onchange={(e) => mudar((f) => { f.ficha.tiefling = e.currentTarget.checked })} /> Tiefling</label>
    {/if}
  {/if}

  {#if sistema.povos?.length}
    <label class="campo"><span>Povo</span>
      <select value={ficha.ficha.povo ?? ''} onchange={texto('povo')}>
        <option value="">Escolha…</option>
        {#each sistema.povos as p}<option value={p}>{p}</option>{/each}
      </select>
    </label>
  {/if}

  {#if estado.conta && estado.mesas.length}
    <label class="campo"><span>Mesa</span>
      <select value={ficha.ficha.mesa ?? ''} onchange={(e) => mudar((f) => {
        const v = e.currentTarget.value
        if (v) f.ficha.mesa = v
        else delete f.ficha.mesa
      })}>
        <option value="">Nenhuma</option>
        {#each estado.mesas as m (m.id)}<option value={m.id}>{m.nome}</option>{/each}
      </select>
    </label>
  {/if}

  <label class="campo"><span>Idade</span><input value={ficha.ficha.idade ?? ''} oninput={texto('idade')} /></label>
  <label class="campo"><span>Altura (cm)</span>
    <input type="number" inputmode="numeric" min="1" value={ficha.ficha.altura ?? ''}
      onchange={(e) => mudar((f) => { const v = parseInt(e.currentTarget.value, 10); f.ficha.altura = v > 0 ? v : undefined })} />
  </label>
  <label class="campo"><span>Cor de pele</span><input value={ficha.ficha.pele ?? ''} oninput={texto('pele')} /></label>
  <label class="campo"><span>Olhos</span><input value={ficha.ficha.olhos ?? ''} oninput={texto('olhos')} /></label>
  <label class="campo"><span>Cabelo</span><input value={ficha.ficha.cabelo ?? ''} oninput={texto('cabelo')} /></label>
</div>

<section class="resumo">
  <h3>Pontos distribuídos</h3>
  <p>
    Atributos: <strong>{somaAtributos}</strong>
    {#if refAtributos !== null}<span class="mudo"> (no método de Compra: {refAtributos})</span>{/if}
  </p>
  <p class:erro={somaPericias > limitePericias}>
    Perícias: <strong>{somaPericias}</strong> de {limitePericias} na criação
  </p>
  {#if calc.especie?.bonus}
    <p class="mudo">Bônus de {calc.especie.nome}:
      {Object.entries(calc.especie.bonus).map(([k, v]) => `${k} +${v}`).join(', ')}</p>
  {:else if sistema.especies?.length}
    <p class="mudo">Escolha a espécie para aplicar os bônus dela.</p>
  {/if}
</section>

<style>
  .grade { display: grid; grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr)); gap: 0.9rem; align-items: end; }
  .largo { grid-column: 1 / -1; }
  .largo input { font-size: 1.3rem; font-weight: 700; }
  .check { display: flex; gap: 0.5rem; align-items: center; min-height: 2.5rem; }
  .resumo { margin-top: 1.5rem; display: grid; gap: 0.35rem; border-top: 1px solid var(--linha); padding-top: 1rem; }
</style>

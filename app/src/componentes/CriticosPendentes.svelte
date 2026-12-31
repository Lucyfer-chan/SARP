<script lang="ts">
  // Para o Mestre: os Críticos Naturais que os jogadores rolaram e o ponto que cada um espera.
  import type { FichaCalc } from '../lib/motor/ficha'
  import { descrever, impedeSubir, regras } from '../lib/motor/evolucao'
  import type { FichaDaMesa } from '../lib/estado.svelte'
  import type { CriticoPendente, Sistema } from '../lib/motor/tipos'

  let { cartoes, responder }: {
    cartoes: { f: FichaDaMesa; s: Sistema | undefined; c: FichaCalc | null; chave: string }[]
    responder: (f: FichaDaMesa, s: Sistema, p: CriticoPendente, aceitar: boolean) => Promise<void>
  } = $props()

  const pedidos = $derived(cartoes.flatMap(({ f, s, c, chave }) => (s && c ? (f.dados.criticos ?? []).map((p) => ({
    f, s, p, chave: `${chave}/${p.id}`, impede: impedeSubir(s, c, p.tipo, p.alvo),
    texto: descrever(s, { ...p, valor: regras(s).critico_natural ?? 1, meio: 'critico' }),
  })) : [])))
  let ocupado = $state('')
  let erro = $state('')
  async function dizer(x: (typeof pedidos)[number], aceitar: boolean) {
    ocupado = x.chave; erro = ''
    try { await responder(x.f, x.s, x.p, aceitar) } catch (e) { erro = (e as Error).message } finally { ocupado = '' }
  }
</script>

{#if pedidos.length}
  <section class="painel" aria-label="Críticos Naturais para confirmar">
    <h2>Crítico Natural: confirme o ponto</h2>
    <ul>
      {#each pedidos as x (x.chave)}
        <li>
          <span><strong>{x.f.dados.ficha.nome}</strong>: {x.texto}{#if x.impede}<span class="impede pequeno">{x.impede}</span>{/if}</span>
          <span class="botoes">
            <button class="primario" disabled={!!ocupado || !!x.impede} onclick={() => dizer(x, true)} aria-label="Confirmar {x.texto} para {x.f.dados.ficha.nome}">Confirmar</button>
            <button class="sutil" disabled={!!ocupado} onclick={() => dizer(x, false)} aria-label="Recusar {x.texto} para {x.f.dados.ficha.nome}">Recusar</button>
          </span>
        </li>
      {/each}
    </ul>
    {#if erro}<p class="erro pequeno" role="alert">{erro}</p>{/if}
  </section>
{/if}

<style>
  section { margin-bottom: 0.75rem; padding: 0.6rem 0.75rem; border-color: var(--g-critico); }
  h2 { margin: 0 0 0.3rem; font-size: 1rem; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.35rem; }
  li { display: flex; justify-content: space-between; align-items: center; gap: 0.35rem 1rem; flex-wrap: wrap; }
  .botoes { display: flex; gap: 0.35rem; }
  .botoes button { min-height: 2rem; padding: 0.15rem 0.7rem; }
  .impede { display: block; color: var(--perigo); }
</style>

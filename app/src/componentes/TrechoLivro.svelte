<script lang="ts">
  // Um ou mais trechos do livro de regras, cada um numa caixa que abre e fecha.
  // Procura primeiro no livro do sistema; se não achar, no Manuel do Jogador.
  import { mdParaHtml, nomeLivro, trechos, type Secao } from '../lib/livros'

  let { sistemaId, tipo, noCenario = [], noManuel = [], aberto = false, titulo }: {
    sistemaId: string; tipo?: string
    /** caminhos de títulos no livro do sistema ("Criação de personagem>Atributos") */
    noCenario?: string[]
    /** caminhos no Manuel, se o livro do sistema não tiver nenhum */
    noManuel?: string[]
    /** o primeiro trecho já vem aberto */
    aberto?: boolean
    /** título acima dos trechos (sem ele, nenhum) */
    titulo?: string
  } = $props()

  let lista = $state<(Secao & { livro: string })[]>([])
  let erro = $state('')
  let carregando = $state(true)
  let pedido = 0
  $effect(() => {
    const meu = ++pedido            // só a resposta do último pedido vale (o passo pode mudar antes)
    carregando = true; erro = ''
    trechos(sistemaId, tipo, noCenario, noManuel)
      .then((r) => { if (meu === pedido) lista = r })
      .catch((e) => (erro = (e as Error).message))
      .finally(() => (carregando = false))
  })
</script>

{#if lista.length || erro}
  <div class="trechos">
    {#if titulo}<p class="rotulo">{titulo}</p>{/if}
    {#if erro}<p class="pequeno mudo">Não deu para abrir o livro: {erro}</p>{/if}
    {#each lista as t, i (t.livro + t.titulo + i)}
      <details class="trecho" open={aberto && i === 0}>
        <summary><span class="nome">{t.titulo}</span> <span class="pequeno mudo">{nomeLivro(t.livro)}</span></summary>
        <div class="texto">{@html mdParaHtml(t.md)}</div>
      </details>
    {/each}
  </div>
{:else if carregando}
  <p class="pequeno mudo">Abrindo o livro…</p>
{/if}

<style>
  .trechos { display: grid; gap: 0.5rem; }
  .rotulo { font-weight: 700; margin: 0; }
  .trecho { border: 1px solid var(--linha); border-radius: var(--raio); background: var(--papel); }
  .trecho summary { cursor: pointer; padding: 0.55rem 0.75rem; display: flex; gap: 0.5rem; align-items: baseline; flex-wrap: wrap; }
  .trecho summary .nome { font-weight: 700; }
  .trecho[open] summary { border-bottom: 1px solid var(--linha); }
  .texto { padding: 0.25rem 0.9rem 0.75rem; max-height: 60vh; overflow-y: auto; line-height: 1.55; }
  .texto :global(p) { margin: 0.6rem 0; }
  .texto :global(h4), .texto :global(h5), .texto :global(h6) { margin: 1rem 0 0.25rem; }
  .texto :global(ul), .texto :global(ol) { margin: 0.5rem 0; padding-left: 1.3rem; }
  .texto :global(li) { margin: 0.2rem 0; }
  .texto :global(blockquote) { margin: 0.6rem 0; padding: 0.1rem 0.8rem; border-left: 3px solid var(--acento); color: var(--tinta-2); }
  .texto :global(.tabela) { overflow-x: auto; margin: 0.6rem 0; }
  .texto :global(table) { border-collapse: collapse; font-size: 0.9rem; }
  .texto :global(th), .texto :global(td) { border: 1px solid var(--linha); padding: 0.3rem 0.5rem; text-align: left; vertical-align: top; }
  .texto :global(th) { background: var(--zebra); }
  .texto :global(pre) { overflow-x: auto; background: var(--zebra); padding: 0.5rem; border-radius: var(--raio); }
</style>

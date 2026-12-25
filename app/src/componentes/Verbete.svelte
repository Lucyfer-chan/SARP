<script lang="ts">
  // A regra de um nome (perícia, traço, condição) numa janela: a descrição do pacote, se houver,
  // e o trecho do livro de regras (o do sistema ou, se lá não tiver, o Manuel).
  import { mdParaHtml, nomeLivro, procurarVerbete, type Secao } from '../lib/livros'

  let { sistemaId, tipo, nome, descricao, fechar }: {
    sistemaId: string; tipo?: string; nome: string
    /** a descrição que o pacote já traz (aparece antes do livro) */
    descricao?: string
    fechar: () => void
  } = $props()

  let achado = $state<(Secao & { livro: string }) | null>(null)
  let procurando = $state(true)
  let erro = $state('')
  $effect(() => {
    procurando = true; erro = ''
    procurarVerbete(sistemaId, tipo, nome)
      .then((v) => (achado = v)).catch((e) => (erro = (e as Error).message)).finally(() => (procurando = false))
  })

  let dialogo = $state<HTMLDialogElement>()
  $effect(() => { if (dialogo && !dialogo.open) dialogo.showModal() })
</script>

<dialog bind:this={dialogo} class="verbete" aria-labelledby="verbete-titulo" onclose={fechar}
        onclick={(e) => { if (e.target === dialogo) dialogo?.close() }}>
  <div class="topo">
    <h2 id="verbete-titulo">{nome}</h2>
    <button class="sutil" onclick={() => dialogo?.close()} aria-label="Fechar">✕</button>
  </div>
  {#if descricao}<p class="descricao">{descricao}</p>{/if}
  {#if procurando}
    <p class="mudo pequeno">Procurando no livro…</p>
  {:else if erro}
    <p class="mudo pequeno">Não deu para abrir o livro: {erro}</p>
  {:else if achado}
    <p class="fonte pequeno mudo">{nomeLivro(achado.livro)} · {achado.titulo}</p>
    <div class="texto">{@html mdParaHtml(achado.md)}</div>
  {:else}
    <p class="mudo">{descricao ? 'O livro de regras não tem mais nada sobre isto.' : 'O livro de regras não tem um trecho sobre isto.'}</p>
  {/if}
</dialog>

<style>
  .verbete { width: min(40rem, 94vw); max-height: 85dvh; border: none; border-radius: var(--raio); padding: 1rem 1.1rem;
             background: var(--papel); color: var(--tinta); }
  .verbete::backdrop { background: rgba(0, 0, 0, 0.55); }
  .topo { display: flex; justify-content: space-between; align-items: start; gap: 0.75rem; }
  h2 { margin: 0; }
  .descricao { margin: 0.6rem 0; }
  .fonte { margin: 0.75rem 0 0.25rem; }
  .texto { line-height: 1.55; }
  .texto :global(p) { margin: 0.5rem 0; }
  .texto :global(ul), .texto :global(ol) { margin: 0.4rem 0; padding-left: 1.3rem; }
  .texto :global(.tabela) { overflow-x: auto; }
  .texto :global(table) { border-collapse: collapse; font-size: 0.9rem; }
  .texto :global(th), .texto :global(td) { border: 1px solid var(--linha); padding: 0.3rem 0.5rem; text-align: left; vertical-align: top; }
</style>

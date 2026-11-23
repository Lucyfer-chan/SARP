<script lang="ts">
  import { estado, lerArquivo } from '../lib/estado.svelte'

  let { irPara }: { irPara: (rota: string) => void } = $props()
  let mensagem = $state('')
  let erro = $state('')

  async function importar() {
    mensagem = ''; erro = ''
    const t = await lerArquivo()
    if (!t) return
    try { mensagem = `Pacote "${estado.importarPacote(t)}" importado.` } catch (e) { erro = (e as Error).message }
  }
  const tipoNome = { core: 'Core', modulo: 'Módulo', cenario: 'Cenário' } as const
</script>

<header>
  <button class="sutil voltar" onclick={() => irPara('#/')} aria-label="Voltar para as fichas">←</button>
  <h1>Sistemas</h1>
  <button class="primario" onclick={importar}>Importar pacote</button>
</header>

<p class="mudo intro">
  Cada sistema é um pacote YAML. Para criar um homebrew, escreva um pacote que herde de outro
  (veja o LEIAME.md) e importe aqui. Um pacote importado com o mesmo id de um embutido o substitui.
</p>

{#if mensagem}<p class="ok">{mensagem}</p>{/if}
{#if erro}<p class="erro">{erro}</p>{/if}

<ul>
  {#each estado.sistemas as s (s.pacote.pacote.id)}
    {@const m = s.pacote.pacote}
    <li class="painel">
      <div class="linha1">
        <div>
          <h2>{m.nome}</h2>
          <p class="mudo pequeno">
            {tipoNome[m.tipo] ?? m.tipo} · {m.id} · versão {m.versao ?? '?'}
            {#if m.herda} · herda de {m.herda}{/if}
            {#if m.modulos?.length} · módulos: {m.modulos.join(', ')}{/if}
            {#if s.importado} · importado{/if}
            {#if s.mesa} · da mesa "{s.mesa}"{/if}
          </p>
        </div>
        {#if s.importado}
          <button class="sutil perigo" onclick={() => estado.removerPacote(m.id)}>Remover</button>
        {/if}
      </div>
      {#if s.erros.length}
        <ul class="problemas">{#each s.erros as e}<li class="erro">{e}</li>{/each}</ul>
      {:else if s.sistema && m.tipo !== 'modulo'}
        <p class="pequeno">
          Sem erros. {s.sistema.atributos.length} atributos, {s.sistema.pericias.length} perícias,
          {s.sistema.especies?.length ?? 0} espécies, {s.sistema.itens?.length ?? 0} itens.
        </p>
      {/if}
      {#if s.avisos.length}
        <ul class="problemas">{#each s.avisos as a}<li class="mudo">{a}</li>{/each}</ul>
      {/if}
    </li>
  {/each}
</ul>

<style>
  header { display: flex; align-items: center; gap: 0.75rem; padding: 1rem 0; }
  header h1 { flex: 1; }
  .voltar { font-size: 1.3rem; padding: 0.3rem 0.7rem; }
  .intro { max-width: 65ch; margin-bottom: 1rem; }
  .ok { color: var(--g-moderado); font-weight: 700; margin-bottom: 1rem; }
  ul { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.6rem; }
  li.painel { display: grid; gap: 0.4rem; }
  .linha1 { display: flex; justify-content: space-between; gap: 1rem; align-items: start; }
  .problemas { gap: 0.2rem; font-size: 0.9rem; padding-left: 1rem; list-style: disc; }
</style>

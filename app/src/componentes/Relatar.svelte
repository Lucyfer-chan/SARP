<script lang="ts">
  // Relatar um problema: a pessoa conta o que houve e vê exatamente o que vai junto antes de mandar.
  import { copiarTexto } from '../lib/copiar'
  import { estado } from '../lib/estado.svelte'
  import { MAX_RELATO, montarRelato, relatoEmTexto } from '../lib/relatos.svelte'

  // `de`: a tela em que a pessoa estava antes de abrir esta
  let { de = '', irPara }: { de?: string; irPara: (r: string) => void } = $props()

  let texto = $state('')
  let ocupado = $state(false)
  let erro = $state('')
  let enviado = $state(false)
  let copiado = $state(false)
  const relato = $derived(montarRelato(texto, de || 'fichas'))
  const linhas = $derived(relato.erros ? relato.erros.split('\n') : [])

  async function enviar() {
    ocupado = true; erro = ''
    try { await estado.relatar(relato); enviado = true } catch (e) { erro = (e as Error).message } finally { ocupado = false }
  }
  async function copiar() { copiado = await copiarTexto(relatoEmTexto(relato)); if (!copiado) erro = 'Este navegador não deixou copiar.' }
</script>

<header>
  <button class="sutil voltar" onclick={() => (history.length > 1 ? history.back() : irPara('#/'))} aria-label="Voltar">←</button>
  <h1>Relatar um problema</h1>
</header>

{#if enviado}
  <section class="painel">
    <p role="status"><strong>Relato enviado.</strong> Obrigado! A administração do SARP vai ver o que aconteceu.</p>
    <button onclick={() => (history.length > 1 ? history.back() : irPara('#/'))}>Voltar</button>
  </section>
{:else}
  <form class="painel" onsubmit={(e) => { e.preventDefault(); enviar() }}>
    <label class="campo"><span>O que aconteceu?</span>
      <textarea rows="5" bind:value={texto} maxlength={MAX_RELATO} required placeholder="O que você tentou fazer, o que esperava e o que apareceu na tela."></textarea></label>
    <details open={linhas.length > 0}>
      <summary>O que vai junto</summary>
      <dl>
        <dt>Versão</dt><dd>{relato.versao}</dd>
        <dt>Aparelho</dt><dd>{relato.aparelho}</dd>
        <dt>Tela</dt><dd>{relato.tela}</dd>
        <dt>Erros recentes</dt>
        <dd>{#if linhas.length}<ul>{#each linhas as l}<li>{l}</li>{/each}</ul>{:else}Nenhum desde que o app abriu.{/if}</dd>
      </dl>
      <p class="mudo pequeno">Mais o seu nome de usuário. Suas fichas, mensagens e senha não vão.</p>
    </details>
    {#if erro}<p class="erro" role="alert">{erro}</p>{/if}
    <div class="botoes">
      {#if estado.conta}
        <button class="primario" disabled={ocupado || !texto.trim()}>{ocupado ? 'Enviando…' : 'Enviar relato'}</button>
      {:else}
        <p class="mudo pequeno">Sem conta, copie o relato e mande para quem cuida do SARP no seu grupo.</p>
      {/if}
      <button type="button" class={estado.conta ? 'sutil' : 'primario'} onclick={copiar}>{copiado ? 'Copiado' : 'Copiar o relato'}</button>
    </div>
  </form>
{/if}

<style>
  header { display: flex; align-items: center; gap: 0.75rem; padding: 1rem 0; }
  .voltar { font-size: 1.3rem; padding: 0.3rem 0.7rem; }
  .painel { display: grid; gap: 0.9rem; max-width: 44rem; justify-items: start; }
  .painel p { margin: 0; }
  .campo, details { width: 100%; }
  summary { cursor: pointer; font-weight: 700; padding: 0.2rem 0; }
  dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 0.35rem 1rem; margin: 0.5rem 0; }
  dt { color: var(--tinta-2); }
  dd { margin: 0; overflow-wrap: anywhere; }
  dl ul { margin: 0; padding-left: 1.1rem; font-size: 0.88rem; }
  .botoes { display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; }
  @media (max-width: 480px) { dl { grid-template-columns: 1fr; gap: 0.1rem; } dd { margin-bottom: 0.5rem; } }
</style>

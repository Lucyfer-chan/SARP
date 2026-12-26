<script lang="ts">
  // Botão que manda um cartão (convite de mesa, criação da Oficina) para a conversa com um amigo.
  import { aceitos, enviarMensagem, type NovaMensagemDM } from '../lib/amigos.svelte'
  import Avatar from './Avatar.svelte'

  let { mensagem, rotulo = 'Mandar para um amigo' }: { mensagem: NovaMensagemDM; rotulo?: string } = $props()

  let aberto = $state(false)
  let feito = $state('')
  let erro = $state('')
  let enviando = $state('')
  async function mandar(par: string, nome: string) {
    enviando = par; erro = ''; feito = ''
    try { await enviarMensagem(par, mensagem); feito = `Enviado para ${nome}.`; aberto = false }
    catch (e) { erro = (e as Error).message } finally { enviando = '' }
  }
</script>

<span class="mandar">
  <button type="button" class="sutil" onclick={() => { aberto = !aberto; feito = ''; erro = '' }} aria-expanded={aberto}>{rotulo}</button>
  {#if aberto}
    <span class="caixa" role="dialog" aria-label={rotulo}>
      {#if !aceitos().length}
        <span class="pequeno mudo">Você ainda não tem amigos. <a href="#/amigos">Adicionar em Amigos</a>.</span>
      {:else}
        {#each aceitos() as a (a.par)}
          <button type="button" class="sutil amigo" disabled={!!enviando} onclick={() => mandar(a.par, a.nome)}>
            <Avatar usuario={a.usuario} nome={a.nome} cor={a.cor} versao={a.avatar} tamanho={24} /> {a.nome}
            {#if enviando === a.par}<span class="pequeno mudo">enviando…</span>{/if}
          </button>
        {/each}
      {/if}
    </span>
  {/if}
  {#if feito}<span class="pequeno ok" aria-live="polite">{feito}</span>{/if}
  {#if erro}<span class="pequeno erro">{erro}</span>{/if}
</span>

<style>
  .mandar { position: relative; display: inline-flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; }
  .caixa { position: absolute; top: 100%; left: 0; z-index: 20; display: grid; gap: 0.1rem; min-width: 14rem; max-height: 18rem; overflow-y: auto;
           padding: 0.35rem; background: var(--papel); border: 1px solid var(--linha); border-radius: var(--raio);
           box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18); }
  .amigo { display: flex; gap: 0.5rem; align-items: center; justify-content: flex-start; text-align: left; }
</style>

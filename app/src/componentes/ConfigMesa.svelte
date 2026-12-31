<script lang="ts">
  // Configurações da mesa (só o mestre): nome, código de convite, publicação na vitrine e pedidos,
  // jogadores e apagar a mesa.
  import { copiarTexto, selecionar } from '../lib/copiar'
  import { estado } from '../lib/estado.svelte'
  import { MODOS_RESUMO, modoDe } from '../lib/resumos'
  import { voltaDe } from '../lib/volta'
  import LinkPerfil from './LinkPerfil.svelte'
  import MandarParaAmigo from './MandarParaAmigo.svelte'
  import PublicarMesa from './PublicarMesa.svelte'

  let { id, irPara }: { id: string; irPara: (r: string) => void } = $props()
  // de onde a pessoa veio: a mesa (ou o mapa dela) ou a lista de mesas
  const volta = $derived(voltaDe(`#/mesas/${id}/configuracoes`, `#/mesa/${id}`))

  const mesa = $derived(estado.mesas.find((m) => m.id === id))
  let nome = $state('')
  $effect(() => { if (mesa) nome = mesa.nome })
  let erro = $state('')
  let aviso = $state('')
  let ocupado = $state(false)
  let confirmarApagar = $state(false)

  async function fazer(f: () => Promise<unknown>, ok: string) {
    ocupado = true; erro = ''; aviso = ''
    try { await f(); aviso = ok } catch (e) { erro = (e as Error).message } finally { ocupado = false }
  }
  async function copiar(texto: string) {
    if (await copiarTexto(texto)) aviso = `Código ${texto} copiado.`
    else { selecionar(document.getElementById('codigo-config')); erro = 'Este navegador não deixou copiar. O código ficou selecionado: copie à mão.' }
  }
</script>

<header>
  <button class="sutil voltar" onclick={() => irPara(volta)} aria-label={volta.startsWith('#/mesas') ? 'Voltar para Minhas mesas' : 'Voltar para a mesa'}>←</button>
  <div>
    <h1>Configurações da mesa</h1>
    {#if mesa}<p class="mudo">{mesa.nome}</p>{/if}
  </div>
</header>

{#if !estado.conta}
  <p class="mudo">Entre na sua conta para ver as configurações.</p>
{:else if !mesa}
  <p class="mudo">Mesa não encontrada. <a href="#/mesas">Voltar para Minhas mesas</a></p>
{:else if !mesa.souMestre}
  <p class="mudo">Só o mestre muda as configurações desta mesa. <a href="#/mesa/{mesa.id}">Abrir a mesa</a></p>
{:else}
  {#if erro}<p class="erro" role="alert">{erro}</p>{/if}
  {#if aviso}<p class="ok" aria-live="polite">{aviso}</p>{/if}

  <div class="secoes">
    <section class="painel">
      <h2>Nome</h2>
      <form class="linha" onsubmit={(e) => { e.preventDefault(); fazer(() => estado.renomearMesa(mesa.id, nome), 'Nome salvo.') }}>
        <input bind:value={nome} maxlength="80" required aria-label="Nome da mesa" />
        <button disabled={ocupado || !nome.trim() || nome.trim() === mesa.nome}>Salvar</button>
      </form>
      <p class="pequeno mudo">Se a mesa estiver na vitrine, o anúncio muda junto.</p>
    </section>

    <section class="painel">
      <h2>Código de convite</h2>
      {#if mesa.convite}
        <div class="linha convite">
          <strong class="codigo" id="codigo-config">{mesa.convite}</strong>
          <button class="sutil" onclick={() => copiar(mesa.convite!)}>Copiar</button>
          <button class="sutil" disabled={ocupado} onclick={() => fazer(() => estado.novoConvite(mesa.id), 'Código trocado. O anterior não funciona mais.')}>Trocar código</button>
          <MandarParaAmigo rotulo="Convidar um amigo" mensagem={{ tipo: 'convite', convite: { mesa: mesa.id, nome: mesa.nome, codigo: mesa.convite } }} />
        </div>
      {/if}
      <p class="pequeno mudo">Quem tem o código entra na mesa, esteja ela na vitrine ou não.</p>
    </section>

    <section class="painel">
      <h2>Publicação</h2>
      <PublicarMesa {mesa} />
    </section>

    <section class="painel">
      <h2>O que os jogadores veem uns dos outros</h2>
      <fieldset class="opcoes" disabled={ocupado}>
        <legend class="visivel-so-leitor">Resumo dos personagens</legend>
        {#each MODOS_RESUMO as m (m.id)}
          <label><input type="radio" name="resumo" value={m.id} checked={modoDe(mesa) === m.id}
              onchange={() => fazer(() => estado.mudarResumo(mesa.id, m.id), 'Salvo.')} />
            <span><strong>{m.nome}</strong><br /><span class="pequeno mudo">{m.explica}</span></span></label>
        {/each}
      </fieldset>
      <p class="pequeno mudo">As fichas continuam privadas. O resumo se atualiza com a mesa ou o mapa abertos no seu app. Os NPCs ficam de fora, menos os que você mostrar, um a um, no painel da mesa.</p>
    </section>

    <section class="painel">
      <h2>Jogadores ({mesa.membros.length})</h2>
      <ul class="nomes">
        {#each mesa.membros as u (u)}
          {@const pe = estado.pessoa(u, mesa.id)}
          <li>
            <LinkPerfil usuario={u} nome={pe.nome} cor={pe.cor} versao={pe.avatar} tamanho={26} rotulo={pe.nome !== u ? `${pe.nome} (${u})` : u} />
            {#if u === mesa.mestre}<span class="mudo pequeno">mestre</span>
            {:else}<button class="sutil pequeno" disabled={ocupado}
                onclick={() => confirm(`Tirar ${u} da mesa?`) && fazer(() => estado.removerMembro(mesa.id, u), `${u} saiu da mesa.`)}>Remover</button>{/if}
          </li>
        {/each}
      </ul>
    </section>

    <section class="painel perigo-zona">
      <h2>Apagar a mesa</h2>
      <p class="pequeno mudo">Apaga a mesa para todos: chat, rolagens, mapas, diário e o anúncio na vitrine. As fichas continuam com cada jogador.</p>
      {#if confirmarApagar}
        <div class="linha">
          <button class="perigo" disabled={ocupado} onclick={() => fazer(async () => { await estado.apagarMesa(mesa.id); irPara('#/mesas') }, '')}>Confirmar: apagar mesa</button>
          <button class="sutil" onclick={() => (confirmarApagar = false)}>Cancelar</button>
        </div>
      {:else}
        <button class="sutil perigo" onclick={() => (confirmarApagar = true)}>Apagar mesa</button>
      {/if}
    </section>
  </div>
{/if}

<style>
  header { display: flex; align-items: center; gap: 0.75rem; padding: 1rem 0; }
  header h1 { margin: 0; }
  header p { margin: 0.1rem 0 0; }
  .voltar { font-size: 1.3rem; padding: 0.3rem 0.7rem; }
  .secoes { display: grid; gap: 0.75rem; }
  section h2 { margin: 0 0 0.6rem; font-size: 1.05rem; }
  .linha { display: flex; gap: 0.6rem; align-items: center; flex-wrap: wrap; }
  .linha input { flex: 1 1 14rem; }
  .convite { padding: 0.5rem 0.75rem; background: rgba(227, 178, 60, 0.18); border-radius: var(--raio); }
  .codigo { font-size: 1.4rem; letter-spacing: 0.15em; }
  .nomes { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.35rem; }
  .nomes li { display: flex; align-items: center; gap: 0.6rem; }
  .visivel-so-leitor { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .opcoes { border: 0; margin: 0; padding: 0; display: grid; gap: 0.6rem; }
  .opcoes label { display: flex; gap: 0.6rem; align-items: baseline; }
  .ok { color: var(--g-moderado); font-weight: 700; }
  .perigo-zona { border-color: color-mix(in srgb, var(--perigo) 45%, var(--linha)); }
</style>

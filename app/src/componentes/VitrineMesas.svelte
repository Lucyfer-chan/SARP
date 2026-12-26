<script lang="ts">
  // Encontrar mesas: as mesas que os mestres publicaram, com o sistema, o início, a frequência e
  // como se entra. Daqui o jogador entra direto (mesa aberta, ou só para amigos e ele é amigo) ou
  // pede para entrar.
  import { estado, type MesaPublica } from '../lib/estado.svelte'
  import { dataDeInicio, filtrarVitrine, FREQUENCIA, INGRESSO } from '../lib/vitrine'
  import LinkPerfil from './LinkPerfil.svelte'
  import { exibicao } from '../lib/exibicao.svelte'
  import AlternarExibicao from './AlternarExibicao.svelte'

  let { irPara }: { irPara: (rota: string) => void } = $props()

  let mesas = $state<MesaPublica[]>([])
  let carregando = $state(true)
  let erro = $state('')
  let aviso = $state('')
  let ocupado = $state('')
  let filtro = $state({ busca: '', sistema: '', soQueEntro: false })
  let pedindo = $state<string | null>(null)
  let mensagem = $state('')

  async function carregar() {
    try { mesas = await estado.vitrine.listar(); erro = '' } catch (e) { erro = (e as Error).message }
    carregando = false
  }
  $effect(() => { if (estado.conta) carregar() })

  const sistemas = $derived([...new Map(mesas.map((m) => [m.sistema, m.sistemaNome])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR')))
  const lista = $derived(filtrarVitrine(mesas, filtro))

  async function fazer(id: string, f: () => Promise<unknown>, ok: string) {
    ocupado = id; erro = ''; aviso = ''
    try { await f(); aviso = ok; await carregar() } catch (e) { erro = (e as Error).message } finally { ocupado = '' }
  }
  const entrar = (m: MesaPublica) => fazer(m.id, () => estado.vitrine.entrar(m.id), `Você entrou em "${m.nome}". Ela já está em Minhas mesas.`)
  const pedir = (m: MesaPublica) => fazer(m.id, async () => { await estado.vitrine.pedir(m.id, mensagem); pedindo = null; mensagem = '' },
    `Pedido enviado. Quando ${m.mestreNome} aceitar, "${m.nome}" aparece em Minhas mesas.`)
  const cancelar = (m: MesaPublica) => fazer(m.id, () => estado.vitrine.cancelarPedido(m.id), 'Pedido cancelado.')
</script>

<section class="vitrine">
  <div class="filtros painel">
    <label class="campo busca"><span>Procurar</span>
      <input type="search" bind:value={filtro.busca} placeholder="nome, mestre, sistema…" /></label>
    <label class="campo"><span>Sistema</span>
      <select bind:value={filtro.sistema}>
        <option value="">Todos</option>
        {#each sistemas as [id, nome] (id)}<option value={id}>{nome}</option>{/each}
      </select></label>
    <label class="check"><input type="checkbox" bind:checked={filtro.soQueEntro} /> Só as que aceitam jogadores agora</label>
    <span class="alternar-vitrine"><AlternarExibicao tela="mesas" /></span>
  </div>

  {#if erro}<p class="erro" role="alert">{erro}</p>{/if}
  {#if aviso}<p class="ok" aria-live="polite">{aviso}</p>{/if}

  {#if carregando}
    <p class="mudo">Carregando as mesas…</p>
  {:else if !mesas.length}
    <div class="painel vazio">
      <p>Nenhuma mesa publicada ainda.</p>
      <p class="mudo pequeno">É mestre? Em Minhas mesas, abra a sua mesa e use <strong>Publicar na vitrine</strong>.</p>
    </div>
  {:else if !lista.length}
    <p class="mudo">Nenhuma mesa com esse filtro.</p>
  {:else}
    <ul class="cartoes" class:em-lista={exibicao.mesas === 'lista'}>
      {#each lista as m (m.id)}
        <li class="painel cartao">
          <div class="cabeca">
            <h2>{m.nome}</h2>
            <span class="selo i-{m.ingresso}">{INGRESSO[m.ingresso].nome}</span>
          </div>
          <p class="mestre">Mestre: <strong><LinkPerfil usuario={m.mestre} nome={m.mestreNome} tamanho={22} /></strong>
            {#if m.mestreNome !== m.mestre}<span class="mudo pequeno">{m.mestre}</span>{/if}</p>
          <dl class="dados">
            <div><dt>Sistema</dt><dd>{m.sistemaNome}</dd></div>
            <div><dt>Início</dt><dd>{dataDeInicio(m.inicio)}</dd></div>
            <div><dt>Frequência</dt><dd>{FREQUENCIA[m.frequencia]}{m.horario ? `, ${m.horario}` : ''}</dd></div>
          </dl>
          {#if m.descricao}<p class="descricao">{m.descricao}</p>{/if}

          <div class="acao">
            {#if m.souMestre}
              <span class="mudo pequeno">Esta mesa é sua.</span>
              <a class="botao" href="#/mesas">Editar em Minhas mesas</a>
            {:else if m.souMembro}
              <span class="mudo pequeno">Você já está nesta mesa.</span>
              <button onclick={() => irPara(`#/mesa/${m.id}`)}>Abrir a mesa</button>
            {:else if m.entraDireto}
              <button class="primario" disabled={ocupado === m.id} onclick={() => entrar(m)}>{ocupado === m.id ? 'Entrando…' : 'Entrar na mesa'}</button>
              {#if m.ingresso === 'amigos'}<span class="mudo pequeno">Você é amigo de {m.mestreNome}.</span>{/if}
            {:else if m.ingresso === 'pedido'}
              {#if m.pedidoEnviado}
                <span class="pequeno">Pedido enviado. Esperando {m.mestreNome}.</span>
                <button class="sutil" disabled={ocupado === m.id} onclick={() => cancelar(m)}>Cancelar pedido</button>
              {:else if pedindo === m.id}
                <form class="pedido" onsubmit={(e) => { e.preventDefault(); pedir(m) }}>
                  <label class="campo"><span>Mensagem para {m.mestreNome} (opcional)</span>
                    <textarea bind:value={mensagem} maxlength="300" rows="2" placeholder="Conte um pouco de você ou do personagem que quer jogar"></textarea></label>
                  <div class="botoes">
                    <button class="primario" disabled={ocupado === m.id}>Enviar pedido</button>
                    <button type="button" class="sutil" onclick={() => (pedindo = null)}>Cancelar</button>
                  </div>
                </form>
              {:else}
                <button class="primario" onclick={() => { pedindo = m.id; mensagem = '' }}>Pedir para entrar</button>
              {/if}
            {:else if m.ingresso === 'amigos'}
              <span class="mudo pequeno">Só para os amigos de {m.mestreNome}. <a href="#/amigos">Adicione {m.mestre} em Amigos</a> ou peça o código.</span>
            {:else}
              <span class="mudo pequeno">Só entra quem tem o código: peça a {m.mestreNome}.</span>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .vitrine { display: grid; gap: 1rem; }
  .filtros { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: end; }
  .filtros .busca { flex: 1 1 14rem; }
  .alternar-vitrine { margin-left: auto; padding-bottom: 0.35rem; }
  .filtros .check { display: flex; gap: 0.45rem; align-items: center; padding-bottom: 0.55rem; }
  .cartoes { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(19rem, 1fr)); gap: 0.75rem; }
  .cartao { display: grid; gap: 0.6rem; align-content: start; }
  /* em lista: uma mesa por linha, com os dados lado a lado */
  .cartoes.em-lista { grid-template-columns: minmax(0, 1fr); }
  .em-lista .dados { grid-template-columns: repeat(3, minmax(0, 12rem)); }
  .cabeca { display: flex; justify-content: space-between; align-items: start; gap: 0.5rem; }
  .cabeca h2 { margin: 0; font-size: 1.15rem; }
  .selo { flex: none; font-size: 0.75rem; font-weight: 700; padding: 0.15rem 0.5rem; border-radius: 999px; border: 1px solid var(--linha); white-space: nowrap; }
  .i-aberta { background: var(--forte); color: var(--sobre-forte); border-color: var(--forte); }
  .i-pedido { border-color: var(--acento); }
  .mestre { margin: 0; display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap; }
  .dados { margin: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.5rem; }
  .dados dt { font-size: 0.75rem; color: var(--tinta-2); }
  .dados dd { margin: 0; font-size: 0.92rem; }
  @media (max-width: 420px) { .dados { grid-template-columns: 1fr 1fr; } }
  .descricao { margin: 0; white-space: pre-wrap; color: var(--tinta-2); display: -webkit-box; -webkit-line-clamp: 4; line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
  .acao { display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; border-top: 1px solid var(--linha); padding-top: 0.6rem; }
  .pedido { display: grid; gap: 0.5rem; width: 100%; }
  .pedido textarea { min-height: 4.5rem; height: 4.5rem; }
  .botoes { display: flex; gap: 0.5rem; }
  .botao { display: inline-flex; align-items: center; padding: 0.4rem 0.8rem; border-radius: var(--raio); border: 1px solid var(--linha); text-decoration: none; color: var(--tinta); }
  .vazio { display: grid; gap: 0.25rem; }
  .ok { color: var(--g-moderado); font-weight: 700; }
</style>

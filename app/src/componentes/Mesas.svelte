<script lang="ts">
  // Mesas: Encontrar mesas (a vitrine, com as mesas publicadas pelos mestres) e Minhas mesas (as que
  // você já faz parte, criar uma mesa e entrar com o código de convite).
  import { copiarTexto, selecionar } from '../lib/copiar'
  import { estado, lerArquivo, type Ingresso } from '../lib/estado.svelte'
  import { INGRESSO } from '../lib/vitrine'
  import Avatar from './Avatar.svelte'
  import MandarParaAmigo from './MandarParaAmigo.svelte'
  import LinkPerfil from './LinkPerfil.svelte'
  import AlternarExibicao from './AlternarExibicao.svelte'
  import { exibicao } from '../lib/exibicao.svelte'
  import SessaoMesa from './SessaoMesa.svelte'
  import VitrineMesas from './VitrineMesas.svelte'
  import { avisoVez, ligarAvisoDoAparelho } from '../lib/avisoVez.svelte'

  let { irPara, aba = 'minhas' }: { irPara: (rota: string) => void; aba?: 'minhas' | 'encontrar' } = $props()

  let nomeNova = $state('')
  let convite = $state('')
  let erro = $state('')
  let aviso = $state('')
  let ocupado = $state(false)
  let confirmar = $state<string | null>(null) // id da mesa com ação destrutiva pendente

  async function fazer(acao: () => Promise<unknown>, ok?: string) {
    erro = ''; aviso = ''; ocupado = true
    try { await acao(); if (ok) aviso = ok } catch (e) { erro = (e as Error).message } finally { ocupado = false }
  }
  const fichasNaMesa = (id: string) => estado.fichas.filter((f) => f.dados.ficha.mesa === id)
  async function enviarPacote(id: string) {
    const t = await lerArquivo()
    if (t) await fazer(async () => { aviso = `Pacote "${await estado.enviarPacoteMesa(id, t)}" enviado para a mesa.` })
  }
  // o estado da publicação e os pedidos de cada mesa minha (para o cartão)
  let publicacoes = $state<Record<string, Ingresso | null | undefined>>({})
  let pedidosPorMesa = $state<Record<string, number>>({})
  $effect(() => {
    if (aba !== 'minhas') return
    for (const m of estado.mesas.filter((x) => x.souMestre)) {
      estado.vitrine.publicacao(m.id).then((p) => (publicacoes[m.id] = p?.ingresso ?? null)).catch(() => (publicacoes[m.id] = null))
      estado.vitrine.pedidos(m.id).then((ps) => (pedidosPorMesa[m.id] = ps.length)).catch(() => {})
    }
  })
  async function copiar(texto: string, el: Element | null) {
    erro = ''; aviso = ''
    if (await copiarTexto(texto)) aviso = `Código ${texto} copiado.`
    else { selecionar(el); erro = 'Este navegador não deixou copiar. O código ficou selecionado: copie à mão.' }
  }
</script>

<header>
  <button class="sutil voltar" onclick={() => irPara('#/')} aria-label="Voltar para as fichas">←</button>
  <h1>Mesas</h1>
</header>

{#if !estado.conta}
  <div class="vazio">
    <p>Mesas precisam de uma conta: o mestre e os jogadores entram cada um na sua conta.</p>
    <button class="primario" onclick={() => irPara('#/conta')}>Entrar</button>
  </div>
{:else}
  <nav class="abas" aria-label="Mesas">
    <a href="#/mesas/encontrar" aria-current={aba === 'encontrar' ? 'page' : undefined}>Encontrar mesas</a>
    <a href="#/mesas" aria-current={aba === 'minhas' ? 'page' : undefined}>Minhas mesas{#if estado.mesas.length}{' '}<span class="mudo pequeno">({estado.mesas.length})</span>{/if}</a>
  </nav>

  {#if aba === 'encontrar'}
    <VitrineMesas {irPara} />
  {:else}
  <div class="formularios">
    <form class="painel" onsubmit={(e) => { e.preventDefault(); fazer(async () => { await estado.criarMesa(nomeNova); nomeNova = '' }) }}>
      <h2>Criar uma mesa</h2>
      <p class="mudo pequeno">Você será o mestre e receberá um código para passar aos jogadores.</p>
      <label class="campo"><span>Nome da mesa</span><input bind:value={nomeNova} required maxlength="80" placeholder="Aerthe de sábado" /></label>
      <button class="primario" disabled={ocupado}>Criar mesa</button>
    </form>
    <form class="painel" onsubmit={(e) => { e.preventDefault(); fazer(async () => { const m = await estado.entrarMesa(convite); convite = ''; aviso = `Você entrou em "${m.nome}". Escolha a mesa na aba Personagem da sua ficha.` }) }}>
      <h2>Entrar numa mesa</h2>
      <p class="mudo pequeno">Peça o código de 6 letras ao mestre.</p>
      <label class="campo"><span>Código de convite</span>
        <input bind:value={convite} required maxlength="6" autocapitalize="characters" autocomplete="off" spellcheck="false" class="codigo" />
      </label>
      <button disabled={ocupado}>Entrar na mesa</button>
    </form>
  </div>

  <label class="check aviso-vez">
    <input type="checkbox" checked={avisoVez.doAparelho}
           onchange={async (e) => { erro = (await ligarAvisoDoAparelho(e.currentTarget.checked)) ?? ''; e.currentTarget.checked = avisoVez.doAparelho }} />
    <span>Avisar no aparelho quando for a vez do meu personagem <span class="mudo pequeno">(com o app aberto, mesmo escondido)</span></span>
  </label>

  {#if erro}<p class="erro" role="alert">{erro}</p>{/if}
  {#if aviso}<p class="ok" aria-live="polite">{aviso}</p>{/if}

  {#if estado.mesas.length}
    <div class="ver">
      <h2 class="pequeno mudo">Suas mesas</h2>
      <AlternarExibicao tela="mesas" />
    </div>
  {/if}
  {#if estado.mesas.length === 0}
    <p class="mudo vazio">Você ainda não está em nenhuma mesa.</p>
  {:else if exibicao.mesas === 'grade'}
    <!-- grade: um cartão curto por mesa; o resto fica na mesa e nas Configurações -->
    <ul class="grade">
      {#each estado.mesas as m (m.id)}
        {@const minhas = fichasNaMesa(m.id)}
        <li class="painel cartao">
          <h2><a href="#/mesa/{m.id}">{m.nome}</a></h2>
          <p class="mudo pequeno">{m.souMestre ? 'Você é o mestre' : `Mestre: ${estado.pessoa(m.mestre, m.id).nome}`}</p>
          <SessaoMesa mesa={m} curta />
          <div class="rostos" aria-label="{m.membros.length} na mesa">
            {#each m.membros.slice(0, 6) as u (u)}
              {@const pe = estado.pessoa(u, m.id)}
              <LinkPerfil usuario={u} nome={pe.nome} cor={pe.cor} versao={pe.avatar} tamanho={26} texto={false} />
            {/each}
            {#if m.membros.length > 6}<span class="mudo pequeno">+{m.membros.length - 6}</span>{/if}
          </div>
          <p class="pequeno">{minhas.length ? minhas.map((f) => f.dados.ficha.nome).join(', ') : ''}<span class="mudo">{minhas.length ? '' : 'Nenhuma ficha sua aqui'}</span></p>
          {#if m.souMestre}
            <p class="pequeno mudo">Vitrine: {publicacoes[m.id] === undefined ? '…' : publicacoes[m.id] ? INGRESSO[publicacoes[m.id]!].nome : 'não publicada'}
              {#if pedidosPorMesa[m.id]} · <a class="pedidos" href="#/mesas/{m.id}/configuracoes">{pedidosPorMesa[m.id]} {pedidosPorMesa[m.id] === 1 ? 'pedido' : 'pedidos'}</a>{/if}</p>
          {/if}
          <div class="acoes-cartao">
            <button class="primario" onclick={() => irPara(`#/mesa/${m.id}`)}>{m.souMestre ? 'Painel do mestre' : 'Abrir a mesa'}</button>
            {#if m.souMestre}<a class="botao-config" href="#/mesas/{m.id}/configuracoes" title="Configurações" aria-label="Configurações de {m.nome}">⚙</a>{/if}
          </div>
        </li>
      {/each}
    </ul>
  {:else}
    <ul>
      {#each estado.mesas as m (m.id)}
        {@const minhas = fichasNaMesa(m.id)}
        {@const pacotes = estado.pacotesMesa.filter((p) => p.mesa === m.id)}
        <li class="painel">
          <div class="topo">
            <div>
              <h2>{m.nome}</h2>
              <p class="mudo pequeno">{m.souMestre ? 'Você é o mestre' : `Mestre: ${estado.pessoa(m.mestre, m.id).nome}`} · {m.membros.length} na mesa</p>
            </div>
            <button class="primario" onclick={() => irPara(`#/mesa/${m.id}`)}>{m.souMestre ? 'Abrir painel do mestre' : 'Abrir a mesa'}</button>
          </div>
          <SessaoMesa mesa={m} curta />

          {#if m.souMestre && m.convite}
            <div class="convite">
              <span class="mudo">Código de convite</span>
              <strong class="codigo" id="convite-{m.id}">{m.convite}</strong>
              <button class="sutil" onclick={() => copiar(m.convite!, document.getElementById(`convite-${m.id}`))}>Copiar</button>
              <button class="sutil" onclick={() => fazer(() => estado.novoConvite(m.id), 'Código trocado. O anterior não funciona mais.')}>Trocar código</button>
              <MandarParaAmigo rotulo="Convidar um amigo" mensagem={{ tipo: 'convite', convite: { mesa: m.id, nome: m.nome, codigo: m.convite } }} />
            </div>
          {/if}
          {#if m.souMestre}
            <div class="config">
              <span class="pequeno">Vitrine: <strong>{publicacoes[m.id] === undefined ? '…' : publicacoes[m.id] ? INGRESSO[publicacoes[m.id]!].nome : 'não publicada'}</strong></span>
              {#if pedidosPorMesa[m.id]}<a class="pequeno pedidos" href="#/mesas/{m.id}/configuracoes">{pedidosPorMesa[m.id]} {pedidosPorMesa[m.id] === 1 ? 'pedido' : 'pedidos'} para entrar</a>{/if}
              <a class="botao-config" href="#/mesas/{m.id}/configuracoes">⚙ Configurações</a>
            </div>
          {/if}

          <div class="colunas">
            <div>
              <h3>Na mesa</h3>
              <ul class="nomes">
                {#each m.membros as u}
                  {@const pe = estado.pessoa(u, m.id)}
                  <li><LinkPerfil usuario={u} nome={pe.nome} cor={pe.cor} versao={pe.avatar} tamanho={22} rotulo={pe.nome !== u ? `${pe.nome} (${u})` : u} />
                    {u === m.mestre ? ' · mestre' : ''}
                    {#if m.souMestre && u !== m.mestre}
                      <button class="sutil pequeno" onclick={() => fazer(() => estado.removerMembro(m.id, u), `${u} saiu da mesa.`)}>Remover</button>
                    {/if}
                  </li>
                {/each}
              </ul>
            </div>
            <div>
              <h3>Suas fichas nesta mesa</h3>
              {#if minhas.length}
                <ul class="nomes">{#each minhas as f (f.id)}<li><a href="#/ficha/{f.id}/personagem">{f.dados.ficha.nome}</a></li>{/each}</ul>
              {:else}
                <p class="mudo pequeno">Nenhuma. Na ficha, escolha esta mesa na aba Personagem.</p>
              {/if}
            </div>
            <div>
              <h3>Pacotes da mesa</h3>
              {#if pacotes.length}
                <ul class="nomes">
                  {#each pacotes as p (p.id)}
                    <li>{p.nome}
                      {#if m.souMestre}<button class="sutil pequeno" onclick={() => fazer(() => estado.removerPacoteMesa(m.id, p.id))}>Remover</button>{/if}
                    </li>
                  {/each}
                </ul>
              {:else}
                <p class="mudo pequeno">{m.souMestre ? 'Envie um homebrew e ele chega nos aparelhos de todos.' : 'O mestre ainda não enviou nenhum.'}</p>
              {/if}
              {#if m.souMestre}<button onclick={() => enviarPacote(m.id)} disabled={ocupado}>Enviar pacote (.yaml)</button>{/if}
            </div>
          </div>

          <div class="rodape">
            {#if confirmar === m.id}
              <span>{m.souMestre ? 'Apagar a mesa para todos?' : 'Sair desta mesa?'}</span>
              <button class="perigo" onclick={() => fazer(() => (m.souMestre ? estado.apagarMesa(m.id) : estado.sairMesa(m.id))).then(() => (confirmar = null))}>
                {m.souMestre ? 'Confirmar: apagar mesa' : 'Confirmar: sair'}</button>
              <button class="sutil" onclick={() => (confirmar = null)}>Cancelar</button>
            {:else}
              <button class="sutil perigo" onclick={() => (confirmar = m.id)}>{m.souMestre ? 'Apagar mesa' : 'Sair da mesa'}</button>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  {/if}
  {/if}
{/if}

<style>
  .config { display: flex; gap: 0.75rem; align-items: center; flex-wrap: wrap; }
  .config .pedidos { font-weight: 700; color: var(--acento); }
  .botao-config { margin-left: auto; display: inline-flex; align-items: center; padding: 0.4rem 0.85rem; border-radius: var(--raio);
                  border: 1px solid var(--linha); text-decoration: none; color: var(--tinta); background: var(--papel); }
  .abas { display: flex; gap: 0.25rem; border-bottom: 1px solid var(--linha); margin-bottom: 1rem; }
  .ver { display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; margin: 0.5rem 0 0.6rem; }
  .ver h2 { margin: 0; font-weight: 600; }
  .grade { grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr)); }
  .cartao { display: flex; flex-direction: column; gap: 0.4rem; }
  .cartao h2 { margin: 0; font-size: 1.1rem; }
  .cartao h2 a { color: inherit; text-decoration: none; }
  .cartao h2 a:hover { text-decoration: underline; }
  .cartao p { margin: 0; }
  .cartao .pedidos { font-weight: 700; color: var(--acento); }
  .rostos { display: flex; align-items: center; gap: 0.25rem; flex-wrap: wrap; }
  .acoes-cartao { display: flex; gap: 0.5rem; align-items: center; margin-top: auto; padding-top: 0.35rem; }
  .acoes-cartao button { flex: 1; }
  .acoes-cartao .botao-config { margin-left: 0; padding: 0.4rem 0.7rem; }
  .abas a { padding: 0.55rem 0.9rem; color: var(--tinta-2); text-decoration: none; border-bottom: 2px solid transparent; margin-bottom: -1px; font-weight: 600; }
  .abas a[aria-current='page'] { color: var(--tinta); border-bottom-color: var(--tinta); }
  header { display: flex; align-items: center; gap: 0.75rem; padding: 1rem 0; }
  .voltar { font-size: 1.3rem; padding: 0.3rem 0.7rem; }
  .formularios { display: grid; grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr)); gap: 0.75rem; margin-bottom: 1rem; }
  form { display: grid; gap: 0.6rem; align-content: start; }
  .codigo { font-weight: 700; letter-spacing: 0.15em; text-transform: uppercase; }
  .ok { color: var(--g-moderado); font-weight: 700; margin-bottom: 0.75rem; }
  .erro { margin-bottom: 0.75rem; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.75rem; }
  li.painel { display: grid; gap: 1rem; }
  .topo { display: flex; justify-content: space-between; align-items: start; gap: 1rem; flex-wrap: wrap; }
  .convite { display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; padding: 0.6rem 0.8rem;
             background: rgba(227, 178, 60, 0.18); border-radius: var(--raio); }
  .convite strong { font-size: 1.4rem; }
  .colunas { display: grid; grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr)); gap: 1rem; }
  .colunas h3 { margin-bottom: 0.35rem; }
  .colunas > div { display: grid; gap: 0.4rem; align-content: start; justify-items: start; }
  .nomes { gap: 0.2rem; }
  .nomes li { display: flex; align-items: center; gap: 0.4rem; }
  .nomes button { min-height: 1.8rem; padding: 0.1rem 0.5rem; }
  .rodape { display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; border-top: 1px solid var(--linha); padding-top: 0.75rem; }
  .vazio { padding: 2rem 0; display: grid; gap: 1rem; justify-items: start; }
  .aviso-vez { display: flex; gap: 0.5rem; align-items: baseline; margin: 1rem 0 0.5rem; }
</style>

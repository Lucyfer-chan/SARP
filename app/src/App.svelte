<script lang="ts">
  // Rotas por hash (#/...), para funcionar offline e em qualquer endereço.
  //   #/                       lista de fichas
  //   #/ficha/<id>/<aba>       editor
  //   #/sistemas               pacotes instalados
  //   #/oficina/<aba>          Oficina: explorar, inscrições, minhas publicações
  //   #/oficina/item/<id>      um item da Oficina
  //   #/oficina/publicar/<de>  publicar uma ficha (ficha:<id>) ou um pacote (pacote:<id>)
  //   #/pacote/<id>/<parte>    editor de sistemas: editar um pacote por formulário
  //   #/conta                  entrar / minha conta
  //   #/admin                  administração do SARP
  //   #/relatar                relatar um problema
  //   #/mesas                  mesas da conta
  //   #/mesa/<id>              mesa ao vivo (iniciativa, rolagens; painel para o mestre)
  //   #/mesa/<id>/diario       notas da mesa
  //   #/mesa/<id>/mapa         mapa da mesa
  //   #/mapas                  Meus mapas: o editor de mapas livre
  //   #/mapas/<id>             um dos meus mapas no editor
  import { escolherTema, NOME_TEMA, proximoTema, tema } from './lib/tema.svelte'
  import { ehNativo } from './lib/plataforma'
  import { atualizacao, aplicarAtualizacao } from './lib/atualizacao.svelte'
  import { onMount } from 'svelte'
  import Admin from './componentes/Admin.svelte'
  import JanelaDados from './componentes/JanelaDados.svelte'
  import Relatar from './componentes/Relatar.svelte'
  import { telaAtual } from './lib/relatos'
  import { lembrarVolta } from './lib/volta'
  import Novidades from './componentes/Novidades.svelte'
  import AvisoVersaoNova from './componentes/AvisoVersaoNova.svelte'
  import { vigiarVersoesNovas } from './lib/atualizador.svelte'
  import { vigiarBackups } from './lib/backupAutomatico.svelte'
  import { avisosDeAmigos, vigiarAmigos } from './lib/amigos.svelte'
  import Amigos from './componentes/Amigos.svelte'
  import ChatFlutuante from './componentes/ChatFlutuante.svelte'
  import ConfigMesa from './componentes/ConfigMesa.svelte'
  import Perfil from './componentes/Perfil.svelte'
  import { avisoVez, ligarAvisoDoAparelho, vigiarVez } from './lib/avisoVez.svelte'
  import { temNovidade } from './lib/novidades.svelte'
  import Avatar from './componentes/Avatar.svelte'
  import Conta from './componentes/Conta.svelte'
  import Diario from './componentes/Diario.svelte'
  import MapaMesa from './componentes/MapaMesa.svelte'
  import MeusMapas from './componentes/MeusMapas.svelte'
  import Editor from './componentes/Editor.svelte'
  import Lista from './componentes/Lista.svelte'
  import Mesas from './componentes/Mesas.svelte'
  import MesaAoVivo from './componentes/MesaAoVivo.svelte'
  import EditorSistemas from './componentes/EditorSistemas.svelte'
  import ItemOficina from './componentes/ItemOficina.svelte'
  import Oficina from './componentes/Oficina.svelte'
  import PublicarOficina from './componentes/PublicarOficina.svelte'
  import Sistemas from './componentes/Sistemas.svelte'
  import { estado } from './lib/estado.svelte'

  let hash = $state(location.hash || '#/')
  const partes = $derived(hash.replace(/^#\/?/, '').split('/'))
  const irPara = (rota: string) => { location.hash = rota }
  onMount(() => { estado.iniciarSync(); vigiarVersoesNovas(); vigiarBackups(); vigiarVez(); vigiarAmigos() })
  let erroAviso = $state('')
  const hora = (t: number | null) => (t ? new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '')
  /** Os mapas ocupam a tela toda. No mapa da mesa, o menu continua em cima; no editor de Meus mapas, ele fica de fora. */
  const telaCheia = $derived((partes[0] === 'mesa' && partes[2] === 'mapa') || (partes[0] === 'mapas' && !!partes[1]))
  const semMenu = $derived(partes[0] === 'mapas' && !!partes[1])
  let alturaMenu = $state(0)
  /** Qual item do menu acende em cada rota. */
  const secao = $derived.by(() => {
    const p = partes[0]
    if (p === '' || p === 'ficha') return 'fichas'
    if (p === 'mesa' || p === 'mesas') return 'mesas'
    if (p === 'pacote' || p === 'sistemas') return 'sistemas'
    if (p === 'admin') return 'conta'
    return p
  })
  let menuAberto = $state(false)
  /** de onde a pessoa veio ao abrir "Relatar um problema" (sem os ids) */
  let telaAnterior = $state('')
  // administração: quantos relatos esperam (uma leitura por abertura do app)
  let contouRelatos = false
  $effect(() => {
    if (!estado.conta || !estado.perfil?.admin || contouRelatos) return
    contouRelatos = true
    estado.admin.contarRelatos().then((n) => (estado.relatosAbertos = n)).catch(() => {})
  })
  const nomeConta = $derived(estado.perfil?.nome ?? estado.conta?.usuario ?? '')
  const statusSync = $derived(!estado.conta ? 'Entre para sincronizar as fichas entre aparelhos'
    : estado.status === 'sincronizando' ? 'Sincronizando…'
    : estado.status === 'ok' ? `Sincronizado às ${hora(estado.ultimaSync)}`
    : estado.status === 'offline' ? 'Sem conexão: as mudanças ficam guardadas aqui'
    : estado.mensagemSync || 'Conectando…')
</script>

<svelte:window onhashchange={() => { if (partes[0] !== 'relatar') telaAnterior = telaAtual(hash); lembrarVolta(hash, location.hash || '#/'); hash = location.hash || '#/'; menuAberto = false; scrollTo(0, 0) }}
               onkeydown={(e) => { if (e.key === 'Escape') menuAberto = false }} />

{#if atualizacao.disponivel}
  <div class="atualizacao" role="status">
    <span>Há uma versão nova do SARP. Ela entra na próxima troca de tela.</span>
    <button class="primario" onclick={aplicarAtualizacao}>Atualizar agora</button>
  </div>
{/if}
<AvisoVersaoNova />
{#if avisoVez.atual}
  {@const v = avisoVez.atual}
  <div class="vez" role="alert">
    <span><strong>É a vez de {v.personagem}</strong> · rodada {v.rodada} em {v.nomeMesa}</span>
    {#if !(partes[0] === 'mesa' && partes[1] === v.mesa && !partes[2])}
      <a class="botao-vez" href="#/mesa/{v.mesa}">Abrir a mesa</a>
    {/if}
    {#if !avisoVez.doAparelho}
      <button class="sutil" onclick={async () => { erroAviso = (await ligarAvisoDoAparelho(true)) ?? '' }}>Avisar também com o app escondido</button>
    {/if}
    <button onclick={() => (avisoVez.atual = null)}>OK</button>
    {#if erroAviso}<span class="pequeno erro">{erroAviso}</span>{/if}
  </div>
{/if}

{#snippet itens()}
  <a href="#/" class:ativo={secao === 'fichas'} aria-current={secao === 'fichas' ? 'page' : undefined}>Fichas</a>
  {#if estado.conta}
    <a href="#/mesas" class:ativo={secao === 'mesas'} aria-current={secao === 'mesas' ? 'page' : undefined}>Mesas</a>
    <a href="#/mapas" class:ativo={secao === 'mapas'} aria-current={secao === 'mapas' ? 'page' : undefined} title="Meus mapas">Mapas</a>
    <a href="#/amigos" class:ativo={secao === 'amigos'} aria-current={secao === 'amigos' ? 'page' : undefined}>
      Amigos{#if avisosDeAmigos()}<span class="contador" aria-label="({avisosDeAmigos()} novos)">{avisosDeAmigos()}</span>{/if}</a>
  {/if}
  <a href="#/oficina" class:ativo={secao === 'oficina'} aria-current={secao === 'oficina' ? 'page' : undefined}>Oficina</a>
  <a href="#/sistemas" class:ativo={secao === 'sistemas'} aria-current={secao === 'sistemas' ? 'page' : undefined}>Sistemas</a>
  <!-- os PDFs das regras ficam no site; nos apps instalados, estão na página de Releases -->
  {#if !ehNativo}<a href="/livros/" target="_blank" rel="noopener" title="Livros de regras (PDF)">Livros <span aria-hidden="true">↗</span></a>{/if}
{/snippet}

{#snippet botaoTema()}
  <!-- um toque passa para o próximo: automático → claro → escuro -->
  <button type="button" class="sutil tema" onclick={() => escolherTema(proximoTema(tema.escolha))}
          aria-label="Tema: {NOME_TEMA[tema.escolha]}. Mudar para {NOME_TEMA[proximoTema(tema.escolha)]}"
          title="Tema: {NOME_TEMA[tema.escolha]}. Toque para mudar para {NOME_TEMA[proximoTema(tema.escolha)]}.">
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      {#if tema.escolha === 'claro'}
        <circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
      {:else if tema.escolha === 'escuro'}
        <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" />
      {:else}
        <circle cx="12" cy="12" r="8.5" /><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" />
      {/if}
    </svg>
  </button>
{/snippet}

{#if !semMenu}
  <header class="menu" class:colado={telaCheia} bind:offsetHeight={alturaMenu}>
    <nav class="barra" aria-label="Menu principal">
      <a href="#/" class="marca">SARP</a>
      <!-- a versão é o caminho para as Novidades; a bolinha avisa de uma versão que o aparelho ainda não viu -->
      <a href="#/novidades" class="versao-app" class:ativo={secao === 'novidades'} aria-current={secao === 'novidades' ? 'page' : undefined}
         aria-label="v{__VERSAO__}: ver as novidades{temNovidade() ? ' (versão nova)' : ''}"
         title="Versão do app. Toque para ver as novidades.">v{__VERSAO__}{#if temNovidade()}<span class="ponto-novo" aria-hidden="true"></span>{/if}</a>
      <div class="itens largo">{@render itens()}</div>
      <div class="direita">
        {@render botaoTema()}
        <a href="#/conta" class="conta est-{estado.conta ? estado.status : 'fora'}" class:ativo={secao === 'conta'} title={statusSync}>
          {#if estado.conta}
            <span class="foto">
              <Avatar usuario={estado.conta.usuario} nome={nomeConta} cor={estado.perfil?.cor ?? null} versao={estado.perfil?.avatar ?? null} tamanho={26} />
              <span class="ponto" aria-hidden="true"></span>
            </span>
            <span class="largo nome">{nomeConta}</span>
            {#if estado.perfil?.admin && estado.relatosAbertos}<span class="ponto-novo" title="Relatos de problema esperando" aria-label="({estado.relatosAbertos} relatos de problema)"></span>{/if}
            <span class="sr">{statusSync}</span>
          {:else}
            Entrar
          {/if}
        </a>
        <button class="sutil abrir estreito" onclick={() => (menuAberto = !menuAberto)} aria-expanded={menuAberto} aria-controls="menu-gaveta">
          <span aria-hidden="true">☰</span> Menu{#if avisosDeAmigos()}<span class="ponto-novo" aria-label="(avisos em Amigos)"></span>{/if}
        </button>
      </div>
    </nav>
    {#if menuAberto}
      <div class="gaveta estreito" id="menu-gaveta">
        <div class="itens">{@render itens()}</div>
        <p class="status est-{estado.conta ? estado.status : 'fora'}">{statusSync} · <a href="#/relatar">Relatar um problema</a></p>
      </div>
    {/if}
  </header>
{/if}

<div class="pagina" class:cheia={telaCheia} style:--altura-menu={semMenu ? '0px' : `${alturaMenu}px`}>
  {#if partes[0] === 'ficha' && partes[1]}
    {#key partes[1]}
      <Editor id={partes[1]} aba={partes[2] ?? 'personagem'} {irPara} />
    {/key}
  {:else if partes[0] === 'mesa' && partes[1] && partes[2] === 'ficha' && partes[3] && partes[4]}
    {#key partes.slice(0, 5).join('/')}
      <Editor id={partes[4]} mesa={{ id: partes[1], dono: decodeURIComponent(partes[3]) }} aba={partes[5] ?? 'personagem'} {irPara} />
    {/key}
  {:else if partes[0] === 'mesa' && partes[1] && partes[2] === 'mapa'}
    {#key partes[1]}<MapaMesa id={partes[1]} {irPara} />{/key}
  {:else if partes[0] === 'mesa' && partes[1] && partes[2] === 'diario'}
    {#key partes[1]}<Diario id={partes[1]} {irPara} />{/key}
  {:else if partes[0] === 'mesa' && partes[1]}
    {#key partes[1]}<MesaAoVivo id={partes[1]} {irPara} />{/key}
  {:else if partes[0] === 'pacote' && partes[1]}
    {#key partes[1]}<EditorSistemas id={decodeURIComponent(partes[1])} secaoAtual={partes[2] ?? 'geral'} {irPara} />{/key}
  {:else if partes[0] === 'oficina' && partes[1] === 'item' && partes[2]}
    {#key partes[2]}<ItemOficina id={partes[2]} {irPara} />{/key}
  {:else if partes[0] === 'oficina' && partes[1] === 'publicar' && partes[2]}
    {#key partes[2]}<PublicarOficina origem={partes.slice(2).join('/')} {irPara} />{/key}
  {:else if partes[0] === 'oficina'}
    <Oficina aba={partes[1] ?? 'explorar'} {irPara} />
  {:else if partes[0] === 'mapas'}
    <MeusMapas aberto={partes[1] || null} {irPara} />
  {:else if partes[0] === 'amigos'}
    <Amigos usuario={partes[1] ? decodeURIComponent(partes[1]) : null} {irPara} />
  {:else if partes[0] === 'mesas' && partes[1] && partes[2] === 'configuracoes'}
    <ConfigMesa id={partes[1]} {irPara} />
  {:else if partes[0] === 'perfil' && partes[1]}
    <Perfil usuario={decodeURIComponent(partes[1])} {irPara} />
  {:else if partes[0] === 'mesas' && partes[1] === 'encontrar'}
    <Mesas aba="encontrar" {irPara} />
  {:else if partes[0] === 'mesas'}
    <Mesas {irPara} />
  {:else if partes[0] === 'admin'}
    <Admin {irPara} />
  {:else if partes[0] === 'conta'}
    <Conta {irPara} />
  {:else if partes[0] === 'relatar'}
    <Relatar de={telaAnterior} {irPara} />
  {:else if partes[0] === 'novidades'}
    <Novidades />
  {:else if partes[0] === 'sistemas'}
    <Sistemas {irPara} />
  {:else}
    <Lista {irPara} />
  {/if}
</div>

<JanelaDados rota={partes} />

<ChatFlutuante />

<style>
  .atualizacao {
    position: sticky; top: 0; z-index: 50;
    display: flex; gap: 0.75rem; align-items: center; justify-content: center; flex-wrap: wrap;
    padding: 0.5rem max(1rem, env(safe-area-inset-left));
    padding-top: max(0.5rem, env(safe-area-inset-top));
    background: var(--papel); border-bottom: 1px solid var(--linha);
  }
  .vez {
    position: sticky; top: 0; z-index: 51;
    display: flex; gap: 0.75rem; align-items: center; justify-content: center; flex-wrap: wrap;
    padding: 0.55rem max(1rem, env(safe-area-inset-left));
    padding-top: max(0.55rem, env(safe-area-inset-top));
    background: var(--forte); color: var(--sobre-forte);
  }
  .vez button { min-height: 2.2rem; background: transparent; color: var(--sobre-forte); border-color: var(--sobre-forte); }
  .vez button.sutil { border-color: transparent; text-decoration: underline; }
  .vez .erro { color: var(--sobre-forte); }
  .botao-vez { display: inline-flex; align-items: center; min-height: 2.2rem; padding: 0.35rem 0.85rem; border-radius: var(--raio);
               background: var(--papel); color: var(--tinta); text-decoration: none; font-weight: 700; }
  .pagina {
    max-width: 1040px;
    margin: 0 auto;
    /* embaixo, espaço para o botão Dados, fixo no canto */
    padding: 0 max(1rem, env(safe-area-inset-left)) 4.5rem max(1rem, env(safe-area-inset-right));
  }
  .pagina.cheia { padding-bottom: 2rem; }
  /* ---- menu do topo ---- */
  .menu { background: var(--papel); border-bottom: 1px solid var(--linha); margin-bottom: 1rem; padding-top: env(safe-area-inset-top); }
  .menu.colado { margin-bottom: 0; }
  .barra {
    max-width: 1040px; margin: 0 auto; min-height: 3.25rem;
    padding: 0.35rem max(1rem, env(safe-area-inset-right)) 0.35rem max(1rem, env(safe-area-inset-left));
    display: flex; align-items: center; gap: 1rem;
  }
  .versao-app { display: inline-flex; align-items: center; gap: 0.35rem; min-height: 2.25rem; font-size: 0.72rem; color: var(--tinta-2);
                text-decoration: none; margin-left: -0.35rem; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .versao-app.ativo { color: var(--tinta); font-weight: 700; }
  .versao-app .ponto-novo { margin-left: 0; }
  .versao-app:hover { text-decoration: underline; }
  .versao-app:focus-visible { outline: 2px solid var(--acento); outline-offset: 2px; }
  .marca { font-weight: 700; font-size: 1.15rem; letter-spacing: 0.04em; color: var(--tinta); text-decoration: none; }
  .itens { display: flex; gap: 0.25rem; flex-wrap: wrap; align-items: center; }
  .itens a, .conta {
    display: inline-flex; align-items: center; gap: 0.45rem; min-height: 2.25rem; padding: 0.3rem 0.6rem;
    border-radius: var(--raio); color: var(--tinta); text-decoration: none; white-space: nowrap;
  }
  .itens a:hover, .conta:hover { background: var(--hover-sutil); }
  .itens a:focus-visible, .conta:focus-visible, .marca:focus-visible { outline: 2px solid var(--acento); outline-offset: 2px; }
  .contador { display: inline-grid; place-items: center; min-width: 1.15rem; height: 1.15rem; padding: 0 0.3rem; margin-left: 0.3rem;
              border-radius: 999px; background: var(--perigo); color: #fff; font-size: 0.72rem; font-weight: 700; line-height: 1; }
  .ponto-novo { width: 8px; height: 8px; border-radius: 50%; background: var(--perigo); display: inline-block; margin-left: -0.2rem; }
  .itens a.ativo, .conta.ativo { background: var(--forte); color: var(--sobre-forte); }
  .direita { margin-left: auto; display: flex; align-items: center; gap: 0.5rem; }
  .tema { display: inline-grid; place-items: center; width: 2.25rem; min-height: 2.25rem; padding: 0; color: var(--tinta-2); flex: none; }
  .tema:hover { color: var(--tinta); }
  .foto { position: relative; display: inline-flex; }
  .ponto { position: absolute; right: -2px; bottom: -2px; width: 9px; height: 9px; border-radius: 50%; border: 2px solid var(--papel); background: var(--tinta-2); }
  .est-ok .ponto { background: var(--g-moderado); }
  .est-sincronizando .ponto { background: var(--g-parcial); }
  .est-erro .ponto { background: var(--perigo); }
  .nome { max-width: 12rem; overflow: hidden; text-overflow: ellipsis; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .abrir { gap: 0.4rem; }
  .gaveta { border-top: 1px solid var(--linha); padding: 0.75rem max(1rem, env(safe-area-inset-left)); display: grid; gap: 0.75rem; }
  .gaveta .itens { flex-direction: column; align-items: stretch; }
  .gaveta .itens a { padding: 0.55rem 0.75rem; }
  .status { margin: 0; font-size: 0.85rem; color: var(--tinta-2); }
  .status.est-erro { color: var(--perigo); }
  .estreito { display: none; }
  /* com conta, o menu tem 7 itens: abaixo disto, ele vira o botão Menu */
  @media (max-width: 1080px) {
    .largo { display: none; }
    .estreito { display: inline-flex; }
    .gaveta.estreito { display: grid; }
    .barra { gap: 0.5rem; }
  }
</style>

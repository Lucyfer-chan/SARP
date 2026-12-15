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
  //   #/mesas                  mesas da conta
  //   #/mesa/<id>              mesa ao vivo (iniciativa, rolagens; painel para o mestre)
  //   #/mesa/<id>/diario       notas da mesa
  //   #/mesa/<id>/mapa         mapa da mesa
  //   #/mapas                  Meus mapas: o editor de mapas livre
  //   #/mapas/<id>             um dos meus mapas no editor
  import { escolherTema, tema, type Tema } from './lib/tema.svelte'
  import { ehNativo } from './lib/plataforma'
  import { atualizacao, aplicarAtualizacao } from './lib/atualizacao.svelte'
  import { onMount } from 'svelte'
  import Admin from './componentes/Admin.svelte'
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
  onMount(() => estado.iniciarSync())
  const hora = (t: number | null) => (t ? new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '')
</script>

<svelte:window onhashchange={() => { hash = location.hash || '#/'; scrollTo(0, 0) }} />

{#if atualizacao.disponivel}
  <div class="atualizacao" role="status">
    <span>Há uma versão nova do SARP. Ela entra na próxima troca de tela.</span>
    <button class="primario" onclick={aplicarAtualizacao}>Atualizar agora</button>
  </div>
{/if}

<div class="pagina">
  {#if partes[0] === 'ficha' && partes[1]}
    {#key partes[1]}
      <Editor id={partes[1]} aba={partes[2] ?? 'personagem'} {irPara} />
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
  {:else if partes[0] === 'mesas'}
    <Mesas {irPara} />
  {:else if partes[0] === 'admin'}
    <Admin {irPara} />
  {:else if partes[0] === 'conta'}
    <Conta {irPara} />
  {:else if partes[0] === 'sistemas'}
    <Sistemas {irPara} />
  {:else}
    <Lista {irPara} />
    <footer>
      <span class="links">
        <a href="#/sistemas">Sistemas instalados</a>
        <a href="#/oficina">Oficina</a>
        {#if estado.conta}<a href="#/mesas">Mesas</a><a href="#/mapas">Meus mapas</a>{/if}
        <!-- os PDFs das regras ficam no site; nos apps instalados, estão na página de Releases -->
        {#if !ehNativo}<a href="/livros/" target="_blank" rel="noopener">Livros de regras</a>{/if}
      </span>
      <label class="tema">
        <span>Tema</span>
        <select value={tema.escolha} onchange={(e) => escolherTema((e.currentTarget as HTMLSelectElement).value as Tema)}>
          <option value="auto">Automático</option>
          <option value="claro">Claro</option>
          <option value="escuro">Escuro</option>
        </select>
      </label>
      <a href="#/conta" class="sync est-{estado.status}">
        {#if estado.conta}
          <Avatar usuario={estado.conta.usuario} nome={estado.perfil?.nome ?? estado.conta.usuario}
                  cor={estado.perfil?.cor ?? null} versao={estado.perfil?.avatar ?? null} tamanho={22} />
        {/if}
        <span>
        {#if !estado.conta}Entrar para sincronizar entre aparelhos
        {:else if estado.status === 'sincronizando'}Sincronizando…
        {:else if estado.status === 'ok'}{estado.perfil?.nome ?? estado.conta.usuario} · sincronizado às {hora(estado.ultimaSync)}
        {:else if estado.status === 'offline'}{estado.perfil?.nome ?? estado.conta.usuario} · sem conexão, mudanças guardadas aqui
        {:else}{estado.perfil?.nome ?? estado.conta.usuario} · {estado.mensagemSync || 'conectando…'}{/if}
        </span>
      </a>
    </footer>
  {/if}
</div>

<style>
  .tema { display: inline-flex; align-items: center; gap: 0.4rem; font-size: 0.85rem; color: var(--tinta-2); }
  .tema select { width: auto; min-height: 2rem; padding: 0.15rem 0.4rem; }
  .atualizacao {
    position: sticky; top: 0; z-index: 50;
    display: flex; gap: 0.75rem; align-items: center; justify-content: center; flex-wrap: wrap;
    padding: 0.5rem max(1rem, env(safe-area-inset-left));
    padding-top: max(0.5rem, env(safe-area-inset-top));
    background: var(--papel); border-bottom: 1px solid var(--linha);
  }
  .pagina {
    max-width: 1040px;
    margin: 0 auto;
    padding: 0 max(1rem, env(safe-area-inset-left)) 2rem max(1rem, env(safe-area-inset-right));
  }
  footer { margin-top: 2.5rem; padding-top: 1rem; border-top: 1px solid var(--linha); display: flex; justify-content: space-between; gap: 1rem; flex-wrap: wrap; }
  footer a { color: var(--tinta); }
  .links { display: flex; gap: 1.25rem; }
  .sync { display: inline-flex; gap: 0.5rem; align-items: center; }
  .sync.est-ok { color: var(--g-moderado); }
  .sync.est-erro { color: var(--perigo); }
  .sync.est-offline, .sync.est-desligado { color: var(--tinta-2); }
</style>

<script lang="ts">
  import { estado, lerArquivo } from '../lib/estado.svelte'
  import { novoPacote } from '../lib/editor-sistemas'
  import { salvarArquivo } from '../lib/plataforma'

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

  // ----- criar pacote -----
  let criando = $state(false)
  let nome = $state('')
  let tipo = $state<'cenario' | 'modulo'>('cenario')
  let herda = $state('sarp-core')
  const pais = $derived(estado.sistemas.map((s) => s.pacote.pacote)
    .filter((m) => (tipo === 'modulo' ? m.tipo === 'core' : m.tipo !== 'modulo')))
  function criar(ev: SubmitEvent) {
    ev.preventDefault()
    if (!nome.trim()) return
    const p = novoPacote({ nome, tipo, herda }, estado.catalogo.keys())
    estado.salvarPacote(p)
    irPara(`#/pacote/${p.pacote.id}/geral`)
  }
  async function baixar(id: string) {
    mensagem = ''; erro = ''
    const y = estado.pacoteEmYaml(id)
    if (!y) return
    const r = await salvarArquivo(y.nome, y.texto)
    if (r) mensagem = r
  }
</script>

<header>
  <button class="sutil voltar" onclick={() => irPara('#/')} aria-label="Voltar para as fichas">←</button>
  <h1>Sistemas</h1>
  <button onclick={importar}>Importar</button>
  <button class="primario" onclick={() => (criando = !criando)}>Criar pacote</button>
</header>

{#if criando}
  <form class="painel criar" onsubmit={criar}>
    <h2>Pacote novo</h2>
    <p class="pequeno mudo">Um cenário herda todas as regras de outro e muda só o que você quiser. Um módulo é um
      pedaço opcional (ex.: magia) que cenários podem ligar.</p>
    <div class="grade">
      <label class="campo"><span>Nome</span><input bind:value={nome} required placeholder="ex.: Aerthe Sombrio" /></label>
      <label class="campo"><span>Tipo</span>
        <select bind:value={tipo} onchange={() => (herda = 'sarp-core')}>
          <option value="cenario">Cenário</option><option value="modulo">Módulo</option>
        </select></label>
      <label class="campo"><span>{tipo === 'modulo' ? 'Requer' : 'Herda de'}</span>
        <select bind:value={herda}>{#each pais as m}<option value={m.id}>{m.nome}</option>{/each}</select></label>
    </div>
    <div class="botoes">
      <button class="primario" type="submit" disabled={!nome.trim()}>Criar e abrir</button>
      <button class="sutil" type="button" onclick={() => (criando = false)}>Cancelar</button>
    </div>
  </form>
{/if}

<p class="mudo intro">
  Cada sistema é um pacote. Para um homebrew, crie um pacote que herde de outro e mude só o que quiser,
  por formulário (Editar) ou escrevendo o YAML e importando. Um pacote com o mesmo id de um do app o substitui.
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
            {#if s.oficina} · <a href="#/oficina/item/{s.oficina}">da Oficina</a>{/if}
          </p>
        </div>
        <div class="acoes">
          <a class="botao" href="#/pacote/{m.id}/geral">Editar</a>
          <button class="sutil" onclick={() => baixar(m.id)}>Baixar</button>
          {#if s.importado && estado.conta}<a class="botao" href="#/oficina/publicar/pacote:{encodeURIComponent(m.id)}">Publicar</a>{/if}
          {#if s.importado}
            <button class="sutil perigo" onclick={() => {
              const msg = estado.idsEmbutidos.has(m.id) ? `Apagar suas mudanças em "${m.nome}" e voltar ao original do app?` : `Remover o pacote "${m.nome}" deste aparelho?`
              if (confirm(msg)) estado.removerPacote(m.id)
            }}>{estado.idsEmbutidos.has(m.id) ? 'Voltar ao original' : 'Remover'}</button>
          {/if}
        </div>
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
  .criar { display: grid; gap: 0.6rem; margin-bottom: 1rem; }
  .grade { display: grid; grid-template-columns: repeat(auto-fill, minmax(13rem, 1fr)); gap: 0.6rem; }
  .botoes, .acoes { display: flex; gap: 0.4rem; flex-wrap: wrap; align-items: center; }
  .botao { border: 1px solid var(--linha); border-radius: var(--raio); padding: 0.45rem 0.85rem; text-decoration: none; color: var(--tinta); min-height: 2.5rem; display: inline-flex; align-items: center; }
  .botao:hover { border-color: var(--tinta-2); }
  .linha1 { flex-wrap: wrap; display: flex; justify-content: space-between; gap: 1rem; align-items: start; }
  .problemas { gap: 0.2rem; font-size: 0.9rem; padding-left: 1rem; list-style: disc; }
</style>

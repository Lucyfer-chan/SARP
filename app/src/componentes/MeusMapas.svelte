<script lang="ts">
  // Meus mapas: o editor de mapas livre, fora das mesas. Os mapas ficam na conta; cada um abre
  // no mesmo editor do mapa da mesa (sem tokens nem jogadores), pode ir para a Oficina e servir
  // de começo para o mapa de uma mesa. Os da Oficina chegam aqui pelo "Copiar para Meus mapas".
  import { onDestroy } from 'svelte'
  import { estado } from '../lib/estado.svelte'
  import { LIMITES, type TipoGrade } from '../lib/mapa/geometria'
  import type { ResumoMapa } from '../lib/nuvem/mapa'
  import MapaMesa from './MapaMesa.svelte'

  let { aberto = null, irPara }: { aberto?: string | null; irPara: (rota: string) => void } = $props()

  const nuvem = import('../lib/nuvem/mapa')
  let lugar = $state<string | null>(null)
  let mapas = $state<ResumoMapa[] | null>(null)
  let erro = $state('')
  let parar = () => {}
  $effect(() => {
    if (!estado.conta || lugar) return
    nuvem.then(async (n) => {
      lugar = await n.lugarPessoal()
      parar = n.ouvirMapas(lugar, (l) => (mapas = l), (m) => (erro = m))
    }).catch((e) => (erro = (e as Error).message))
  })
  onDestroy(() => parar())

  let criando = $state(false)
  let nome = $state('')
  let tipo = $state<TipoGrade>('quadrado')
  let colunas = $state(30)
  let linhas = $state(20)
  const limitar = (v: number, a: number, b: number) => Math.max(a, Math.min(b, Math.round(Number(v) || a)))
  async function criar(e: SubmitEvent) {
    e.preventDefault()
    if (!lugar) return
    try {
      const id = await (await nuvem).criarMapa(lugar, nome.trim() || `Mapa ${(mapas?.length ?? 0) + 1}`,
        { tipo, colunas: limitar(colunas, 1, LIMITES.colunas), linhas: limitar(linhas, 1, LIMITES.linhas) })
      criando = false; nome = ''
      irPara(`#/mapas/${id}`)
    } catch (err) { erro = (err as Error).message }
  }
  const quando = (t: number) => new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' })
</script>

{#if aberto && lugar}
  {#key aberto}<MapaMesa id={aberto} pessoal={{ lugar }} {irPara} />{/key}
{:else}
  <header>
    <button class="sutil voltar" onclick={() => irPara('#/')} aria-label="Voltar para as fichas">←</button>
    <div class="titulo">
      <h1>Meus mapas</h1>
      <p class="mudo pequeno">Desenhe mapas para usar nas suas mesas e para publicar na Oficina.</p>
    </div>
    {#if lugar}<button class="primario" onclick={() => (criando = !criando)} aria-expanded={criando}>Novo mapa</button>{/if}
  </header>

  {#if !estado.conta}
    <div class="vazio painel">
      <p>Os mapas ficam na sua conta, para abrir em qualquer aparelho e levar para as mesas.</p>
      <button class="primario" onclick={() => irPara('#/conta')}>Entrar</button>
    </div>
  {:else}
    {#if erro}<p class="erro" role="alert">{erro}</p>{/if}
    {#if criando}
      <form class="painel criar" onsubmit={criar}>
        <label class="campo"><span>Nome</span><input bind:value={nome} placeholder="Taverna do Porto" /></label>
        <fieldset class="campo"><legend>Grid</legend>
          <label class="check"><input type="radio" bind:group={tipo} value="quadrado" /> Quadrados</label>
          <label class="check"><input type="radio" bind:group={tipo} value="hex" /> Hexágonos</label>
        </fieldset>
        <label class="campo num"><span>Colunas</span><input type="number" min="1" max={LIMITES.colunas} bind:value={colunas} /></label>
        <label class="campo num"><span>Linhas</span><input type="number" min="1" max={LIMITES.linhas} bind:value={linhas} /></label>
        <p class="pequeno mudo largo">Cada casa vale 1,5 m. {colunas} × {linhas} casas são {(colunas * 1.5).toLocaleString('pt-BR')} × {(linhas * 1.5).toLocaleString('pt-BR')} m.</p>
        <div class="botoes"><button class="primario">Criar e abrir</button><button type="button" class="sutil" onclick={() => (criando = false)}>Cancelar</button></div>
      </form>
    {/if}

    {#if aberto}
      <p class="mudo">Abrindo o mapa…</p>
    {:else if mapas === null}
      <p class="mudo">Carregando…</p>
    {:else if !mapas.length}
      <div class="vazio painel">
        <p>Você ainda não tem mapas.</p>
        <p class="pequeno mudo">Crie um em "Novo mapa", copie um da <a href="#/oficina/explorar">Oficina</a>,
          ou salve uma cópia de um mapa de mesa ("Este mapa" → "Salvar uma cópia em Meus mapas").</p>
      </div>
    {:else}
      <ul class="lista">
        {#each mapas as m (m.id)}
          <li class="painel">
            <a class="nome" href="#/mapas/{m.id}"><strong>{m.nome}</strong></a>
            <span class="pequeno mudo">{m.grade.colunas} × {m.grade.linhas} {m.grade.tipo === 'hex' ? 'hexágonos' : 'quadrados'}
              · {m.paredes ?? 0} parede{m.paredes === 1 ? '' : 's'} · mudado em {quando(m.atualizado)}</span>
            {#if m.oficina}<a class="pequeno" href="#/oficina/item/{m.oficina}">Na Oficina</a>{/if}
          </li>
        {/each}
      </ul>
      <p class="pequeno mudo">Para usar numa mesa: no mapa da mesa, "Novo mapa" → "Começar de" um destes. Procure mais na <a href="#/oficina/explorar">Oficina</a>.</p>
    {/if}
  {/if}
{/if}

<style>
  header { display: flex; align-items: center; gap: 0.75rem; padding: 1rem 0; flex-wrap: wrap; }
  .titulo { flex: 1; min-width: 12rem; }
  .titulo h1 { margin: 0; }
  .voltar { font-size: 1.3rem; padding: 0.3rem 0.7rem; }
  .vazio { display: grid; gap: 0.5rem; justify-items: start; max-width: 40rem; }
  .criar { display: grid; grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr)); gap: 0.6rem; align-items: end; margin-bottom: 1rem; }
  .criar .largo, .criar .botoes { grid-column: 1 / -1; }
  fieldset { border: 1px solid var(--linha); border-radius: var(--raio); padding: 0.4rem 0.6rem; margin: 0; }
  .check { display: flex; gap: 0.4rem; align-items: center; }
  .lista { list-style: none; margin: 0 0 1rem; padding: 0; display: grid; gap: 0.5rem; }
  .lista li { display: flex; flex-wrap: wrap; gap: 0.25rem 1rem; align-items: baseline; }
  .nome { color: var(--tinta); text-decoration: none; font-size: 1.05rem; }
  .nome:hover { text-decoration: underline; }
</style>

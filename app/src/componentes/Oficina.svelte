<script lang="ts">
  import AlternarExibicao from './AlternarExibicao.svelte'
  import { exibicao } from '../lib/exibicao.svelte'
  // Oficina: explorar o que outras pessoas publicaram, as suas inscrições e as suas publicações.
  import { estado } from '../lib/estado.svelte'
  import { nomeTipo, quando, TIPOS, type ItemOficina } from '../lib/oficina'
  import Avatar from './Avatar.svelte'

  let { aba, irPara }: { aba: string; irPara: (rota: string) => void } = $props()

  const abaAtual = $derived(['explorar', 'inscricoes', 'minhas'].includes(aba) ? aba : 'explorar')

  // ----- filtros (explorar e minhas) -----
  let busca = $state('')
  let tipo = $state('')
  let sistema = $state('')
  let ordem = $state('populares')
  let itens = $state<ItemOficina[]>([])
  let mais = $state(false)
  let pagina = $state(0)
  let carregando = $state(false)
  let erro = $state('')

  const sistemasConhecidos = $derived(estado.sistemas.filter((s) => s.pacote.pacote.tipo !== 'modulo').map((s) => s.pacote.pacote))

  async function buscar(continuar = false) {
    if (!estado.conta || abaAtual === 'inscricoes') return
    carregando = true; erro = ''
    try {
      const r = await estado.oficina.listar({
        q: busca.trim(), tipo, sistema, ordem, pagina: continuar ? pagina + 1 : 0, meus: abaAtual === 'minhas' ? 1 : undefined,
      })
      itens = continuar ? [...itens, ...r.itens] : r.itens
      mais = r.mais; pagina = r.pagina
    } catch (e) { erro = (e as Error).message }
    carregando = false
  }
  // busca de novo quando muda aba ou filtro (o texto espera a pessoa parar de digitar)
  let espera: ReturnType<typeof setTimeout>
  $effect(() => {
    void abaAtual; void tipo; void sistema; void ordem
    const b = busca
    clearTimeout(espera)
    espera = setTimeout(() => buscar(), b ? 300 : 0)
  })

  // ----- inscrições -----
  let atualizando = $state(false)
  let avisoInscricoes = $state('')
  async function atualizarAgora() {
    atualizando = true; avisoInscricoes = ''
    try {
      const n = await estado.atualizarInscricoes()
      avisoInscricoes = n ? `${n} item(ns) atualizado(s).` : 'Tudo em dia.'
    } catch (e) { avisoInscricoes = (e as Error).message }
    atualizando = false
  }
  const precisaSistema = (sid: string | null) => !!sid && !estado.sistema(sid)

  // ----- publicar algo seu -----
  let escolhendo = $state(false)
  const fichasMinhas = $derived(estado.fichas.map((f) => ({ id: f.id, nome: f.dados.ficha.nome || 'Sem nome', publicada: f.dados.ficha.publicada })))
  const pacotesMeus = $derived(estado.sistemas.filter((s) => s.importado).map((s) => s.pacote.pacote))

  const estrelas = (n: number | null) => (n === null ? '' : '★'.repeat(Math.round(n)) + '☆'.repeat(5 - Math.round(n)))
</script>

<header>
  <button class="sutil voltar" onclick={() => irPara('#/')} aria-label="Voltar para as fichas">←</button>
  <div class="titulo">
    <h1>Oficina</h1>
    <p class="mudo pequeno">Personagens, NPCs, sistemas e módulos que as pessoas do SARP compartilham.</p>
  </div>
  {#if estado.conta}<button class="primario" onclick={() => (escolhendo = !escolhendo)} aria-expanded={escolhendo}>Publicar</button>{/if}
</header>

{#if !estado.conta}
  <div class="painel vazio">
    <p>A Oficina fica na nuvem. Entre numa conta para explorar, publicar e se inscrever.</p>
    <button class="primario" onclick={() => irPara('#/conta')}>Entrar</button>
    {#if estado.inscricoes.length}<p class="pequeno mudo">Suas {estado.inscricoes.length} inscrições continuam neste aparelho.</p>{/if}
  </div>
{:else}
  {#if escolhendo}
    <section class="painel publicar">
      <h2>O que você quer publicar?</h2>
      <div class="colunas">
        <div>
          <h3>Fichas</h3>
          {#if fichasMinhas.length}
            <ul>{#each fichasMinhas as f (f.id)}
              <li><a href="#/oficina/publicar/ficha:{f.id}">{f.nome}</a>{#if f.publicada}<span class="mudo pequeno"> · publicada: nova versão</span>{/if}</li>
            {/each}</ul>
          {:else}<p class="mudo pequeno">Nenhuma ficha neste aparelho.</p>{/if}
        </div>
        <div>
          <h3>Sistemas e módulos seus</h3>
          {#if pacotesMeus.length}
            <ul>{#each pacotesMeus as p (p.id)}<li><a href="#/oficina/publicar/pacote:{p.id}">{p.nome}</a> <span class="mudo pequeno">· {p.tipo === 'modulo' ? 'módulo' : 'sistema'}</span></li>{/each}</ul>
          {:else}<p class="mudo pequeno">Crie ou importe um pacote em <a href="#/sistemas">Sistemas</a>. Os que vêm com o app não podem ser publicados.</p>{/if}
        </div>
      </div>
    </section>
  {/if}

  <nav class="abas" aria-label="Partes da Oficina">
    <a href="#/oficina/explorar" class:ativa={abaAtual === 'explorar'} aria-current={abaAtual === 'explorar' ? 'page' : undefined}>Explorar</a>
    <a href="#/oficina/inscricoes" class:ativa={abaAtual === 'inscricoes'} aria-current={abaAtual === 'inscricoes' ? 'page' : undefined}>Inscrições ({estado.inscricoes.length})</a>
    <a href="#/oficina/minhas" class:ativa={abaAtual === 'minhas'} aria-current={abaAtual === 'minhas' ? 'page' : undefined}>Minhas publicações</a>
  </nav>

  {#if abaAtual === 'inscricoes'}
    <div class="barra">
      <p class="mudo pequeno">Tudo aqui fica no aparelho e funciona sem conexão. As versões novas chegam sozinhas na sincronização.</p>
      <span class="botoes-barra">
        <button onclick={atualizarAgora} disabled={atualizando}>{atualizando ? 'Procurando…' : 'Procurar versões novas'}</button>
        {#if estado.inscricoes.length}<AlternarExibicao tela="oficina" />{/if}
      </span>
    </div>
    {#if avisoInscricoes}<p class="pequeno" role="status">{avisoInscricoes}</p>{/if}
    {#if !estado.inscricoes.length}
      <p class="mudo vazio">Você ainda não se inscreveu em nada. Explore a Oficina e toque em <strong>Inscrever</strong>.</p>
    {:else}
      <ul class="grade" class:em-lista={exibicao.oficina === 'lista'}>
        {#each estado.inscricoes as i (i.id)}
          <li class="cartao">
            <a class="capa t-{i.tipo}" href="#/oficina/item/{i.id}"><span>{nomeTipo(i.tipo)}</span></a>
            <div class="corpo">
              <a href="#/oficina/item/{i.id}"><strong>{i.titulo}</strong></a>
              <p class="pequeno mudo">versão {i.rotulo}{i.sistema && i.tipo !== 'sistema' ? ` · ${i.sistema}` : ''}</p>
              {#if i.removido}<p class="pequeno erro">Apagado da Oficina. A cópia continua aqui, sem atualizações.</p>
              {:else if i.oculto}<p class="pequeno erro">Escondido pela moderação: não recebe versões novas.</p>{/if}
              {#if precisaSistema(i.sistema) && i.tipo !== 'sistema'}
                <p class="pequeno erro">Precisa do sistema "{i.sistema}". <a href="#/oficina/explorar" onclick={() => { sistema = i.sistema ?? ''; tipo = 'sistema' }}>Procurar</a></p>
              {/if}
              {#if i.removido}<button class="sutil pequeno" onclick={() => estado.esquecerInscricao(i.id)}>Tirar do aparelho</button>{/if}
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  {:else}
    <div class="filtros">
      <input type="search" bind:value={busca} placeholder="Procurar por nome, descrição, etiqueta ou autor…" aria-label="Procurar na Oficina" />
      <div class="chips" role="radiogroup" aria-label="Tipo">
        <button role="radio" aria-checked={tipo === ''} class:ativo={tipo === ''} onclick={() => (tipo = '')}>Tudo</button>
        {#each TIPOS as t}
          <button role="radio" aria-checked={tipo === t.id} class:ativo={tipo === t.id} onclick={() => (tipo = t.id)}>{t.plural}</button>
        {/each}
      </div>
      <select bind:value={sistema} aria-label="Sistema">
        <option value="">Qualquer sistema</option>
        {#each sistemasConhecidos as s (s.id)}<option value={s.id}>{s.nome}</option>{/each}
      </select>
      <select bind:value={ordem} aria-label="Ordem">
        <option value="populares">Mais inscritos</option>
        <option value="nota">Melhor avaliados</option>
        <option value="atualizados">Atualizados há pouco</option>
        <option value="novos">Mais novos</option>
      </select>
      <AlternarExibicao tela="oficina" />
    </div>

    {#if erro}<p class="erro">{erro}</p>{/if}
    {#if !carregando && !itens.length && !erro}
      <p class="mudo vazio">{abaAtual === 'minhas' ? 'Você ainda não publicou nada. Toque em Publicar.' : busca || tipo || sistema ? 'Nada encontrado com esses filtros.' : 'A Oficina está vazia. Seja a primeira pessoa a publicar algo!'}</p>
    {/if}
    <ul class="grade" class:em-lista={exibicao.oficina === 'lista'}>
      {#each itens as it (it.id)}
        <li class="cartao" class:oculto={it.oculto}>
          <a class="capa t-{it.tipo}" href="#/oficina/item/{it.id}"><span>{nomeTipo(it.tipo)}</span>
            {#if it.inscrito}<span class="selo">inscrito</span>{/if}</a>
          <div class="corpo">
            <a href="#/oficina/item/{it.id}"><strong>{it.titulo}</strong></a>
            <p class="autor pequeno mudo"><Avatar usuario={it.autor} nome={it.autorNome} tamanho={16} /> {it.autorNome}</p>
            <p class="pequeno mudo">
              {#if it.nota.votos}<span class="estrelas" aria-label="Nota {it.nota.media} de 5">{estrelas(it.nota.media)}</span> ({it.nota.votos}) · {/if}
              {#if it.tipo !== 'mapa'}{it.inscritos} inscrito{it.inscritos === 1 ? '' : 's'} · {/if}v{it.versao.rotulo}
            </p>
            <p class="pequeno mudo">{it.sistema && it.tipo !== 'sistema' ? `${it.sistema} · ` : ''}atualizado em {quando(it.atualizado)}</p>
            {#if it.oculto}<p class="pequeno erro">Escondido pela moderação</p>{/if}
          </div>
        </li>
      {/each}
    </ul>
    {#if mais}<button class="mais" onclick={() => buscar(true)} disabled={carregando}>{carregando ? 'Carregando…' : 'Mostrar mais'}</button>{/if}
  {/if}
{/if}

<style>
  header { display: flex; align-items: center; gap: 0.75rem; padding: 1rem 0; }
  .titulo { flex: 1; }
  .voltar { font-size: 1.3rem; padding: 0.3rem 0.7rem; }
  .vazio { padding: 2rem 0; max-width: 60ch; }
  .painel.vazio { padding: 1.5rem; display: grid; gap: 0.75rem; justify-items: start; }
  .publicar { margin-bottom: 1rem; display: grid; gap: 0.5rem; }
  .colunas { display: grid; grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr)); gap: 1rem; }
  .colunas ul { padding-left: 1.1rem; margin: 0.3rem 0 0; display: grid; gap: 0.25rem; }
  .abas { display: flex; gap: 0.25rem; flex-wrap: wrap; border-bottom: 1px solid var(--linha); margin-bottom: 1rem; }
  .filtros :global(.alternar) { margin-left: auto; }
  .botoes-barra { display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; }
  .abas a { padding: 0.5rem 0.75rem; text-decoration: none; color: var(--tinta-2); border-bottom: 3px solid transparent; margin-bottom: -1px; }
  .abas a.ativa { color: var(--tinta); border-bottom-color: var(--tinta); font-weight: 700; }
  .barra { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; margin-bottom: 0.75rem; }
  .filtros { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 1rem; align-items: center; }
  .filtros input { flex: 1 1 100%; }
  .filtros select { width: auto; }
  .chips { display: flex; flex-wrap: wrap; gap: 0.25rem; flex: 1 1 auto; }
  .chips button { border-radius: 999px; padding: 0.3rem 0.8rem; min-height: 2.25rem; }
  .chips .ativo { background: var(--forte); color: var(--sobre-forte); border-color: var(--forte); }
  .grade { list-style: none; padding: 0; margin: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr)); gap: 0.75rem; }
  .cartao { background: var(--papel); border: 1px solid var(--linha); border-radius: var(--raio); overflow: hidden; display: grid; grid-template-rows: auto 1fr; }
  .cartao.oculto { opacity: 0.65; }
  .capa { position: relative; display: flex; align-items: flex-end; height: 4.5rem; padding: 0.5rem 0.75rem; text-decoration: none; color: #fff; font-weight: 700; letter-spacing: 0.02em; }
  .t-personagem { background: var(--g-sucesso); }
  .t-npc { background: var(--g-catastrofica); }
  .t-sistema { background: var(--g-excepcional); }
  .t-modulo { background: var(--g-moderado); }
  .t-mapa { background: var(--g-parcial); color: var(--g-critico); }
  .selo { position: absolute; top: 0.5rem; right: 0.5rem; font-size: 0.75rem; font-weight: 400; background: rgba(0, 0, 0, 0.35); border-radius: 999px; padding: 0 0.5rem; }
  .corpo { padding: 0.65rem 0.75rem 0.8rem; display: grid; gap: 0.2rem; align-content: start; }
  .corpo > a { color: var(--tinta); text-decoration: none; }
  .corpo > a:hover strong { text-decoration: underline; }
  .autor { display: flex; align-items: center; gap: 0.35rem; }
  .estrelas { color: #b8860b; letter-spacing: 0.05em; }
  .mais { margin: 1rem auto; display: block; }
  /* em lista: uma linha por item, com a faixa do tipo à esquerda */
  .grade.em-lista { grid-template-columns: minmax(0, 1fr); gap: 0.4rem; }
  .em-lista .cartao { grid-template-columns: 6.5rem minmax(0, 1fr); grid-template-rows: auto; }
  .em-lista .capa { height: auto; align-items: center; font-size: 0.82rem; padding: 0.4rem 0.6rem; }
  .em-lista .selo { top: auto; bottom: 0.3rem; right: auto; left: 0.6rem; font-size: 0.68rem; }
  /* depois do nome, os detalhes correm na mesma linha */
  .em-lista .corpo { padding: 0.45rem 0.75rem; display: flex; flex-wrap: wrap; align-items: center; column-gap: 0.9rem; row-gap: 0.05rem; }
  .em-lista .corpo > a { flex-basis: 100%; }
  .em-lista .corpo p { margin: 0; }
  @media (max-width: 480px) { .em-lista .cartao { grid-template-columns: 5.25rem minmax(0, 1fr); } .em-lista .capa { font-size: 0.72rem; } }
</style>

<script lang="ts">
  // Página de um item da Oficina: inscrever, copiar, avaliar, versões, comentários e moderação.
  import { estado } from '../lib/estado.svelte'
  import MandarParaAmigo from './MandarParaAmigo.svelte'
  import { calcular } from '../lib/motor/ficha'
  import { resumoOrigem } from '../lib/motor/origem'
  import {
    lerFicha, lerPacote, nomeTipo, quando, type ComentarioOficina, type ItemOficina, type VersaoOficina,
  } from '../lib/oficina'
  import Avatar from './Avatar.svelte'
  import Tabuleiro from './mapa/Tabuleiro.svelte'
  import Retrato from './Retrato.svelte'
  import { lerMapaExportado, resumoDoMapa } from '../lib/mapa/exportar'

  let { id, irPara }: { id: string; irPara: (rota: string) => void } = $props()

  let item = $state<ItemOficina | null>(null)
  let versoes = $state<VersaoOficina[]>([])
  let comentarios = $state<ComentarioOficina[]>([])
  let admin = $state(false)
  let conteudo = $state('')
  let erro = $state('')
  let aviso = $state('')
  let ocupado = $state(false)
  let naoExiste = $state(false)

  const local = $derived(estado.inscricoes.find((i) => i.id === id))

  async function carregar() {
    erro = ''
    try {
      const r = await estado.oficina.item(id)
      item = r.item; versoes = r.versoes; comentarios = r.comentarios; admin = r.admin
      if (!conteudo || local?.versao !== r.item.versao.numero) conteudo = (await estado.oficina.conteudo(id)).conteudo
    } catch (e) {
      const st = (e as { status?: number }).status
      if (st === 404) naoExiste = true
      else if (local) { conteudo = local.texto; erro = 'Sem conexão: mostrando a cópia deste aparelho.' }
      else erro = (e as Error).message
    }
  }
  $effect(() => { void id; if (estado.conta) carregar(); else if (local) conteudo = local.texto })

  async function acao(fn: () => Promise<unknown>, ok = '') {
    ocupado = true; erro = ''; aviso = ''
    try { await fn(); if (ok) aviso = ok } catch (e) { erro = (e as Error).message }
    ocupado = false
  }

  // ----- prévia do conteúdo -----
  const previa = $derived.by(() => {
    if (!conteudo || !item && !local) return null
    const tipo = item?.tipo ?? local!.tipo
    try {
      if (tipo === 'mapa') {
        const e = lerMapaExportado(conteudo)
        return { tipo: 'mapa' as const, e, resumo: resumoDoMapa(e) }
      }
      if (tipo === 'sistema' || tipo === 'modulo') {
        const p = lerPacote(conteudo)
        const conta = (k: string) => (Array.isArray(p[k]) ? (p[k] as unknown[]).length : 0)
        const partes = [['especies', 'espécies'], ['culturas', 'culturas'], ['posicoes', 'posições'], ['pericias', 'perícias'],
          ['itens', 'itens'], ['tracos', 'traços'], ['modelos_npc', 'modelos de NPC']]
          .filter(([k]) => conta(k)).map(([k, n]) => `${conta(k)} ${n}`)
        return { tipo: 'pacote' as const, p, partes }
      }
      const f = lerFicha(conteudo)
      const s = estado.sistema(f.ficha.sistema)
      if (!s) return { tipo: 'ficha' as const, f, falta: f.ficha.sistema }
      const c = calcular(s, f)
      const pericias = c.pericias.filter((p) => p.total > 1).sort((a, b) => b.total - a.total).slice(0, 8)
      return { tipo: 'ficha' as const, f, c, origem: resumoOrigem(c.origem, true), pericias }
    } catch (e) { return { tipo: 'erro' as const, msg: (e as Error).message } }
  })

  // pacote com o mesmo id já instalado de outro jeito (embutido ou importado) vence a inscrição
  const conflito = $derived.by(() => {
    const pid = item?.pacoteId ?? local?.pacoteId
    if (!pid) return ''
    if (estado.idsEmbutidos.has(pid)) return 'Já existe um pacote do app com este id; o do app continua sendo usado.'
    const imp = estado.sistemas.find((s) => s.pacote.pacote.id === pid && s.importado)
    return imp ? 'Você tem uma cópia sua deste pacote; ela é a que vale enquanto existir.' : ''
  })

  // ----- inscrição e cópia -----
  const inscrever = () => acao(async () => { item = await estado.inscrever(item!) }, 'Inscrito: já está no aparelho e vai se atualizar sozinho.')
  const desinscrever = () => acao(async () => { item = (await estado.desinscrever(id)) ?? item }, 'Inscrição cancelada.')
  async function copiar() {
    erro = ''; aviso = ''
    if ((item?.tipo ?? local?.tipo) === 'mapa') {
      // mapas vão para "Meus mapas" (na conta), não para o aparelho
      ocupado = true
      try {
        const n = await import('../lib/nuvem/mapa')
        const novo = await n.importarMapa(await n.lugarPessoal(), lerMapaExportado(conteudo))
        irPara(`#/mapas/${novo}`)
      } catch (e) { erro = (e as Error).message }
      ocupado = false
      return
    }
    try {
      const r = estado.copiarDaOficina(item?.tipo ?? local!.tipo, conteudo)
      if (item?.tipo === 'sistema' || item?.tipo === 'modulo') aviso = `"${r}" foi copiado para os seus pacotes em Sistemas.`
      else irPara(`#/ficha/${r}/personagem`)
    } catch (e) { erro = (e as Error).message }
  }

  // ----- avaliação -----
  let notaHover = $state(0)
  const avaliar = (n: number) => acao(async () => { item = await estado.oficina.avaliar(id, item?.minhaNota === n ? null : n) })

  // ----- comentários -----
  let novoComentario = $state('')
  const comentar = () => acao(async () => {
    await estado.oficina.comentar(id, novoComentario.trim())
    novoComentario = ''
    await carregar()
  })
  const apagarComentario = (c: ComentarioOficina) => {
    if (confirm('Apagar este comentário?')) acao(async () => { await estado.oficina.apagarComentario(id, c.id); await carregar() })
  }
  const ocultarComentario = (c: ComentarioOficina) =>
    acao(async () => { await estado.oficina.ocultarComentario(id, c.id, !c.oculto); await carregar() })

  // ----- denúncia -----
  let denunciando = $state<{ comentario?: number } | null>(null)
  let motivo = $state('')
  const denunciar = () => acao(async () => {
    await estado.oficina.denunciar(id, motivo.trim(), denunciando?.comentario)
    denunciando = null; motivo = ''
  }, 'Denúncia enviada para a administração do SARP.')

  // ----- autor -----
  let editando = $state(false)
  let titulo = $state(''), descricao = $state(''), tags = $state('')
  function abrirEdicao() {
    titulo = item!.titulo; descricao = item!.descricao; tags = item!.tags.join(', ')
    editando = true
  }
  const salvarInfo = () => acao(async () => {
    item = await estado.oficina.mudarInfo(id, { titulo, descricao, tags })
    editando = false
  }, 'Salvo.')
  const origemLocal = $derived.by(() => {
    if (!item?.meu) return null
    if (item.pacoteId && estado.sistemas.some((s) => s.pacote.pacote.id === item!.pacoteId && s.importado)) return `pacote:${item.pacoteId}`
    const f = estado.fichas.find((x) => x.dados.ficha.publicada === id)
    return f ? `ficha:${f.id}` : null
  })
  function apagar() {
    if (!confirm(`Apagar "${item!.titulo}" da Oficina? Quem está inscrito fica com a cópia que já tem, sem atualizações.`)) return
    acao(async () => { await estado.oficina.apagar(id); irPara('#/oficina/minhas') })
  }

  // ----- moderação -----
  const ocultar = () => {
    const m = item!.oculto ? '' : prompt('Motivo (o autor vê):') ?? null
    if (m === null) return
    acao(async () => { item = await estado.oficina.ocultar(id, !item!.oculto, m) })
  }

  const hora = (t: number) => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
</script>

<header>
  <button class="sutil voltar" onclick={() => history.length > 1 ? history.back() : irPara('#/oficina')} aria-label="Voltar">←</button>
  <div class="titulo">
    <h1>{item?.titulo ?? local?.titulo ?? 'Oficina'}</h1>
    {#if item}
      <p class="pequeno mudo autor">{nomeTipo(item.tipo)} · <Avatar usuario={item.autor} nome={item.autorNome} tamanho={16} /> {item.autorNome}
        · v{item.versao.rotulo} · atualizado em {quando(item.atualizado)}</p>
    {/if}
  </div>
</header>

{#if naoExiste}
  <div class="painel">
    <p>Este item não está mais na Oficina (foi apagado ou escondido pela moderação).</p>
    {#if local}<p class="pequeno mudo">A cópia que você tinha continua neste aparelho.</p>
      <div class="botoes"><button onclick={copiar}>Copiar para mim</button>
        <button class="sutil perigo" onclick={() => { estado.esquecerInscricao(id); irPara('#/oficina/inscricoes') }}>Tirar do aparelho</button></div>{/if}
  </div>
{:else}
  {#if erro}<p class="erro" role="alert">{erro}</p>{/if}
  {#if aviso}<p class="ok" role="status">{aviso}</p>{/if}
  {#if item?.oculto}<p class="aviso">Escondido pela moderação{item.motivoOculto ? `: ${item.motivoOculto}` : ''}. Só você{admin ? ', a administração' : ''} vê.</p>{/if}

  <div class="layout">
    <div class="principal">
      {#if item}
        <section class="acoes painel">
          {#if item.tipo === 'mapa'}
            <button class="primario" onclick={copiar} disabled={!conteudo || ocupado}>Copiar para Meus mapas</button>
            <p class="pequeno mudo explica">O mapa vira seu, em <a href="#/mapas">Meus mapas</a>: dá para mudar à vontade e levar para as suas mesas.
              As versões novas do autor não mudam a sua cópia.</p>
          {:else}
          {#if !item.meu}
            {#if item.inscrito}
              <button onclick={desinscrever} disabled={ocupado}>Cancelar inscrição</button>
            {:else}
              <button class="primario" onclick={inscrever} disabled={ocupado}>Inscrever</button>
            {/if}
          {/if}
          <button onclick={copiar} disabled={!conteudo}>Copiar para mim</button>
          <p class="pequeno mudo explica">
            <strong>Inscrever</strong>: fica no aparelho e se atualiza sozinho a cada versão.
            <strong>Copiar</strong>: vira {item.tipo === 'sistema' || item.tipo === 'modulo' ? 'um pacote seu' : 'uma ficha sua'}, para mudar à vontade, sem atualizações.
          </p>
          {#if local && local.versao < item.versao.numero}<p class="pequeno">Versão nova a caminho: chega na próxima sincronização.</p>{/if}
          {/if}
          {#if conflito}<p class="pequeno erro">{conflito}</p>{/if}
          {#if estado.conta}<MandarParaAmigo mensagem={{ tipo: 'oficina', oficina: { id: item.id, titulo: item.titulo, tipo: item.tipo } }} />{/if}
        </section>

        {#if item.descricao}<section><p class="descricao">{item.descricao}</p></section>{/if}
        {#if item.tags.length}<p class="tags">{#each item.tags as t}<a class="tag" href="#/oficina/explorar" title="Procurar">#{t}</a>{/each}</p>{/if}
      {/if}

      {#if previa}
        <section class="painel previa">
          <h2>O que tem dentro</h2>
          {#if previa.tipo === 'erro'}<p class="erro pequeno">{previa.msg}</p>
          {:else if previa.tipo === 'mapa'}
            <p class="pequeno">{previa.resumo}</p>
            <div class="mini-mapa">
              <Tabuleiro mapa={previa.e.mapa} tokens={[]} fundoUrl={previa.e.fundo ? `data:${previa.e.fundo.tipo};base64,${previa.e.fundo.dados}` : null} ferramenta="mao" editavel={false} />
            </div>
          {:else if previa.tipo === 'pacote'}
            <p>{previa.p.pacote.nome} <span class="mudo">({previa.p.pacote.id}{previa.p.pacote.herda ? `, herda de ${previa.p.pacote.herda}` : ''}{previa.p.pacote.requer ? `, requer ${previa.p.pacote.requer}` : ''}{previa.p.pacote.modulos?.length ? `, módulos ${previa.p.pacote.modulos.join(', ')}` : ''})</span></p>
            {#if previa.partes.length}<p class="pequeno">{previa.partes.join(' · ')}</p>{/if}
            {#if (previa.p.pacote.herda || previa.p.pacote.requer) && !estado.catalogo.has(previa.p.pacote.herda ?? previa.p.pacote.requer ?? '')}
              <p class="pequeno erro">Precisa do pacote "{previa.p.pacote.herda ?? previa.p.pacote.requer}", que não está neste aparelho.</p>{/if}
          {:else if previa.falta}
            <p>{previa.f.ficha.nome}</p>
            <p class="pequeno erro">Usa o sistema "{previa.falta}", que não está neste aparelho. Procure-o na Oficina para ver os detalhes.</p>
          {:else if previa.c}
            <p class="com-retrato">{#if previa.f.ficha.retrato}<Retrato src={previa.f.ficha.retrato} nome={previa.f.ficha.nome} tamanho={64} />{/if}
              <span><strong>{previa.f.ficha.nome}</strong> <span class="mudo">· {previa.origem || 'sem origem'}</span></span></p>
            <div class="numeros">
              {#each previa.c.atributos as a}<span><small>{a.id}</small> {a.total}</span>{/each}
            </div>
            {#if previa.pericias.length}<p class="pequeno">{previa.pericias.map((p) => `${p.nome} ${p.total}`).join(' · ')}</p>{/if}
            {#if previa.c.origem.tracos.length}<p class="pequeno mudo">Traços: {previa.c.origem.tracos.map((t) => t.traco.nome).join(', ')}</p>{/if}
          {/if}
        </section>
      {/if}

      {#if item}
        <section>
          <h2>Comentários ({comentarios.filter((c) => !c.oculto).length})</h2>
          <form class="comentar" onsubmit={(e) => { e.preventDefault(); if (novoComentario.trim()) comentar() }}>
            <textarea bind:value={novoComentario} rows="2" maxlength="2000" placeholder="Escreva um comentário…" aria-label="Comentário"></textarea>
            <button type="submit" disabled={ocupado || !novoComentario.trim()}>Comentar</button>
          </form>
          <ul class="comentarios">
            {#each comentarios as c (c.id)}
              <li class:oculto={c.oculto}>
                <p class="pequeno mudo autor"><Avatar usuario={c.usuario} nome={estado.pessoa(c.usuario).nome} tamanho={16} />
                  {c.usuario} · {hora(c.criado)}{c.oculto ? ' · escondido' : ''}</p>
                <p class="texto">{c.texto}</p>
                <div class="mini">
                  {#if c.podeApagar}<button class="sutil pequeno perigo" onclick={() => apagarComentario(c)}>Apagar</button>{/if}
                  {#if admin}<button class="sutil pequeno" onclick={() => ocultarComentario(c)}>{c.oculto ? 'Mostrar' : 'Esconder'}</button>{/if}
                  {#if c.usuario !== estado.conta?.usuario}<button class="sutil pequeno" onclick={() => (denunciando = { comentario: c.id })}>Denunciar</button>{/if}
                </div>
              </li>
            {/each}
          </ul>
        </section>
      {/if}
    </div>

    {#if item}
      <aside>
        <section class="painel">
          {#if item.tipo !== 'mapa'}<p class="grande">{item.inscritos}</p><p class="pequeno mudo">inscrito{item.inscritos === 1 ? '' : 's'}</p>{/if}
          <div class="nota">
            {#if item.nota.votos}<p><strong>{item.nota.media}</strong> de 5 <span class="mudo pequeno">({item.nota.votos} avaliação{item.nota.votos === 1 ? '' : 'ões'})</span></p>{/if}
            {#if !item.meu}
              <div class="estrelas" role="radiogroup" aria-label="Sua nota" onmouseleave={() => (notaHover = 0)}>
                {#each [1, 2, 3, 4, 5] as n}
                  <button role="radio" aria-checked={item.minhaNota === n} aria-label="{n} de 5" class="sutil"
                    class:cheia={n <= (notaHover || item.minhaNota || 0)} onmouseenter={() => (notaHover = n)}
                    onclick={() => avaliar(n)} disabled={ocupado}>★</button>
                {/each}
              </div>
              <p class="pequeno mudo">{item.minhaNota ? 'Sua nota. Toque de novo para tirar.' : 'Toque para avaliar.'}</p>
            {/if}
          </div>
          {#if item.sistema && item.tipo !== 'sistema'}
            <p class="pequeno">Sistema: <a href="#/oficina/explorar">{estado.sistema(item.sistema) ? estado.sistemas.find((s) => s.pacote.pacote.id === item!.sistema)?.pacote.pacote.nome : item.sistema}</a></p>
          {/if}
          <p class="pequeno mudo">Publicado em {quando(item.criado)}</p>
        </section>

        <section class="painel">
          <h2>Versões</h2>
          <ol class="versoes">
            {#each versoes as v (v.numero)}
              <li><strong>{v.rotulo}</strong> <span class="mudo pequeno">· {quando(v.criada)}{v.numero === local?.versao ? ' · no aparelho' : ''}</span>
                {#if v.notas}<p class="pequeno">{v.notas}</p>{/if}</li>
            {/each}
          </ol>
        </section>

        {#if item.meu}
          <section class="painel dono">
            <h2>Sua publicação</h2>
            {#if origemLocal}<a class="botao primario" href="#/oficina/publicar/{origemLocal}">Lançar versão nova</a>
            {:else}<p class="pequeno mudo">Para lançar uma versão nova, publique de novo a ficha ou o pacote deste aparelho.</p>{/if}
            <button onclick={abrirEdicao}>Editar título e descrição</button>
            <button class="sutil perigo" onclick={apagar}>Apagar da Oficina</button>
          </section>
        {/if}
        {#if admin}
          <section class="painel"><h2>Moderação</h2>
            <button onclick={ocultar}>{item.oculto ? 'Mostrar de novo' : 'Esconder da Oficina'}</button>
            {#if !item.meu}<button class="sutil perigo" onclick={apagar}>Apagar</button>{/if}
          </section>
        {/if}
        {#if !item.meu}<button class="sutil pequeno" onclick={() => (denunciando = {})}>Denunciar este item</button>{/if}
      </aside>
    {/if}
  </div>
{/if}

{#if editando}
  <div class="fundo" onclick={() => (editando = false)} aria-hidden="true"></div>
  <form class="janela painel" role="dialog" aria-modal="true" aria-labelledby="editar-t" onsubmit={(e) => { e.preventDefault(); salvarInfo() }}>
    <h2 id="editar-t">Editar publicação</h2>
    <label class="campo"><span>Título</span><input bind:value={titulo} maxlength="100" required /></label>
    <label class="campo"><span>Descrição</span><textarea bind:value={descricao} rows="6" maxlength="5000"></textarea></label>
    <label class="campo"><span>Etiquetas (separadas por vírgula)</span><input bind:value={tags} /></label>
    <div class="botoes"><button class="primario" type="submit" disabled={ocupado || !titulo.trim()}>Salvar</button>
      <button class="sutil" type="button" onclick={() => (editando = false)}>Cancelar</button></div>
  </form>
{/if}

{#if denunciando}
  <div class="fundo" onclick={() => (denunciando = null)} aria-hidden="true"></div>
  <form class="janela painel" role="dialog" aria-modal="true" aria-labelledby="den-t" onsubmit={(e) => { e.preventDefault(); denunciar() }}>
    <h2 id="den-t">Denunciar {denunciando.comentario ? 'comentário' : 'item'}</h2>
    <p class="pequeno mudo">A denúncia vai para a administração do SARP.</p>
    <label class="campo"><span>Motivo</span><textarea bind:value={motivo} rows="3" maxlength="500" required></textarea></label>
    <div class="botoes"><button class="primario" type="submit" disabled={ocupado || !motivo.trim()}>Enviar denúncia</button>
      <button class="sutil" type="button" onclick={() => (denunciando = null)}>Cancelar</button></div>
  </form>
{/if}

<style>
  .com-retrato { display: flex; gap: 0.6rem; align-items: center; }
  .mini-mapa { height: min(26rem, 60vh); border: 1px solid var(--linha); border-radius: var(--raio); overflow: hidden; }
  header { display: flex; align-items: center; gap: 0.75rem; padding: 1rem 0; }
  .titulo { flex: 1; min-width: 0; }
  .voltar { font-size: 1.3rem; padding: 0.3rem 0.7rem; }
  .autor { display: flex; align-items: center; gap: 0.35rem; flex-wrap: wrap; }
  .ok { color: var(--g-moderado); font-weight: 700; }
  .aviso { background: rgba(227, 178, 60, 0.18); border-radius: var(--raio); padding: 0.6rem 0.8rem; }
  .layout { display: grid; grid-template-columns: minmax(0, 1fr) 17rem; gap: 1.25rem; align-items: start; }
  @media (max-width: 760px) { .layout { grid-template-columns: 1fr; } }
  .principal, aside { display: grid; gap: 1rem; }
  section { display: grid; gap: 0.5rem; }
  .acoes { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; }
  .explica { flex: 1 1 100%; margin: 0; }
  .descricao, .texto { white-space: pre-wrap; max-width: 70ch; line-height: 1.55; margin: 0; }
  .tags { display: flex; flex-wrap: wrap; gap: 0.35rem; }
  .tag { font-size: 0.85rem; color: var(--tinta-2); border: 1px solid var(--linha); border-radius: 999px; padding: 0.05rem 0.55rem; text-decoration: none; }
  .numeros { display: flex; flex-wrap: wrap; gap: 0.35rem; }
  .numeros span { border: 1px solid var(--linha); border-radius: var(--raio); padding: 0.15rem 0.5rem; font-weight: 700; }
  .numeros small { color: var(--tinta-2); font-weight: 400; }
  .comentar { display: grid; gap: 0.4rem; justify-items: end; }
  .comentar textarea { width: 100%; min-height: 4.5rem; height: 4.5rem; }
  .comentarios { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.75rem; }
  .comentarios li { border-left: 3px solid var(--linha); padding-left: 0.65rem; display: grid; gap: 0.2rem; }
  .comentarios li.oculto { opacity: 0.55; }
  .mini { display: flex; gap: 0.25rem; }
  .mini button { min-height: 1.8rem; padding: 0.1rem 0.5rem; }
  .grande { font-size: 2rem; font-weight: 700; line-height: 1; margin: 0; }
  .nota { display: grid; gap: 0.2rem; }
  .estrelas { display: flex; }
  .estrelas button { font-size: 1.6rem; padding: 0 0.15rem; color: var(--linha); min-height: 2.25rem; }
  .estrelas button.cheia { color: #b8860b; }
  .versoes { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.5rem; }
  .versoes p { margin: 0.1rem 0 0; }
  .dono, aside .painel:has(> button) { display: grid; gap: 0.5rem; }
  .botao { display: inline-flex; justify-content: center; align-items: center; min-height: 2.5rem; border-radius: var(--raio); text-decoration: none; padding: 0.45rem 0.85rem; }
  .botao.primario { background: var(--forte); color: var(--sobre-forte); }
  .botoes { display: flex; gap: 0.5rem; }
  .fundo { position: fixed; inset: 0; background: rgba(27, 36, 48, 0.4); z-index: 20; }
  .janela { position: fixed; z-index: 21; left: 50%; top: 12vh; transform: translateX(-50%); width: min(520px, 94vw); display: grid; gap: 0.75rem; }
</style>

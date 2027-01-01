<script lang="ts">
  // Publicar uma ficha, um pacote ou um mapa de "Meus mapas" na Oficina (ou lançar uma versão nova).
  import { estado } from '../lib/estado.svelte'
  import type { MapaExportado } from '../lib/nuvem/mapa'
  import { nomeTipo, type ItemOficina, type TipoOficina } from '../lib/oficina'

  let { origem, irPara }: { origem: string; irPara: (rota: string) => void } = $props()

  const [tipoOrigem, ...resto] = $derived(origem.split(':'))
  const idOrigem = $derived(decodeURIComponent(resto.join(':')))

  const ficha = $derived(tipoOrigem === 'ficha' ? estado.fichas.find((f) => f.id === idOrigem) : undefined)
  const pacote = $derived(tipoOrigem === 'pacote' ? estado.sistemas.find((s) => s.pacote.pacote.id === idOrigem && s.importado) : undefined)
  const textoPacote = $derived(pacote ? estado.pacoteEmYaml(idOrigem)?.texto : undefined)

  // um mapa de "Meus mapas": o desenho e a imagem de fundo, sem tokens
  let mapa = $state<{ e: MapaExportado; oficina: string | null; lugar: string } | null>(null)
  let mapaFalhou = $state('')
  async function carregarMapa() {
    const n = await import('../lib/nuvem/mapa')
    const lugar = await n.lugarPessoal()
    const [e, oficina] = await Promise.all([n.exportarMapa(lugar, idOrigem), n.oficinaDoMapa(lugar, idOrigem)])
    mapa = { e, oficina, lugar }
  }

  // a publicação que já existe (para lançar versão nova)
  let existente = $state<ItemOficina | null>(null)
  let procurando = $state(true)
  $effect(() => {
    void origem
    procurando = true
    ;(async () => {
      try {
        if (tipoOrigem === 'mapa') {
          try { await carregarMapa() } catch (e) { mapaFalhou = (e as Error).message }
        }
        if (mapa?.oficina) existente = (await estado.oficina.item(mapa.oficina).catch(() => null))?.item ?? null
        else if (ficha?.dados.ficha.publicada) existente = (await estado.oficina.item(ficha.dados.ficha.publicada)).item
        else if (pacote) existente = (await estado.oficina.listar({ meus: 1, q: '' })).itens.find((i) => i.pacoteId === idOrigem) ?? null
        else existente = null
        if (existente && !existente.meu) existente = null
      } catch { existente = null }
      procurando = false
    })()
  })

  let tipo = $state<TipoOficina>('personagem')
  let titulo = $state('')
  let descricao = $state('')
  let tags = $state('')
  let rotulo = $state('')
  let notas = $state('')
  let erro = $state('')
  let enviando = $state(false)
  let iniciou = false

  $effect(() => {
    if (iniciou || procurando) return
    iniciou = true
    if (ficha) {
      tipo = (existente?.tipo as TipoOficina) ?? (ficha.dados.ficha.mesa ? 'npc' : 'personagem')
      titulo = ficha.dados.ficha.nome
    } else if (pacote) {
      tipo = pacote.pacote.pacote.tipo === 'modulo' ? 'modulo' : 'sistema'
      titulo = pacote.pacote.pacote.nome
    } else if (mapa) {
      tipo = 'mapa'
      titulo = mapa.e.mapa.nome
    }
    rotulo = existente ? proximoRotulo(existente.versao.rotulo) : (pacote?.pacote.pacote.versao ?? '1.0')
  })
  function proximoRotulo(r: string): string {
    if (pacote?.pacote.pacote.versao && pacote.pacote.pacote.versao !== r) return pacote.pacote.pacote.versao
    const m = /^(.*?)(\d+)$/.exec(r)
    return m ? m[1] + (Number(m[2]) + 1) : r + '.1'
  }

  // avisos antes de publicar
  const sistemaDaFicha = $derived(ficha ? estado.sistemas.find((s) => s.pacote.pacote.id === ficha.dados.ficha.sistema) : undefined)
  const avisoSistema = $derived.by(() => {
    if (ficha && sistemaDaFicha && sistemaDaFicha.importado && !sistemaDaFicha.oficina)
      return `Esta ficha usa "${sistemaDaFicha.pacote.pacote.nome}", que só existe neste aparelho. Publique esse sistema também, para quem se inscrever poder usar a ficha.`
    if (pacote) {
      const pai = pacote.pacote.pacote.herda ?? pacote.pacote.pacote.requer
      const s = pai ? estado.sistemas.find((x) => x.pacote.pacote.id === pai) : undefined
      if (s?.importado && !s.oficina) return `Este pacote depende de "${s.pacote.pacote.nome}", que só existe neste aparelho. Publique-o também.`
      if (pacote.erros.length) return `O sistema tem ${pacote.erros.length} erro(s) de validação. Corrija no editor de sistemas antes de publicar.`
    }
    return ''
  })
  // a ficha publicada vai inteira: uma opção secreta fica ao alcance de quem a abrir
  const segredo = $derived(ficha && sistemaDaFicha?.sistema?.culturas?.find((c) => c.id === ficha.dados.ficha.cultura)
    ?.opcoes?.find((o) => o.id === ficha.dados.ficha.cultura_opcao && o.secreta))
  const bloqueado = $derived(!!pacote?.erros.length)

  async function enviar(ev: SubmitEvent) {
    ev.preventDefault()
    erro = ''; enviando = true
    try {
      const conteudo = ficha ? estado.conteudoDaFicha(ficha.id)! : mapa ? JSON.stringify(mapa.e) : textoPacote!
      const sistema = ficha ? ficha.dados.ficha.sistema : mapa ? undefined : idOrigem
      let item: ItemOficina
      if (existente) item = await estado.oficina.novaVersao(existente.id, { conteudo, rotulo: rotulo.trim(), notas: notas.trim(), sistema })
      else {
        item = await estado.oficina.publicar({ tipo, titulo: titulo.trim(), descricao: descricao.trim(), tags, rotulo: rotulo.trim(),
          notas: notas.trim(), conteudo, sistema, pacoteId: pacote ? idOrigem : undefined })
        if (ficha) estado.vincularFicha(ficha.id, item.id)
        if (mapa) await (await import('../lib/nuvem/mapa')).vincularOficina(mapa.lugar, idOrigem, item.id)
      }
      await estado.ligarDestaqueNaOficina(origem, item.id)
      irPara(`#/oficina/item/${item.id}`)
    } catch (e) { erro = (e as Error).message }
    enviando = false
  }
</script>

<header>
  <button class="sutil voltar" onclick={() => history.back()} aria-label="Voltar">←</button>
  <div class="titulo">
    <h1>{existente ? 'Lançar versão nova' : 'Publicar na Oficina'}</h1>
    <p class="mudo pequeno">{ficha ? `Ficha: ${ficha.dados.ficha.nome}` : pacote ? `Pacote: ${pacote.pacote.pacote.nome} (${idOrigem})` : mapa ? `Mapa: ${mapa.e.mapa.nome}` : ''}</p>
  </div>
</header>

{#if !estado.conta}
  <p>Entre numa conta para publicar. <a href="#/conta">Entrar</a></p>
{:else if procurando}
  <p class="mudo">Conferindo se já foi publicado…</p>
{:else if tipoOrigem === 'mapa' && !mapa}
  <p class="erro">Não achei este mapa em Meus mapas{mapaFalhou ? `: ${mapaFalhou}` : '.'}</p>
{:else if !ficha && !pacote && !mapa}
  <p class="erro">Não achei {tipoOrigem === 'pacote' ? 'este pacote entre os seus (os que vêm com o app não podem ser publicados)' : 'esta ficha neste aparelho'}.</p>
{:else}
  <form class="painel form" onsubmit={enviar}>
    {#if existente}
      <p>Versão atual: <strong>{existente.versao.rotulo}</strong>{#if existente.tipo !== 'mapa'} · {existente.inscritos} inscrito{existente.inscritos === 1 ? '' : 's'} vão receber a nova na próxima sincronização{/if}.
        <a href="#/oficina/item/{existente.id}">Ver na Oficina</a></p>
    {:else}
      {#if ficha}
        <fieldset><legend>Publicar como</legend>
          <label class="check"><input type="radio" bind:group={tipo} value="personagem" /> Personagem</label>
          <label class="check"><input type="radio" bind:group={tipo} value="npc" /> NPC (para mestres usarem nas mesas)</label>
        </fieldset>
      {:else if mapa}
        <p class="pequeno mudo">Tipo: Mapa. Vai o desenho (paredes, portas, formas, itens, névoa revelada) e a imagem de fundo, sem tokens. Quem copiar fica com o mapa em Meus mapas.</p>
      {:else}
        <p class="pequeno mudo">Tipo: {nomeTipo(tipo)}. Quem se inscrever recebe o pacote "{idOrigem}"; este id fica reservado para você na Oficina.</p>
      {/if}
      <label class="campo"><span>Título</span><input bind:value={titulo} maxlength="100" required /></label>
      <label class="campo"><span>Descrição</span>
        <textarea bind:value={descricao} rows="6" maxlength="5000" placeholder="Para que serve, de onde veio, como usar…"></textarea></label>
      <label class="campo"><span>Etiquetas (separadas por vírgula, até 8)</span><input bind:value={tags} placeholder="ex.: goblin, emboscada, nível baixo" /></label>
    {/if}
    <div class="linha">
      <label class="campo curta"><span>Versão</span><input bind:value={rotulo} maxlength="20" required /></label>
      <label class="campo"><span>{existente ? 'O que mudou' : 'Notas da versão (opcional)'}</span>
        <input bind:value={notas} maxlength="2000" placeholder={existente ? 'ex.: corrigi os bônus dos elfos' : ''} required={!!existente} /></label>
    </div>
    {#if ficha}<p class="pequeno mudo">Vai sem o que é pessoal: a mesa e o dano. Cada nova versão leva a ficha como ela está agora.</p>{/if}
    {#if mapa && existente}<p class="pequeno mudo">A versão nova leva o mapa como ele está agora. Quem já copiou continua com a cópia que tem.</p>{/if}
    {#if segredo}<p class="pequeno erro">Esta ficha tem uma opção secreta ({segredo.nome}). Quem copiar a ficha publicada vai poder ver o segredo.</p>{/if}
    {#if avisoSistema}<p class="pequeno erro">{avisoSistema}</p>{/if}
    {#if erro}<p class="erro" role="alert">{erro}</p>{/if}
    <div class="botoes">
      <button class="primario" type="submit" disabled={enviando || bloqueado || (!existente && !titulo.trim()) || !rotulo.trim()}>
        {enviando ? 'Publicando…' : existente ? 'Lançar versão' : 'Publicar'}</button>
      <button class="sutil" type="button" onclick={() => history.back()}>Cancelar</button>
    </div>
  </form>
{/if}

<style>
  header { display: flex; align-items: center; gap: 0.75rem; padding: 1rem 0; }
  .titulo { flex: 1; }
  .voltar { font-size: 1.3rem; padding: 0.3rem 0.7rem; }
  .form { display: grid; gap: 0.8rem; max-width: 46rem; }
  fieldset { border: 1px solid var(--linha); border-radius: var(--raio); padding: 0.5rem 0.75rem; margin: 0; display: grid; gap: 0.3rem; }
  .check { display: flex; gap: 0.5rem; align-items: center; }
  .linha { display: grid; grid-template-columns: 9rem 1fr; gap: 0.6rem; }
  @media (max-width: 520px) { .linha { grid-template-columns: 1fr; } }
  .botoes { display: flex; gap: 0.5rem; }
</style>

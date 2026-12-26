<script lang="ts">
  // Diário da mesa: notas que todos leem e escrevem; o mestre também tem notas privadas.
  import { onDestroy, onMount } from 'svelte'
  import { estado, type Nota } from '../lib/estado.svelte'
  import { ErroServidor } from '../lib/sync'
  import Avatar from './Avatar.svelte'
  import LinkPerfil from './LinkPerfil.svelte'
  import { montarRegistro, tituloDoRegistro } from '../lib/registro'

  let { id, irPara }: { id: string; irPara: (rota: string) => void } = $props()

  const mesa = $derived(estado.mesas.find((m) => m.id === id))
  const souMestre = $derived(!!mesa?.souMestre)
  const eu = $derived(estado.conta?.usuario)

  let notas = $state<Nota[]>([])
  let offline = $state(false)
  let carregou = $state(false)
  let erro = $state('')
  let aviso = $state('')
  let filtro = $state('')
  let abertas = $state<Set<number>>(new Set())

  // formulário: null = fechado; id null = nota nova
  let form = $state<{ id: number | null; titulo: string; texto: string; privada: boolean; fixada: boolean; base?: number } | null>(null)
  let salvando = $state(false)

  async function buscar() {
    if (form) return // não mexe na lista enquanto alguém escreve
    try {
      const r = await estado.notasDaMesa(id)
      notas = r.notas
      offline = r.offline
      erro = ''
    } catch (e) { erro = (e as Error).message }
    carregou = true
  }
  let timer: ReturnType<typeof setInterval>
  onMount(() => { buscar(); timer = setInterval(buscar, 8000) })
  onDestroy(() => clearInterval(timer))

  const visiveis = $derived(notas.filter((n) => {
    const f = filtro.trim().toLowerCase()
    return !f || n.titulo.toLowerCase().includes(f) || n.texto.toLowerCase().includes(f)
  }))
  const podeMudar = (n: Nota) => souMestre || n.autor === eu

  function nova() {
    aviso = ''
    form = { id: null, titulo: '', texto: '', privada: false, fixada: false }
  }
  // ---- registro da sessão: as rolagens e as falas de um período viram uma nota (que dá para editar antes de salvar)
  let registro = $state<{ horas: number; secretas: boolean; offTopic: boolean } | null>(null)
  let gerando = $state(false)
  async function gerarRegistro() {
    if (!registro) return
    gerando = true; erro = ''; aviso = ''
    const desde = Date.now() - registro.horas * 3600_000
    try {
      const r = await estado.registroDaSessao(id, desde)
      const m = montarRegistro(r.rolagens, r.mensagens, {
        nome: (u) => estado.pessoa(u, id).nome, secretas: souMestre && registro.secretas, offTopic: registro.offTopic })
      if (!m.itens) { erro = `Nada aconteceu na mesa nas últimas ${registro.horas} horas.`; return }
      const inicio = Math.min(...r.rolagens.map((x) => x.quando ?? Infinity), ...r.mensagens.map((x) => x.quando))
      form = { id: null, titulo: tituloDoRegistro(inicio), texto: m.texto, privada: souMestre && registro.secretas, fixada: false }
      aviso = `${m.itens} ${m.itens === 1 ? 'item' : 'itens'} da mesa. Revise, mude o que quiser e salve.${m.cortado ? ' O texto foi cortado no tamanho máximo de uma nota.' : ''}`
      registro = null
    } catch (e) { erro = (e as Error).message } finally { gerando = false }
  }

  function editar(n: Nota) {
    aviso = ''
    form = { id: n.id, titulo: n.titulo, texto: n.texto, privada: n.privada, fixada: n.fixada, base: n.atualizada }
  }

  async function salvar(ev: SubmitEvent) {
    ev.preventDefault()
    if (!form || salvando) return
    salvando = true; erro = ''; aviso = ''
    const dados = { titulo: form.titulo.trim(), texto: form.texto, privada: souMestre && form.privada, fixada: form.fixada }
    try {
      if (form.id === null) await estado.criarNota(id, dados)
      else await estado.mudarNota(id, form.id, dados, form.base)
      form = null
      await buscar()
    } catch (e) {
      if (e instanceof ErroServidor && e.status === 409 && form?.id != null) {
        // outra pessoa salvou antes: mostra a versão nova e deixa salvar por cima, se quiser
        const atual = (await estado.notasDaMesa(id)).notas
        notas = atual
        const nova = atual.find((n) => n.id === form!.id)
        if (nova) form.base = nova.atualizada
        aviso = 'Alguém mudou esta nota enquanto você editava. A versão nova está na lista abaixo; seu texto continua aqui. Salve de novo para ficar com o seu.'
      } else erro = (e as Error).message
    } finally { salvando = false }
  }

  async function apagar(n: Nota) {
    if (!confirm(`Apagar a nota "${n.titulo}"?`)) return
    try { await estado.apagarNota(id, n.id); await buscar() } catch (e) { erro = (e as Error).message }
  }
  async function fixar(n: Nota) {
    try { await estado.mudarNota(id, n.id, { fixada: !n.fixada }); await buscar() } catch (e) { erro = (e as Error).message }
  }

  const quando = (t: number) => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
  const LONGA = 500
</script>

<header>
  <button class="sutil voltar" onclick={() => irPara(`#/mesa/${id}`)} aria-label="Voltar para a mesa">←</button>
  <div class="titulo">
    <h1>Diário</h1>
    <p class="mudo pequeno">{mesa?.nome ?? 'Mesa'}</p>
  </div>
  <div class="acoes-topo">
    <button onclick={() => (registro = registro ? null : { horas: 4, secretas: false, offTopic: false })} disabled={offline || !!form}
            aria-expanded={!!registro}>Registro da sessão</button>
    <button class="primario" onclick={nova} disabled={offline || !!form}>Nova nota</button>
  </div>
</header>

{#if registro && !form}
  <form class="painel form" onsubmit={(e) => { e.preventDefault(); gerarRegistro() }}>
    <h2>Registro da sessão</h2>
    <p class="mudo">Junta as rolagens e as falas do chat da mesa numa nota, em ordem de hora. Você revisa o texto antes de salvar.</p>
    <label class="campo"><span>De quanto tempo para cá</span>
      <select bind:value={registro.horas}>
        {#each [1, 2, 3, 4, 6, 8, 12, 24] as h}<option value={h}>últimas {h} hora{h > 1 ? 's' : ''}</option>{/each}
      </select></label>
    <label class="check"><input type="checkbox" bind:checked={registro.offTopic} /> Incluir o off topic</label>
    {#if souMestre}
      <label class="check"><input type="checkbox" bind:checked={registro.secretas} /> Incluir as rolagens secretas (a nota fica privada)</label>
    {/if}
    <div class="botoes">
      <button class="primario" type="submit" disabled={gerando}>{gerando ? 'Juntando…' : 'Montar a nota'}</button>
      <button class="sutil" type="button" onclick={() => (registro = null)}>Cancelar</button>
    </div>
  </form>
{/if}

{#if offline}<p class="aviso">Sem conexão: mostrando a última cópia guardada neste aparelho. Para escrever, conecte-se à internet.</p>{/if}
{#if erro}<p class="erro">{erro}</p>{/if}

{#if form}
  <form class="painel form" onsubmit={salvar}>
    <h2>{form.id === null ? 'Nota nova' : 'Editar nota'}</h2>
    {#if aviso}<p class="aviso">{aviso}</p>{/if}
    <label class="campo"><span>Título</span>
      <input bind:value={form.titulo} maxlength="120" placeholder="ex.: Sessão 3 — A ponte de Koronan" /></label>
    <label class="campo"><span>Texto</span>
      <textarea bind:value={form.texto} rows="10"></textarea></label>
    <div class="opcoes">
      {#if souMestre}
        <label class="check"><input type="checkbox" bind:checked={form.privada} /> Privada: só o mestre vê</label>
      {/if}
      <label class="check"><input type="checkbox" bind:checked={form.fixada} /> Fixar no topo</label>
    </div>
    <div class="botoes">
      <button class="primario" type="submit" disabled={salvando || (!form.titulo.trim() && !form.texto.trim())}>
        {salvando ? 'Salvando…' : 'Salvar nota'}</button>
      <button class="sutil" type="button" onclick={() => { form = null; aviso = ''; buscar() }}>Cancelar</button>
    </div>
  </form>
{/if}

{#if notas.length > 4}
  <input class="busca" type="search" bind:value={filtro} placeholder="Procurar nas notas…" aria-label="Procurar nas notas" />
{/if}

{#if carregou && !notas.length}
  <p class="mudo vazio">Nenhuma nota ainda. Use o diário para o resumo das sessões, nomes de NPCs, pistas e combinados da mesa.
    {#if souMestre}As notas privadas ficam só com você.{/if}</p>
{:else if carregou && !visiveis.length}
  <p class="mudo">Nenhuma nota com "{filtro}".</p>
{/if}

<ul>
  {#each visiveis as n (n.id)}
    {@const autor = n.autor ? estado.pessoa(n.autor, id) : null}
    {@const longa = n.texto.length > LONGA && !abertas.has(n.id)}
    <li class="painel" class:privada={n.privada}>
      <div class="topo">
        <h2>{n.titulo}</h2>
        <div class="etiquetas">
          {#if n.fixada}<span class="etiqueta">fixada</span>{/if}
          {#if n.privada}<span class="etiqueta e-privada">só o mestre</span>{/if}
        </div>
      </div>
      <p class="pequeno mudo meta">
        {#if autor && n.autor}<LinkPerfil usuario={n.autor} nome={autor.nome} cor={autor.cor} versao={autor.avatar} tamanho={18} />{:else}conta excluída{/if}
        · {quando(n.atualizada)}{n.atualizada - n.criada > 60_000 ? ' (editada)' : ''}
      </p>
      {#if n.texto.trim()}
        <p class="texto">{longa ? n.texto.slice(0, LONGA).trimEnd() + '…' : n.texto}</p>
        {#if n.texto.length > LONGA}
          <button class="sutil pequeno" onclick={() => { const s = new Set(abertas); if (s.has(n.id)) s.delete(n.id); else s.add(n.id); abertas = s }}>
            {abertas.has(n.id) ? 'Mostrar menos' : 'Mostrar tudo'}</button>
        {/if}
      {/if}
      {#if podeMudar(n) && !offline}
        <div class="acoes">
          <button class="sutil" onclick={() => editar(n)} disabled={!!form}>Editar</button>
          {#if souMestre}<button class="sutil" onclick={() => fixar(n)}>{n.fixada ? 'Desafixar' : 'Fixar'}</button>{/if}
          <button class="sutil perigo" onclick={() => apagar(n)}>Apagar</button>
        </div>
      {/if}
    </li>
  {/each}
</ul>

<style>
  header { display: flex; align-items: center; gap: 0.75rem; padding: 1rem 0; }
  .titulo { flex: 1; }
  .voltar { font-size: 1.3rem; padding: 0.3rem 0.7rem; }
  .aviso { background: rgba(227, 178, 60, 0.18); border-radius: var(--raio); padding: 0.6rem 0.8rem; margin-bottom: 0.75rem; }
  .form { display: grid; gap: 0.7rem; margin-bottom: 1rem; }
  .form textarea { min-height: 14rem; }
  .opcoes, .botoes, .acoes { display: flex; gap: 0.5rem 1rem; flex-wrap: wrap; align-items: center; }
  .acoes { gap: 0.25rem; }
  .check { display: flex; gap: 0.4rem; align-items: center; }
  .busca { margin-bottom: 0.75rem; }
  .vazio { padding: 2rem 0; max-width: 60ch; }
  ul { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.75rem; }
  li { display: grid; gap: 0.4rem; }
  li.privada { border-left: 4px solid var(--g-excepcional); }
  .topo { display: flex; justify-content: space-between; gap: 0.5rem; align-items: baseline; flex-wrap: wrap; }
  .meta { display: flex; gap: 0.35rem; align-items: center; flex-wrap: wrap; }
  .texto { white-space: pre-wrap; max-width: 75ch; line-height: 1.55; }
  .etiquetas { display: flex; gap: 0.3rem; }
  .etiqueta { font-size: 0.75rem; border: 1px solid var(--linha); border-radius: 999px; padding: 0 0.45rem; color: var(--tinta-2); }
  .e-privada { border-color: var(--g-excepcional); color: var(--g-excepcional); }
  .acoes-topo { display: flex; gap: 0.5rem; flex-wrap: wrap; }
</style>

<script lang="ts">
  // Encontros preparados (só o mestre vê): grupos de NPCs montados antes da sessão, que entram na
  // mesa (e no mapa) com um toque, e saem do mesmo jeito quando a cena acaba.
  import { estado } from '../lib/estado.svelte'
  import { MAX_GRUPOS, montarEncontro, totalDeNpcs, type Encontro, type GrupoEncontro } from '../lib/encontros'
  import { modelosNpc, NIVEIS_NPC } from '../lib/motor/npc'
  import type { Ficha, Sistema } from '../lib/motor/tipos'
  import type { ResumoMapa } from '../lib/nuvem/mapa'
  import { lerFicha } from '../lib/oficina'

  let { mesa, sistemas, sistemaPadrao, nomesNaMesa, mapaAtivo, aoTrazer, aoRecolher }: {
    mesa: string
    /** os sistemas jogáveis nesta mesa */
    sistemas: { id: string; nome: string }[]
    sistemaPadrao: string
    nomesNaMesa: string[]
    mapaAtivo: string | null
    aoTrazer: () => void
    aoRecolher: (fichas: string[]) => void
  } = $props()

  const nuvem = import('../lib/nuvem/encontros')
  let lista = $state<Encontro[] | null>(null)
  let mapas = $state<ResumoMapa[]>([])
  let erro = $state('')
  let aviso = $state('')
  let ocupado = $state(false)
  $effect(() => {
    const m = mesa
    let paradas: (() => void)[] = []
    let vivo = true
    nuvem.then((n) => { if (vivo) paradas.push(n.ouvirEncontros(m, (l) => (lista = l), (e) => (erro = e))) })
    import('../lib/nuvem/mapa').then((n) => { if (vivo) paradas.push(n.ouvirMapas(m, (l) => (mapas = l))) })
    return () => { vivo = false; for (const p of paradas) p() }
  })
  async function fazer(f: () => Promise<unknown>) {
    ocupado = true; erro = ''; aviso = ''
    try { await f() } catch (e) { erro = (e as Error).message } finally { ocupado = false }
  }

  const nomeMapa = (id: string | null) => (id ? mapas.find((m) => m.id === id)?.nome : undefined)
  const resumo = (e: Encontro) => e.grupos.map((g) => (g.qtd > 1 ? `${g.qtd}× ${g.nome}` : g.nome)).join(', ')
  /** as fichas deste encontro que estão na mesa agora */
  const naMesa = (id: string) => estado.fichas.filter((f) => f.dados.ficha.encontro === id && f.dados.ficha.mesa === mesa)

  // ---- trazer e recolher ----
  let escondidos = $state(true)
  let mostrarMapa = $state(false)
  function trazer(e: Encontro) {
    if (naMesa(e.id).length && !confirm(`${e.nome} já está na mesa. Trazer outra leva?`)) return
    fazer(async () => {
      const { fichas, faltou } = montarEncontro($state.snapshot(e) as Encontro, mesa, nomesNaMesa, {
        sistema: (id) => estado.sistema(id),
        oficina: (id) => { const i = estado.inscricoes.find((x) => x.id === id && !x.removido); return i ? lerFicha(i.texto) : undefined },
        ficha: (id) => { const f = estado.fichas.find((x) => x.id === id); return f ? ($state.snapshot(f.dados) as Ficha) : undefined },
      })
      if (!fichas.length) throw new Error(`Não achei as fichas deste encontro (${faltou.join(', ')}). Edite o encontro e escolha de novo.`)
      const dono = estado.conta?.usuario ?? ''
      const npcs = fichas.map((f) => ({ id: estado.criarFichaCom(f), dono, ficha: f }))
      estado.agendarSync(100)
      let noMapa = ''
      if (e.mapa) {
        try {
          await (await nuvem).porTokens(mesa, e.mapa, npcs, escondidos)
          if (mostrarMapa && e.mapa !== mapaAtivo) await (await import('../lib/nuvem/mapa')).ativarMapa(mesa, e.mapa)
          noMapa = ` No mapa ${nomeMapa(e.mapa) ?? ''}, ${escondidos ? 'escondidos dos jogadores' : 'à vista'}, perto do meio.`
        } catch (x) { noMapa = ` As fichas entraram, mas os tokens não: ${(x as Error).message}` }
      }
      aviso = `${npcs.length === 1 ? '1 NPC entrou' : `${npcs.length} NPCs entraram`} na mesa.${noMapa}${faltou.length ? ` Não achei: ${faltou.join(', ')}.` : ''}`
      aoTrazer()
    })
  }
  function recolher(e: Encontro) {
    const fs = naMesa(e.id)
    if (!confirm(`Recolher ${fs.length === 1 ? 'o NPC' : `os ${fs.length} NPCs`} de ${e.nome}? As fichas deles na mesa e os tokens somem. O encontro continua guardado.`)) return
    fazer(async () => {
      const ids = fs.map((f) => f.id)
      await (await nuvem).tirarTokens(mesa, ids)
      for (const id of ids) estado.apagarFicha(id)
      estado.agendarSync(100)
      aviso = `${e.nome} saiu da mesa.`
      aoRecolher(ids)
    })
  }

  // ---- montar ----
  interface Rascunho { id?: string; criado?: number; nome: string; nota: string; mapa: string; grupos: GrupoEncontro[] }
  let rascunho = $state<Rascunho | null>(null)
  let sistemaNovo = $state('')
  let escolha = $state('')          // "tipo:id" do NPC a acrescentar
  const sid = $derived(sistemas.some((s) => s.id === sistemaNovo) ? sistemaNovo : sistemaPadrao || sistemas[0]?.id || '')
  const s = $derived<Sistema | undefined>(sid ? estado.sistema(sid) : undefined)
  const opcoes = $derived.by(() => {
    if (!s) return []
    return [
      { nome: 'Modelos', itens: modelosNpc(s).map((m) => ({ v: `modelo:${m.id}`, nome: m.nome })) },
      { nome: 'NPCs do cenário', itens: (s.assets?.npcs ?? []).map((n) => ({ v: `cenario:${n.id}`, nome: n.ficha.ficha.nome })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')) },
      { nome: 'Da Oficina (inscrições)', itens: estado.inscricoes.filter((i) => i.tipo === 'npc' && i.sistema === sid && !i.removido).map((i) => ({ v: `oficina:${i.id}`, nome: i.titulo })) },
      { nome: 'Suas fichas', itens: estado.fichas.filter((f) => f.dados.ficha.sistema === sid && !f.dados.ficha.encontro && f.dados.ficha.nome.trim()).map((f) => ({ v: `ficha:${f.id}`, nome: f.dados.ficha.nome })) },
    ].filter((g) => g.itens.length)
  })
  function editar(e?: Encontro) {
    erro = ''; aviso = ''; escolha = ''
    rascunho = e ? { id: e.id, criado: e.criado, nome: e.nome, nota: e.nota, mapa: e.mapa ?? '', grupos: $state.snapshot(e.grupos) as GrupoEncontro[] }
      : { nome: '', nota: '', mapa: '', grupos: [] }
  }
  function acrescentar() {
    if (!rascunho || !escolha) return
    const i = escolha.indexOf(':')
    const tipo = escolha.slice(0, i) as GrupoEncontro['tipo'], origem = escolha.slice(i + 1)
    const nome = opcoes.flatMap((g) => g.itens).find((x) => x.v === escolha)?.nome ?? 'NPC'
    rascunho.grupos.push({ tipo, origem, sistema: sid, nome, qtd: 1, ...(tipo === 'modelo' ? { nivel: 'comum', especie: '' } : {}) })
    escolha = ''
  }
  function guardar() {
    if (!rascunho) return
    const r = $state.snapshot(rascunho) as Rascunho
    fazer(async () => {
      await (await nuvem).gravarEncontro(mesa, { ...r, mapa: r.mapa || null })
      rascunho = null
      aviso = `${r.nome.trim()} está guardado.`
    })
  }
  const FONTE = { modelo: 'modelo', cenario: 'do cenário', oficina: 'da Oficina', ficha: 'ficha sua' } as const
</script>

<div class="painel encontros">
  {#if rascunho}
    {@const r = rascunho}
    <form onsubmit={(e) => { e.preventDefault(); guardar() }}>
      <div class="linha">
        <label class="campo largo"><span>Nome do encontro</span><input bind:value={r.nome} maxlength="80" required placeholder="ex.: Emboscada no cais" /></label>
        <label class="campo"><span>Mapa</span>
          <select bind:value={r.mapa}>
            <option value="">Sem mapa (só as fichas)</option>
            {#if r.mapa && !mapas.some((m) => m.id === r.mapa)}<option value={r.mapa}>Mapa apagado</option>{/if}
            {#each mapas as m (m.id)}<option value={m.id}>{m.nome}</option>{/each}
          </select></label>
      </div>
      {#if r.grupos.length}
        <ul class="grupos">
          {#each r.grupos as g, i (i)}
            <li>
              <input class="qtd" type="number" inputmode="numeric" min="1" max="20" bind:value={g.qtd} aria-label="Quantos {g.nome}" />
              <span aria-hidden="true">×</span>
              <input class="nome" bind:value={g.nome} maxlength="60" aria-label="Nome do NPC" />
              {#if g.tipo === 'modelo'}
                <select bind:value={g.nivel} aria-label="Nível de {g.nome}">{#each NIVEIS_NPC as n}<option value={n.id}>{n.nome}</option>{/each}</select>
                {@const especies = estado.sistema(g.sistema)?.especies ?? []}
                {#if especies.length}
                  <select bind:value={g.especie} aria-label="Espécie de {g.nome}">
                    <option value="">Sem espécie</option><option value="*">Sorteada</option>
                    {#each especies as e (e.id)}<option value={e.id}>{e.nome}</option>{/each}
                  </select>
                {/if}
              {:else}<span class="mudo pequeno">{FONTE[g.tipo]}</span>{/if}
              <button type="button" class="sutil pequeno" onclick={() => r.grupos.splice(i, 1)} aria-label="Tirar {g.nome}">Tirar</button>
            </li>
          {/each}
        </ul>
      {/if}
      <div class="linha">
        {#if sistemas.length > 1}
          <label class="campo"><span>Sistema</span>
            <select value={sid} onchange={(e) => { sistemaNovo = e.currentTarget.value; escolha = '' }}>
              {#each sistemas as x (x.id)}<option value={x.id}>{x.nome}</option>{/each}
            </select></label>
        {/if}
        <label class="campo largo"><span>Acrescentar NPC</span>
          <select bind:value={escolha} onchange={acrescentar} disabled={r.grupos.length >= MAX_GRUPOS}>
            <option value="">{r.grupos.length >= MAX_GRUPOS ? `Máximo de ${MAX_GRUPOS} tipos` : 'Escolha…'}</option>
            {#each opcoes as g (g.nome)}
              <optgroup label={g.nome}>{#each g.itens as o (o.v)}<option value={o.v}>{o.nome}</option>{/each}</optgroup>
            {/each}
          </select></label>
      </div>
      <label class="campo"><span>Anotações para você (opcional)</span>
        <textarea rows="2" bind:value={r.nota} maxlength="1000" placeholder="táticas, o que eles querem, o que largam"></textarea></label>
      <div class="linha">
        <button class="primario" disabled={ocupado || !r.grupos.length || !r.nome.trim()}>Guardar encontro</button>
        <button type="button" class="sutil" onclick={() => (rascunho = null)}>Cancelar</button>
        {#if r.grupos.length}<span class="mudo pequeno">{totalDeNpcs(r)} NPC{totalDeNpcs(r) === 1 ? '' : 's'} no total</span>{/if}
      </div>
    </form>
  {:else}
    <div class="topo">
      <p class="mudo pequeno">Monte os NPCs antes da sessão e traga todos com um toque. Só você vê esta lista.</p>
      <button onclick={() => editar()}>Novo encontro</button>
    </div>
    {#if lista === null && !erro}
      <p class="mudo pequeno">Carregando…</p>
    {:else if lista?.length}
      {#if lista.some((e) => e.mapa)}
        <div class="opcoes-mapa pequeno">
          <label class="check"><input type="checkbox" bind:checked={escondidos} /> Tokens escondidos até eu mostrar</label>
          <label class="check"><input type="checkbox" bind:checked={mostrarMapa} /> Abrir o mapa do encontro para os jogadores</label>
        </div>
      {/if}
      <ul class="lista">
        {#each lista as e (e.id)}
          {@const n = naMesa(e.id).length}
          <li>
            <div class="texto">
              <strong>{e.nome}</strong> {#if n}<span class="ja pequeno">{n} na mesa</span>{/if}
              <p class="pequeno">{resumo(e)}{#if e.mapa}<span class="mudo">{nomeMapa(e.mapa) ? ` · mapa ${nomeMapa(e.mapa)}` : " · mapa apagado"}</span>{/if}</p>
              {#if e.nota}<p class="pequeno mudo nota">{e.nota}</p>{/if}
            </div>
            <div class="botoes">
              <button class="primario" disabled={ocupado} onclick={() => trazer(e)}>Trazer à mesa</button>
              {#if n}<button disabled={ocupado} onclick={() => recolher(e)}>Recolher</button>{/if}
              <button class="sutil" disabled={ocupado} onclick={() => editar(e)}>Editar</button>
              <button class="sutil" disabled={ocupado} onclick={() => confirm(`Apagar o encontro ${e.nome}? Os NPCs que já estão na mesa ficam.`) && fazer(async () => { await (await nuvem).apagarEncontro(mesa, e.id) })}>Apagar</button>
            </div>
          </li>
        {/each}
      </ul>
    {:else if lista}
      <p class="mudo">Nenhum encontro preparado ainda.</p>
    {/if}
  {/if}
  {#if erro}<p class="erro pequeno" role="alert">{erro}</p>{/if}
  {#if aviso}<p class="pequeno" role="status">{aviso}</p>{/if}
</div>

<style>
  .encontros { margin-bottom: 0.75rem; display: grid; gap: 0.6rem; }
  .encontros p { margin: 0; }
  form { display: grid; gap: 0.7rem; }
  .topo { display: flex; justify-content: space-between; align-items: center; gap: 0.6rem; flex-wrap: wrap; }
  .topo p { flex: 1 1 14rem; }
  .linha { display: flex; gap: 0.6rem; align-items: end; flex-wrap: wrap; }
  .linha .campo { flex: 1 1 10rem; }
  .linha .largo { flex: 2 1 14rem; }
  .linha > span { align-self: center; }
  .opcoes-mapa { display: flex; gap: 0.3rem 1.2rem; flex-wrap: wrap; }
  .lista, .grupos { list-style: none; margin: 0; padding: 0; display: grid; }
  .lista li { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem 0.75rem; flex-wrap: wrap; padding: 0.6rem 0; border-top: 1px solid var(--linha); }
  .texto { flex: 1 1 14rem; min-width: 0; overflow-wrap: anywhere; display: grid; gap: 0.1rem; justify-items: start; }
  .nota { white-space: pre-line; }
  .ja { margin-left: 0.3rem; padding: 0 0.35rem; border-radius: 3px; background: var(--g-moderado); color: #fff; }
  .texto > strong { display: inline; }
  .botoes { display: flex; gap: 0.35rem; flex-wrap: wrap; }
  .grupos { gap: 0.4rem; }
  .grupos li { display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap; }
  .grupos select { width: auto; }
  .qtd { width: 4rem; }
  .grupos .nome { flex: 1 1 9rem; min-width: 0; width: auto; }
</style>

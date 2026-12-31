<script lang="ts">
  import Comeco from './Comeco.svelte'
  import KitsProntos from './KitsProntos.svelte'
  import { comprarItem, custoDaCompra, desfazerNegocio, emMoeda, precoDe, saldo, valorDaVenda, venderItem, type Negocio } from '../lib/motor/comercio'
  import { itensDaFicha, tipoImplante, type FichaCalc } from '../lib/motor/ficha'
  import type { Ficha, Item, ItemEquipado, Sistema } from '../lib/motor/tipos'

  let { sistema, ficha, calc, mudar }: {
    sistema: Sistema; ficha: Ficha; calc: FichaCalc; mudar: (fn: (f: Ficha) => void) => void
  } = $props()

  const itens = $derived(itensDaFicha(sistema, ficha))
  const equipavel = (it?: Item) => !!it && ['arma', 'armadura', 'escudo'].includes(it.tipo ?? '')
  const NOMES_TIPO: Record<string, string> = { comum: 'Diversos', arma: 'Armas', armadura: 'Armaduras', escudo: 'Escudos' }
  const tipos = $derived(Object.keys(sistema.esquema_itens ?? {}).filter((t) => t !== 'condicoes_uso'))
  const tipoImp = $derived(tipoImplante(sistema))
  const ehImplante = (e: ItemEquipado) => itens.get(e.item)?.tipo === tipoImp
  const porTipo = $derived.by(() => {
    const g = new Map<string, Item[]>()
    for (const it of sistema.itens ?? []) {
      const t = it.tipo ?? 'comum'
      if (t === tipoImp) continue   // os implantes se instalam na seção deles
      if (!g.has(t)) g.set(t, [])
      g.get(t)!.push(it)
    }
    for (const l of g.values()) l.sort((a, b) => a.nome.localeCompare(b.nome))
    return [...g.entries()]
  })

  const fmt = (n: number) => (Number.isInteger(n) ? n.toString() : n.toFixed(2).replace(/0+$/, '').replace('.', ','))

  function resumo(it: Item): string {
    const partes: string[] = []
    if (it.mod_dano !== undefined) partes.push(`Mod ${fmt(it.mod_dano)} (${fmt(sistema.dano.base_por_mod * it.mod_dano)})`)
    if (it.tipo_dano) partes.push(sistema.tipos_dano?.find((t) => t.id === it.tipo_dano)?.nome ?? it.tipo_dano)
    if (it.alcance_m !== undefined) partes.push(`alcance ${fmt(it.alcance_m)} m`)
    if (it.alcance_efetivo_m !== undefined) partes.push(`${fmt(it.alcance_efetivo_m)}/${fmt(it.alcance_maximo_m ?? 0)} m`)
    if (it.cartucho) partes.push(`cartucho ${it.cartucho}`)
    if (it.energia) partes.push(`energia ${it.energia}`)
    if (it.mod_agilidade) partes.push(`AGI ${it.mod_agilidade}`)
    if (it.classe) partes.push(`armadura ${sistema.armadura?.classes?.[it.classe]?.nome?.toLowerCase() ?? it.classe}`)
    if (it.mobilidade) partes.push(`Mobilidade ${it.mobilidade}`)
    if (it.ignora_mp) partes.push(it.mp_minimo ? `MP mínimo ${fmt(it.mp_minimo)} (coice)` : 'ignora o MP')
    if (it.mp_bonus) partes.push(`MP +${fmt(it.mp_bonus)}`)
    if (it.sem_fadiga) partes.push('não pesa na Fadiga')
    if (it.durabilidade) partes.push(`durabilidade ${it.durabilidade}`)
    if (it.resistencia) partes.push('resiste ' + Object.entries(it.resistencia).map(([k, v]) => `${k} ${v}`).join(', '))
    if (it.raridade) partes.push(it.raridade)
    if (it.peso_kg) partes.push(`${fmt(it.peso_kg)} kg`)
    const preco = precoDe(sistema, it)
    if (preco !== undefined) partes.push(emMoeda(sistema, preco))
    return partes.join(' · ')
  }

  // ---------- grupos ----------
  type Local = 'equipado' | 'carregando' | 'guardado'
  const localDe = (e: ItemEquipado): Local => (e.guardado ? 'guardado' : e.equipado ? 'equipado' : 'carregando')
  const grupos = $derived.by(() => {
    const g: Record<Local, { e: ItemEquipado; i: number }[]> = { equipado: [], carregando: [], guardado: [] }
    ;(ficha.equipamento ?? []).forEach((e, i) => { if (!ehImplante(e)) g[localDe(e)].push({ e, i }) })
    return g
  })
  const temEquipamento = $derived((ficha.equipamento ?? []).some((e) => !ehImplante(e)))

  // ---------- implantes ----------
  const imp = $derived(calc.implantes)
  const ordemOnde = (lista: Item[]) => [...new Set(lista.map((it) => (typeof it.onde === 'string' && it.onde) || 'Outros'))]
  const implantesDoSistema = $derived((sistema.itens ?? []).filter((it) => it.tipo === tipoImp))
  /** implantes do sistema agrupados pelo lugar do corpo, na ordem do pacote */
  const catalogoImplantes = $derived.by(() => {
    const ordem = ordemOnde(implantesDoSistema)
    return ordem.map((onde) => [onde, implantesDoSistema.filter((it) => ((typeof it.onde === 'string' && it.onde) || 'Outros') === onde)
      .sort((a, b) => a.nome.localeCompare(b.nome))] as const)
  })
  /** implantes instalados, agrupados pelo lugar do corpo */
  const instalados = $derived.by(() => {
    const ordem = [...new Set([...ordemOnde(implantesDoSistema), ...imp.lista.map((i) => i.onde)])]
    return ordem.map((onde) => [onde, imp.lista.filter((i) => i.onde === onde)] as const).filter(([, l]) => l.length)
  })
  const nomeContador = $derived(sistema.contadores?.find((c) => c.id === imp.contador)?.nome ?? imp.contador ?? '')
  const mostrarImplantes = $derived(implantesDoSistema.length > 0 || imp.lista.length > 0)
  let novoImplante = $state('')
  function instalar() {
    if (!novoImplante) return
    const item = novoImplante
    mudar((f) => { (f.equipamento ??= []).push({ item, equipado: true }) })
    novoImplante = ''
  }
  // implantes que trocam um membro à escolha (ex.: um braço)
  const ladosOcupados = $derived(new Set(imp.lista.flatMap((x) => x.lados ?? [])))
  const nomeDoMembro = (id: string) => calc.anatomia?.membros.find((m) => m.id === id)?.nome ?? id
  const mudarLado = (i: number, lados: string[], n: number, novo: string) =>
    mudar((f) => { f.equipamento![i].lados = lados.map((l, k) => (k === n ? novo : l)) })
  function marcar(i: number, campo: 'antes' | 'ancorado' | 'funcionando', v: boolean) {
    mudar((f) => {
      const e = f.equipamento![i]
      e[campo] = v || undefined
      if (campo === 'antes' && v) e.ancorado = undefined   // antes do Abraço já não prende
    })
  }
  const TITULOS: Record<Local, string> = { equipado: 'Equipado', carregando: 'Carregando', guardado: 'Guardado' }

  function mudarLocal(i: number, l: Local) {
    mudar((f) => {
      const e = f.equipamento![i]
      e.equipado = l === 'equipado' || undefined
      e.guardado = l === 'guardado' || undefined
    })
  }
  function mudarQtd(i: number, d: number) {
    mudar((f) => {
      const e = f.equipamento![i]
      e.quantidade = Math.max(1, (e.quantidade ?? 1) + d)
    })
  }
  function remover(i: number) {
    mudar((f) => {
      const [e] = f.equipamento!.splice(i, 1)
      // item criado nesta ficha e que não está mais em lugar nenhum: some também
      if (e.item.startsWith('proprio-') && !f.equipamento!.some((x) => x.item === e.item))
        f.itens_proprios = (f.itens_proprios ?? []).filter((x) => x.id !== e.item)
    })
  }

  // ---------- comprar e vender (motor/comercio.ts) ----------
  /** o cenário tem itens à venda? Sem preços, os botões de compra nem aparecem */
  const haPrecos = $derived((sistema.itens ?? []).some((it) => precoDe(sistema, it) !== undefined))
  const doSistema = (id: string) => sistema.itens?.find((it) => it.id === id)
  const comPreco = (it: Item) => { const p = precoDe(sistema, it); return p === undefined ? it.nome : `${it.nome} (${emMoeda(sistema, p)})` }
  let ultimo = $state<Negocio | null>(null)
  function comprar(id: string) {
    let n: Negocio | null = null
    mudar((f) => { n = comprarItem(sistema, f, id) })
    if (n) ultimo = n
    return !!n
  }
  function vender(i: number) {
    let n: Negocio | null = null
    mudar((f) => { n = venderItem(sistema, f, i) })
    if (n) ultimo = n
  }
  function desfazer() {
    const n = $state.snapshot(ultimo) as Negocio | null
    if (n) mudar((f) => desfazerNegocio(sistema, f, n))
    ultimo = null
  }

  // ---------- adicionar do sistema ----------
  let novo = $state('')
  function adicionar() {
    if (!novo) return
    mudar((f) => {
      f.equipamento ??= []
      const ja = f.equipamento.find((e) => e.item === novo)
      if (ja) ja.quantidade = (ja.quantidade ?? 1) + 1
      else f.equipamento.push({ item: novo })
    })
    novo = ''
  }

  // ---------- criar / editar item próprio ----------
  type Rascunho = {
    id?: string; nome: string; tipo: string; peso_kg: number | null; quantidade: number; raridade: string; descricao: string
    mod_dano: number | null; tipo_dano: string; energia: number | null; alcance_m: number | null
    mod_agilidade: number | null; durabilidade: number | null
  }
  const vazio = (): Rascunho => ({ nome: '', tipo: 'comum', peso_kg: null, quantidade: 1, raridade: '', descricao: '',
    mod_dano: null, tipo_dano: '', energia: null, alcance_m: null, mod_agilidade: null, durabilidade: null })
  let rascunho = $state<Rascunho | null>(null)

  function editar(it: Item) {
    rascunho = { ...vazio(), id: it.id, nome: it.nome, tipo: it.tipo ?? 'comum', peso_kg: it.peso_kg ?? null,
      raridade: it.raridade ?? '', descricao: it.descricao ?? '', mod_dano: it.mod_dano ?? null,
      tipo_dano: it.tipo_dano ?? '', energia: it.energia ?? null, alcance_m: it.alcance_m ?? null,
      mod_agilidade: it.mod_agilidade ?? null, durabilidade: it.durabilidade ?? null }
  }

  function salvarRascunho() {
    const r = rascunho
    if (!r || !r.nome.trim()) return
    const num = (v: number | null) => (v === null || Number.isNaN(v) ? undefined : v)
    const permitidos = new Set([...(sistema.esquema_itens.comum ?? []), ...(sistema.esquema_itens[r.tipo] ?? [])])
    const cru: Record<string, unknown> = {
      nome: r.nome.trim(), peso_kg: num(r.peso_kg), raridade: r.raridade || undefined, descricao: r.descricao.trim() || undefined,
      mod_dano: num(r.mod_dano), tipo_dano: r.tipo_dano || undefined, energia: num(r.energia), alcance_m: num(r.alcance_m),
      mod_agilidade: num(r.mod_agilidade), durabilidade: num(r.durabilidade),
    }
    const id = r.id ?? `proprio-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
    const item: Item = { id, nome: r.nome.trim(), tipo: r.tipo }
    for (const [k, v] of Object.entries(cru)) if (v !== undefined && permitidos.has(k)) item[k] = v
    mudar((f) => {
      f.itens_proprios ??= []
      const i = f.itens_proprios.findIndex((x) => x.id === id)
      if (i >= 0) f.itens_proprios[i] = item
      else {
        f.itens_proprios.push(item)
        f.equipamento ??= []
        f.equipamento.push({ item: id, quantidade: r.quantidade > 1 ? r.quantidade : undefined })
      }
    })
    rascunho = null
  }

  const pct = $derived(calc.carga.limite > 0 ? Math.min(100, (calc.carga.carregado / calc.carga.limite) * 100) : 0)
</script>

<section class="carga" class:sobre={calc.carga.sobrecarregado}>
  <div class="linha1">
    <p>Carga <strong>{fmt(calc.carga.carregado)} kg</strong> <span class="mudo">de {fmt(calc.carga.limite)} kg</span></p>
    {#if calc.pesoGuardado > 0}<p class="pequeno mudo">Guardado: {fmt(calc.pesoGuardado)} kg</p>{/if}
  </div>
  <div class="barra" role="meter" aria-label="Carga" aria-valuemin="0" aria-valuemax={calc.carga.limite}
       aria-valuenow={calc.carga.carregado}><span style="width: {pct}%"></span></div>
  {#if calc.carga.sobrecarregado}
    <p class="pequeno aviso">Sobrecarregado: {fmt(calc.carga.carregado - calc.carga.limite)} kg acima do limite. O mestre decide a penalidade.</p>
  {/if}
</section>

<Comeco {sistema} {ficha} {mudar} />

{#if sistema.moedas?.unidades?.length}
  <section class="dinheiro">
    <h2>{sistema.moedas.nome ? `Dinheiro (${sistema.moedas.nome})` : 'Dinheiro'}</h2>
    <div class="moedas">
      {#each sistema.moedas.unidades as u}
        <label class="campo"><span>{u}</span>
          <input type="number" min="0" inputmode="numeric" value={ficha.dinheiro?.[u] ?? 0}
            onchange={(ev) => mudar((f) => {
              f.dinheiro ??= {}
              f.dinheiro[u] = Math.max(0, Math.floor(Number(ev.currentTarget.value) || 0))
            })} />
        </label>
      {/each}
    </div>
  </section>
{/if}

{#snippet botaoComprar(id: string, limpar: () => void)}
  {@const custo = custoDaCompra(sistema, doSistema(id))}
  {@const falta = Math.max(0, (custo ?? 0) - saldo(sistema, ficha))}
  {#if haPrecos && (!id || custo !== undefined)}
    <button disabled={!id || falta > 0} onclick={() => { if (comprar(id)) limpar() }}>{custo === undefined ? 'Comprar' : `Comprar por ${emMoeda(sistema, custo)}`}</button>
    {#if falta > 0}<span class="pequeno mudo falta">Faltam {emMoeda(sistema, falta)}</span>{/if}
  {/if}
{/snippet}

{#if mostrarImplantes}
  <section class="implantes" aria-labelledby="titulo-implantes">
    <div class="cabeca">
      <h2 id="titulo-implantes">Implantes</h2>
      {#if imp.marcas && imp.contador}
        <p class="presa" class:tem={imp.presos > 0}>{nomeContador} presa: <strong>{imp.presos}</strong></p>
      {/if}
    </div>
    {#if imp.marcas && imp.contador}
      <p class="pequeno mudo">
        Cada implante prende {imp.custo} de {nomeContador}{imp.custo > (sistema.implantes?.custo ?? 1) ? ' (por um traço da ficha)' : ''},
        salvo o marcado “{imp.marcaAntes}”{imp.ancorados ? ` e ${imp.ancorados === 1 ? 'um implante ancorado' : `até ${imp.ancorados} implantes ancorados`}` : ''}.
      </p>
    {/if}
    <div class="adicionar">
      <select bind:value={novoImplante} aria-label="Implante para instalar">
        <option value="">Instalar implante…</option>
        {#each catalogoImplantes as [onde, lista] (onde)}
          <optgroup label={onde}>
            {#each lista as it (it.id)}<option value={it.id}>{comPreco(it)}</option>{/each}
          </optgroup>
        {/each}
      </select>
      <button class="primario" disabled={!novoImplante} onclick={instalar}>Instalar</button>
      {@render botaoComprar(novoImplante, () => (novoImplante = ''))}
    </div>

    {#if !imp.lista.length}
      <p class="mudo pequeno">Nenhum implante instalado.</p>
    {/if}
    {#each instalados as [onde, lista] (onde)}
      <h3>{onde}</h3>
      <ul>
        {#each lista as x (x.indice)}
          {@const e = ficha.equipamento![x.indice]}
          <li class:parado={!x.funciona}>
            <div class="info">
              <div>
                <strong>{x.item.nome}</strong>
                {#if x.quebrado}<span class="etiqueta alerta">quebrado</span>{:else if !x.funciona}<span class="etiqueta alerta">parado</span>{/if}
                {#if imp.marcas && imp.contador}
                  <span class="etiqueta" class:prende={x.preso > 0}>{x.preso ? `prende ${x.preso} de ${nomeContador}` : `não prende ${nomeContador}`}</span>
                {/if}
              </div>
              {#if precoDe(sistema, x.item) !== undefined}<p class="pequeno mudo">{emMoeda(sistema, precoDe(sistema, x.item)!)}</p>{/if}
              {#if x.item.descricao}<p class="pequeno">{x.item.descricao}</p>{/if}
              {#if x.item.troca_membro && x.lados && (x.item.troca_membro.escolher ?? Infinity) < x.item.troca_membro.membros.length}
                <div class="marcas">
                  {#each x.lados as lado, n (lado)}
                    {@const ferido = (ficha.estado?.dano?.[lado] ?? 0) > 0}
                    <label>No lugar de
                      <select value={lado} disabled={ferido} title={ferido ? 'Conserte o implante antes de trocar de lado' : undefined}
                        aria-label="{x.item.nome}: membro trocado" onchange={(ev) => mudarLado(x.indice, x.lados!, n, ev.currentTarget.value)}>
                        {#each x.item.troca_membro.membros as m (m)}
                          <option value={m} disabled={m !== lado && ladosOcupados.has(m)}>{nomeDoMembro(m)}</option>
                        {/each}
                      </select></label>
                  {/each}
                </div>
              {/if}
              {#if x.para && !x.funciona}
                <p class="pequeno mudo">Este implante para na sua origem. Se ele foi reativado, marque “Funcionando”.</p>
              {/if}
              {#if imp.marcas}
                <div class="marcas">
                  <label><input type="checkbox" checked={!!e.antes} onchange={(ev) => marcar(x.indice, 'antes', ev.currentTarget.checked)} /> {imp.marcaAntes}</label>
                  {#if !x.antes && (imp.ancorados > 0 || e.ancorado)}
                    <label><input type="checkbox" checked={!!e.ancorado} onchange={(ev) => marcar(x.indice, 'ancorado', ev.currentTarget.checked)} /> Ancorado</label>
                  {/if}
                  {#if x.para}
                    <label><input type="checkbox" checked={!!e.funcionando} onchange={(ev) => marcar(x.indice, 'funcionando', ev.currentTarget.checked)} /> Funcionando (reativado)</label>
                  {/if}
                </div>
              {/if}
              <input class="nota" placeholder="Nota (ex.: chip de Hacking, instalado no mercado negro)" value={e.nota ?? ''}
                aria-label="Nota sobre {x.item.nome}"
                onchange={(ev) => mudar((f) => { f.equipamento![x.indice].nota = ev.currentTarget.value.trim() || undefined })} />
            </div>
            <div class="acoes">
              <button class="sutil perigo" aria-label="Remover {x.item.nome}" onclick={() => remover(x.indice)}>Remover</button>
            </div>
          </li>
        {/each}
      </ul>
    {/each}
    {#each imp.avisos as a, i (i)}<p class="pequeno aviso">{a}</p>{/each}
  </section>
{/if}

<section>
  {#if mostrarImplantes}<h2>Equipamento</h2>{/if}
  <div class="adicionar">
    <select bind:value={novo} aria-label="Item do sistema para adicionar">
      <option value="">Adicionar item do sistema…</option>
      {#each porTipo as [tipo, lista]}
        <optgroup label={NOMES_TIPO[tipo] ?? tipo}>
          {#each lista as it}<option value={it.id}>{comPreco(it)}</option>{/each}
        </optgroup>
      {/each}
    </select>
    <button class="primario" disabled={!novo} onclick={adicionar}>Adicionar</button>
    {@render botaoComprar(novo, () => (novo = ''))}
    <button onclick={() => (rascunho = vazio())}>Criar item</button>
  </div>
  <KitsProntos {sistema} {ficha} {mudar} />

  {#if rascunho}
    <form class="painel form" onsubmit={(ev) => { ev.preventDefault(); salvarRascunho() }}>
      <h3>{rascunho.id ? 'Editar item' : 'Item novo, só desta ficha'}</h3>
      <div class="grade">
        <label class="campo largo"><span>Nome</span><input bind:value={rascunho.nome} required /></label>
        <label class="campo"><span>Tipo</span>
          <select bind:value={rascunho.tipo}>
            {#each tipos as t}<option value={t}>{NOMES_TIPO[t]?.replace(/s$/, '') ?? t}</option>{/each}
          </select></label>
        <label class="campo"><span>Peso (kg)</span><input type="number" step="any" min="0" bind:value={rascunho.peso_kg} /></label>
        {#if !rascunho.id}
          <label class="campo"><span>Quantidade</span><input type="number" min="1" bind:value={rascunho.quantidade} /></label>
        {/if}
        {#if sistema.raridades?.length}
          <label class="campo"><span>Raridade</span>
            <select bind:value={rascunho.raridade}>
              <option value="">—</option>
              {#each sistema.raridades as r}<option>{r}</option>{/each}
            </select></label>
        {/if}
        {#if rascunho.tipo === 'arma'}
          <label class="campo"><span>Mod de dano</span><input type="number" step="any" bind:value={rascunho.mod_dano} /></label>
          <label class="campo"><span>Tipo de dano</span>
            <select bind:value={rascunho.tipo_dano}>
              <option value="">—</option>
              {#each sistema.tipos_dano ?? [] as t}<option value={t.id}>{t.nome}</option>{/each}
            </select></label>
          <label class="campo"><span>Energia</span><input type="number" min="0" bind:value={rascunho.energia} /></label>
          <label class="campo"><span>Alcance (m)</span><input type="number" step="any" min="0" bind:value={rascunho.alcance_m} /></label>
        {:else if rascunho.tipo === 'armadura'}
          <label class="campo"><span>Mod de AGI</span><input type="number" bind:value={rascunho.mod_agilidade} /></label>
          <label class="campo"><span>Durabilidade</span><input type="number" min="0" bind:value={rascunho.durabilidade} /></label>
        {:else if rascunho.tipo === 'escudo'}
          <label class="campo"><span>Durabilidade</span><input type="number" min="0" bind:value={rascunho.durabilidade} /></label>
        {/if}
        <label class="campo largo"><span>Descrição</span><textarea rows="2" bind:value={rascunho.descricao}></textarea></label>
      </div>
      <div class="botoes">
        <button type="submit" class="primario" disabled={!rascunho.nome.trim()}>{rascunho.id ? 'Salvar item' : 'Criar item'}</button>
        <button type="button" class="sutil" onclick={() => (rascunho = null)}>Cancelar</button>
      </div>
    </form>
  {/if}
</section>

{#if !temEquipamento}
  <p class="mudo vazio">Nenhum item ainda. Escolha um item do sistema ou crie um.</p>
{:else}
  {#each ['equipado', 'carregando', 'guardado'] as const as l}
    {#if grupos[l].length}
      <section>
        <h2>{TITULOS[l]}</h2>
        <ul>
          {#each grupos[l] as { e, i } (e.item)}
            {@const it = itens.get(e.item)}
            {@const proprio = e.item.startsWith('proprio-')}
            <li>
              <div class="info">
                <div><strong>{it?.nome ?? e.item}</strong>
                {#if proprio}<span class="etiqueta">próprio</span>{/if}</div>
                {#if it}<p class="pequeno mudo">{resumo(it)}</p>
                  {#if it.descricao}<p class="pequeno">{it.descricao}</p>{/if}
                {:else}<p class="pequeno erro">Este item não existe no sistema da ficha.</p>{/if}
                <input class="nota" placeholder="Nota (ex.: 7 virotes, emprestado do Bob)" value={e.nota ?? ''}
                  aria-label="Nota sobre {it?.nome ?? e.item}"
                  onchange={(ev) => mudar((f) => { f.equipamento![i].nota = ev.currentTarget.value.trim() || undefined })} />
              </div>
              <div class="acoes">
                <div class="qtd" role="group" aria-label="Quantidade de {it?.nome ?? e.item}">
                  <button class="sutil" aria-label="Um {it?.nome ?? e.item} a menos" disabled={(e.quantidade ?? 1) <= 1} onclick={() => mudarQtd(i, -1)}>−</button>
                  <span>{e.quantidade ?? 1}</span>
                  <button class="sutil" aria-label="Um {it?.nome ?? e.item} a mais" onclick={() => mudarQtd(i, 1)}>+</button>
                </div>
                <select value={l} aria-label="Onde está {it?.nome ?? e.item}"
                  onchange={(ev) => mudarLocal(i, ev.currentTarget.value as Local)}>
                  {#if equipavel(it) || l === 'equipado'}<option value="equipado">Equipado</option>{/if}
                  <option value="carregando">Carregando</option>
                  <option value="guardado">Guardado</option>
                </select>
                {#if proprio && it}<button class="sutil" onclick={() => editar(it)}>Editar</button>{/if}
                {#if !proprio && valorDaVenda(sistema, it) !== undefined}
                  <button class="sutil" aria-label="Vender {it?.nome} por {emMoeda(sistema, valorDaVenda(sistema, it)!)}" onclick={() => vender(i)}>Vender por {emMoeda(sistema, valorDaVenda(sistema, it)!)}</button>
                {/if}
                <button class="sutil perigo" aria-label="Remover {it?.nome ?? e.item}" onclick={() => remover(i)}>Remover</button>
              </div>
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  {/each}
  <p class="pequeno mudo">Itens guardados (baú, carroça, casa) não pesam na carga nem aparecem no combate.</p>
{/if}

{#if ultimo}
  <p class="painel negocio" role="status">{doSistema(ultimo.item)?.nome ?? ultimo.item}: {ultimo.tipo === 'compra' ? 'comprado' : 'vendido'} por {emMoeda(sistema, ultimo.valor)}.
    <button class="sutil" onclick={desfazer}>Desfazer</button></p>
{/if}

<style>
  section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.6rem; margin-bottom: 1.5rem; }
  .carga { background: var(--papel); border: 1px solid var(--linha); border-radius: var(--raio); padding: 0.75rem 0.9rem; gap: 0.45rem; }
  .carga.sobre { border-color: var(--perigo); }
  .linha1 { display: flex; justify-content: space-between; align-items: baseline; gap: 1rem; flex-wrap: wrap; }
  .barra { height: 0.6rem; background: var(--g-falha); border-radius: 3px; overflow: hidden; }
  .barra span { display: block; height: 100%; background: var(--g-sucesso); transition: width 200ms; }
  .sobre .barra span { background: var(--perigo); }
  .aviso { color: var(--perigo); }
  .moedas { display: grid; grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr)); gap: 0.6rem; }
  /* preso no pé da tela, acima do botão Dados: o Desfazer fica à vista de quem vende lá embaixo */
  .negocio { position: sticky; bottom: 5rem; z-index: 3; margin: 0 0 1rem; box-shadow: 0 2px 10px rgb(0 0 0 / 0.25); }
  .falta { align-self: center; }
  .adicionar { display: flex; gap: 0.5rem; flex-wrap: wrap; }
  .adicionar select { flex: 1 1 16rem; width: auto; min-width: 0; max-width: 100%; }
  .form { display: grid; gap: 0.75rem; }
  .grade { display: grid; grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr)); gap: 0.6rem; }
  .largo { grid-column: 1 / -1; }
  .grade textarea { min-height: 3.5rem; }
  .botoes { display: flex; gap: 0.5rem; }
  ul { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.5rem; }
  li { display: flex; justify-content: space-between; gap: 0.75rem 1rem; align-items: center; background: var(--papel);
       border: 1px solid var(--linha); border-radius: var(--raio); padding: 0.65rem 0.85rem; flex-wrap: wrap; }
  .info { flex: 1 1 16rem; display: grid; gap: 0.2rem; }
  .nota { min-height: 2rem; padding: 0.25rem 0.5rem; font-size: 0.9rem; border-style: dashed; }
  .etiqueta { font-size: 0.75rem; color: var(--tinta-2); border: 1px solid var(--linha); border-radius: 999px; padding: 0 0.45rem; margin-left: 0.35rem; }
  .acoes { display: flex; gap: 0.4rem; align-items: center; flex-wrap: wrap; }
  .acoes select { width: auto; }
  .qtd { display: flex; align-items: center; border: 1px solid var(--linha); border-radius: var(--raio); }
  .qtd button { min-height: 2.25rem; padding: 0.2rem 0.65rem; }
  .qtd span { min-width: 1.75rem; text-align: center; }
  .vazio { padding: 2rem 0; }
  .implantes { background: var(--papel); border: 1px solid var(--linha); border-radius: var(--raio); padding: 0.75rem 0.9rem; }
  .implantes .cabeca { display: flex; justify-content: space-between; align-items: baseline; gap: 1rem; flex-wrap: wrap; }
  .implantes h2 { margin: 0; }
  .implantes h3 { margin: 0.4rem 0 0; font-size: 0.9rem; color: var(--tinta-2); }
  .implantes li { background: var(--fundo); }
  .implantes li.parado { border-style: dashed; }
  .presa { margin: 0; }
  .presa.tem strong { color: var(--perigo); }
  .marcas { display: flex; gap: 0.35rem 1rem; flex-wrap: wrap; font-size: 0.9rem; }
  .marcas label { white-space: nowrap; display: inline-flex; align-items: center; gap: 0.35rem; }
  .implantes .etiqueta { display: inline-block; white-space: nowrap; margin-top: 0.15rem; }
  .etiqueta.prende { color: var(--perigo); border-color: var(--perigo); }
  .etiqueta.alerta { color: var(--perigo); border-color: var(--perigo); }
</style>

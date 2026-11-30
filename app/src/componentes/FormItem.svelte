<script lang="ts">
  // Formulário genérico do editor de sistemas: desenha os campos a partir da descrição da seção.
  import { avaliar } from '../lib/motor/formula'
  import { variaveisDeFormula } from '../lib/motor/ficha'
  import { pontosDeAtributo } from '../lib/motor/origem'
  import type { Sistema } from '../lib/motor/tipos'
  import { idDe, idLivre, type Campo, type ItemSecao, type Secao } from '../lib/editor-sistemas'
  import FormItem from './FormItem.svelte'

  let { secao, sistema, inicial, novo, idsUsados, salvar, cancelar, camposFixos }: {
    secao: Secao
    sistema: Sistema
    inicial: ItemSecao
    novo: boolean
    idsUsados: string[]
    salvar: (item: ItemSecao) => void
    cancelar: () => void
    camposFixos?: Campo[]   // para subitens (subespécies)
  } = $props()

  // svelte-ignore state_referenced_locally
  let item = $state<ItemSecao>(structuredClone($state.snapshot(inicial)) as ItemSecao)
  const campos = $derived(camposFixos ?? secao.campos(sistema, item))
  const siglas = $derived(sistema.atributos.map((a) => a.sigla))
  let subEditando = $state<number | null>(null)

  function erroFormula(f: unknown): string {
    if (!String(f ?? '').trim()) return ''
    try {
      const v = avaliar(String(f), variaveisDeFormula(sistema, Object.fromEntries(siglas.map((s) => [s, 10]))))
      return `Com todos os atributos em 10: ${Number.isInteger(v) ? v : v.toFixed(2)}`
    } catch (e) { return '!' + (e as Error).message }
  }

  const faltando = $derived(campos.filter((c) => c.obrigatorio && (item[c.chave] === undefined || item[c.chave] === '' || item[c.chave] === null)))
  const formulaRuim = $derived(campos.some((c) => c.tipo === 'formula' && erroFormula(item[c.chave]).startsWith('!')))
  const siglaRuim = $derived(campos.some((c) => c.chave === 'sigla') && !/^[A-Z]{2,4}$/.test(String(item.sigla ?? '')))

  function mapa(chave: string): Record<string, number> {
    return (item[chave] as Record<string, number> | undefined) ?? {}
  }
  function mudarMapa(chave: string, k: string, v: string) {
    const m = { ...mapa(chave) }
    const n = Number(v.replace(',', '.'))
    if (!v.trim() || !n) delete m[k]
    else m[k] = n
    item[chave] = Object.keys(m).length ? m : undefined
  }
  const somaMapa = (chave: string) => Object.values(mapa(chave)).reduce((a, b) => a + (b || 0), 0)
  // pontos que já vêm das escolhas (ex.: humano "+2 em um físico") não entram na soma dos bônus fixos
  const alvoEspecie = $derived(Number(item.pontos_especie ?? sistema.criacao?.pontos_especie ?? 0)
    - pontosDeAtributo({ escolhas: item.escolhas as never }))

  function enviar(ev: SubmitEvent) {
    ev.preventDefault()
    if (faltando.length || formulaRuim) return
    const r = $state.snapshot(item) as ItemSecao
    if (novo || !r.id) r.id = idLivre(idDe(String(r.nome ?? r.sigla ?? 'item')), idsUsados)
    salvar(r)
  }

  // ----- subitens (subespécies) -----
  const sub = $derived(secao.subitens)
  const listaSub = $derived(sub ? ((item[sub.chave] as ItemSecao[] | undefined) ?? []) : [])
  function salvarSub(i: number, s: ItemSecao) {
    if (!sub) return
    const l = [...listaSub]
    if (i >= l.length) l.push(s)
    else l[i] = s
    item[sub.chave] = l
    subEditando = null
  }
  function removerSub(i: number) {
    if (!sub) return
    const l = listaSub.filter((_, j) => j !== i)
    item[sub.chave] = l.length ? l : undefined
  }
  const fmtMapa = (m: unknown) => Object.entries((m as Record<string, number>) ?? {}).filter(([, v]) => v)
    .map(([k, v]) => `${k} ${v > 0 ? '+' : ''}${v}`).join(', ')
</script>

<form class="form" onsubmit={enviar}>
  <div class="grade">
    {#each campos as c (c.chave)}
      {#if c.tipo === 'texto'}
        <label class="campo"><span>{c.rotulo}</span>
          <input value={(item[c.chave] as string) ?? ''} required={c.obrigatorio} list={c.sugestoes ? `sug-${c.chave}` : undefined}
            oninput={(e) => (item[c.chave] = e.currentTarget.value || undefined)} />
          {#if c.sugestoes}<datalist id="sug-{c.chave}">{#each c.sugestoes as s}<option value={s}></option>{/each}</datalist>{/if}
          {#if c.ajuda}<small>{c.ajuda}</small>{/if}
          {#if c.chave === 'sigla' && siglaRuim}<small class="erro">Use de 2 a 4 letras maiúsculas.</small>{/if}
        </label>
      {:else if c.tipo === 'numero'}
        <label class="campo"><span>{c.rotulo}</span>
          <input type="number" step="any" value={(item[c.chave] as number) ?? ''} required={c.obrigatorio}
            oninput={(e) => { const v = e.currentTarget.value; item[c.chave] = v === '' ? undefined : Number(v) }} />
          {#if c.ajuda}<small>{c.ajuda}</small>{/if}
        </label>
      {:else if c.tipo === 'numero_ou_texto'}
        <label class="campo"><span>{c.rotulo}</span>
          <input value={item[c.chave] ?? ''} required={c.obrigatorio}
            oninput={(e) => { const v = e.currentTarget.value.trim(); item[c.chave] = v === '' ? undefined : Number.isNaN(Number(v)) ? v : Number(v) }} />
        </label>
      {:else if c.tipo === 'opcao'}
        <label class="campo"><span>{c.rotulo}</span>
          <select value={(item[c.chave] as string) ?? ''} onchange={(e) => (item[c.chave] = e.currentTarget.value || undefined)}>
            <option value="">—</option>
            {#each c.opcoes ?? [] as o}<option value={o.valor}>{o.nome}</option>{/each}
          </select>
        </label>
      {:else if c.tipo === 'sim_nao'}
        <label class="check"><input type="checkbox" checked={!!item[c.chave]}
          onchange={(e) => (item[c.chave] = e.currentTarget.checked)} /> {c.rotulo}</label>
      {:else if c.tipo === 'texto_longo'}
        <label class="campo largo"><span>{c.rotulo}</span>
          <textarea rows="3" value={(item[c.chave] as string) ?? ''} oninput={(e) => (item[c.chave] = e.currentTarget.value || undefined)}></textarea>
        </label>
      {:else if c.tipo === 'formula'}
        {@const msg = erroFormula(item[c.chave])}
        <label class="campo largo"><span>{c.rotulo}</span>
          <input class="mono" value={(item[c.chave] as string) ?? ''} required={c.obrigatorio} spellcheck="false" autocapitalize="characters"
            oninput={(e) => (item[c.chave] = e.currentTarget.value || undefined)} />
          {#if c.ajuda}<small>{c.ajuda}</small>{/if}
          {#if msg}<small class:erro={msg.startsWith('!')}>{msg.replace(/^!/, '')}</small>{/if}
        </label>
      {:else if c.tipo === 'marcar'}
        {@const sel = new Set((item[c.chave] as string[] | undefined) ?? [])}
        <fieldset class="largo"><legend>{c.rotulo}</legend>
          <div class="marcas">
            {#each c.opcoes ?? [] as o}
              <label class="check"><input type="checkbox" checked={sel.has(o.valor)} onchange={(e) => {
                const s = new Set(sel); if (e.currentTarget.checked) s.add(o.valor); else s.delete(o.valor)
                item[c.chave] = s.size ? (c.opcoes ?? []).map((x) => x.valor).filter((v) => s.has(v)) : undefined
              }} /> {o.nome}</label>
            {/each}
          </div>
        </fieldset>
      {:else if c.tipo === 'mapa_numeros'}
        <fieldset class="largo"><legend>{c.rotulo}
          {#if c.chave === 'bonus' && secao.chave === 'especies'}
            <span class:erro={somaMapa(c.chave) !== alvoEspecie && somaMapa(c.chave) !== 0}>— soma {somaMapa(c.chave)} de {alvoEspecie}</span>
          {/if}</legend>
          <div class="mapa">
            {#each c.opcoes ?? [] as o}
              <label class="campo"><span>{o.nome}</span>
                <input type="number" step="any" value={mapa(c.chave)[o.valor] ?? ''} placeholder="0"
                  oninput={(e) => mudarMapa(c.chave, o.valor, e.currentTarget.value)} />
              </label>
            {/each}
          </div>
        </fieldset>
      {/if}
    {/each}
  </div>

  {#if sub && !camposFixos}
    <fieldset class="subs">
      <legend>Subespécies</legend>
      {#if listaSub.length}
        <ul>
          {#each listaSub as s, i (s.id ?? i)}
            <li>
              {#if subEditando === i}
                <FormItem {secao} {sistema} inicial={s} novo={false} idsUsados={[]} camposFixos={sub.campos(sistema)}
                  salvar={(x) => salvarSub(i, x)} cancelar={() => (subEditando = null)} />
              {:else}
                <div><strong>{s.nome}</strong> <span class="pequeno mudo">{fmtMapa(s.bonus)}
                  {#if (Object.values((s.bonus as Record<string, number>) ?? {}).reduce((a, b) => a + b, 0)) !== alvoEspecie}
                    <span class="erro">· soma diferente de {alvoEspecie}</span>{/if}</span></div>
                <div class="acoes">
                  <button type="button" class="sutil" onclick={() => (subEditando = i)}>Editar</button>
                  <button type="button" class="sutil perigo" onclick={() => removerSub(i)}>Remover</button>
                </div>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
      {#if subEditando === listaSub.length}
        <FormItem {secao} {sistema} inicial={{ id: '', nome: '' }} novo={true}
          idsUsados={[...listaSub.map((x) => x.id), ...(sistema.especies ?? []).flatMap((e) => (e.subespecies ?? []).map((x) => x.id))]}
          camposFixos={sub.campos(sistema)} salvar={(x) => salvarSub(listaSub.length, x)} cancelar={() => (subEditando = null)} />
      {:else}
        <button type="button" onclick={() => (subEditando = listaSub.length)}>Nova subespécie</button>
      {/if}
      <p class="pequeno mudo">Com subespécies, o jogador escolhe uma delas e os bônus vêm dela.</p>
    </fieldset>
  {/if}

  <div class="botoes">
    <button type="submit" class="primario" disabled={faltando.length > 0 || formulaRuim}>
      {camposFixos ? 'OK' : novo ? `Criar ${secao.singular}` : 'Salvar'}</button>
    <button type="button" class="sutil" onclick={cancelar}>Cancelar</button>
    {#if faltando.length}<span class="pequeno mudo">Falta: {faltando.map((c) => c.rotulo).join(', ')}</span>{/if}
  </div>
</form>

<style>
  .form { display: grid; gap: 0.75rem; }
  .grade { display: grid; grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr)); gap: 0.6rem; align-items: start; }
  .largo { grid-column: 1 / -1; }
  small { color: var(--tinta-2); font-size: 0.8rem; }
  .mono { font-family: ui-monospace, monospace; }
  fieldset { border: 1px solid var(--linha); border-radius: var(--raio); padding: 0.5rem 0.75rem 0.75rem; margin: 0; }
  legend { font-size: 0.9rem; color: var(--tinta-2); padding: 0 0.3rem; }
  .mapa { display: grid; grid-template-columns: repeat(auto-fill, minmax(5.5rem, 1fr)); gap: 0.4rem; }
  .marcas { display: flex; flex-wrap: wrap; gap: 0.4rem 1rem; }
  .check { display: flex; gap: 0.4rem; align-items: center; }
  .subs ul { list-style: none; padding: 0; margin: 0 0 0.5rem; display: grid; gap: 0.4rem; }
  .subs li { display: flex; justify-content: space-between; gap: 0.5rem; align-items: center; flex-wrap: wrap;
             border-bottom: 1px solid var(--linha); padding: 0.3rem 0; }
  .subs li :global(form) { flex: 1 1 100%; }
  .acoes { display: flex; gap: 0.25rem; }
  .botoes { display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; }
</style>

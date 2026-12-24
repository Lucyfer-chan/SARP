<script lang="ts">
  // Editor de sistemas: editar um pacote (cenário ou módulo) por formulários.
  import { estado } from '../lib/estado.svelte'
  import type { Pacote, Sistema } from '../lib/motor/tipos'
  import { validar } from '../lib/motor/validar'
  import {
    completo, definir, herdado, LISTAS, ler, linhas, REGRAS, removerItem, restaurarItem, salvarItem, SECOES,
    type ItemSecao, type Origem,
  } from '../lib/editor-sistemas'
  import { salvarArquivo } from '../lib/plataforma'
  import FormItem from './FormItem.svelte'
  import Simulador from './Simulador.svelte'

  let { id, secaoAtual, irPara }: { id: string; secaoAtual: string; irPara: (rota: string) => void } = $props()

  const pacote = $derived(estado.catalogo.get(id))
  const calc = $derived.by(() => {
    if (!pacote) return null
    try {
      const base = herdado(pacote, estado.catalogo)
      const sistema = completo(pacote, estado.catalogo)
      const v = pacote.pacote.tipo === 'modulo' ? { erros: [], avisos: [] } : validar(sistema)
      return { base, sistema, ...v, falha: '' }
    } catch (e) {
      return { base: null, sistema: null, erros: [], avisos: [], falha: (e as Error).message }
    }
  })
  const embutido = $derived(estado.idsEmbutidos.has(id))
  const info = $derived(estado.sistemas.find((s) => s.pacote.pacote.id === id))
  const daMesa = $derived(!!info?.mesa)
  const copiaLocal = $derived(!!info?.importado)

  let mensagem = $state('')
  function gravar(novo: Pacote) {
    estado.salvarPacote(novo)
    mensagem = 'Salvo neste aparelho.'
    setTimeout(() => (mensagem = ''), 2000)
  }

  const abas = $derived([
    { id: 'geral', nome: 'Geral' },
    { id: 'regras', nome: 'Regras' },
    { id: 'listas', nome: 'Listas' },
    ...SECOES.map((s) => ({ id: s.chave, nome: s.titulo })),
    ...(pacote?.pacote.tipo === 'modulo' ? [] : [{ id: 'simulador', nome: 'Simulador' }]),
  ])
  const aba = $derived(abas.some((a) => a.id === secaoAtual) ? secaoAtual : 'geral')
  const secao = $derived(SECOES.find((s) => s.chave === aba))

  // ----- lista da seção -----
  let editando = $state<{ item: ItemSecao; novo: boolean } | null>(null)
  let filtro = $state('')
  $effect(() => { void aba; editando = null; filtro = '' })

  const linhasSecao = $derived(calc?.sistema && secao && pacote ? linhas(pacote, calc.base, calc.sistema, secao.chave) : [])
  const visiveis = $derived(linhasSecao.filter((l) =>
    !filtro.trim() || String(l.item.nome ?? l.item.id).toLowerCase().includes(filtro.trim().toLowerCase())))
  const ROTULO: Record<Origem, string> = { herdado: 'herdado', novo: 'novo', alterado: 'alterado', removido: 'removido' }

  function novoItem() {
    if (!secao) return
    const base: ItemSecao = { id: '', nome: '' }
    if (secao.chave === 'itens') base.tipo = 'comum'
    if (secao.chave === 'atributos') base.sigla = ''
    editando = { item: base, novo: true }
  }

  // ----- geral -----
  const pais = $derived([...estado.catalogo.values()].filter((p) =>
    p.pacote.id !== id && (pacote?.pacote.tipo === 'modulo' ? p.pacote.tipo === 'core' : p.pacote.tipo !== 'modulo')))
  const modulos = $derived([...estado.catalogo.values()].filter((p) => p.pacote.tipo === 'modulo' && p.pacote.id !== id))
  function mudarMeta(m: Partial<Pacote['pacote']>) {
    if (!pacote) return
    gravar({ ...pacote, pacote: { ...pacote.pacote, ...m } })
  }

  async function baixar() {
    const y = estado.pacoteEmYaml(id)
    if (!y) return
    const r = await salvarArquivo(y.nome, y.texto)
    if (r) mensagem = r
  }

  const valorRegra = (s: Sistema | null, c: string) => (s ? ler(s, c) : undefined)
</script>

<header>
  <button class="sutil voltar" onclick={() => irPara('#/sistemas')} aria-label="Voltar para Sistemas">←</button>
  <div class="titulo">
    <h1>{pacote?.pacote.nome ?? id}</h1>
    {#if pacote}<p class="pequeno mudo">Editor de sistemas · {pacote.pacote.tipo === 'modulo' ? 'Módulo' : pacote.pacote.tipo === 'core' ? 'Core' : 'Cenário'} · {id}
      {#if pacote.pacote.herda} · herda de {pacote.pacote.herda}{/if}{#if pacote.pacote.requer} · requer {pacote.pacote.requer}{/if}</p>{/if}
  </div>
  {#if mensagem}<span class="ok pequeno" role="status">{mensagem}</span>{/if}
  <button onclick={baixar} disabled={!pacote}>Baixar YAML</button>
</header>

{#if !pacote}
  <p class="erro">Pacote "{id}" não encontrado.</p>
{:else}
  {#if embutido && !copiaLocal}
    <p class="aviso">Este pacote vem com o app. Uma mudança aqui cria uma cópia sua, com o mesmo id, que substitui o original
      neste aparelho. Para um homebrew, prefira criar um pacote novo que herde deste (em Sistemas).</p>
  {:else if embutido && copiaLocal}
    <p class="aviso">Você está usando uma cópia editada de um pacote do app.
      <button class="sutil" onclick={() => { if (confirm('Apagar suas mudanças e voltar ao pacote original do app?')) estado.removerPacote(id) }}>Voltar ao original</button></p>
  {:else if daMesa && !copiaLocal}
    <p class="aviso">Este pacote veio de uma mesa. Mudanças ficam só neste aparelho até o mestre reenviar.</p>
  {/if}

  {#if calc?.falha}
    <p class="erro">{calc.falha}</p>
  {:else if calc && (calc.erros.length || calc.avisos.length)}
    <details class="problemas" open={calc.erros.length > 0}>
      <summary class:erro={calc.erros.length > 0}>{calc.erros.length ? `${calc.erros.length} erro(s)` : 'Sem erros'}{calc.avisos.length ? `, ${calc.avisos.length} aviso(s)` : ''}</summary>
      <ul>{#each calc.erros as e}<li class="erro">{e}</li>{/each}{#each calc.avisos as a}<li class="mudo">{a}</li>{/each}</ul>
    </details>
  {:else if calc}
    <p class="pequeno ok">Sem erros: o sistema pode ser usado em fichas.</p>
  {/if}

  <nav class="abas" aria-label="Partes do pacote">
    {#each abas as a}
      <a href="#/pacote/{id}/{a.id}" class:ativa={a.id === aba} aria-current={a.id === aba ? 'page' : undefined}>{a.nome}</a>
    {/each}
  </nav>

  {#if aba === 'geral'}
    <section class="painel grade">
      <label class="campo"><span>Nome</span>
        <input value={pacote.pacote.nome} onchange={(e) => e.currentTarget.value.trim() && mudarMeta({ nome: e.currentTarget.value.trim() })} /></label>
      <label class="campo"><span>Versão</span>
        <input value={pacote.pacote.versao ?? ''} onchange={(e) => mudarMeta({ versao: e.currentTarget.value.trim() || undefined })} /></label>
      {#if pacote.pacote.tipo === 'cenario'}
        <label class="campo"><span>Herda de</span>
          <select value={pacote.pacote.herda ?? ''} onchange={(e) => mudarMeta({ herda: e.currentTarget.value || undefined })}>
            {#each pais as p}<option value={p.pacote.id}>{p.pacote.nome}</option>{/each}
          </select></label>
        {#if modulos.length}
          <fieldset><legend>Módulos ligados</legend>
            {#each modulos as m}
              {@const on = (pacote.pacote.modulos ?? []).includes(m.pacote.id)}
              <label class="check"><input type="checkbox" checked={on} onchange={(e) => {
                const l = new Set(pacote.pacote.modulos ?? [])
                if (e.currentTarget.checked) l.add(m.pacote.id); else l.delete(m.pacote.id)
                mudarMeta({ modulos: [...l] })
              }} /> {m.pacote.nome}</label>
            {/each}
          </fieldset>
        {/if}
      {:else if pacote.pacote.tipo === 'modulo'}
        <label class="campo"><span>Requer</span>
          <select value={pacote.pacote.requer ?? ''} onchange={(e) => mudarMeta({ requer: e.currentTarget.value || undefined })}>
            {#each pais as p}<option value={p.pacote.id}>{p.pacote.nome}</option>{/each}
          </select></label>
      {/if}
    </section>
    <p class="pequeno mudo ajuda">O pacote guarda só o que muda em relação ao que herda. Itens marcados como "herdado"
      vêm de {pacote.pacote.herda ?? pacote.pacote.requer ?? 'nenhum outro pacote'}; editar um deles grava só a diferença.</p>

  {:else if aba === 'simulador'}
    {#if calc?.sistema && !calc.erros.length}
      <Simulador sistema={calc.sistema} />
    {:else}
      <p class="mudo">O simulador precisa do pacote sem erros. Corrija os erros mostrados acima primeiro.</p>
    {/if}
  {:else if aba === 'regras'}
    <section class="painel grade">
      {#each REGRAS as r}
        {@const proprio = ler(pacote, r.caminho)}
        {@const herd = valorRegra(calc?.base ?? null, r.caminho)}
        <label class="campo"><span>{r.rotulo}</span>
          <input type="number" step="any" value={proprio ?? ''} placeholder={herd !== undefined ? `${herd} (herdado)` : ''}
            onchange={(e) => { const v = e.currentTarget.value; gravar(definir(pacote, calc?.base ?? null, r.caminho, v === '' ? undefined : Number(v))) }} />
          {#if r.ajuda}<small>{r.ajuda}</small>{/if}
        </label>
      {/each}
    </section>
    <p class="pequeno mudo ajuda">Campo vazio = usa o valor herdado. A Tabela de Acerto e as anatomias ainda se editam no YAML.</p>

  {:else if aba === 'listas'}
    <section class="painel grade">
      <label class="campo"><span>Nome da moeda</span>
        <input value={(ler(pacote, 'moedas.nome') as string) ?? ''} placeholder={(valorRegra(calc?.base ?? null, 'moedas.nome') as string) ?? 'ex.: Koronan'}
          onchange={(e) => gravar(definir(pacote, calc?.base ?? null, 'moedas.nome', e.currentTarget.value.trim() || undefined))} /></label>
      {#each LISTAS as l}
        {@const atual = (valorRegra(calc?.sistema ?? null, l.caminho) as string[] | undefined) ?? []}
        <label class="campo largo"><span>{l.rotulo} — uma por linha</span>
          <textarea rows="4" value={atual.join('\n')}
            onchange={(e) => {
              const v = e.currentTarget.value.split('\n').map((x) => x.trim()).filter(Boolean)
              gravar(definir(pacote, calc?.base ?? null, l.caminho, v.length ? v : undefined))
            }}></textarea></label>
      {/each}
    </section>

  {:else if secao && calc?.sistema}
    <section>
      <p class="mudo ajuda">{secao.explicacao}</p>
      <div class="barra-acoes">
        {#if linhasSecao.length > 8}<input type="search" placeholder="Procurar {secao.titulo.toLowerCase()}…" bind:value={filtro} aria-label="Procurar" />{/if}
        <button class="primario" onclick={novoItem} disabled={!!editando?.novo}>{secao.fem ? 'Nova' : 'Novo'} {secao.singular}</button>
      </div>

      {#if editando?.novo}
        <div class="painel">
          <h3>{secao.fem ? 'Nova' : 'Novo'} {secao.singular}</h3>
          <FormItem {secao} sistema={calc.sistema} inicial={editando.item} novo={true}
            idsUsados={linhasSecao.map((l) => l.item.id)}
            salvar={(x) => { gravar(salvarItem(pacote, calc.base, secao.chave, x)); editando = null }}
            cancelar={() => (editando = null)} />
        </div>
      {/if}

      {#if !visiveis.length}<p class="mudo">Nada aqui ainda.</p>{/if}
      <ul>
        {#each visiveis as l (l.item.id + l.origem)}
          <li class="painel o-{l.origem}">
            {#if editando && !editando.novo && editando.item.id === l.item.id}
              <h3>{l.item.nome ?? l.item.id}</h3>
              <FormItem {secao} sistema={calc.sistema} inicial={l.item} novo={false} idsUsados={[]}
                salvar={(x) => { gravar(salvarItem(pacote, calc.base, secao.chave, x)); editando = null }}
                cancelar={() => (editando = null)} />
            {:else}
              <div class="info">
                <strong>{l.item.nome ?? l.item.sigla ?? l.item.id}</strong>
                <span class="etiqueta e-{l.origem}">{ROTULO[l.origem]}</span>
                {#if secao.resumo}<p class="pequeno mudo">{secao.resumo(l.item, calc.sistema)}</p>{/if}
              </div>
              <div class="acoes">
                {#if l.origem === 'removido'}
                  <button class="sutil" onclick={() => gravar(restaurarItem(pacote, secao.chave, l.item.id))}>Restaurar</button>
                {:else}
                  <button class="sutil" onclick={() => (editando = { item: l.item, novo: false })}>Editar</button>
                  {#if l.origem === 'alterado'}
                    <button class="sutil" onclick={() => gravar(restaurarItem(pacote, secao.chave, l.item.id))}>Desfazer mudança</button>
                  {/if}
                  <button class="sutil perigo" onclick={() => gravar(removerItem(pacote, calc.base, secao.chave, l.item.id))}>Remover</button>
                {/if}
              </div>
            {/if}
          </li>
        {/each}
      </ul>
    </section>
  {/if}
{/if}

<style>
  header { display: flex; align-items: center; gap: 0.75rem; padding: 1rem 0; flex-wrap: wrap; }
  .titulo { flex: 1; min-width: 12rem; }
  .voltar { font-size: 1.3rem; padding: 0.3rem 0.7rem; }
  .ok { color: var(--g-moderado); font-weight: 700; }
  .aviso { background: rgba(227, 178, 60, 0.18); border-radius: var(--raio); padding: 0.6rem 0.8rem; margin-bottom: 0.75rem; }
  .problemas { margin-bottom: 0.75rem; }
  .problemas ul { margin: 0.4rem 0 0; padding-left: 1.2rem; font-size: 0.9rem; }
  summary { cursor: pointer; }
  .abas { display: flex; gap: 0.25rem; flex-wrap: wrap; border-bottom: 1px solid var(--linha); margin: 0.5rem 0 1rem; }
  .abas a { padding: 0.5rem 0.75rem; text-decoration: none; color: var(--tinta-2); border-bottom: 3px solid transparent; margin-bottom: -1px; }
  .abas a.ativa { color: var(--tinta); border-bottom-color: var(--tinta); font-weight: 700; }
  .grade { display: grid; grid-template-columns: repeat(auto-fill, minmax(13rem, 1fr)); gap: 0.75rem; align-items: start; }
  .largo { grid-column: 1 / -1; }
  .grade textarea { min-height: 6rem; }
  small { color: var(--tinta-2); font-size: 0.8rem; }
  fieldset { border: 1px solid var(--linha); border-radius: var(--raio); padding: 0.4rem 0.75rem 0.6rem; margin: 0; }
  legend { font-size: 0.9rem; color: var(--tinta-2); }
  .check { display: flex; gap: 0.4rem; align-items: center; }
  .ajuda { margin: 0.5rem 0 0.75rem; max-width: 70ch; }
  section { display: grid; gap: 0.6rem; }
  .barra-acoes { display: flex; gap: 0.5rem; justify-content: space-between; flex-wrap: wrap; }
  .barra-acoes input { flex: 1 1 14rem; width: auto; }
  .barra-acoes button { margin-left: auto; }
  ul { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.5rem; }
  li.painel { display: flex; justify-content: space-between; gap: 0.5rem 1rem; align-items: center; flex-wrap: wrap; }
  li.painel :global(form) { flex: 1 1 100%; }
  li.painel h3 { flex: 1 1 100%; }
  li.o-removido { opacity: 0.6; }
  li.o-removido strong { text-decoration: line-through; }
  .info { flex: 1 1 14rem; }
  .acoes { display: flex; gap: 0.25rem; flex-wrap: wrap; }
  .etiqueta { font-size: 0.75rem; border: 1px solid var(--linha); border-radius: 999px; padding: 0 0.45rem; margin-left: 0.35rem; color: var(--tinta-2); }
  .e-novo { border-color: var(--g-moderado); color: var(--g-moderado); }
  .e-alterado { border-color: var(--g-parcial); color: #8a6512; }
  .e-removido { border-color: var(--perigo); color: var(--perigo); }
</style>

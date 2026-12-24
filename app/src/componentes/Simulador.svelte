<script lang="ts">
  // Simulador de combate no editor de sistemas: duelos entre dois lutadores com as regras do pacote
  // (a versão editada, ainda não publicada). Serve para testar custos de Energia, armaduras e pesos.
  import { estado } from '../lib/estado.svelte'
  import type { Ficha, Sistema } from '../lib/motor/tipos'
  import { lutadorPadrao, simular, type OpcoesLutador, type Resultado } from '../lib/simulador'
  import { parse } from 'yaml'

  let { sistema }: { sistema: Sistema } = $props()

  const exemplos = import.meta.glob('../../../fichas/*.yaml', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

  const armas = $derived((sistema.itens ?? []).filter((i) => i.tipo === 'arma' && i.mod_dano !== undefined))
  const protecoes = $derived((sistema.itens ?? []).filter((i) => i.tipo === 'armadura' || i.tipo === 'escudo'))
  const tiposDano = $derived(sistema.tipos_dano ?? [])

  /** As fichas que servem de lutador: as deste aparelho e as de exemplo, deste sistema. */
  const fichas = $derived.by(() => {
    const r: { id: string; nome: string; ficha: Ficha }[] = []
    for (const f of estado.fichas) if (f.dados.ficha.sistema === sistema.pacote.id) r.push({ id: `f:${f.id}`, nome: f.dados.ficha.nome || 'Sem nome', ficha: f.dados })
    for (const [arq, texto] of Object.entries(exemplos)) {
      try {
        const f = parse(texto) as Ficha
        if (f?.ficha?.sistema === sistema.pacote.id) r.push({ id: `e:${arq}`, nome: `${f.ficha.nome} (exemplo)`, ficha: f })
      } catch { /* arquivo que não é ficha */ }
    }
    return r
  })

  interface Config { base: string; atributo: number; pericia: number; arma: string; armaduras: string[]; metadeDe: string[]; recuperacaoMetade: boolean }
  const novo = (): Config => ({ base: 'padrao', atributo: 13, pericia: 30, arma: armas[0]?.id ?? '', armaduras: [], metadeDe: [], recuperacaoMetade: false })
  let lados = $state<[Config, Config]>([novo(), novo()])
  let distancia = $state(1.5)
  let duelos = $state(2000)
  let semente = $state(2277)
  let variar = $state<'nada' | 'arma' | 'armadura'>('nada')

  let rodando = $state(false)
  let progresso = $state('')
  let erro = $state('')
  let resultados = $state<{ rotulo: string; r: Resultado }[]>([])

  function fichaDe(c: Config): Ficha {
    if (c.base === 'padrao') return lutadorPadrao(sistema, c.atributo, c.pericia)
    return fichas.find((f) => f.id === c.base)?.ficha ?? lutadorPadrao(sistema, c.atributo, c.pericia)
  }
  const opcoesDe = (c: Config, troca: Partial<OpcoesLutador> = {}): OpcoesLutador => ({
    ...(c.arma ? { arma: c.arma } : {}),
    // "da ficha" mantém as armaduras dela; o lutador padrão não tem nenhuma
    ...(c.base === 'padrao' || c.armaduras.length ? { armaduras: c.armaduras } : {}),
    metadeDe: c.metadeDe, recuperacaoMetade: c.recuperacaoMetade, ...troca,
  })

  const esperar = () => new Promise((ok) => setTimeout(ok, 0))
  async function rodar() {
    rodando = true; erro = ''; resultados = []
    try {
      const [a, b] = lados
      const fa = fichaDe(a), fb = fichaDe(b)
      const casos: { rotulo: string; oa: OpcoesLutador }[] =
        variar === 'arma' ? armas.map((i) => ({ rotulo: i.nome, oa: opcoesDe(a, { arma: i.id }) }))
        : variar === 'armadura' ? [{ rotulo: 'Sem armadura', oa: opcoesDe(a, { armaduras: [] }) },
            ...protecoes.filter((i) => i.tipo === 'armadura').map((i) => ({ rotulo: i.nome, oa: opcoesDe(a, { armaduras: [i.id] }) }))]
        : [{ rotulo: 'A contra B', oa: opcoesDe(a) }]
      for (const [n, c] of casos.entries()) {
        progresso = casos.length > 1 ? `${n + 1} de ${casos.length}: ${c.rotulo}` : 'Simulando…'
        await esperar()                                  // deixa a tela respirar entre um caso e outro
        resultados = [...resultados, { rotulo: c.rotulo, r: simular(sistema, fa, fb, c.oa, opcoesDe(b), { duelos, distancia, semente }) }]
      }
    } catch (e) { erro = (e as Error).message }
    rodando = false; progresso = ''
  }
  const pct = (x: number) => `${Math.round(x * 100)}%`
  const nomeMembro = (id: string) => sistema.anatomias?.flatMap((a) => a.membros).find((m) => m.id === id)?.nome ?? id
</script>

<section class="simulador">
  <p class="mudo">Duelos entre dois lutadores com as regras deste pacote, já com as mudanças salvas neste aparelho. Cada teste
    roda milhares de lutas e mostra quantas o lutador A vence. É a versão do navegador do <code>ferramentas/simulador.py</code>.</p>

  <div class="lados">
    {#each lados as c, i}
      <fieldset class="painel">
        <legend>Lutador {i === 0 ? 'A' : 'B'}</legend>
        <label class="campo"><span>Quem</span>
          <select bind:value={c.base}>
            <option value="padrao">Lutador padrão</option>
            {#each fichas as f (f.id)}<option value={f.id}>{f.nome}</option>{/each}
          </select></label>
        {#if c.base === 'padrao'}
          <div class="dupla">
            <label class="campo"><span>Atributos</span><input type="number" min="1" max="40" bind:value={c.atributo} /></label>
            <label class="campo"><span>Perícias de combate</span><input type="number" min="1" max="100" bind:value={c.pericia} /></label>
          </div>
        {/if}
        <label class="campo"><span>Arma</span>
          <select bind:value={c.arma}>
            {#if c.base !== 'padrao'}<option value="">A da ficha</option>{/if}
            {#each armas as a (a.id)}<option value={a.id}>{a.nome}</option>{/each}
          </select></label>
        <details class="armaduras">
          <summary>Armaduras: {c.armaduras.length ? c.armaduras.map((id) => protecoes.find((p) => p.id === id)?.nome ?? id).join(', ') : c.base === 'padrao' ? 'nenhuma' : 'as da ficha'}</summary>
          <div class="lista">
            {#each protecoes as p (p.id)}
              <label class="check"><input type="checkbox" checked={c.armaduras.includes(p.id)}
                onchange={(e) => (c.armaduras = e.currentTarget.checked ? [...c.armaduras, p.id] : c.armaduras.filter((x) => x !== p.id))} /> {p.nome}</label>
            {/each}
          </div>
        </details>
        {#if tiposDano.length}
          <p class="pequeno rotulo">Recebe metade do dano de</p>
          <div class="tipos">
            {#each tiposDano as t (t.id)}
              <label class="check pequeno"><input type="checkbox" checked={c.metadeDe.includes(t.id)}
                onchange={(e) => (c.metadeDe = e.currentTarget.checked ? [...c.metadeDe, t.id] : c.metadeDe.filter((x) => x !== t.id))} /> {t.nome}</label>
            {/each}
          </div>
        {/if}
        <label class="check pequeno"><input type="checkbox" bind:checked={c.recuperacaoMetade} /> Recupera Energia pela metade</label>
      </fieldset>
    {/each}
  </div>

  <div class="painel controles">
    <label class="campo"><span>Distância inicial (m)</span><input type="number" min="1.5" max="200" step="1.5" bind:value={distancia} /></label>
    <label class="campo"><span>Duelos por teste</span>
      <select bind:value={duelos}>{#each [500, 2000, 5000, 10000] as n}<option value={n}>{n.toLocaleString('pt-BR')}</option>{/each}</select></label>
    <label class="campo"><span>Semente</span><input type="number" bind:value={semente} title="O mesmo número repete o mesmo resultado" /></label>
    <label class="campo"><span>Comparar</span>
      <select bind:value={variar}>
        <option value="nada">Só A contra B</option>
        <option value="arma">Cada arma do pacote na mão de A</option>
        <option value="armadura">Cada armadura do pacote em A</option>
      </select></label>
    <button class="primario" onclick={rodar} disabled={rodando}>{rodando ? 'Simulando…' : 'Simular'}</button>
  </div>
  {#if progresso}<p class="mudo pequeno" aria-live="polite">{progresso}</p>{/if}
  {#if erro}<p class="erro">{erro}</p>{/if}

  {#if resultados.length}
    <div class="tabela-res">
      <table>
        <thead><tr><th>{variar === 'nada' ? 'Teste' : variar === 'arma' ? 'Arma de A' : 'Armadura de A'}</th><th>A vence</th><th>B vence</th><th>Empate</th><th>Turnos (média)</th><th>Como termina</th></tr></thead>
        <tbody>
          {#each [...resultados].sort((x, y) => variar === 'nada' ? 0 : y.r.taxaA - x.r.taxaA) as { rotulo, r } (rotulo)}
            <tr>
              <td>{rotulo}</td>
              <td><span class="barra" style="--v: {r.vitoriasA / r.duelos}"></span><strong>{pct(r.vitoriasA / r.duelos)}</strong></td>
              <td>{pct(r.vitoriasB / r.duelos)}</td>
              <td>{pct(r.empates / r.duelos)}</td>
              <td>{r.turnosMedios.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}</td>
              <td class="pequeno mudo">{Object.entries(r.fim).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([m, n]) => `${nomeMembro(m)} ${pct(n / r.duelos)}`).join(' · ')}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="pequeno mudo">Empate: ninguém caiu em 60 rodadas. "Como termina" é o membro que tirou o perdedor do combate.</p>
  {/if}
</section>

<style>
  .simulador { display: grid; gap: 1rem; }
  .lados { display: grid; grid-template-columns: repeat(auto-fit, minmax(17rem, 1fr)); gap: 1rem; }
  fieldset { margin: 0; display: grid; gap: 0.6rem; align-content: start; }
  legend { font-weight: 700; padding: 0 0.3rem; }
  .dupla { display: grid; grid-template-columns: 1fr 1fr; gap: 0.6rem; }
  .armaduras summary { cursor: pointer; }
  .lista { display: grid; gap: 0.2rem; max-height: 14rem; overflow-y: auto; margin-top: 0.4rem; padding-left: 0.2rem; }
  .tipos { display: flex; flex-wrap: wrap; gap: 0.2rem 0.9rem; }
  .rotulo { margin: 0; color: var(--tinta-2); }
  .check { display: flex; gap: 0.45rem; align-items: center; }
  .controles { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: end; }
  .controles .campo { min-width: 9rem; }
  .tabela-res { overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; }
  th, td { text-align: left; padding: 0.45rem 0.6rem; border-bottom: 1px solid var(--linha); white-space: nowrap; }
  td:first-child { white-space: normal; }
  .barra { display: inline-block; width: 4rem; height: 0.5rem; margin-right: 0.5rem; border-radius: 999px; vertical-align: middle;
           background: linear-gradient(90deg, var(--acento) calc(var(--v) * 100%), var(--linha) 0); }
</style>

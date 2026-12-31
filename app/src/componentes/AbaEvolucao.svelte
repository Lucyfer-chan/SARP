<script lang="ts">
  // Aba Evolução da ficha: XP (nos cenários que usam), treino e o histórico de melhorias.
  // O jogador compra na hora; o mestre da mesa vê o histórico na ficha e pode desfazer.
  import type { FichaCalc } from '../lib/motor/ficha'
  import {
    confirmarCritico, descrever, desfazer, desistirDoCritico, diasDeTreino, impedeSubir, mudarXp, opcoesDeXp, podeDesfazer, registrar, regras, xpDaFicha, type OpcaoEvolucao,
  } from '../lib/motor/evolucao'
  import type { Ficha, Melhoria, Sistema } from '../lib/motor/tipos'

  let { sistema, ficha, calc, mudar, doMestre = false, esperaMestre = false }: {
    sistema: Sistema; ficha: Ficha; calc: FichaCalc; mudar: (fn: (f: Ficha) => void) => void
    /** a ficha de um jogador, aberta pelo mestre */
    doMestre?: boolean
    /** ficha numa mesa, aberta pelo jogador: o Crítico Natural espera o mestre */
    esperaMestre?: boolean
  } = $props()

  const xp = $derived(xpDaFicha(sistema, calc))
  const nomeContador = $derived(calc.contadores.find((c) => c.contador.id === regras(sistema).xp?.contador)?.contador.nome ?? 'XP disponível')
  const opcoes = $derived(opcoesDeXp(sistema, ficha, calc))
  const dias = $derived(diasDeTreino(sistema, calc))
  const historico = $derived([...(ficha.evolucao ?? [])].reverse())
  const gasto = $derived((ficha.evolucao ?? []).reduce((a, m) => a + (m.custo ?? 0), 0))

  // ---- o que o XP compra, separado como o cenário chama ----
  const secoes = $derived.by(() => {
    const nomeTracos = sistema.regras_tracos?.nome ?? 'Traços'
    const l: { id: string; nome: string; itens: OpcaoEvolucao[] }[] = [
      { id: 'pericia', nome: 'Perícias', itens: opcoes.filter((o) => o.grupo === 'pericia') },
      { id: 'atributo', nome: 'Atributos', itens: opcoes.filter((o) => o.grupo === 'atributo') },
      { id: 'poder', nome: sistema.regras_poderes?.nome ?? 'Poderes', itens: opcoes.filter((o) => o.grupo === 'poder') },
      ...(sistema.regras_tracos?.grupos ?? []).map((g) => ({ id: `g-${g.id}`, nome: g.nome, itens: opcoes.filter((o) => o.grupo === 'traco' && o.subgrupo === g.id) })),
      { id: 'traco', nome: nomeTracos.startsWith('Qualidades') ? 'Qualidades' : nomeTracos, itens: opcoes.filter((o) => o.grupo === 'traco' && !o.subgrupo) },
      { id: 'tirar', nome: nomeTracos.includes('Defeitos') ? 'Tirar Defeito' : 'Tirar traço', itens: opcoes.filter((o) => o.grupo === 'tirar') },
    ]
    return l.filter((x) => x.itens.length)
  })
  let secaoId = $state('pericia')
  const secao = $derived(secoes.find((s) => s.id === secaoId) ?? secoes[0])
  let soPosso = $state(false)
  let busca = $state('')
  const sem = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const lista = $derived((secao?.itens ?? []).filter((o) => (!soPosso || (!o.impede && o.custo <= (xp ?? 0)))
    && (!busca.trim() || sem(o.nome).includes(sem(busca.trim())))))
  let nota = $state('')
  let aviso = $state('')
  function comprar(o: OpcaoEvolucao) {
    mudar((f) => { registrar(sistema, f, { tipo: o.tipo, alvo: o.alvo, valor: o.valor, meio: 'xp', custo: o.custo, nota }) })
    aviso = `${o.nome}: ${o.muda}. ${o.custo} XP.`
    nota = ''
  }
  let ganho = $state<number | null>(null)
  function somarXp() {
    const n = Math.trunc(ganho ?? 0)
    if (!n) return
    mudar((f) => mudarXp(sistema, f, Math.max(n, -(xp ?? 0))))
    aviso = n > 0 ? `+${n} XP.` : `${n} XP.`
    ganho = null
  }

  // ---- treino ----
  let periciaTreino = $state('')
  let pontosTreino = $state(1)
  let notaTreino = $state('')
  const impedeTreino = $derived(periciaTreino ? impedeSubir(sistema, calc, 'pericia', periciaTreino) : undefined)
  /** quantos pontos ainda cabem na perícia, até o teto */
  const cabem = $derived.by(() => {
    const l = calc.pericias.find((p) => p.id === periciaTreino)
    if (!l) return 1
    return Math.max(1, (l.teto ?? sistema.teste.nivel_maximo ?? 100) - l.valor - (l.evoluido ?? 0) - (calc.origem.pericias[l.id]?.valor ?? 0))
  })
  const pontos = $derived(Math.max(1, Math.min(cabem, Math.trunc(pontosTreino) || 1)))
  const totalDias = $derived(Math.ceil((dias ?? 0) * pontos))
  function treinar() {
    if (!periciaTreino || impedeTreino) return
    const m = { tipo: 'pericia' as const, alvo: periciaTreino, valor: pontos, meio: 'treino' as const, dias: totalDias, nota: notaTreino }
    mudar((f) => { registrar(sistema, f, m) })
    aviso = `${descrever(sistema, { ...m, id: '', quando: 0 })}, com ${totalDias} dias de treino.`
    pontosTreino = 1; notaTreino = ''
  }

  function voltar(m: Melhoria) {
    mudar((f) => { desfazer(sistema, f, m.id) })
    aviso = `Desfeito: ${descrever(sistema, m)}${m.custo ? ` (${m.custo} XP de volta)` : ''}.`
  }
  const comoFoi = (m: Melhoria) => m.meio === 'xp' ? `${m.custo ?? 0} XP` : m.meio === 'critico' ? 'Crítico Natural' : `treino${m.dias ? `, ${m.dias} dias` : ''}`
  const data = (t: number) => new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' })
  let quantos = $state(15)
</script>

{#if xp !== null}
  <section class="painel saldo">
    <p class="num"><strong>{xp}</strong> <span>{nomeContador}</span></p>
    <p class="mudo pequeno">{gasto} já gastos nesta ficha</p>
    <form onsubmit={(e) => { e.preventDefault(); somarXp() }}>
      <label class="campo"><span>{doMestre ? 'Dar XP' : 'XP ganho na sessão'}</span>
        <input type="number" inputmode="numeric" bind:value={ganho} placeholder="ex.: 3" /></label>
      <button type="submit" disabled={!ganho}>Somar</button>
    </form>
  </section>
{/if}
{#if aviso}<p class="ok" role="status">{aviso}</p>{/if}

{#if secoes.length && secao}
  <section>
    <h2>Gastar XP</h2>
    <p class="mudo pequeno">Toda compra precisa de uma explicação na história. O mestre vê o histórico e pode desfazer.</p>
    <div class="chips" role="tablist" aria-label="O que comprar">
      {#each secoes as s (s.id)}
        <button role="tab" aria-selected={secao.id === s.id} class:ativo={secao.id === s.id} onclick={() => (secaoId = s.id)}>{s.nome}</button>
      {/each}
    </div>
    <div class="filtros">
      <input type="search" bind:value={busca} placeholder="Buscar" aria-label="Buscar em {secao.nome}" />
      <label class="check pequeno"><input type="checkbox" bind:checked={soPosso} /> Só o que dá para comprar agora</label>
    </div>
    <label class="campo nota"><span>Como aconteceu (opcional)</span>
      <input bind:value={nota} maxlength="200" placeholder="ex.: treinou com o mentor entre as sessões" /></label>
    {#if lista.length}
      <ul class="opcoes">
        {#each lista as o (`${o.alvo}/${o.valor}`)}
          {@const falta = o.custo - (xp ?? 0)}
          <li>
            <span class="nome"><strong>{o.nome}</strong> <span class="mudo pequeno">{o.muda}</span>
              {#if o.impede}<span class="impede pequeno">{o.impede}</span>{/if}</span>
            <button disabled={!!o.impede || falta > 0} onclick={() => comprar(o)}
              title={!o.impede && falta > 0 ? `Faltam ${falta} XP` : undefined} aria-label="Comprar {o.nome}, {o.muda}, por {o.custo} XP">{o.custo} XP</button>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="mudo">{soPosso && !busca ? 'Nada aqui cabe no seu XP agora.' : 'Nada com esse nome.'}</p>
    {/if}
  </section>
{/if}

{#if dias !== null}
  <section>
    <h2>Treinar uma perícia</h2>
    <p class="mudo pequeno">Cada ponto leva {dias.toLocaleString('pt-BR')} dias. O mestre decide se o treino é possível.</p>
    <form class="painel treino" onsubmit={(e) => { e.preventDefault(); treinar() }}>
      <label class="campo"><span>Perícia</span>
        <select bind:value={periciaTreino}>
          <option value="">Escolha…</option>
          {#each calc.pericias as p (p.id)}<option value={p.id}>{p.nome} ({p.total})</option>{/each}
        </select></label>
      <label class="campo curto"><span>Pontos</span>
        <input type="number" inputmode="numeric" min="1" max={cabem} bind:value={pontosTreino} /></label>
      <label class="campo"><span>Como treinou (opcional)</span><input bind:value={notaTreino} maxlength="200" /></label>
      <button class="primario" type="submit" disabled={!periciaTreino || !!impedeTreino}>Registrar {totalDias} dias</button>
      {#if impedeTreino}<p class="impede pequeno">{impedeTreino}</p>{/if}
    </form>
  </section>
{/if}

<section>
  <h2>Histórico</h2>
  {#if regras(sistema).critico_natural}
    <p class="mudo pequeno">Um Crítico Natural (20 no d20) rolado nesta ficha soma +{regras(sistema).critico_natural}{esperaMestre ? ', depois que o mestre da mesa confirma' : ''}. Dá para desfazer aqui.</p>
  {/if}
  {#if ficha.criticos?.length}
    <ul class="historico pedidos" aria-label="Críticos Naturais esperando">
      {#each ficha.criticos as p (p.id)}
        {@const impede = impedeSubir(sistema, calc, p.tipo, p.alvo)}
        {@const texto = descrever(sistema, { ...p, valor: regras(sistema).critico_natural ?? 1, meio: 'critico' })}
        <li>
          <span class="quando mudo pequeno">{data(p.quando)}</span>
          <span class="nome"><strong>{texto}</strong> <span class="mudo pequeno">{esperaMestre ? 'esperando o mestre' : 'para confirmar'}</span>
            {#if impede}<span class="impede pequeno">{impede}</span>{/if}</span>
          {#if !esperaMestre}<button class="pequeno" disabled={!!impede} onclick={() => mudar((f) => { confirmarCritico(sistema, f, p.id) })}>Confirmar</button>{/if}
          <button class="sutil pequeno" onclick={() => mudar((f) => desistirDoCritico(f, p.id))}>{esperaMestre ? 'Desistir' : 'Recusar'}</button>
        </li>
      {/each}
    </ul>
  {/if}
  {#if historico.length}
    <ol class="historico">
      {#each historico.slice(0, quantos) as m (m.id)}
        <li>
          <span class="quando mudo pequeno">{data(m.quando)}</span>
          <span class="nome"><strong>{descrever(sistema, m)}</strong> <span class="mudo pequeno">{comoFoi(m)}</span>
            {#if m.nota}<span class="pequeno anota">{m.nota}</span>{/if}</span>
          {#if podeDesfazer(ficha, m)}<button class="sutil pequeno" onclick={() => voltar(m)} aria-label="Desfazer {descrever(sistema, m)}">Desfazer</button>{/if}
        </li>
      {/each}
    </ol>
    {#if historico.length > quantos}<button class="sutil" onclick={() => (quantos += 30)}>Mostrar mais ({historico.length - quantos})</button>{/if}
  {:else}
    <p class="mudo">Nenhuma melhoria ainda. As que você fizer aqui ficam registradas, sem mexer nos pontos da criação.</p>
  {/if}
</section>

<style>
  section { margin-bottom: 1.75rem; }
  h2 { margin: 0 0 0.25rem; }
  .saldo { display: flex; align-items: end; gap: 0.5rem 1.25rem; flex-wrap: wrap; }
  .saldo p { margin: 0; align-self: center; }
  .num strong { font-size: 2rem; line-height: 1; font-variant-numeric: tabular-nums; }
  .saldo form { display: flex; gap: 0.5rem; align-items: end; margin-left: auto; }
  .saldo input { width: 7rem; }
  .ok { color: var(--g-moderado); font-weight: 700; }
  .chips { display: flex; gap: 0.35rem; flex-wrap: wrap; margin: 0.6rem 0; }
  .chips button { min-height: 2.1rem; padding: 0.25rem 0.75rem; }
  .chips .ativo { background: var(--forte); color: var(--sobre-forte); border-color: var(--forte); }
  .filtros { display: flex; gap: 0.6rem 1rem; align-items: center; flex-wrap: wrap; margin-bottom: 0.5rem; }
  .filtros input[type='search'] { flex: 1 1 10rem; max-width: 20rem; }
  .nota { margin-bottom: 0.6rem; }
  .opcoes, .historico { list-style: none; margin: 0; padding: 0; }
  .opcoes { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 19rem), 1fr)); column-gap: 1.25rem; }
  .opcoes li, .historico li { display: flex; align-items: center; gap: 0.6rem; padding: 0.4rem 0; border-bottom: 1px solid var(--linha); }
  .nome { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .opcoes button { min-width: 4.6rem; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .impede { display: block; color: var(--perigo); margin: 0; }
  .treino { display: flex; gap: 0.6rem; align-items: end; flex-wrap: wrap; margin-top: 0.5rem; }
  .treino .campo { flex: 1 1 11rem; }
  .treino .curto { flex: 0 0 5rem; }
  .treino .impede { flex-basis: 100%; }
  .quando { width: 4.4rem; flex: none; font-variant-numeric: tabular-nums; }
  .anota { display: block; color: var(--tinta-2); }
</style>

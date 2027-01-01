<script lang="ts">
  import { absorverArmadura, aplicarDano, ataquesDaFicha, descansar, gastaParaIniciarCombate, ID_DESARMADO, type ArmaCalc, regraDescanso, tracosDoDescanso, type FichaCalc, type Linha, type MembroCalc, type PoderCalc } from '../lib/motor/ficha'
  import type { Ficha, Item, NivelPoder, Sistema } from '../lib/motor/tipos'
  import { armaDeDistancia, custoDoAtaque, periciaDaArma } from '../lib/motor/ataque'
  import { nomeGrau, ORDEM_GRAUS, type AlvoRolagem } from '../lib/motor/acerto'
  import { consertarMembro, impedeConserto, pontosDoConserto, seConserta, sortearLocal } from '../lib/motor/membros'

  let { sistema, ficha, calc, mudar, substituir, rolar, publicarLocal, verRegra }: {
    sistema: Sistema; ficha: Ficha; calc: FichaCalc
    mudar: (fn: (f: Ficha) => void) => void
    substituir: (f: Ficha) => void
    rolar: (alvo: AlvoRolagem) => void
    publicarLocal?: (d: number, membro: string) => void
    /** abre a regra de um nome no livro */
    verRegra?: (nome: string, descricao?: string) => void
  } = $props()

  const condicoes = $derived((sistema.condicoes as { id: string; nome: string; descricao?: string }[] | undefined) ?? [])
  const descCond = (id?: string) => condicoes.find((c) => c.id === id)?.descricao
  const nomeCond = (id?: string) => condicoes.find((c) => c.id === id)?.nome ?? id ?? ''
  const pericia = (id: string) => calc.pericias.find((p) => p.id === id) as Linha | undefined

  let danoDigitado = $state<Record<string, string>>({})
  let tipoDano = $state('')          // '' = sem armadura (dano direto)
  let surpresa = $state(false)       // ataque surpresa: dano × 2
  const multSurpresa = $derived(surpresa ? sistema.dano.ataque_surpresa ?? 2 : 1)
  let ultimoGolpe = $state('')
  const nomePoderes = $derived(sistema.regras_poderes?.nome ?? 'Poderes')
  let localizacao = $state<{ d: number; membro: string } | null>(null)

  function aplicar(membro: string) {
    const v = parseInt(danoDigitado[membro] ?? '', 10)
    if (!(v > 0)) return
    const depois = aplicarDano(sistema, ficha, membro, v, tipoDano || undefined)
    const passou = (depois.estado?.dano?.[membro] ?? 0) + (depois.estado?.agravado?.[membro] ?? 0)
                 - (ficha.estado?.dano?.[membro] ?? 0) - (ficha.estado?.agravado?.[membro] ?? 0)
    const a = tipoDano ? absorverArmadura(sistema, ficha, membro, v, tipoDano) : null
    ultimoGolpe = a ? `Golpe de ${v}: a armadura absorveu ${a.absorvido}${a.reduzido ? `, ${calc.reducoes.map((r) => r.nome).join(' e ')} tirou ${a.reduzido}` : ''}, passaram ${passou}.` : ''
    substituir(depois)
    danoDigitado[membro] = ''
  }
  function curar(membro: string) {
    const v = parseInt(danoDigitado[membro] ?? '', 10)
    if (!(v > 0)) return
    mudar((f) => {
      f.estado ??= {}; f.estado.dano ??= {}
      f.estado.dano[membro] = Math.max(0, (f.estado.dano[membro] ?? 0) - v)
    })
    danoDigitado[membro] = ''
  }
  function curarTudo() {
    mudar((f) => {
      f.estado ??= {}
      // os implantes não saram: consertam-se
      f.estado.dano = Object.fromEntries(Object.entries(f.estado.dano ?? {}).filter(([id]) => calc.saude.find((m) => m.id === id)?.implante))
    })
  }
  function rolarLocal() {
    if (!calc.anatomia) return
    const { dado: d, membro: m } = sortearLocal(calc)
    localizacao = { d, membro: m?.nome ?? '?' }
    publicarLocal?.(d, localizacao.membro)
  }

  // ---- conserto dos implantes ----
  const conserto = $derived(sistema.membros_implante?.conserto)
  const kit = $derived(conserto?.item ? sistema.itens?.find((i) => i.id === conserto.item)?.nome ?? conserto.item : '')
  const temKit = $derived(!conserto?.item || (ficha.equipamento ?? []).some((e) => e.item === conserto.item && !e.guardado))
  let consertando = $state('')        // o membro com o painel aberto
  let grauDeOutro = $state('')
  let ultimoConserto = $state('')
  const consertosDeHoje = $derived(ficha.estado?.consertos ?? [])
  const efeitoDoConserto = (m: MembroCalc, g: string) => {
    const v = pontosDoConserto(sistema, m, g)
    return v > 0 ? `devolve ${v}` : v < 0 ? `perde ${-v}` : 'não devolve nada'
  }
  function aplicarConserto(m: MembroCalc, g: string) {
    const r = consertarMembro(sistema, ficha, m.id, g)
    substituir(r.ficha)
    ultimoConserto = `${m.nome}: ${nomeGrau(sistema, g)}, ${r.pontos > 0 ? `voltaram ${r.pontos}` : r.pontos < 0 ? `perdeu ${-r.pontos}${r.pontos === -m.atual ? (m.implante ? ' e foi destruído' : ' e chegou a 0') : ''}` : 'nada voltou'}.`
    consertando = ''; grauDeOutro = ''
  }
  function rolarConserto(m: MembroCalc) {
    const p = conserto && pericia(conserto.pericia)
    if (p) rolar({ nome: `Consertar ${m.nome} (${p.nome})`, nivel: p.total, evolui: { tipo: 'pericia', id: p.id },
                   aplicar: { rotulo: (g) => `Usar este resultado: ${efeitoDoConserto(m, g)}`, fazer: (g) => aplicarConserto(m, g) } })
  }

  const gastar = (custo: number) => mudar((f) => {
    f.estado ??= {}
    f.estado.energia_gasta = Math.min(calc.energia.maxima, (f.estado.energia_gasta ?? 0) + custo)
  })
  const novoTurno = (vezes = 1) => mudar((f) => {
    f.estado ??= {}
    f.estado.energia_gasta = Math.max(0, (f.estado.energia_gasta ?? 0) - calc.energia.porTurno * vezes)
  })
  const nomeClasse = (c: string) => sistema.armadura?.classes?.[c]?.nome ?? c
  const recuperarEnergia = () => mudar((f) => { f.estado ??= {}; f.estado.energia_gasta = 0 })
  // Core 1.7: o combate começa com a Energia inicial, sem recuperar no 1º turno
  const iniciarCombate = () => mudar((f) => { f.estado ??= {}; f.estado.energia_gasta = gastaParaIniciarCombate(calc) })
  const consertar = () => mudar((f) => { if (f.estado) delete f.estado.desgaste })

  function mudarContador(id: string, d: number) {
    mudar((f) => {
      f.estado ??= {}; f.estado.contadores ??= {}
      const c = calc.contadores.find((x) => x.contador.id === id)
      if (!c) return
      const alvo = Math.max(c.min, Math.min(c.max, c.atual + d))
      const v = alvo - c.inicial
      if (v) f.estado.contadores[id] = v; else delete f.estado.contadores[id]
    })
  }
  function usarPoder(pc: PoderCalc, n: NivelPoder) {
    mudar((f) => {
      f.estado ??= {}
      if (n.energia) f.estado.energia_gasta = Math.min(calc.energia.maxima, (f.estado.energia_gasta ?? 0) + n.energia)
      for (const [id, d] of Object.entries(n.contadores ?? {})) {
        const c = calc.contadores.find((x) => x.contador.id === id)
        if (!c) continue
        f.estado.contadores ??= {}
        const v = Math.max(c.min, Math.min(c.max, c.atual + d)) - c.inicial
        if (v) f.estado.contadores[id] = v; else delete f.estado.contadores[id]
      }
    })
    const p = pc.pericia ? pericia(pc.pericia) : undefined
    if (!p) return
    const ex = n.teste_extra ? pericia(n.teste_extra.pericia) : undefined
    rolar({
      nome: `${n.nome} (${p.nome})`, nivel: p.total, evolui: { tipo: 'pericia', id: p.id },
      minimo: n.grau_minimo,
      extra: n.teste_extra && ex ? { nome: ex.nome, nivel: ex.total, falha: n.teste_extra.falha } : undefined,
    })
  }

  // ações cujo custo vem da arma e não têm custo desarmado (ex.: recarregar) ficam na tabela de armas
  const acoes = $derived(sistema.acoes.filter((a) => a.custo !== 0 && !(a.custo === 'arma' && (a.custo_desarmado === undefined || ataques.some((x) => x.item.id === ID_DESARMADO)))))
  const custoAcao = (a: (typeof sistema.acoes)[number]) => (a.custo === 'arma' ? a.custo_desarmado ?? 0 : a.custo)
  const nomeAcao = (a: (typeof sistema.acoes)[number]) => (a.custo === 'arma' ? `${a.nome} desarmado` : a.nome)

  const ataques = $derived(ataquesDaFicha(calc))
  const custoArma = (it: Item) => custoDoAtaque(sistema, it)
  function atacar(a: ArmaCalc) {
    const it = a.item
    const p = pericia(String(periciaDaArma(it)))
    if (custoArma(it)) gastar(custoArma(it))
    // arma que exige proficiência que o personagem não tem: ataca com Desvantagem
    const motivos = [a.semProficiencia ? 'sem proficiência' : '', a.coice ? 'coice' : ''].filter(Boolean)
    if (p) rolar({ nome: `${it.nome} (${p.nome})${motivos.length ? ` — ${motivos.join(', ')}` : ''}`, nivel: p.total,
                   evolui: { tipo: 'pericia', id: p.id }, modo: motivos.length ? 'desvantagem' : 'normal',
                   dano: { porGrau: a.porGrau.map((v) => v * multSurpresa), tipo: it.tipo_dano, distancia: armaDeDistancia(it), surpresa } })
  }
  // ---- descanso: as horas dormidas curam conforme a origem ----
  let descanso = $state<{ horas: number; condicao: boolean; ressalvas: string[] } | null>(null)
  let ultimoDescanso = $state('')
  const regra = $derived(regraDescanso(sistema, ficha))
  const tracosDesc = $derived(tracosDoDescanso(sistema, ficha))
  const previa = $derived(descanso ? descansar(sistema, ficha, descanso) : null)
  const nomeMembro = (id: string) => calc.saude.find((m) => m.id === id)?.nome ?? id
  const nomeContador = (id: string) => calc.contadores.find((c) => c.contador.id === id)?.contador.nome ?? id
  function confirmarDescanso() {
    if (!previa || !descanso) return
    const curas = Object.entries(previa.curado)
    const total = curas.reduce((a, [, v]) => a + v, 0)
    ultimoDescanso = `Descansou ${descanso.horas} h: ` + (total ? `curou ${total} (${curas.map(([m, v]) => `${nomeMembro(m)} ${v}`).join(', ')})` : 'nada curado')
      + (Object.keys(previa.agravado).length ? `; agravado: ${Object.entries(previa.agravado).map(([m, v]) => `${nomeMembro(m)} −${v}`).join(', ')}` : '')
      + Object.entries(previa.contadores).map(([c, v]) => `; ${nomeContador(c)} agora ${v}`).join('') + '.'
    substituir(previa.ficha)
    descanso = null
  }

  const fmt = (n: number) => (Number.isInteger(n) ? n.toString() : n.toFixed(1).replace('.', ','))
</script>

<section>
  <div class="titulo">
    <h2>Saúde</h2>
    <div class="botoes">
      <label class="campo-linha"><span>Tipo de dano</span>
        <select bind:value={tipoDano} aria-label="Tipo de dano do golpe">
          <option value="">Direto (sem armadura)</option>
          {#each sistema.tipos_dano as t (t.id)}<option value={t.id}>{t.nome}</option>{/each}
        </select>
      </label>
      <button onclick={rolarLocal}>Rolar local do golpe</button>
      {#if regra}<button onclick={() => (descanso = { horas: 8, condicao: false, ressalvas: [] })} aria-expanded={!!descanso}>Descansar</button>{/if}
      <button class="sutil" onclick={curarTudo}>Curar dano comum</button>
    </div>
  </div>
  {#if descanso && regra}
    <form class="painel descanso" onsubmit={(e) => { e.preventDefault(); confirmarDescanso() }}>
      <h3>Descansar</h3>
      <p class="pequeno mudo">{regra.regra.descricao ?? ({ por_hora: 'Cura a cada hora, em cada parte do corpo.', completo: 'Um descanso cura todo o dano comum.', recarga: 'As horas não curam.' })[regra.regra.modo]}
        {regra.regra.descricao || regra.regra.agravado !== undefined ? '' : 'O dano agravado não sara.'} <span>(Regra de {regra.de}.)</span></p>
      <label class="campo-linha"><span>Horas dormidas</span>
        <input class="horas" type="number" min="0" max="72" step="0.5" bind:value={descanso.horas} aria-label="Horas dormidas" /></label>
      {#if regra.regra.horas && descanso.horas < regra.regra.horas && Object.values(regra.regra.contadores ?? {}).includes('max')}
        <p class="pequeno mudo">Com menos de {regra.regra.horas} h, o descanso não é completo: {Object.entries(regra.regra.contadores ?? {}).filter(([, v]) => v === 'max').map(([c]) => nomeContador(c)).join(', ')} não volta ao máximo.</p>
      {/if}
      {#if regra.regra.modo === 'completo' && regra.regra.condicao}
        <label class="check"><input type="checkbox" bind:checked={descanso.condicao} /> {regra.regra.condicao}</label>
      {/if}
      {#each tracosDesc as t (t.id)}
        {#if t.salvo_se}
          <label class="check"><input type="checkbox" checked={descanso.ressalvas.includes(t.id)}
            onchange={(e) => (descanso!.ressalvas = e.currentTarget.checked ? [...descanso!.ressalvas, t.id] : descanso!.ressalvas.filter((x) => x !== t.id))} />
            {t.salvo_se} <span class="mudo pequeno">({t.nome})</span></label>
        {:else if t.multiplicador !== 1}
          <p class="pequeno mudo">{t.nome}: a cura vale × {fmt(t.multiplicador)}.</p>
        {/if}
        {#each Object.entries(t.contadores ?? {}) as [c, v] (c)}
          <p class="pequeno mudo">{t.nome}: {nomeContador(c)} {v > 0 ? '+' : ''}{v} a mais ao despertar.</p>
        {/each}
      {/each}
      {#if previa}
        <p class="pequeno">{previa.explicacao[0].toUpperCase() + previa.explicacao.slice(1)}.
          {#if Object.keys(previa.curado).length}Cura: {Object.entries(previa.curado).map(([m, v]) => `${nomeMembro(m)} ${v}`).join(', ')}.{:else if !Object.keys(previa.agravado).length}Nada a curar.{/if}
          {#if Object.keys(previa.agravado).length}Dano agravado: {Object.entries(previa.agravado).map(([m, v]) => `${nomeMembro(m)} −${v}`).join(', ')}.{/if}
          {#if Object.keys(previa.contadores).length}{' '}Ao despertar: {Object.entries(previa.contadores).map(([c, v]) => `${nomeContador(c)} vai a ${v}`).join(', ')}.{/if}</p>
      {/if}
      <div class="botoes">
        <button class="primario" type="submit">Descansar</button>
        <button class="sutil" type="button" onclick={() => (descanso = null)}>Cancelar</button>
      </div>
    </form>
  {/if}
  {#if ultimoDescanso}<p class="local" aria-live="polite">{ultimoDescanso}</p>{/if}
  {#if ultimoGolpe}<p class="local" aria-live="polite">{ultimoGolpe}</p>{/if}
  {#if calc.armaduras.length}
    <p class="pequeno mudo">
      A armadura absorve até a Resistência ao tipo, no máximo o teto da classe; peças no mesmo membro não se somam:
      {#each calc.armaduras as a, i (a.item.id)}{i ? ' · ' : ''}{a.item.nome}{a.item.classe ? ` (${nomeClasse(a.item.classe)}, até ${Math.round(a.teto * 100)}%)` : ''} {a.restante}/{a.durabilidade}{/each}
      {#if calc.armaduras.some((a) => a.gasta > 0)}<button class="sutil pequeno" onclick={consertar}>Consertar</button>{/if}
    </p>
    {#if calc.esquivaComDesvantagem}
      <p class="pequeno erro">Sem proficiência em {calc.armaduras.filter((a) => a.semProficiencia).map((a) => a.item.nome).join(', ')}: Esquiva com Desvantagem e o peso conta em dobro na Fadiga.</p>
    {/if}
  {/if}
  {#each calc.reducoes as r (r.nome)}
    <p class="pequeno mudo">{r.nome}: depois da armadura, tira de cada golpe, em todos os membros, {Object.entries(r.por).map(([t, v]) => `${v} de ${sistema.tipos_dano.find((x) => x.id === t)?.nome ?? t}`).join(', ')}.</p>
  {/each}
  {#if localizacao}
    <p class="local" aria-live="polite">{calc.anatomia?.dado_localizacao} = {localizacao.d}: <strong>{localizacao.membro}</strong></p>
  {/if}
  {#if ultimoConserto}<p class="local" aria-live="polite">{ultimoConserto}</p>{/if}
  {#if consertosDeHoje.length}
    <p class="pequeno mudo">Conserto tentado hoje: {consertosDeHoje.map(nomeMembro).join(', ')}.
      <button class="sutil pequeno" onclick={() => mudar((f) => { if (f.estado) delete f.estado.consertos })}>Novo dia</button></p>
  {/if}
  <div class="membros">
    {#each calc.saude as m (m.id)}
      {@const frac = m.base > 0 ? Math.max(0, m.atual) / m.base : 0}
      <div class="membro" class:zerado={m.estado === 'zerado'} class:destruido={m.estado === 'destruido'}>
        <div class="linha1">
          <strong>{m.nome}</strong>
          <span><strong>{Math.max(0, m.atual)}</strong> / {m.base}</span>
        </div>
        {#if m.implante}<p class="pequeno mudo">Durabilidade · {m.implante.nome}{m.implante.junto ? ` · junto de ${nomeMembro(m.implante.junto)}` : ''}</p>{/if}
        <div class="barra" aria-hidden="true"><span style="width: {frac * 100}%"></span></div>
        <p class="pequeno mudo">
          {#if m.estado === 'destruido' || m.estado === 'zerado'}
            {@const cond = m.estado === 'destruido' ? m.ao_destruir : m.ao_zerar}
            {#if m.implante}<span class="erro">Destruído{cond ? `: ${nomeCond(cond)}` : ''}</span>
            {:else if verRegra}<button type="button" class="regra erro" onclick={() => verRegra(nomeCond(cond), descCond(cond))}
              aria-label="{nomeCond(cond)}: ver a regra">{nomeCond(cond)}</button>{:else}<span class="erro">{nomeCond(cond)}</span>{/if}
          {/if}
          {#if m.agravado > 0} Agravado: {m.agravado}{/if}
        </p>
        <div class="entrada">
          <input type="number" inputmode="numeric" min="1" placeholder="Valor" aria-label="Dano ou cura em {m.nome}"
                 bind:value={danoDigitado[m.id]} onkeydown={(e) => { if (e.key === 'Enter') aplicar(m.id) }} />
          <button onclick={() => aplicar(m.id)}>Dano</button>
          <button onclick={() => curar(m.id)} title={m.implante ? 'Implante não sara: devolve Durabilidade à mão, para corrigir' : undefined}>{m.implante ? 'Devolver' : 'Curar'}</button>
        </div>
        {#if conserto && m.dano + m.agravado > 0 && seConserta(sistema, ficha, m)}
          {@const impede = impedeConserto(ficha, m)}
          {#if impede}<p class="pequeno mudo">{impede}.</p>
          {:else}
            <button class="sutil abre" aria-expanded={consertando === m.id} aria-label="Consertar {m.nome}" onclick={() => { consertando = consertando === m.id ? '' : m.id; grauDeOutro = '' }}>Consertar…</button>
            {#if consertando === m.id}
              <div class="conserto">
                <button class="primario" disabled={!temKit} onclick={() => rolarConserto(m)}>Rolar {pericia(conserto.pericia)?.nome ?? conserto.pericia}</button>
                {#if !temKit}<p class="pequeno mudo">Falta na sua ficha: {kit}.</p>{/if}
                <label class="pequeno">Se outra pessoa conserta, o grau que ela tirou
                  <select bind:value={grauDeOutro}>
                    <option value="">Escolha…</option>
                    {#each ORDEM_GRAUS as g (g)}<option value={g}>{nomeGrau(sistema, g)}: {efeitoDoConserto(m, g)}</option>{/each}
                  </select></label>
                {#if grauDeOutro}<button onclick={() => aplicarConserto(m, grauDeOutro)}>Aplicar</button>{/if}
              </div>
            {/if}
          {/if}
        {/if}
      </div>
    {/each}
  </div>
</section>

<section>
  <div class="titulo">
    <h2>Energia</h2>
    <div class="botoes">
      <button onclick={iniciarCombate} title="Começa o combate com a Energia inicial; não recupera no 1º turno">Iniciar combate ({fmt(calc.energia.inicial)})</button>
      <button onclick={() => novoTurno()}>Novo turno (+{fmt(calc.energia.porTurno)})</button>
      <button onclick={() => novoTurno(2)} title="Quem passou o turno inteiro sem gastar Energia recupera o dobro">Recuperar o fôlego (+{fmt(calc.energia.porTurno * 2)})</button>
      <button class="sutil" onclick={recuperarEnergia}>Recuperar toda</button>
    </div>
  </div>
  <div class="energia">
    <span class="grande"><strong>{fmt(calc.energia.restante)}</strong> / {fmt(calc.energia.maxima)}</span>
    <div class="barra en" aria-hidden="true">
      <span style="width: {calc.energia.maxima > 0 ? (Math.max(0, calc.energia.restante) / calc.energia.maxima) * 100 : 0}%"></span>
    </div>
  </div>
  <p class="pequeno mudo">
    Recupera {fmt(calc.energia.porTurno)} por turno{calc.fadiga.valor ? `, já descontada a Fadiga de ${fmt(calc.fadiga.valor)} (${fmt(calc.fadiga.peso)} kg ÷ Força${calc.fadiga.mult !== 1 ? ` × ${fmt(calc.fadiga.mult)} pelos poderes` : ''})` : ''}.
    {#if calc.mobilidade.penalidade}Mobilidade {calc.mobilidade.pontos}: {calc.mobilidade.penalidade} em {calc.mobilidade.pericias.map((id) => calc.pericias.find((p) => p.id === id)?.nome).filter(Boolean).join(', ')}.{/if}
    {#if calc.energia.restante <= 0}<strong class="erro">Energia zerada: só ações de custo 0 e uma ação básica por turno, com Desvantagem.</strong>{/if}
  </p>
  <div class="acoes">
    {#each acoes as a (a.id)}
      <button disabled={custoAcao(a) > calc.energia.restante} onclick={() => gastar(custoAcao(a))}>
        {nomeAcao(a)} <span class="mudo">−{custoAcao(a)}</span>
      </button>
    {/each}
  </div>
</section>

{#if calc.testes.length}
<section>
  <h2>Testes</h2>
  <div class="acoes">
    {#each calc.testes as t (t.teste.id)}
      <button onclick={() => rolar({ nome: t.teste.nome, nivel: t.nivel, seFalhar: t.textoFalha, aviso: t.teste.descricao })} title={t.teste.descricao}>
        {t.teste.nome} <span class="mudo">nível {t.nivel}</span></button>
    {/each}
  </div>
</section>
{/if}

{#if calc.poderes.length}
<section>
  <h2>{nomePoderes}</h2>
  {#if calc.limitePoderes}<p class="pequeno erro">{calc.limitePoderes.motivo}: só até o nível {calc.limitePoderes.nivel}.</p>{/if}
  {#each calc.poderes as p (p.poder.id)}
    <div class="poder">
      <p><strong>{p.poder.nome}</strong> <span class="mudo pequeno">nível {p.nivel}{p.caminho ? ` · ${p.caminho.nome}` : ''}{p.pericia ? ` · ${pericia(p.pericia)?.nome ?? ''}` : ''}</span>
        {#if p.aviso}<span class="erro pequeno"> · {p.aviso}</span>{/if}</p>
      <div class="acoes">
        {#each p.niveis as n (n.nivel)}
          {@const bloqueado = !!calc.limitePoderes && n.nivel > calc.limitePoderes.nivel}
          <button disabled={(n.energia ?? 0) > calc.energia.restante || bloqueado} onclick={() => usarPoder(p, n)}
            title={[bloqueado && `Bloqueado: ${calc.limitePoderes?.motivo}`, n.efeito, n.grau_minimo && `Exige ${nomeGrau(sistema, n.grau_minimo)}`].filter(Boolean).join(' · ')}>
            {n.nivel}. {n.nome} <span class="mudo">−{n.energia ?? 0}</span>
          </button>
        {/each}
      </div>
    </div>
  {/each}
</section>
{/if}

{#if calc.contadores.length}
<section>
  <h2>Contadores</h2>
  <div class="contadores">
    {#each calc.contadores as c (c.contador.id)}
      <div class="membro">
        <div class="linha1"><strong>{c.contador.nome}</strong><span><strong>{c.atual}</strong>{Number.isFinite(c.max) ? ` / ${c.max}` : ''}</span></div>
        {#if c.estado}<p class="pequeno"><strong>{c.estado}</strong>{c.efeito ? `: ${c.efeito}` : ''}</p>{/if}
        {#if c.preso}<p class="pequeno mudo">{c.preso} {c.preso === 1 ? 'ponto preso' : 'pontos presos'} nos implantes (aba Itens)</p>{/if}
        <div class="botoes">
          <button onclick={() => mudarContador(c.contador.id, -1)} disabled={c.atual <= c.min} aria-label="Diminuir {c.contador.nome}">−1</button>
          <button onclick={() => mudarContador(c.contador.id, 1)} disabled={c.atual >= c.max} aria-label="Aumentar {c.contador.nome}">+1</button>
        </div>
        {#if c.contador.descricao}<p class="pequeno mudo">{c.contador.descricao}</p>{/if}
      </div>
    {/each}
  </div>
</section>
{/if}

<section>
  <div class="titulo">
    <h2>Armas</h2>
    <label class="check pequeno"><input type="checkbox" bind:checked={surpresa} /> Ataque surpresa (dano ×{sistema.dano.ataque_surpresa ?? 2}, sem reação)</label>
  </div>
  {#if ataques.length === 0}
    <p class="mudo">Nenhuma arma no equipamento. Adicione na aba Itens.</p>
  {:else}
    <div class="rolagem-h">
      <table>
        <thead>
          <tr><th>Arma</th><th>25%</th><th>50%</th><th>75%</th><th>100%</th><th>Crít.</th><th>Energia</th><th></th></tr>
        </thead>
        <tbody>
          {#each ataques as a (a.item.id)}
            <tr>
              <td><strong>{a.item.nome}</strong>
                <span class="pequeno mudo">{sistema.tipos_dano.find((t) => t.id === a.item.tipo_dano)?.nome ?? ''}{a.item.alcance_efetivo_m !== undefined ? ` · ${fmt(a.item.alcance_efetivo_m)}/${fmt(a.item.alcance_maximo_m ?? 0)} m` : ''}</span>
                {#if a.limitadaPeloMP}<span class="pequeno aviso-arma">Mod {fmt(a.item.mod_dano ?? 0)} acima do seu MP: conta como {fmt(a.mod)}</span>{/if}
                {#if a.semProficiencia}<span class="pequeno aviso-arma">Sem proficiência: ataque com Desvantagem</span>{/if}
                {#if a.coice}<span class="pequeno aviso-arma">MP {fmt(calc.mp)} abaixo do mínimo {fmt(a.item.mp_minimo ?? 0)}: o coice dá Desvantagem</span>{/if}</td>
              {#each a.porGrau as v}<td class="n">{fmt(v * multSurpresa)}</td>{/each}
              <td class="n">{custoArma(a.item)}</td>
              <td class="botoes-arma"><button onclick={() => atacar(a)} disabled={custoArma(a.item) > calc.energia.restante}>Atacar</button>
                {#if a.item.energia_recarga}<button class="sutil" onclick={() => gastar(a.item.energia_recarga ?? 0)}
                  disabled={(a.item.energia_recarga ?? 0) > calc.energia.restante}>Recarregar −{a.item.energia_recarga}</button>{/if}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="pequeno mudo">Atacar gasta a energia da arma e rola Combate (corpo a corpo) ou Mira (à distância). A rolagem já mostra o dano.</p>
  {/if}
</section>

<style>
  section { display: grid; gap: 0.75rem; margin-bottom: 2rem; }
  .titulo { display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; flex-wrap: wrap; }
  .botoes { display: flex; gap: 0.5rem; flex-wrap: wrap; }
  .aviso-arma { display: block; color: var(--perigo); }
  .botoes-arma { display: flex; gap: 0.3rem; flex-wrap: wrap; }
  .local { padding: 0.5rem 0.75rem; background: rgba(227, 178, 60, 0.2); border-radius: var(--raio); }
  .membros { display: grid; grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr)); gap: 0.75rem; }
  .membro { background: var(--papel); border: 1px solid var(--linha); border-radius: var(--raio); padding: 0.75rem; display: grid; gap: 0.4rem; align-content: start; }
  .abre { justify-self: start; }
  .conserto { display: grid; gap: 0.4rem; justify-items: start; }
  .conserto select { display: block; width: 100%; margin-top: 0.2rem; }
  .conserto p { margin: 0; }
  .membro.zerado { border-color: var(--g-parcial); }
  .membro.destruido { border-color: var(--perigo); background: color-mix(in srgb, var(--perigo) 10%, var(--papel)); }
  .linha1 { display: flex; justify-content: space-between; gap: 0.5rem; }
  .linha1 span { white-space: nowrap; }
  .barra { height: 0.5rem; background: var(--g-falha); border-radius: 3px; overflow: hidden; }
  .barra span { display: block; height: 100%; background: var(--g-moderado); transition: width 200ms; }
  .barra.en { height: 0.75rem; }
  .barra.en span { background: var(--g-sucesso); }
  .entrada { display: grid; grid-template-columns: 1fr auto auto; gap: 0.35rem; }
  .entrada button { padding: 0.3rem 0.6rem; }
  .energia { display: grid; gap: 0.4rem; }
  .grande { font-size: 1.4rem; }
  .acoes { display: flex; flex-wrap: wrap; gap: 0.4rem; }
  .poder { display: grid; gap: 0.35rem; }
  .poder p { margin: 0; }
  .contadores { display: grid; grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr)); gap: 0.75rem; }
  .campo-linha { display: flex; align-items: center; gap: 0.4rem; font-size: 0.9rem; }
  .acoes button { font-size: 0.92rem; }
  button:disabled { opacity: 0.45; cursor: not-allowed; }
  .rolagem-h { overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; min-width: 34rem; background: var(--papel); border: 1px solid var(--linha); border-radius: var(--raio); }
  th, td { padding: 0.45rem 0.6rem; text-align: left; border-bottom: 1px solid var(--linha); }
  th { font-weight: 400; color: var(--tinta-2); font-size: 0.85rem; }
  td span { display: block; }
  th:first-child, td:first-child { position: sticky; left: 0; background: var(--papel); z-index: 1; }
  .n { text-align: right; }
  th:nth-child(n+2):nth-child(-n+7) { text-align: right; }
  .descanso { display: grid; gap: 0.5rem; margin: 0.5rem 0; max-width: 34rem; }
  .descanso h3 { margin: 0; }
  .descanso .horas { width: 6rem; }
  .descanso p { margin: 0; }
  .check { display: flex; gap: 0.5rem; align-items: center; }
  .regra { all: unset; cursor: help; text-decoration: underline dotted currentColor; text-underline-offset: 0.2em; }
  .regra:focus-visible { outline: 2px solid var(--acento); outline-offset: 2px; border-radius: 2px; }
</style>

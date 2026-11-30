<script lang="ts">
  import { estado } from '../lib/estado.svelte'
  import type { FichaCalc } from '../lib/motor/ficha'
  import type { EscolhaPendente } from '../lib/motor/origem'
  import type { Ficha, Sistema } from '../lib/motor/tipos'

  let { sistema, ficha, calc, mudar }: {
    sistema: Sistema; ficha: Ficha; calc: FichaCalc; mudar: (fn: (f: Ficha) => void) => void
  } = $props()

  const especie = $derived(sistema.especies?.find((e) => e.id === ficha.ficha.especie))
  const cultura = $derived(sistema.culturas?.find((c) => c.id === ficha.ficha.cultura))
  const opcaoCultura = $derived(cultura?.opcoes?.find((o) => o.id === ficha.ficha.cultura_opcao))
  const posicao = $derived(sistema.posicoes?.find((p) => p.id === ficha.ficha.posicao))
  const origem = $derived(calc.origem)
  const faltamProfs = $derived((sistema.proficiencias ?? []).filter((p) => !origem.proficiencias.some((x) => x.id === p.id)))

  const compra = $derived(
    ((sistema.criacao.atributos as { metodos?: { id: string; base?: number; pontos?: number }[] }).metodos ?? [])
      .find((m) => m.id === 'compra'))
  const refAtributos = $derived(compra ? (compra.base ?? 0) * sistema.atributos.length + (compra.pontos ?? 0) : null)
  const somaAtributos = $derived(calc.atributos.reduce((a, l) => a + l.entrada, 0))
  const somaPericias = $derived(calc.pericias.reduce((a, l) => a + l.entrada, 0))
  const limitePericias = $derived(sistema.criacao.pericias.pontos)

  const texto = (campo: 'nome' | 'idade' | 'pele' | 'olhos' | 'cabelo' | 'povo') => (e: Event) =>
    mudar((f) => { f.ficha[campo] = (e.currentTarget as HTMLInputElement).value })

  /** Ao trocar uma camada, as escolhas que vinham dela deixam de valer. */
  function limparEscolhas(f: Ficha, prefixos: string[]) {
    if (!f.escolhas) return
    for (const k of Object.keys(f.escolhas)) if (prefixos.some((p) => k.startsWith(p + '/'))) delete f.escolhas[k]
  }

  // ----- nomes das opções -----
  const nomeAttr = (x: string) => sistema.atributos.find((a) => a.sigla === x)?.nome ?? x
  const nomePer = (x: string) => sistema.pericias.find((p) => p.id === x)?.nome ?? x
  const nomeLingua = (x: string) => sistema.linguas?.find((l) => l.id === x)?.nome ?? x
  const nomeTraco = (x: string) => sistema.tracos?.find((t) => t.id === x)?.nome ?? x
  function nomeOpcao(e: EscolhaPendente, x: string): string {
    switch (e.escolha.tipo) {
      case 'atributo': return nomeAttr(x)
      case 'pericia': return nomePer(x)
      case 'lingua': return nomeLingua(x)
      case 'traco': return nomeTraco(x)
      default: return x.startsWith('traco:') ? nomeTraco(x.slice(6)) : x.startsWith('pericia:') ? `${nomePer(x.slice(8))} +${e.escolha.valor ?? 5}` : x
    }
  }
  function titulo(e: EscolhaPendente): string {
    const es = e.escolha
    if (es.nome) return es.nome
    const v = es.valor ? ` +${es.valor}` : ''
    const q = (es.quantidade ?? 1) > 1 ? `${es.quantidade} ` : 'um'
    return { atributo: `${v} em ${q} atributo(s)`, pericia: `${v} em ${q} perícia(s)`, lingua: `${q} língua(s)`,
             traco: `${q} traço(s)`, beneficio: 'um benefício' }[es.tipo] ?? es.id
  }
  function escolher(e: EscolhaPendente, x: string, marcado: boolean) {
    mudar((f) => {
      f.escolhas ??= {}
      const qtd = e.escolha.quantidade ?? 1
      let l = (f.escolhas[e.chave] ?? []).filter((y) => e.opcoes.includes(y))
      if (qtd === 1) l = marcado ? [x] : []
      else if (marcado && !l.includes(x) && l.length < qtd) l.push(x)
      else if (!marcado) l = l.filter((y) => y !== x)
      if (l.length) f.escolhas[e.chave] = l
      else delete f.escolhas[e.chave]
    })
  }

  let novaLingua = $state('')
  function aprender() {
    const v = novaLingua.trim()
    if (!v) return
    const id = sistema.linguas?.find((l) => l.id === v || l.nome.toLowerCase() === v.toLowerCase())?.id ?? v
    mudar((f) => { f.linguas_extras = [...new Set([...(f.linguas_extras ?? []), id])] })
    novaLingua = ''
  }
  // ----- como o cenário chama as camadas -----
  const rot = (k: string, padrao: string) => sistema.rotulos?.[k] ?? padrao

  // ----- poderes (Disciplinas, magias…) -----
  const nomePoderes = $derived(sistema.regras_poderes?.nome ?? 'Poderes')
  const maxNivel = $derived(sistema.regras_poderes?.maximo ?? 5)
  const poderesLivres = $derived((sistema.poderes ?? []).filter((p) => !(ficha.poderes ?? {})[p.id]))
  const daOrigem = (de?: string[]) => !!de?.some((x) => x === ficha.ficha.especie || x === ficha.ficha.cultura)
  let novoPoder = $state('')
  function acrescentarPoder() {
    if (!novoPoder) return
    mudar((f) => { f.poderes = { ...(f.poderes ?? {}), [novoPoder]: 1 } })
    novoPoder = ''
  }
  const nivelPoder = (id: string, n: number) => mudar((f) => {
    f.poderes ??= {}
    f.poderes[id] = Math.max(1, Math.min(maxNivel, n || 1))
  })
  const tirarPoder = (id: string) => mudar((f) => { if (f.poderes) delete f.poderes[id] })

  // ----- traços comprados (Qualidades, Defeitos…) -----
  const compraveis = $derived((sistema.tracos ?? []).filter((t) => t.custo !== undefined && !(ficha.tracos_comprados ?? {})[t.id] ))
  const faixaCusto = (c: number | [number, number] | undefined): [number, number] => Array.isArray(c) ? c : [c ?? 0, c ?? 0]
  let novoTraco = $state('')
  function comprarTraco() {
    const t = sistema.tracos?.find((x) => x.id === novoTraco)
    if (!t) return
    mudar((f) => { f.tracos_comprados = { ...(f.tracos_comprados ?? {}), [t.id]: faixaCusto(t.custo)[0] } })
    novoTraco = ''
  }
  const custoTraco = (id: string, v: number) => mudar((f) => {
    const t = sistema.tracos?.find((x) => x.id === id)
    const [a, b] = faixaCusto(t?.custo)
    const lo = Math.min(a, b), hi = Math.max(a, b)
    f.tracos_comprados ??= {}
    f.tracos_comprados[id] = Math.max(lo, Math.min(hi, Number.isFinite(v) ? v : lo))
  })
  const tirarTraco = (id: string) => mudar((f) => { if (f.tracos_comprados) delete f.tracos_comprados[id] })
  function avisoTraco(id: string): string {
    const t = sistema.tracos?.find((x) => x.id === id)
    if (!t) return 'Não existe no sistema'
    if (t.de?.length && !daOrigem(t.de)) return 'Não é da sua origem'
    if (t.exceto?.length && daOrigem(t.exceto)) return 'Proibido para a sua origem'
    return ''
  }
  const nomeRegrasTracos = $derived(sistema.regras_tracos?.nome ?? 'Qualidades e Defeitos')

  const bonusTexto = (m: Record<string, number> | undefined, nome: (x: string) => string) =>
    Object.entries(m ?? {}).filter(([, v]) => v).map(([k, v]) => `${nome(k)} ${v > 0 ? '+' : ''}${v}`).join(', ')
</script>

<div class="grade">
  <label class="campo largo"><span>Nome do personagem</span>
    <input value={ficha.ficha.nome} oninput={texto('nome')} />
  </label>
</div>

{#if sistema.especies?.length || sistema.culturas?.length || sistema.posicoes?.length}
  <section class="camadas">
    <h3>Origem</h3>
    <div class="grade">
      {#if sistema.especies?.length}
        <label class="campo"><span>{rot('especie', 'Espécie')}</span>
          <select value={ficha.ficha.especie ?? ''} onchange={(e) => mudar((f) => {
            f.ficha.especie = e.currentTarget.value || undefined
            f.ficha.subespecie = undefined
            f.ficha.variante = undefined
            f.ficha.tiefling = undefined
            limparEscolhas(f, ['especie', 'subespecie', 'variante'])
          })}>
            <option value="">Escolha…</option>
            {#each sistema.especies as esp}<option value={esp.id}>{esp.nome}</option>{/each}
          </select>
        </label>
        {#if especie?.subespecies?.length}
          <label class="campo"><span>Subespécie</span>
            <select value={ficha.ficha.subespecie ?? ''} onchange={(e) => mudar((f) => {
              f.ficha.subespecie = e.currentTarget.value || undefined
              limparEscolhas(f, ['subespecie'])
            })}>
              <option value="">Escolha…</option>
              {#each especie.subespecies as sub}<option value={sub.id}>{sub.nome}</option>{/each}
            </select>
          </label>
        {/if}
        {#if especie?.variantes?.length}
          <label class="campo"><span>Variante</span>
            <select value={ficha.ficha.variante ?? ''} onchange={(e) => mudar((f) => {
              f.ficha.variante = e.currentTarget.value || undefined
              limparEscolhas(f, ['variante'])
            })}>
              <option value="">Nenhuma</option>
              {#each especie.variantes as v}<option value={v.id}>{v.nome}</option>{/each}
            </select>
          </label>
        {:else if especie?.tiefling}
          <label class="check"><input type="checkbox" checked={!!ficha.ficha.tiefling}
            onchange={(e) => mudar((f) => { f.ficha.tiefling = e.currentTarget.checked })} /> Tiefling</label>
        {/if}
      {/if}

      {#if sistema.culturas?.length}
        <label class="campo"><span>{rot('cultura', 'Cultura')}</span>
          <select value={ficha.ficha.cultura ?? ''} onchange={(e) => mudar((f) => {
            f.ficha.cultura = e.currentTarget.value || undefined
            f.ficha.cultura_opcao = undefined
            limparEscolhas(f, ['cultura', 'cultura_opcao'])
          })}>
            <option value="">Escolha…</option>
            {#each sistema.culturas as c}<option value={c.id}>{c.nome}</option>{/each}
          </select>
        </label>
        {#if cultura?.opcoes?.length}
          <label class="campo"><span>Opção de {cultura.nome}</span>
            <select value={ficha.ficha.cultura_opcao ?? ''} onchange={(e) => mudar((f) => {
              f.ficha.cultura_opcao = e.currentTarget.value || undefined
              limparEscolhas(f, ['cultura_opcao'])
            })}>
              <option value="">{cultura.opcoes.some((o) => o.bonus) ? 'Escolha…' : 'Nenhuma'}</option>
              {#each cultura.opcoes as o}<option value={o.id}>{o.nome}</option>{/each}
            </select>
          </label>
        {/if}
        {#if sistema.adocao}
          <label class="campo"><span>Criado em outra cultura?</span>
            <select value={ficha.ficha.cultura_origem ?? ''} onchange={(e) => mudar((f) => {
              f.ficha.cultura_origem = e.currentTarget.value || undefined
              limparEscolhas(f, ['origem'])
            })}>
              <option value="">Não</option>
              {#each sistema.culturas.filter((c) => c.id !== ficha.ficha.cultura) as c}<option value={c.id}>Origem: {c.nome}</option>{/each}
            </select>
          </label>
        {/if}
      {/if}

      {#if sistema.posicoes?.length}
        <label class="campo"><span>{rot('posicao', 'Posição')}</span>
          <select value={ficha.ficha.posicao ?? ''} onchange={(e) => mudar((f) => {
            f.ficha.posicao = e.currentTarget.value || undefined
            limparEscolhas(f, ['posicao'])
          })}>
            <option value="">Escolha…</option>
            {#each sistema.posicoes as p}<option value={p.id}>{p.nome}</option>{/each}
          </select>
        </label>
      {/if}
    </div>

    <div class="detalhes">
      {#if especie}
        <div class="painel">
          <h4>{especie.nome}{ficha.ficha.variante ? ` · ${especie.variantes?.find((v) => v.id === ficha.ficha.variante)?.nome ?? ''}` : ''}</h4>
          {#if especie.descricao}<p class="pequeno mudo">{especie.descricao}</p>{/if}
          {#if bonusTexto(especie.bonus, (x) => x)}<p class="pequeno"><strong>Atributos:</strong> {bonusTexto(especie.bonus, (x) => x)}</p>{/if}
          {#if especie.idade}<p class="pequeno"><strong>Idade:</strong> {especie.idade}</p>{/if}
          {#if especie.tamanho}<p class="pequeno"><strong>Tamanho:</strong> {especie.tamanho}</p>{/if}
        </div>
      {/if}
      {#if cultura}
        <div class="painel">
          <h4>{cultura.nome}{opcaoCultura ? ` · ${opcaoCultura.nome}` : ''}</h4>
          {#if cultura.descricao}<p class="pequeno mudo">{cultura.descricao}</p>{/if}
          {#if opcaoCultura?.descricao}<p class="pequeno mudo">{opcaoCultura.descricao}</p>{/if}
          {#if bonusTexto({ ...(cultura.bonus ?? {}), ...(opcaoCultura?.bonus ?? {}) }, (x) => x)}
            <p class="pequeno"><strong>Atributos:</strong> {bonusTexto({ ...(cultura.bonus ?? {}), ...(opcaoCultura?.bonus ?? {}) }, (x) => x)}</p>{/if}
          {#if cultura.letramento}<p class="pequeno"><strong>Letramento:</strong> {cultura.letramento}</p>{/if}
          {#if cultura.religiao}<p class="pequeno"><strong>Religião:</strong> {cultura.religiao}</p>{/if}
          {#if cultura.lacuna}<p class="pequeno"><strong>Lacuna:</strong> {cultura.lacuna}</p>{/if}
          {#if cultura.opcoes?.some((o) => o.bonus) && !opcaoCultura}<p class="pequeno erro">Escolha a opção: ela define os atributos.</p>{/if}
        </div>
      {/if}
      {#if posicao}
        <div class="painel">
          <h4>{posicao.nome}</h4>
          {#if posicao.descricao}<p class="pequeno"><strong>Ganha:</strong> {posicao.descricao}</p>{/if}
          {#if posicao.recursos}<p class="pequeno"><strong>Recursos:</strong> {posicao.recursos}</p>{/if}
          {#if posicao.contatos}<p class="pequeno"><strong>Contatos e obrigações:</strong> {posicao.contatos}</p>{/if}
          {#if posicao.onde}<p class="pequeno mudo">Existe em: {posicao.onde}</p>{/if}
        </div>
      {/if}
    </div>
  </section>
{/if}

{#if origem.escolhas.length}
  <section>
    <h3>Escolhas {#if origem.pendentes}<span class="falta">faltam {origem.pendentes}</span>{/if}</h3>
    <div class="escolhas">
      {#each origem.escolhas as e (e.chave)}
        {@const qtd = e.escolha.quantidade ?? 1}
        <fieldset class="painel" class:pendente={e.feitas.length < Math.min(qtd, e.opcoes.length || qtd)}>
          <legend>{titulo(e)} <span class="mudo pequeno">· {e.fonte}</span></legend>
          {#if qtd === 1}
            <select value={e.feitas[0] ?? ''} aria-label={titulo(e)} onchange={(ev) => escolher(e, ev.currentTarget.value, !!ev.currentTarget.value)}>
              <option value="">Escolha…</option>
              {#each e.opcoes as x}<option value={x}>{nomeOpcao(e, x)}</option>{/each}
            </select>
          {:else}
            <p class="pequeno mudo">Escolha {qtd} ({e.feitas.length} de {qtd})</p>
            <div class="marcas">
              {#each e.opcoes as x}
                {@const on = e.feitas.includes(x)}
                <label class="check"><input type="checkbox" checked={on} disabled={!on && e.feitas.length >= qtd}
                  onchange={(ev) => escolher(e, x, ev.currentTarget.checked)} /> {nomeOpcao(e, x)}</label>
              {/each}
            </div>
          {/if}
        </fieldset>
      {/each}
    </div>
  </section>
{/if}

{#if origem.tracos.length}
  <section>
    <h3>Traços</h3>
    <ul class="tracos">
      {#each origem.tracos as t (t.traco.id)}
        <li>
          <strong>{t.traco.nome}</strong>
          {#if t.traco.a_definir}<span class="etiqueta">regra a definir</span>{/if}
          <span class="mudo pequeno">· {t.de}</span>
          {#if t.traco.descricao}<p class="pequeno">{t.traco.descricao}</p>{/if}
        </li>
      {/each}
    </ul>
  </section>
{/if}

{#if sistema.tracos?.some((t) => t.custo !== undefined)}
  <section>
    <h3>{nomeRegrasTracos}</h3>
    <p class="pequeno mudo">Pontos: {calc.tracosComprados.gastos} gastos de {calc.tracosComprados.disponiveis} disponíveis
      {#if calc.tracosComprados.ganhos} (inclui {Math.min(calc.tracosComprados.ganhos, sistema.regras_tracos?.maximo_negativos ?? Infinity)} dos Defeitos){/if}
      {#if calc.tracosComprados.gastos > calc.tracosComprados.disponiveis}<span class="erro"> · Passou do limite</span>{/if}
    </p>
    {#if Object.keys(ficha.tracos_comprados ?? {}).length}
      <ul class="tracos">
        {#each Object.entries(ficha.tracos_comprados ?? {}) as [id, custo] (id)}
          {@const t = sistema.tracos?.find((x) => x.id === id)}
          {@const [a, b] = faixaCusto(t?.custo)}
          <li>
            <strong>{t?.nome ?? id}</strong>
            {#if a !== b}
              <input class="custo" type="number" value={custo} min={Math.min(a, b)} max={Math.max(a, b)} aria-label="Custo de {t?.nome ?? id}"
                onchange={(e) => custoTraco(id, parseInt(e.currentTarget.value, 10))} />
            {:else}<span class="mudo pequeno">{custo > 0 ? `${custo} pt` : `dá ${-custo} pt`}</span>{/if}
            {#if avisoTraco(id)}<span class="erro pequeno"> · {avisoTraco(id)}</span>{/if}
            <button class="sutil pequeno" onclick={() => tirarTraco(id)}>Tirar</button>
            {#if t?.requisito}<p class="pequeno mudo">Requisito: {t.requisito}</p>{/if}
          </li>
        {/each}
      </ul>
    {/if}
    <div class="aprender">
      <select bind:value={novoTraco} aria-label="Escolher {nomeRegrasTracos}">
        <option value="">Escolha…</option>
        {#each [...new Set(compraveis.map((t) => t.categoria ?? ''))] as cat}
          <optgroup label={cat || 'Outros'}>
            {#each compraveis.filter((t) => (t.categoria ?? '') === cat) as t (t.id)}
              {@const [a, b] = faixaCusto(t.custo)}
              <option value={t.id}>{t.nome} ({a === b ? a : `${a} a ${b}`})</option>
            {/each}
          </optgroup>
        {/each}
      </select>
      <button onclick={comprarTraco} disabled={!novoTraco}>Acrescentar</button>
    </div>
  </section>
{/if}

{#if sistema.poderes?.length}
  <section>
    <h3>{nomePoderes}</h3>
    {#if calc.poderes.length}
      <ul class="tracos">
        {#each calc.poderes as p (p.poder.id)}
          <li>
            <strong>{p.poder.nome}</strong>
            <input class="custo" type="number" min="1" max={maxNivel} value={p.nivel} aria-label="Nível de {p.poder.nome}"
              onchange={(e) => nivelPoder(p.poder.id, parseInt(e.currentTarget.value, 10))} />
            <span class="mudo pequeno">{p.poder.tipo ?? ''}{p.poder.pericia ? ` · +${p.nivel * (p.poder.bonus_por_nivel ?? 5)} em ${nomePer(p.poder.pericia)}` : ''}</span>
            {#if p.aviso}<span class="erro pequeno"> · {p.aviso}</span>{/if}
            <button class="sutil pequeno" onclick={() => tirarPoder(p.poder.id)}>Tirar</button>
            {#if p.atual}<p class="pequeno"><strong>{p.atual.nome}</strong> ({p.atual.energia ?? 0} de Energia): {p.atual.efeito}</p>{/if}
          </li>
        {/each}
      </ul>
    {/if}
    <div class="aprender">
      <select bind:value={novoPoder} aria-label="Escolher {nomePoderes}">
        <option value="">Escolha…</option>
        {#if poderesLivres.some((p) => daOrigem(p.de))}
          <optgroup label="Da sua origem">
            {#each poderesLivres.filter((p) => daOrigem(p.de)) as p (p.id)}<option value={p.id}>{p.nome}</option>{/each}
          </optgroup>
        {/if}
        <optgroup label="Outros">
          {#each poderesLivres.filter((p) => !daOrigem(p.de) && !p.exclusivo) as p (p.id)}<option value={p.id}>{p.nome}</option>{/each}
        </optgroup>
      </select>
      <button onclick={acrescentarPoder} disabled={!novoPoder}>Acrescentar</button>
    </div>
  </section>
{/if}

{#if origem.linguas.length || sistema.linguas?.length}
  <section>
    <h3>Línguas</h3>
    {#if origem.linguas.length}
      <ul class="linguas">
        {#each origem.linguas as l (l.id)}
          <li>
            <span>{l.nome}{l.escrita ? ` (${l.escrita})` : ''} <span class="mudo pequeno">· {l.de}</span></span>
            {#if (ficha.linguas_extras ?? []).includes(l.id) && l.de === 'Aprendida'}
              <button class="sutil pequeno" aria-label="Tirar {l.nome}"
                onclick={() => mudar((f) => { f.linguas_extras = (f.linguas_extras ?? []).filter((x) => x !== l.id) })}>Tirar</button>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
    <div class="aprender">
      <input list="linguas-sistema" bind:value={novaLingua} placeholder="Língua aprendida (ex.: a língua do seu povo)"
        aria-label="Língua aprendida" onkeydown={(e) => e.key === 'Enter' && aprender()} />
      <datalist id="linguas-sistema">{#each sistema.linguas ?? [] as l}<option value={l.nome}></option>{/each}</datalist>
      <button onclick={aprender} disabled={!novaLingua.trim()}>Acrescentar</button>
    </div>
    {#if cultura?.letramento}<p class="pequeno mudo">Ler e escrever depende da cultura e da posição: {cultura.letramento}</p>{/if}
  </section>
{/if}

{#if sistema.proficiencias?.length}
  <section>
    <h3>Proficiências</h3>
    {#if origem.proficiencias.length}
      <ul class="linguas">
        {#each origem.proficiencias as p (p.id)}
          <li>
            <span>{p.nome} <span class="mudo pequeno">· {p.de}</span></span>
            {#if p.de === 'Treinada'}
              <button class="sutil pequeno" aria-label="Tirar {p.nome}"
                onclick={() => mudar((f) => { f.proficiencias = (f.proficiencias ?? []).filter((x) => x !== p.id) })}>Tirar</button>
            {/if}
          </li>
        {/each}
      </ul>
    {:else}<p class="mudo pequeno">Nenhuma ainda.</p>{/if}
    {#if faltamProfs.length}
      <div class="aprender">
        <select aria-label="Proficiência treinada" onchange={(e) => {
          const v = e.currentTarget.value
          if (v) mudar((f) => { f.proficiencias = [...new Set([...(f.proficiencias ?? []), v])] })
          e.currentTarget.value = ''
        }}>
          <option value="">Acrescentar proficiência treinada…</option>
          {#each faltamProfs as p (p.id)}<option value={p.id}>{p.nome}</option>{/each}
        </select>
      </div>
    {/if}
    <p class="pequeno mudo">Arma sem a proficiência que exige: ataque com Desvantagem. Armadura sem a proficiência na classe: o peso conta em dobro na Fadiga e a Esquiva tem Desvantagem.</p>
  </section>
{/if}

<div class="grade aparencia">
  {#if sistema.povos?.length}
    <label class="campo"><span>Povo</span>
      <select value={ficha.ficha.povo ?? ''} onchange={texto('povo')}>
        <option value="">Escolha…</option>
        {#each sistema.povos as p}<option value={p}>{p}</option>{/each}
      </select>
    </label>
  {/if}

  {#if estado.conta && estado.mesas.length}
    <label class="campo"><span>Mesa</span>
      <select value={ficha.ficha.mesa ?? ''} onchange={(e) => mudar((f) => {
        const v = e.currentTarget.value
        if (v) f.ficha.mesa = v
        else delete f.ficha.mesa
      })}>
        <option value="">Nenhuma</option>
        {#each estado.mesas as m (m.id)}<option value={m.id}>{m.nome}</option>{/each}
      </select>
    </label>
  {/if}

  <label class="campo"><span>Idade</span><input value={ficha.ficha.idade ?? ''} oninput={texto('idade')} /></label>
  <label class="campo"><span>Altura (cm)</span>
    <input type="number" inputmode="numeric" min="1" value={ficha.ficha.altura ?? ''}
      onchange={(e) => mudar((f) => { const v = parseInt(e.currentTarget.value, 10); f.ficha.altura = v > 0 ? v : undefined })} />
  </label>
  <label class="campo"><span>Cor de pele</span><input value={ficha.ficha.pele ?? ''} oninput={texto('pele')} /></label>
  <label class="campo"><span>Olhos</span><input value={ficha.ficha.olhos ?? ''} oninput={texto('olhos')} /></label>
  <label class="campo"><span>Cabelo</span><input value={ficha.ficha.cabelo ?? ''} oninput={texto('cabelo')} /></label>
</div>

<section class="resumo">
  <h3>Pontos distribuídos</h3>
  <p>
    Atributos: <strong>{somaAtributos}</strong>
    {#if refAtributos !== null}<span class="mudo"> (no método de Compra: {refAtributos})</span>{/if}
  </p>
  <p class:erro={somaPericias > limitePericias}>
    Perícias: <strong>{somaPericias}</strong> de {limitePericias} na criação
  </p>
  {#if Object.keys(origem.atributos).length}
    <p class="mudo">Bônus da origem nos atributos: {Object.entries(origem.atributos).map(([k, v]) => `${k} ${v.valor >= 0 ? '+' : ''}${v.valor}`).join(', ')}</p>
  {/if}
  {#if Object.keys(origem.pericias).length}
    <p class="mudo">Bônus da origem nas perícias: {Object.entries(origem.pericias).map(([k, v]) => `${nomePer(k)} ${v.valor >= 0 ? '+' : ''}${v.valor}`).join(', ')}</p>
  {/if}
  {#if !especie && sistema.especies?.length}
    <p class="mudo">Escolha a espécie para aplicar os bônus dela.</p>
  {/if}
</section>

<style>
  .grade { display: grid; grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr)); gap: 0.9rem; align-items: end; }
  .largo { grid-column: 1 / -1; }
  .aparencia { margin-top: 1.5rem; }
  .largo input { font-size: 1.3rem; font-weight: 700; }
  .check { display: flex; gap: 0.5rem; align-items: center; min-height: 2.25rem; }
  section { margin-top: 1.5rem; display: grid; gap: 0.6rem; }
  h3 { display: flex; gap: 0.6rem; align-items: baseline; }
  h4 { margin: 0 0 0.25rem; }
  .detalhes { display: grid; grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr)); gap: 0.6rem; }
  .detalhes .painel { display: grid; gap: 0.25rem; align-content: start; }
  .falta { font-size: 0.8rem; font-weight: 400; color: var(--perigo); border: 1px solid var(--perigo); border-radius: 999px; padding: 0 0.5rem; }
  .escolhas { display: grid; grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr)); gap: 0.6rem; align-items: start; }
  fieldset { margin: 0; display: grid; gap: 0.4rem; align-content: start; }
  fieldset.pendente { border-color: var(--perigo); }
  legend { float: left; width: 100%; padding: 0; margin-bottom: 0.35rem; font-weight: 700; }
  legend + * { clear: both; }
  .marcas { display: flex; flex-wrap: wrap; gap: 0 1rem; }
  ul { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.5rem; }
  .tracos li { border-left: 3px solid var(--linha); padding-left: 0.65rem; }
  .tracos p { margin: 0.15rem 0 0; max-width: 70ch; }
  .custo { width: 4.5rem; padding: 0.2rem 0.35rem; }
  .etiqueta { font-size: 0.75rem; color: #8a6512; border: 1px solid var(--g-parcial); border-radius: 999px; padding: 0 0.45rem; margin-left: 0.3rem; }
  .linguas li { display: flex; justify-content: space-between; gap: 0.5rem; align-items: center; }
  .aprender { display: flex; gap: 0.5rem; }
  .aprender input { flex: 1; }
  .resumo { display: grid; gap: 0.35rem; border-top: 1px solid var(--linha); padding-top: 1rem; }
</style>

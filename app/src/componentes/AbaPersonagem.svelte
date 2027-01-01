<script lang="ts">
  import Retrato from './Retrato.svelte'
  import EnquadrarImagem from './EnquadrarImagem.svelte'
  import { prepararOriginal } from '../lib/imagem'
  import { estado } from '../lib/estado.svelte'
  import { nomeGrau } from '../lib/motor/acerto'
  import { daOrigem as daOrigemFicha, nivelDoTraco, type FichaCalc } from '../lib/motor/ficha'
  import { descrever } from '../lib/motor/evolucao'
  import type { EscolhaPendente } from '../lib/motor/origem'
  import { poderDaFicha, type Ficha, type Sistema } from '../lib/motor/tipos'

  let { sistema, ficha, calc, mudar, rolar, mesaFixa = false, verRegra }: {
    sistema: Sistema; ficha: Ficha; calc: FichaCalc; mudar: (fn: (f: Ficha) => void) => void
    rolar?: (alvo: { nome: string; nivel: number; aviso?: string }) => void
    /** a ficha aberta pelo Mestre: ela continua na mesa (o seletor fica travado) */
    mesaFixa?: boolean
    /** abre a regra de um nome no livro */
    verRegra?: (nome: string, descricao?: string) => void
  } = $props()

  // ----- cor das escamas (dieta de metais e minerais) -----
  let novaCor = $state('')
  const nomeFonte = (x: { fonte: string; forma?: string }) => x.forma && x.forma !== 'mineral' ? `${x.fonte} (${x.forma})` : x.fonte
  const nomeNivel = (n: string) => n.replace('_', ' ').replace(/^./, (c) => c.toUpperCase())
  function acrescentarCor() {
    if (!novaCor) return
    mudar((f) => { f.ficha.cores = [...new Set([...(f.ficha.cores ?? []), novaCor])] })
    novaCor = ''
  }
  function marcarEfeito(fonte: string, permanente: boolean) {
    mudar((f) => {
      f.estado ??= {}
      const l = (f.estado.intoxicacao ?? []).filter((e) => e.fonte !== fonte)
      f.estado.intoxicacao = [...l, permanente ? { fonte, permanente } : { fonte }]
    })
  }

  const especie = $derived(sistema.especies?.find((e) => e.id === ficha.ficha.especie))
  const cultura = $derived(sistema.culturas?.find((c) => c.id === ficha.ficha.cultura))
  const opcaoCultura = $derived(cultura?.opcoes?.find((o) => o.id === ficha.ficha.cultura_opcao))
  const posicao = $derived(sistema.posicoes?.find((p) => p.id === ficha.ficha.posicao))
  const origem = $derived(calc.origem)
  const faltamProfs = $derived((sistema.proficiencias ?? []).filter((p) => !origem.proficiencias.some((x) => x.id === p.id)))

  // gerações que a origem permite (ex.: mortais só a 7ª)
  const geracoesPermitidas = $derived.by(() => {
    const sub = especie?.subespecies?.find((x) => x.id === ficha.ficha.subespecie)
    return sub?.geracoes?.length ? sub.geracoes : especie?.geracoes
  })

  const texto = (campo: 'nome' | 'idade' | 'pele' | 'olhos' | 'cabelo' | 'povo') => (e: Event) =>
    mudar((f) => { f.ficha[campo] = (e.currentTarget as HTMLInputElement).value })

  /** Ao trocar uma camada, as escolhas que vinham dela deixam de valer. */
  function limparEscolhas(f: Ficha, prefixos: string[]) {
    for (const p of prefixos) delete f.pontos_origem?.[p]   // os pontos de perícia daquela camada
    if (!f.escolhas) return
    for (const k of Object.keys(f.escolhas)) if (prefixos.some((p) => k.startsWith(p + '/'))) delete f.escolhas[k]
  }
  /** A subespécie (ou a espécie sem subespécie) traz a sua cultura de origem; o jogador pode trocar. */
  function culturaDeOrigem(f: Ficha, cultura?: string) {
    if (!cultura || !sistema.culturas?.some((c) => c.id === cultura) || f.ficha.cultura === cultura) return
    f.ficha.cultura = cultura
    f.ficha.cultura_opcao = undefined
    limparEscolhas(f, ['cultura', 'cultura_opcao'])
  }

  // ----- pontos de perícia da cultura e do antecedente -----
  function distribuir(chave: string, pericia: string, v: number) {
    mudar((f) => {
      const m = ((f.pontos_origem ??= {})[chave] ??= {})
      if (v > 0) m[pericia] = v
      else delete m[pericia]
    })
  }
  let periciaFora = $state<Record<string, string>>({})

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
      case 'proficiencia': return sistema.proficiencias?.find((p) => p.id === x)?.nome ?? x
      default: return x.startsWith('traco:') ? nomeTraco(x.slice(6)) : x.startsWith('pericia:') ? `${nomePer(x.slice(8))} +${e.escolha.valor ?? 5}` : x
    }
  }
  function titulo(e: EscolhaPendente): string {
    const es = e.escolha
    if (es.nome) return es.nome
    const v = es.valor ? ` +${es.valor}` : ''
    const q = (es.quantidade ?? 1) > 1 ? `${es.quantidade} ` : 'um'
    return { atributo: `${v} em ${q} atributo(s)`, pericia: `${v} em ${q} perícia(s)`, lingua: `${q} língua(s)`,
             traco: `${q} traço(s)`, beneficio: 'um benefício', proficiencia: `${q} proficiência(s)` }[es.tipo] ?? es.id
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
  // poderes que esta origem pode ter (regras_poderes.origens e poder.origens; ex.: mortal não tem Disciplinas)
  // ids que vieram (ou mudaram) pela aba Evolução: aqui só se mexe no que é da criação
  const evoluidos = $derived(new Set((ficha.evolucao ?? []).filter((m) => m.tipo === 'poder' || m.tipo === 'traco').map((m) => m.alvo)))
  const nivelCriado = (id: string) => poderDaFicha((ficha.poderes ?? {})[id]).nivel
  const podeTerPoder = (p: { origens?: string[] }) =>
    daOrigemFicha(ficha, sistema.regras_poderes?.origens) || (!!p.origens?.length && daOrigemFicha(ficha, p.origens))
  const poderesLivres = $derived((sistema.poderes ?? []).filter((p) => !(ficha.poderes ?? {})[p.id] && !evoluidos.has(p.id) && podeTerPoder(p)))
  // poderes que a origem liberou para algum caminho restrito (ex.: o campo do Dom pela crença da cultura)
  const liberadosOrigem = $derived(new Set(Object.values(calc.origem.poderesCaminho).flat().map((x) => x.poder)))
  const daOrigem = (de?: string[]) => !!de?.some((x) => x === ficha.ficha.especie || x === ficha.ficha.cultura)
  const poderDaOrigem = (p: { id: string; de?: string[] }) => daOrigem(p.de) || liberadosOrigem.has(p.id)
  const tracosFicha = $derived(new Set(calc.origem.tracos.map((t) => t.traco.id)))
  // o caminho que o personagem pode usar para este poder (tem o traço e, se restrito, a origem libera)
  const caminhoPossivel = (id: string, c: { id: string; exige_traco?: string[]; restrito?: boolean }) =>
    (!c.exige_traco?.length || c.exige_traco.some((t) => tracosFicha.has(t))) &&
    (!c.restrito || (calc.origem.poderesCaminho[c.id] ?? []).some((x) => x.poder === '*' || x.poder === id))
  let novoPoder = $state('')
  // caminhos por onde o poder pode ser lançado (dom, estudo…); vazio = o sistema não usa caminhos
  const caminhosDe = (id: string) => {
    const todos = sistema.regras_poderes?.caminhos ?? []
    const aceita = sistema.poderes?.find((p) => p.id === id)?.caminhos
    return aceita?.length ? todos.filter((c) => aceita.includes(c.id)) : todos
  }
  function acrescentarPoder() {
    if (!novoPoder) return
    const id = novoPoder
    const cs = caminhosDe(id)
    const c = cs.find((x) => caminhoPossivel(id, x)) ?? cs[0]
    mudar((f) => { f.poderes = { ...(f.poderes ?? {}), [id]: c ? { nivel: 1, caminho: c.id } : 1 } })
    novoPoder = ''
  }
  // com caminho a ficha guarda {nivel, caminho}; sem caminho, só o número
  const gravarPoder = (id: string, nivel: number, caminho?: string) => mudar((f) => {
    f.poderes ??= {}
    nivel = Math.max(1, Math.min(maxNivel, nivel || 1))
    f.poderes[id] = caminho ? { nivel, caminho } : nivel
  })
  const nivelPoder = (id: string, n: number) => gravarPoder(id, n, poderDaFicha((ficha.poderes ?? {})[id] ?? 1).caminho)
  const caminhoPoder = (id: string, c: string) => gravarPoder(id, poderDaFicha((ficha.poderes ?? {})[id] ?? 1).nivel, c || undefined)
  const tirarPoder = (id: string) => mudar((f) => { if (f.poderes) delete f.poderes[id] })

  // ----- traços comprados (Qualidades, Defeitos…) -----
  const compraveis = $derived((sistema.tracos ?? []).filter((t) => (t.custo !== undefined || t.custos_por_nivel?.length) && !(ficha.tracos_comprados ?? {})[t.id] && !evoluidos.has(t.id)))
  const faixaCusto = (c: number | [number, number] | undefined): [number, number] => Array.isArray(c) ? c : [c ?? 0, c ?? 0]
  /** custo inicial de um traço: o do nível 1, se ele tiver custos por nível */
  const custoInicial = (t: { custo?: number | [number, number]; custos_por_nivel?: number[] }) =>
    t.custos_por_nivel?.length ? t.custos_por_nivel[0] : faixaCusto(t.custo)[0]
  /** A origem pede um nível mínimo (ex.: a Classe pede Recursos 3): preenche se a ficha tiver menos. */
  function preencherMinimos(f: Ficha, minimos?: Record<string, number>) {
    for (const [id, nivel] of Object.entries(minimos ?? {})) {
      const t = sistema.tracos?.find((x) => x.id === id)
      if (!t) continue
      const custo = t.custos_por_nivel?.length ? t.custos_por_nivel[Math.min(nivel, t.custos_por_nivel.length) - 1] : nivel
      const atual = f.tracos_comprados?.[id]
      const nivelAtual = atual === undefined ? 0 : nivelDoTraco(t, atual) ?? 0
      if (nivelAtual < nivel && custo !== undefined) f.tracos_comprados = { ...(f.tracos_comprados ?? {}), [id]: custo }
    }
  }
  const nomeRegrasTracos = $derived(sistema.regras_tracos?.nome ?? 'Qualidades e Defeitos')
  // Uma caixa para Qualidades e Defeitos e uma para cada grupo com total próprio (ex.: Antecedentes)
  const grupoPorCategoria = $derived(new Map((sistema.regras_tracos?.grupos ?? []).flatMap((g) => g.categorias.map((c) => [c, g.id] as const))))
  const grupoDoTraco = (id: string) => {
    const cat = sistema.tracos?.find((t) => t.id === id)?.categoria
    return (cat && grupoPorCategoria.get(cat)) || ''
  }
  const caixasTracos = $derived([
    { id: '', nome: nomeRegrasTracos, total: calc.tracosComprados },
    ...calc.tracosComprados.grupos.map((g) => ({ id: g.id, nome: g.nome, total: g })),
  ])
  /** traços que a aba Evolução comprou, subiu ou tirou, como estão hoje */
  const mudadosNaEvolucao = (caixa: string) => [...new Map((ficha.evolucao ?? []).filter((m) => m.tipo === 'traco' && grupoDoTraco(m.alvo) === caixa)
    .map((m) => [m.alvo, descrever(sistema, m)])).values()]
  let novoTraco = $state<Record<string, string>>({})
  function comprarTraco(caixa: string) {
    const t = sistema.tracos?.find((x) => x.id === novoTraco[caixa])
    if (!t) return
    mudar((f) => { f.tracos_comprados = { ...(f.tracos_comprados ?? {}), [t.id]: custoInicial(t) } })
    novoTraco[caixa] = ''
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

  // Retrato: a pessoa enquadra a imagem num quadrado, que vira 256×256 no aparelho e fica na ficha.
  // A ficha guarda só o recorte; "Ajustar" reenquadra o retrato atual (aproxima e move; para
  // afastar mais, escolhe-se a imagem de novo).
  let erroRetrato = $state('')
  let arquivoRetrato = $state<HTMLInputElement>()
  let enquadrando = $state<{ src: string; objeto: boolean } | null>(null)
  let arquivoNovo: File | null = null
  function escolherRetrato(e: Event) {
    const input = e.currentTarget as HTMLInputElement
    const arquivo = input.files?.[0]
    input.value = ''
    if (!arquivo) return
    erroRetrato = ''
    if (!arquivo.type.startsWith('image/')) { erroRetrato = 'Escolha uma imagem (JPG, PNG ou WebP).'; return }
    arquivoNovo = arquivo
    enquadrando = { src: URL.createObjectURL(arquivo), objeto: true }
  }
  async function fecharEnquadrar(url?: string) {
    const novo = enquadrando?.objeto ? arquivoNovo : null
    if (enquadrando?.objeto) URL.revokeObjectURL(enquadrando.src)
    enquadrando = null
    arquivoNovo = null
    if (!url) return
    // imagem nova: guarda também a original (reduzida), que abre ao tocar no retrato; ajustar mantém a original
    let original: string | undefined
    if (novo) { try { original = (await prepararOriginal(novo)).dataUrl } catch { original = undefined } }
    mudar((f) => {
      f.ficha.retrato = url
      if (novo) { if (original) f.ficha.retrato_original = original; else delete f.ficha.retrato_original }
    })
  }

  const bonusTexto = (m: Record<string, number> | undefined, nome: (x: string) => string) =>
    Object.entries(m ?? {}).filter(([, v]) => v).map(([k, v]) => `${nome(k)} ${v > 0 ? '+' : ''}${v}`).join(', ')
</script>

{#if enquadrando}
  <EnquadrarImagem src={enquadrando.src} redondo
    titulo={enquadrando.objeto ? 'Enquadrar o retrato' : 'Ajustar o retrato'}
    aoUsar={(url) => fecharEnquadrar(url)} aoCancelar={() => fecharEnquadrar()} />
{/if}

<div class="identidade">
  <div class="retrato-ficha">
    <Retrato src={ficha.ficha.retrato ?? null} nome={ficha.ficha.nome} tamanho={96} ampliar={ficha.ficha.retrato_original ?? true} />
    <div class="botoes-retrato">
      <input bind:this={arquivoRetrato} type="file" accept="image/png,image/jpeg,image/webp" class="escondido"
             tabindex="-1" aria-hidden="true" onchange={escolherRetrato} />
      <button class="pequeno" onclick={() => arquivoRetrato?.click()}>{ficha.ficha.retrato ? 'Trocar' : 'Escolher retrato'}</button>
      {#if ficha.ficha.retrato}
        <button class="sutil pequeno" onclick={() => (enquadrando = { src: ficha.ficha.retrato_original ?? ficha.ficha.retrato!, objeto: false })}>Ajustar</button>
        <button class="sutil pequeno" onclick={() => mudar((f) => { delete f.ficha.retrato; delete f.ficha.retrato_original })}>Tirar</button>
      {/if}
    </div>
    {#if erroRetrato}<p class="erro pequeno" role="alert">{erroRetrato}</p>{/if}
  </div>
  <label class="campo nome"><span>Nome do personagem</span>
    <input value={ficha.ficha.nome} oninput={texto('nome')} />
  </label>
</div>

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
      <select value={ficha.ficha.mesa ?? ''} disabled={mesaFixa} title={mesaFixa ? 'A ficha de um jogador continua na mesa' : undefined} onchange={(e) => mudar((f) => {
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
            culturaDeOrigem(f, sistema.especies?.find((x) => x.id === f.ficha.especie)?.cultura)
          })}>
            <option value="">Escolha…</option>
            {#each sistema.especies as esp}<option value={esp.id}>{esp.nome}</option>{/each}
          </select>
        </label>
        {#if especie?.subespecies?.length}
          <label class="campo"><span>{rot('subespecie', 'Subespécie')}</span>
            <select value={ficha.ficha.subespecie ?? ''} onchange={(e) => mudar((f) => {
              f.ficha.subespecie = e.currentTarget.value || undefined
              limparEscolhas(f, ['subespecie'])
              culturaDeOrigem(f, especie.subespecies?.find((x) => x.id === f.ficha.subespecie)?.cultura)
            })}>
              <option value="">Escolha…</option>
              {#each especie.subespecies as sub}<option value={sub.id}>{sub.nome}</option>{/each}
            </select>
          </label>
        {/if}
        {#if especie?.variantes?.length === 1}
          {@const v = especie.variantes[0]}
          <label class="check"><input type="checkbox" checked={ficha.ficha.variante === v.id}
            onchange={(e) => mudar((f) => {
              f.ficha.variante = e.currentTarget.checked ? v.id : undefined
              limparEscolhas(f, ['variante'])
            })} /> {v.nome}</label>
        {:else if especie?.variantes?.length}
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
              {#each cultura.opcoes as o}<option value={o.id}>{o.nome}{o.secreta ? ' (secreta)' : ''}</option>{/each}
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
            preencherMinimos(f, sistema.posicoes?.find((p) => p.id === f.ficha.posicao)?.tracos_minimos)
          })}>
            <option value="">Escolha…</option>
            {#each sistema.posicoes as p}<option value={p.id}>{p.nome}</option>{/each}
          </select>
        </label>
      {/if}
      {#if sistema.geracoes?.niveis.length}
        <label class="campo"><span>{sistema.geracoes.rotulo ?? 'Geração'}</span>
          <select value={String(calc.criacao.geracao?.valor ?? '')} onchange={(e) => mudar((f) => {
            const v = parseInt(e.currentTarget.value, 10)
            f.ficha.geracao = Number.isFinite(v) ? v : undefined
          })}>
            {#each sistema.geracoes.niveis as g (g.valor)}
              <option value={String(g.valor)}>{g.nome}{geracoesPermitidas?.length && !geracoesPermitidas.includes(g.valor) ? ' (não para esta origem)' : ''}</option>
            {/each}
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
          {#if opcaoCultura?.secreta}<p class="pequeno"><strong>Opção secreta:</strong> na mesa, só você e o mestre a veem. Para os outros, aparece só {cultura.nome}.</p>{/if}
          {#if bonusTexto({ ...(cultura.bonus ?? {}), ...(opcaoCultura?.bonus ?? {}) }, (x) => x)}
            <p class="pequeno"><strong>Atributos:</strong> {bonusTexto({ ...(cultura.bonus ?? {}), ...(opcaoCultura?.bonus ?? {}) }, (x) => x)}</p>{/if}
          {#if cultura.letramento}<p class="pequeno"><strong>Letramento:</strong> {cultura.letramento}</p>{/if}
          {#if cultura.religiao}<p class="pequeno"><strong>Religião:</strong> {cultura.religiao}</p>{/if}
          {#if cultura.lacuna}<p class="pequeno"><strong>Lacuna:</strong> {cultura.lacuna}</p>{/if}
          {#if cultura.proficiencias?.length}<p class="pequeno"><strong>Proficiências:</strong> {cultura.proficiencias.map((x) => x.replaceAll('_', ' ')).join(', ')}</p>{/if}
          {#if cultura.opcoes?.some((o) => o.bonus) && !opcaoCultura}<p class="pequeno erro">Escolha a opção: ela define os atributos.</p>{/if}
        </div>
      {/if}
      {#if posicao}
        <div class="painel">
          <h4>{posicao.nome}</h4>
          {#if posicao.descricao}<p class="pequeno"><strong>Ganha:</strong> {posicao.descricao}</p>{/if}
          {#if posicao.recursos}<p class="pequeno"><strong>Recursos:</strong> {posicao.recursos}</p>{/if}
          {#if posicao.contatos}<p class="pequeno"><strong>Contatos e obrigações:</strong> {posicao.contatos}</p>{/if}
          {#if posicao.letramento}<p class="pequeno"><strong>Letramento:</strong> {posicao.letramento}</p>{/if}
          {#if posicao.onde}<p class="pequeno mudo">Comum em: {posicao.onde}</p>{/if}
        </div>
      {/if}
    </div>
  </section>
{/if}

{#if calc.cores}
  {@const cc = calc.cores}
  <section>
    <h3>{cc.regras.nome ?? 'Cor das escamas'}</h3>
    <p><strong>{cc.descricao}</strong>
      {#if cc.fontes.some((x) => x.fonte.permanente)}<span class="etiqueta">permanente</span>{/if}
      {#if cc.fontes.some((x) => x.fonte.furta_cor)}<span class="etiqueta">furta-cor</span>{/if}</p>
    <p class="pequeno mudo">A dieta de uma cor dura um ciclo, e a cor aparece na muda seguinte. Duas ou mais fontes dão escamas multicores.
      Fontes de toxicidade Moderada ou pior pedem um teste a cada estação.</p>
    {#if cc.fontes.length}
      <ul class="tracos">
        {#each cc.fontes as x (x.fonte.id)}
          <li>
            <strong>{nomeFonte(x.fonte)}</strong> <span class="mudo pequeno">→ {x.fonte.cor} · toxicidade {nomeNivel(x.nivel)}{x.nivel !== x.fonte.toxicidade ? ` (era ${nomeNivel(x.fonte.toxicidade)})` : ''}</span>
            <button class="sutil pequeno" aria-label="Tirar {nomeFonte(x.fonte)}"
              onclick={() => mudar((f) => { f.ficha.cores = (f.ficha.cores ?? []).filter((c) => c !== x.fonte.id) })}>Tirar</button>
            {#if x.teste}
              {@const t = x.teste}
              <div class="botoes-linha">
                <button class="pequeno" onclick={() => rolar?.({ nome: `Toxicidade: ${nomeFonte(x.fonte)}`, nivel: t.nivel,
                  aviso: `Precisa de ${nomeGrau(sistema, t.grau)} ou melhor. Na falha: ${x.fonte.efeito ?? 'efeito colateral'}` })}>
                  Teste da estação (precisa de {nomeGrau(sistema, t.grau)})</button>
                <button class="sutil pequeno" onclick={() => marcarEfeito(x.fonte.id, false)}>Falhou</button>
                <button class="sutil pequeno" onclick={() => marcarEfeito(x.fonte.id, true)}>Falha catastrófica</button>
              </div>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
    <div class="aprender">
      <select bind:value={novaCor} aria-label="Fonte de cor">
        <option value="">Acrescentar fonte de cor…</option>
        {#each cc.regras.fontes.filter((x) => !(ficha.ficha.cores ?? []).includes(x.id)) as x}
          <option value={x.id}>{nomeFonte(x)} → {x.cor} ({nomeNivel(x.toxicidade)})</option>{/each}
      </select>
      <button onclick={acrescentarCor} disabled={!novaCor}>Acrescentar</button>
    </div>
    {#if cc.efeitos.length}
      <h4>Efeitos colaterais</h4>
      <ul class="tracos">
        {#each cc.efeitos as e (e.fonte.id)}
          <li><strong>{nomeFonte(e.fonte)}</strong>{#if e.permanente}<span class="etiqueta">permanente</span>{/if}
            <p class="pequeno">{e.fonte.efeito ?? 'Efeito colateral'}{e.permanente ? '' : ' Até a estação seguinte.'}</p>
            <button class="sutil pequeno" onclick={() => mudar((f) => {
              if (f.estado) f.estado.intoxicacao = (f.estado.intoxicacao ?? []).filter((y) => y.fonte !== e.fonte.id)
            })}>Passou</button></li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}

{#if origem.pools.length}
  <section>
    <h3>Pontos de perícia da origem</h3>
    <p class="pequeno mudo">Somam aos pontos livres; o máximo por perícia na criação continua valendo.</p>
    <div class="escolhas">
      {#each origem.pools as p (p.chave)}
        {@const extras = Object.keys(p.distribuidos).filter((k) => !p.regra.pericias.includes(k))}
        <fieldset class="painel" class:pendente={p.restantes !== 0 || !!p.erro}>
          <legend>{p.fonte} <span class="mudo pequeno">· {p.gastos} de {p.regra.pontos}</span></legend>
          {#if p.erro}<p class="pequeno erro">{p.erro}</p>{/if}
          <div class="pontos">
            {#each [...p.regra.pericias, ...extras] as id (id)}
              <label class="ponto"><span>{nomePer(id)}</span>
                <input type="number" inputmode="numeric" min="0" max={p.regra.pontos} value={p.distribuidos[id] ?? 0}
                  aria-label="Pontos de {p.fonte} em {nomePer(id)}"
                  onchange={(e) => distribuir(p.chave, id, parseInt(e.currentTarget.value, 10) || 0)} /></label>
            {/each}
          </div>
          {#if p.regra.livres}
            <p class="pequeno mudo">Até {p.regra.livres} pontos podem ir para qualquer perícia.</p>
            <div class="aprender">
              <select bind:value={periciaFora[p.chave]} aria-label="Outra perícia">
                <option value="">Outra perícia…</option>
                {#each sistema.pericias.filter((x) => !p.regra.pericias.includes(x.id) && !(x.id in p.distribuidos)) as x}
                  <option value={x.id}>{x.nome}</option>{/each}
              </select>
              <button disabled={!periciaFora[p.chave]} onclick={() => { distribuir(p.chave, periciaFora[p.chave], 1); periciaFora[p.chave] = '' }}>Acrescentar</button>
            </div>
          {/if}
        </fieldset>
      {/each}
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
          {#if verRegra}<button type="button" class="regra" onclick={() => verRegra(t.traco.nome, t.traco.descricao)}
            aria-label="{t.traco.nome}: ver a regra no livro"><strong>{t.traco.nome}</strong></button>{:else}<strong>{t.traco.nome}</strong>{/if}
          {#if t.traco.a_definir}<span class="etiqueta">regra a definir</span>{/if}
          <span class="mudo pequeno">· {t.de}</span>
          {#if t.traco.descricao}<p class="pequeno">{t.traco.descricao}</p>{/if}
        </li>
      {/each}
    </ul>
  </section>
{/if}

{#if sistema.tracos?.some((t) => t.custo !== undefined || t.custos_por_nivel?.length)}
  {#each caixasTracos as cx (cx.id)}
    {@const escolhidos = Object.entries(ficha.tracos_comprados ?? {}).filter(([id]) => grupoDoTraco(id) === cx.id)}
    {@const opcoes = compraveis.filter((t) => grupoDoTraco(t.id) === cx.id)}
    {#if escolhidos.length || opcoes.length}
    <section>
      <h3>{cx.nome}</h3>
      <p class="pequeno" class:erro={cx.total.passou}>
        <strong>{cx.total.gastos}</strong> de {cx.total.disponiveis} pontos
        {#if cx.id === '' && cx.total.ganhos} <span class="mudo">(inclui {Math.min(cx.total.ganhos, sistema.regras_tracos?.maximo_negativos ?? Infinity)} dos Defeitos)</span>{/if}
        {#if cx.id === '' && calc.origem.pontosTracos} <span class="mudo">(inclui {calc.origem.pontosTracos} da origem)</span>{/if}
        {#if cx.total.passou} · passou do limite{/if}
      </p>
      {#if mudadosNaEvolucao(cx.id).length}<p class="pequeno">Pela evolução: {mudadosNaEvolucao(cx.id).join('; ')}</p>{/if}
      {#if cx.id === ''}{#each calc.tracosComprados.avisos as a}<p class="pequeno erro">{a}</p>{/each}{/if}
      {#if opcoes.length}
        <div class="aprender">
          <select bind:value={novoTraco[cx.id]} aria-label="Escolher {cx.nome}">
            <option value="">Escolha…</option>
            {#each [...new Set(opcoes.map((t) => t.categoria ?? ''))] as cat}
              <optgroup label={cat || 'Outros'}>
                {#each opcoes.filter((t) => (t.categoria ?? '') === cat) as t (t.id)}
                  {@const [a, b] = faixaCusto(t.custo)}
                  <option value={t.id}>{t.nome} ({t.custos_por_nivel?.length ? `${t.custos_por_nivel[0]}+` : a === b ? a : `${a} a ${b}`})</option>
                {/each}
              </optgroup>
            {/each}
          </select>
          <button onclick={() => comprarTraco(cx.id)} disabled={!novoTraco[cx.id]}>Acrescentar</button>
        </div>
      {/if}
      {#if escolhidos.length}
        <ul class="tracos">
          {#each escolhidos as [id, custo] (id)}
            {@const t = sistema.tracos?.find((x) => x.id === id)}
            {@const [a, b] = faixaCusto(t?.custo)}
            <li>
              <strong>{t?.nome ?? id}</strong>
              {#if t?.custos_por_nivel?.length}
                <select class="custo" value={String(custo)} aria-label="Nível de {t.nome}"
                  onchange={(e) => mudar((f) => { f.tracos_comprados = { ...(f.tracos_comprados ?? {}), [id]: Number(e.currentTarget.value) } })}>
                  {#if !t.custos_por_nivel.includes(custo)}<option value={String(custo)}>custo {custo} (não é um nível)</option>{/if}
                  {#each t.custos_por_nivel as c, i (i)}<option value={String(c)}>Nível {i + 1} ({c} pt)</option>{/each}
                </select>
              {:else if a !== b}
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
    </section>
    {/if}
  {/each}
{/if}

{#if calc.poderes.length || poderesLivres.length}
  <section>
    <h3>{nomePoderes}</h3>
    {#if calc.criacao.niveisPoderes.gratis}
      <p class="pequeno">Níveis acima do inicial: <strong>{calc.criacao.niveisPoderes.usados}</strong>
        <span class="mudo">({calc.criacao.niveisPoderes.gratis} de graça pela {(sistema.geracoes?.rotulo ?? 'geração').toLowerCase()})</span></p>
    {/if}
    <div class="aprender">
      <select bind:value={novoPoder} aria-label="Escolher {nomePoderes}">
        <option value="">Escolha…</option>
        {#if poderesLivres.some((p) => poderDaOrigem(p))}
          <optgroup label="Da sua origem">
            {#each poderesLivres.filter((p) => poderDaOrigem(p)) as p (p.id)}<option value={p.id}>{p.nome}</option>{/each}
          </optgroup>
        {/if}
        <optgroup label="Outros">
          {#each poderesLivres.filter((p) => !poderDaOrigem(p) && !p.exclusivo) as p (p.id)}<option value={p.id}>{p.nome}</option>{/each}
        </optgroup>
      </select>
      <button onclick={acrescentarPoder} disabled={!novoPoder}>Acrescentar</button>
    </div>
    {#if calc.poderes.length}
      <ul class="tracos">
        {#each calc.poderes as p (p.poder.id)}
          <li>
            <strong>{p.poder.nome}</strong>
            {#if nivelCriado(p.poder.id)}
            <input class="custo" type="number" min="1" max={maxNivel} value={nivelCriado(p.poder.id)} aria-label="Nível de {p.poder.nome} na criação"
              onchange={(e) => nivelPoder(p.poder.id, parseInt(e.currentTarget.value, 10))} />
            {/if}
            {#if p.nivel !== nivelCriado(p.poder.id)}<span class="pequeno">{nivelCriado(p.poder.id) ? '→' : 'nível'} <strong>{p.nivel}</strong> <span class="mudo">pela evolução</span></span>{/if}
            {#if caminhosDe(p.poder.id).length}
              <select value={p.caminho?.id ?? ''} aria-label="Caminho de {p.poder.nome}"
                onchange={(e) => caminhoPoder(p.poder.id, e.currentTarget.value)}>
                {#if !p.caminho}<option value="">Caminho…</option>{/if}
                {#each caminhosDe(p.poder.id) as c (c.id)}<option value={c.id}>{c.nome}{caminhoPossivel(p.poder.id, c) ? '' : ' (exceção do Mestre)'}</option>{/each}
              </select>
            {/if}
            <span class="mudo pequeno">{[p.poder.tipo,
              p.pericia && ((p.poder.bonus_por_nivel ?? 5) ? `+${p.nivel * (p.poder.bonus_por_nivel ?? 5)} em ${nomePer(p.pericia)}` : `testa ${nomePer(p.pericia)}`),
              p.teto !== undefined && `máximo ${p.teto}`].filter(Boolean).join(' · ')}</span>
            {#if p.aviso}<span class="erro pequeno"> · {p.aviso}</span>{/if}
            {#if nivelCriado(p.poder.id)}<button class="sutil pequeno" onclick={() => tirarPoder(p.poder.id)}>Tirar</button>{/if}
            {#if p.atual}<p class="pequeno"><strong>{p.atual.nome}</strong> ({p.atual.energia ?? 0} de Energia): {p.atual.efeito}</p>{/if}
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}

{#if origem.linguas.length || sistema.linguas?.length}
  <section>
    <h3>Línguas</h3>
    <div class="aprender">
      <input list="linguas-sistema" bind:value={novaLingua} placeholder="Língua aprendida (ex.: a língua do seu povo)"
        aria-label="Língua aprendida" onkeydown={(e) => e.key === 'Enter' && aprender()} />
      <datalist id="linguas-sistema">{#each sistema.linguas ?? [] as l}<option value={l.nome}></option>{/each}</datalist>
      <button onclick={aprender} disabled={!novaLingua.trim()}>Acrescentar</button>
    </div>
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
    {#if cultura?.letramento}<p class="pequeno mudo">Ler e escrever depende da cultura e da posição: {cultura.letramento}</p>{/if}
  </section>
{/if}

{#if sistema.proficiencias?.length}
  <section>
    <h3>Proficiências</h3>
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
    <p class="pequeno mudo">Arma sem a proficiência que exige: ataque com Desvantagem. Armadura sem a proficiência na classe: o peso conta em dobro na Fadiga e a Esquiva tem Desvantagem.</p>
  </section>
{/if}


<section class="resumo">
  <h3>Criação</h3>
  {#each calc.criacao.avisos as a}<p class="erro">{a}</p>{/each}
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
  .identidade { display: flex; gap: 1rem; align-items: flex-start; flex-wrap: wrap; margin-bottom: 0.75rem; }
  .identidade .nome { flex: 1; min-width: 14rem; }
  .retrato-ficha { display: grid; gap: 0.35rem; justify-items: start; }
  .botoes-retrato { display: flex; gap: 0.3rem; flex-wrap: wrap; align-items: center; }
  .escondido { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
  .grade { display: grid; grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr)); gap: 0.9rem; align-items: end; }
  .aparencia { margin-top: 1.5rem; }
  .nome input { font-size: 1.3rem; font-weight: 700; }
  .check { display: flex; gap: 0.5rem; align-items: center; min-height: 2.25rem; }
  section { margin-top: 1.5rem; display: grid; gap: 0.6rem; }
  h3 { display: flex; gap: 0.6rem; align-items: baseline; }
  h4 { margin: 0 0 0.25rem; }
  .detalhes { display: grid; grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr)); gap: 0.6rem; }
  .detalhes .painel { display: grid; gap: 0.25rem; align-content: start; }
  .falta { font-size: 0.8rem; font-weight: 400; color: var(--perigo); border: 1px solid var(--perigo); border-radius: 999px; padding: 0 0.5rem; }
  .pontos { display: grid; grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr)); gap: 0.4rem 0.75rem; }
  .ponto { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; }
  .ponto input { width: 4.5rem; }
  .botoes-linha { display: flex; gap: 0.4rem; flex-wrap: wrap; margin-top: 0.3rem; }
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
  .regra { all: unset; cursor: help; text-decoration: underline dotted var(--tinta-2); text-underline-offset: 0.2em; }
  .regra:focus-visible { outline: 2px solid var(--acento); outline-offset: 2px; border-radius: 2px; }
</style>

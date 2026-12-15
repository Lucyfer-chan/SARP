<script lang="ts" module>
  export type Ferramenta = 'mao' | 'selecionar' | 'parede' | 'porta' | 'janela' | 'retangulo' | 'circulo' | 'poligono' | 'item' | 'token'
    | 'revelar' | 'cobrir'
  /** A névoa já calculada pela tela: o que fica à vista (polígonos e casas reveladas) e quão opaca é o resto. */
  /**
   * A névoa já calculada pela tela: o que fica à vista (polígonos e casas reveladas) e quão opaca é o
   * resto. Para o Mestre: hachura no coberto e o contorno das casas que ele revelou com o pincel.
   */
  export type DesenhoNevoa = {
    poligonos: [number, number][][]; reveladas: string; opacidade: number
    hachura?: boolean
    /** só a borda das casas reveladas (o Mestre vê onde passou o pincel) */
    contorno?: string
  }
  export type Alvo = { tipo: 'parede' | 'forma' | 'item' | 'token'; id: string }
</script>

<script lang="ts">
  // O tabuleiro: desenha o mapa (grid, fundo, formas, paredes, itens, tokens) em SVG e traduz
  // o ponteiro (mouse, toque, caneta) em ações. Quem guarda e grava é a tela (MapaMesa).
  // Arrastar com a mão (ou com dois dedos) move a vista; a roda do mouse ou a pinça dá zoom.
  // O jogador (sem editar) arrasta só os tokens que pode mover; enquanto arrasta, o tabuleiro
  // desenha o caminho e o custo que a tela calcula (planejar).
  import {
    caminhoHexagonos, casaDoPonto, centroDaCasa, distanciaAoSegmento, encaixarParede, encaixarToken, pontoNaForma, tamanhoDoMapa,
    type Forma, type Mapa, type Ponto, type Token,
  } from '../../lib/mapa/geometria'
  import type { Plano } from '../../lib/mapa/movimento'

  let {
    mapa, tokens, fundoUrl = null, ferramenta, editavel, selecionado = null, tokensOcultosVisiveis = false,
    tamanhoNovoToken = 1, podeMover, planejar, nevoa = null, pincel = 0, aoPintar, modoAlvo = false, aoClique,
    aoParede, aoForma, aoItem, aoToken, aoSelecionar, aoMover,
  }: {
    mapa: Mapa; tokens: Token[]; fundoUrl?: string | null
    ferramenta: Ferramenta; editavel: boolean; selecionado?: Alvo | null
    /** o Mestre vê os tokens escondidos (meio transparentes) */
    tokensOcultosVisiveis?: boolean
    tamanhoNovoToken?: number
    /** sem editar: quais tokens quem está vendo pode arrastar */
    podeMover?: (t: Token) => boolean
    /** o caminho e o custo de levar o token até o destino (já encaixado no grid) */
    planejar?: (t: Token, destino: Ponto) => Plano | null
    nevoa?: DesenhoNevoa | null
    /** raio do pincel da névoa, em casas (0 = uma casa) */
    pincel?: number
    /** pinta (revela ou cobre) as casas em volta de uma casa; inicio: primeira casa da pincelada */
    aoPintar?: (casa: [number, number], revelar: boolean, inicio: boolean) => void
    /** escolhendo o alvo de um ataque: o clique vai para aoClique, sem selecionar nem arrastar */
    modoAlvo?: boolean
    /** um clique (sem arrastar) no que está sob o ponteiro: alvo de ataque, porta, item */
    aoClique?: (alvo: Alvo | null, p: Ponto) => void
    aoParede?: (a: Ponto, b: Ponto) => void
    aoForma?: (f: Omit<Forma, 'id' | 'cor' | 'opacidade'>) => void
    aoItem?: (p: Ponto) => void
    aoToken?: (p: Ponto) => void
    aoSelecionar?: (a: Alvo | null) => void
    aoMover?: (a: Alvo, p: Ponto) => void
  } = $props()

  const g = $derived(mapa.grade)
  const tam = $derived(tamanhoDoMapa(g))
  const hexagonos = $derived(g.tipo === 'hex' ? caminhoHexagonos(g) : '')

  // ---- vista: k pixels por casa, deslocada de (ox, oy) pixels ----
  let svg: SVGSVGElement
  let largura = $state(800), altura = $state(600)
  let k = $state(48), ox = $state(20), oy = $state(20)
  let ajustou = false
  /** O mapa inteiro na tela. */
  export function centralizar() {
    k = Math.max(8, Math.min(80, Math.min((largura - 40) / tam.largura, (altura - 40) / tam.altura)))
    ox = (largura - tam.largura * k) / 2; oy = (altura - tam.altura * k) / 2
  }
  $effect(() => {
    // na primeira vez que o tabuleiro tem tamanho, o mapa inteiro cabe na tela
    if (ajustou || !largura || !altura) return
    ajustou = true
    centralizar()
  })
  const paraMundo = (e: { clientX: number; clientY: number }): Ponto => {
    const r = svg.getBoundingClientRect()
    return [(e.clientX - r.left - ox) / k, (e.clientY - r.top - oy) / k]
  }
  function zoom(fator: number, cx: number, cy: number) {
    const novo = Math.max(8, Math.min(200, k * fator))
    ox = cx - ((cx - ox) * novo) / k; oy = cy - ((cy - oy) * novo) / k; k = novo
  }
  function roda(e: WheelEvent) {
    e.preventDefault()
    const r = svg.getBoundingClientRect()
    zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top)
  }

  // ---- ponteiros ----
  const ponteiros = new Map<number, { x: number; y: number }>()
  let pinca: { d: number } | null = null
  let arrastandoVista: { x: number; y: number } | null = null
  let arrastando = $state<{ alvo: Alvo; de: Ponto; p: Ponto } | null>(null)
  let inicio = $state<Ponto | null>(null)          // parede ou forma começada
  let cursor = $state<Ponto | null>(null)
  let poligono = $state<Ponto[]>([])
  let clique: { alvo: Alvo | null; x: number; y: number; p: Ponto } | null = null   // um toque que pode virar clique
  let pintando: string | null = null              // a última casa pintada nesta pincelada
  const mascara = `nevoa-${Math.random().toString(36).slice(2, 9)}`
  const pinta = $derived(ferramenta === 'revelar' || ferramenta === 'cobrir')

  const desenhaParede = $derived(ferramenta === 'parede' || ferramenta === 'porta' || ferramenta === 'janela')

  function acharAlvo(p: Ponto): Alvo | null {
    const visiveis = tokens.filter((t) => !t.oculto || tokensOcultosVisiveis)
    for (const t of [...visiveis].reverse())
      if (Math.hypot(p[0] - t.x, p[1] - t.y) <= 0.45 * t.tamanho) return { tipo: 'token', id: t.id }
    for (const i of [...mapa.itens].reverse()) if (Math.hypot(p[0] - i.x, p[1] - i.y) <= 0.4) return { tipo: 'item', id: i.id }
    let melhor: { id: string; d: number } | null = null
    for (const w of mapa.paredes) {
      const d = distanciaAoSegmento(p, w.a, w.b)
      if (d < 0.25 && (!melhor || d < melhor.d)) melhor = { id: w.id, d }
    }
    if (melhor) return { tipo: 'parede', id: melhor.id }
    for (const f of [...mapa.formas].reverse()) if (pontoNaForma(p, f)) return { tipo: 'forma', id: f.id }
    return null
  }

  function baixo(e: PointerEvent) {
    svg.setPointerCapture(e.pointerId)
    ponteiros.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (ponteiros.size === 2) {
      // dois dedos: pinça e arrasto da vista; cancela o que estava sendo feito
      const [a, b] = [...ponteiros.values()]
      pinca = { d: Math.hypot(a.x - b.x, a.y - b.y) }
      arrastando = null; inicio = null
      return
    }
    const p = paraMundo(e)
    if (modoAlvo) { clique = { alvo: acharAlvo(p), x: e.clientX, y: e.clientY, p }; arrastandoVista = { x: e.clientX, y: e.clientY }; return }
    if (ferramenta === 'mao' || e.button === 1 || (!editavel && ferramenta !== 'selecionar')) {
      arrastandoVista = { x: e.clientX, y: e.clientY }
      return
    }
    if (!editavel) {
      // jogador: arrasta o próprio token; em qualquer outro lugar, arrasta a vista
      const alvo = acharAlvo(p)
      const t = alvo?.tipo === 'token' ? tokens.find((x) => x.id === alvo.id) : undefined
      if (t && podeMover?.(t)) { aoSelecionar?.(alvo); arrastando = { alvo: alvo!, de: p, p } }
      else { arrastandoVista = { x: e.clientX, y: e.clientY }; clique = { alvo, x: e.clientX, y: e.clientY, p } }
      return
    }
    if (ferramenta === 'selecionar') {
      const alvo = acharAlvo(p)
      aoSelecionar?.(alvo)
      if (alvo && (alvo.tipo === 'token' || alvo.tipo === 'item')) arrastando = { alvo, de: p, p }
      else if (!alvo) arrastandoVista = { x: e.clientX, y: e.clientY }
      return
    }
    if (desenhaParede) {
      const q = e.altKey ? p : encaixarParede(g, p)
      if (!inicio) inicio = q
      else {
        if (q[0] !== inicio[0] || q[1] !== inicio[1]) aoParede?.(inicio, q)
        inicio = q   // continua da ponta: um clique por canto
      }
      return
    }
    if (pinta) {
      const casa = casaDoPonto(g, p)
      pintando = `${casa}`
      aoPintar?.(casa, ferramenta === 'revelar', true)
      return
    }
    if (ferramenta === 'retangulo' || ferramenta === 'circulo') { inicio = e.altKey ? p : encaixarParede(g, p); return }
    if (ferramenta === 'poligono') {
      const q = e.altKey ? p : encaixarParede(g, p)
      if (poligono.length >= 3 && Math.hypot(q[0] - poligono[0][0], q[1] - poligono[0][1]) < 0.2) fecharPoligono()
      else poligono = [...poligono, q]
      return
    }
    if (ferramenta === 'item') { aoItem?.(encaixarToken(g, p)); return }
    if (ferramenta === 'token') { aoToken?.(encaixarToken(g, p, tamanhoNovoToken)); return }
  }

  function move(e: PointerEvent) {
    const antes = ponteiros.get(e.pointerId)
    if (antes) ponteiros.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (ponteiros.size === 2) clique = null
    if (pinca && ponteiros.size === 2) {
      const [a, b] = [...ponteiros.values()]
      const d = Math.hypot(a.x - b.x, a.y - b.y)
      const r = svg.getBoundingClientRect()
      if (antes) { ox += (e.clientX - antes.x) / 2; oy += (e.clientY - antes.y) / 2 }
      zoom(d / pinca.d, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top)
      pinca.d = d
      return
    }
    if (arrastandoVista) {
      ox += e.clientX - arrastandoVista.x; oy += e.clientY - arrastandoVista.y
      arrastandoVista = { x: e.clientX, y: e.clientY }
      return
    }
    const p = paraMundo(e)
    if (arrastando) { arrastando = { ...arrastando, p }; return }
    if (pinta) {
      cursor = p
      const casa = casaDoPonto(g, p)
      if (pintando !== null && pintando !== `${casa}`) { pintando = `${casa}`; aoPintar?.(casa, ferramenta === 'revelar', false) }
      return
    }
    cursor = desenhaParede || ferramenta === 'poligono' || inicio ? (e.altKey ? p : encaixarParede(g, p)) : p
  }

  function cima(e: PointerEvent) {
    ponteiros.delete(e.pointerId)
    if (ponteiros.size < 2) pinca = null
    arrastandoVista = null
    pintando = null
    if (clique) {
      const c = clique
      clique = null
      // um toque que quase não andou é um clique
      if (e.type === 'pointerup' && Math.hypot(e.clientX - c.x, e.clientY - c.y) < 6) aoClique?.(c.alvo, c.p)
      return
    }
    if (arrastando) {
      const { alvo, de, p } = arrastando
      arrastando = null
      if (Math.hypot(p[0] - de[0], p[1] - de[1]) > 0.2) {
        const tam = alvo.tipo === 'token' ? tokens.find((t) => t.id === alvo.id)?.tamanho ?? 1 : 1
        aoMover?.(alvo, e.altKey && editavel ? p : encaixarToken(g, p, tam))
      }
      return
    }
    if ((ferramenta === 'retangulo' || ferramenta === 'circulo') && inicio && cursor) {
      const [a, b] = [inicio, cursor]
      inicio = null
      if (ferramenta === 'retangulo' && a[0] !== b[0] && a[1] !== b[1]) aoForma?.({ tipo: 'retangulo', pontos: [...a, ...b] })
      const raio = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (ferramenta === 'circulo' && raio > 0.1) aoForma?.({ tipo: 'circulo', pontos: [...a, Math.round(raio * 1000) / 1000] })
    }
  }

  function fecharPoligono() {
    if (poligono.length >= 3) aoForma?.({ tipo: 'poligono', pontos: poligono.flat() })
    poligono = []
  }
  /** Esc: para de desenhar; Enter: fecha o polígono. */
  export function tecla(e: KeyboardEvent) {
    if (e.key === 'Escape') { inicio = null; poligono = []; arrastando = null }
    if (e.key === 'Enter' && poligono.length) fecharPoligono()
  }
  $effect(() => { void ferramenta; inicio = null; poligono = [] })

  // ---- desenho ----
  const ESPESSURA = { 1: 0.07, 2: 0.14, 3: 0.26 } as const
  const COR_PAREDE = { parede: 'var(--mapa-parede)', porta: 'var(--mapa-porta)', janela: 'var(--mapa-janela)' } as const
  const iniciais = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase() || '?'
  const posicaoToken = (t: Token): Ponto => (arrastando?.alvo.tipo === 'token' && arrastando.alvo.id === t.id
    ? arrastando.p : [t.x, t.y])
  const posicaoItem = (i: { id: string; x: number; y: number }): Ponto => (arrastando?.alvo.tipo === 'item' && arrastando.alvo.id === i.id
    ? arrastando.p : [i.x, i.y])
  /** O caminho do token que está sendo arrastado (calculado de novo só quando muda de casa). */
  let ultimoPlano: { chave: string; plano: Plano | null } | null = null
  const plano = $derived.by(() => {
    if (!planejar || arrastando?.alvo.tipo !== 'token') return null
    const t = tokens.find((x) => x.id === arrastando!.alvo.id)
    if (!t) return null
    const destino = encaixarToken(g, arrastando.p, t.tamanho)
    const chave = `${t.id}:${t.x},${t.y}:${destino}`
    if (ultimoPlano?.chave !== chave) ultimoPlano = { chave, plano: planejar(t, destino) }
    return ultimoPlano.plano
  })
  const rotuloPlano = (p: Plano) => !p.ok ? p.motivo ?? 'Não dá.'
    : `${p.casas} ${p.casas === 1 ? 'casa' : 'casas'} (${(p.casas * 1.5).toLocaleString('pt-BR')} m)${p.custo !== null ? ` · ${p.custo} de Energia` : ''}`
  const sel = (tipo: Alvo['tipo'], id: string) => selecionado?.tipo === tipo && selecionado.id === id
  const pontosPoligono = (v: number[]) => v.reduce((s, n, i) => s + (i % 2 ? `,${n} ` : `${n}`), '')
</script>

<svelte:window onkeydown={tecla} />

<div class="tabuleiro" class:modo-alvo={modoAlvo} bind:clientWidth={largura} bind:clientHeight={altura}>
  <svg bind:this={svg} role="application" aria-label="Mapa: {mapa.nome}"
       class="f-{ferramenta}" class:editavel
       onpointerdown={baixo} onpointermove={move} onpointerup={cima} onpointercancel={cima}
       onpointerleave={() => (cursor = null)} onwheel={roda}
       ondblclick={() => { if (ferramenta === 'poligono') fecharPoligono(); else if (desenhaParede) inicio = null }}>
    <g transform="translate({ox} {oy}) scale({k})">
      <rect class="chao" x="0" y="0" width={tam.largura} height={tam.altura} />
      {#if fundoUrl && mapa.fundo}
        <image href={fundoUrl} x={mapa.fundo.x} y={mapa.fundo.y} width={mapa.fundo.largura} height={mapa.fundo.altura}
               preserveAspectRatio="none" />
      {/if}

      <!-- formas -->
      {#each mapa.formas as f (f.id)}
        {#if f.tipo === 'retangulo'}
          <rect x={Math.min(f.pontos[0], f.pontos[2])} y={Math.min(f.pontos[1], f.pontos[3])}
                width={Math.abs(f.pontos[2] - f.pontos[0])} height={Math.abs(f.pontos[3] - f.pontos[1])}
                fill={f.cor} fill-opacity={f.opacidade} class="forma" class:sel={sel('forma', f.id)} />
        {:else if f.tipo === 'circulo'}
          <circle cx={f.pontos[0]} cy={f.pontos[1]} r={f.pontos[2]} fill={f.cor} fill-opacity={f.opacidade}
                  class="forma" class:sel={sel('forma', f.id)} />
        {:else}
          <polygon points={pontosPoligono(f.pontos)} fill={f.cor} fill-opacity={f.opacidade}
                   class="forma" class:sel={sel('forma', f.id)} />
        {/if}
      {/each}

      <!-- grid -->
      {#if g.tipo === 'quadrado'}
        <g class="grid">
          {#each { length: g.colunas + 1 } as _, c}<line x1={c} y1="0" x2={c} y2={g.linhas} />{/each}
          {#each { length: g.linhas + 1 } as _, l}<line x1="0" y1={l} x2={g.colunas} y2={l} />{/each}
        </g>
      {:else}
        <path class="grid" d={hexagonos} />
      {/if}

      <!-- paredes, portas e janelas -->
      {#each mapa.paredes as w (w.id)}
        {@const aberta = w.estado === 'aberta'}
        <line x1={w.a[0]} y1={w.a[1]} x2={w.b[0]} y2={w.b[1]}
              stroke={COR_PAREDE[w.tipo]} stroke-width={ESPESSURA[w.espessura]}
              stroke-dasharray={w.tipo !== 'parede' && aberta ? '0.15 0.12' : undefined}
              class="parede t-{w.tipo}" class:sel={sel('parede', w.id)} />
        {#if w.tipo === 'janela' && !aberta}
          <line x1={w.a[0]} y1={w.a[1]} x2={w.b[0]} y2={w.b[1]} stroke="var(--papel)" stroke-width={ESPESSURA[w.espessura] / 3} />
        {/if}
        {#if w.estado === 'trancada'}
          <circle cx={(w.a[0] + w.b[0]) / 2} cy={(w.a[1] + w.b[1]) / 2} r="0.12" class="tranca" />
        {/if}
      {/each}

      <!-- itens -->
      {#each mapa.itens as i (i.id)}
        {@const [x, y] = posicaoItem(i)}
        <g class="item" class:sel={sel('item', i.id)} transform="translate({x} {y})">
          <circle r="0.32" fill={i.cor} />
          <text y="0.02" font-size="0.36">{i.icone || '•'}</text>
          <title>{i.nome}</title>
        </g>
      {/each}

      <!-- tokens -->
      {#each tokens as t (t.id)}
        {#if !t.oculto || tokensOcultosVisiveis}
          {@const [x, y] = posicaoToken(t)}
          <g class="token" class:sel={sel('token', t.id)} class:oculto={t.oculto} class:npc={t.npc}
             transform="translate({x} {y})">
            <circle r={0.42 * t.tamanho} fill={t.cor} />
            {#if t.imagem}
              <clipPath id="{mascara}-t-{t.id}"><circle r={0.37 * t.tamanho} /></clipPath>
              <image href={t.imagem} x={-0.37 * t.tamanho} y={-0.37 * t.tamanho} width={0.74 * t.tamanho} height={0.74 * t.tamanho}
                     clip-path="url(#{mascara}-t-{t.id})" preserveAspectRatio="xMidYMid slice" />
            {:else}
              <text y="0.03" font-size={0.32 * t.tamanho}>{iniciais(t.nome)}</text>
            {/if}
            <text class="nome" y={0.42 * t.tamanho + 0.28} font-size="0.26">{t.nome}</text>
            <title>{t.nome}</title>
          </g>
        {/if}
      {/each}

      <!-- névoa: cobre tudo, menos o que está à vista -->
      {#if nevoa}
        <defs>
          <mask id={mascara} maskUnits="userSpaceOnUse" x="-1" y="-1" width={tam.largura + 2} height={tam.altura + 2}>
            <rect x="0" y="0" width={tam.largura} height={tam.altura} fill="white" />
            {#if nevoa.reveladas}<path d={nevoa.reveladas} fill="black" />{/if}
            {#each nevoa.poligonos as pol, i (i)}<polygon points={pol.map((q) => q.join(',')).join(' ')} fill="black" />{/each}
          </mask>
        </defs>
        <rect class="nevoa" x="0" y="0" width={tam.largura} height={tam.altura} mask="url(#{mascara})" fill-opacity={nevoa.opacidade} />
        {#if nevoa.hachura}
          <defs>
            <pattern id="{mascara}-h" patternUnits="userSpaceOnUse" width="0.5" height="0.5" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="0.5" class="hachura" />
            </pattern>
          </defs>
          <rect x="0" y="0" width={tam.largura} height={tam.altura} mask="url(#{mascara})" fill="url(#{mascara}-h)" class="sem-ponteiro" />
        {/if}
        {#if nevoa.contorno}
          <path class="revelado-fundo" d={nevoa.reveladas} />
          <path class="revelado" d={nevoa.contorno} />
        {/if}
      {/if}
      {#if pinta && cursor}
        {@const [cx, cy] = centroDaCasa(g, casaDoPonto(g, cursor))}
        <circle class="pincel" class:cobrir={ferramenta === 'cobrir'} cx={cx} cy={cy} r={pincel + 0.5} />
      {/if}

      <!-- o caminho do token sendo arrastado -->
      {#if plano}
        {@const fim = plano.caminho[plano.caminho.length - 1]}
        <polyline class="caminho" class:bloqueado={!plano.ok} points={plano.caminho.map((q) => q.join(',')).join(' ')} />
        <text class="custo" class:bloqueado={!plano.ok} x={fim[0]} y={fim[1] - 0.95} font-size={14 / k} stroke-width={4 / k}>{rotuloPlano(plano)}</text>
      {/if}

      <!-- o que está sendo desenhado -->
      {#if inicio && cursor && desenhaParede}
        <line class="previa" x1={inicio[0]} y1={inicio[1]} x2={cursor[0]} y2={cursor[1]} stroke={COR_PAREDE[ferramenta as 'parede']} />
      {/if}
      {#if inicio && cursor && ferramenta === 'retangulo'}
        <rect class="previa-forma" x={Math.min(inicio[0], cursor[0])} y={Math.min(inicio[1], cursor[1])}
              width={Math.abs(cursor[0] - inicio[0])} height={Math.abs(cursor[1] - inicio[1])} />
      {/if}
      {#if inicio && cursor && ferramenta === 'circulo'}
        <circle class="previa-forma" cx={inicio[0]} cy={inicio[1]} r={Math.hypot(cursor[0] - inicio[0], cursor[1] - inicio[1])} />
      {/if}
      {#if poligono.length}
        <polyline class="previa-forma" points={[...poligono, ...(cursor ? [cursor] : [])].map((p) => p.join(',')).join(' ')} />
      {/if}
      {#if cursor && (desenhaParede || ferramenta === 'poligono')}
        <circle class="mira" cx={cursor[0]} cy={cursor[1]} r="0.08" />
      {/if}
    </g>
  </svg>
  <div class="zoom">
    <button type="button" onclick={() => zoom(1.25, largura / 2, altura / 2)} aria-label="Aproximar">+</button>
    <button type="button" onclick={() => zoom(0.8, largura / 2, altura / 2)} aria-label="Afastar">−</button>
    <button type="button" onclick={() => centralizar()} aria-label="Ver o mapa inteiro">⤢</button>
  </div>
</div>

<style>
  .tabuleiro {
    --mapa-chao: #f4f1ea; --mapa-grid: rgba(27, 36, 48, 0.18); --mapa-parede: #1b2430;
    --mapa-porta: #8a5a2b; --mapa-janela: #3a86b8; --mapa-fora: #d9dde2;
    --mapa-rotulo: #1b2430; --mapa-contorno: #fff; --mapa-npc: #1b2430; --mapa-guia: #2f5d8c; --mapa-nevoa: #2a2f36;
    position: relative; width: 100%; height: 100%; min-height: 20rem; overflow: hidden;
    background: var(--mapa-fora); border-radius: var(--raio); user-select: none;
  }
  /* no tema escuro: chão grafite, paredes claras, névoa mais escura que o chão */
  :global(:root[data-tema='escuro']) .tabuleiro {
    --mapa-chao: #2a2d32; --mapa-grid: rgba(255, 255, 255, 0.12); --mapa-parede: #dde1e6;
    --mapa-porta: #c08a52; --mapa-janela: #63aee0; --mapa-fora: #111316;
    --mapa-rotulo: #e3e6ea; --mapa-contorno: #111316; --mapa-npc: #e3e6ea; --mapa-guia: #7fb2e5; --mapa-nevoa: #0b0c0e;
  }
  svg { display: block; width: 100%; height: 100%; touch-action: none; cursor: grab; }
  svg.editavel.f-selecionar { cursor: default; }
  .modo-alvo svg { cursor: crosshair !important; }
  svg.editavel.f-parede, svg.editavel.f-porta, svg.editavel.f-janela, svg.editavel.f-retangulo,
  svg.editavel.f-circulo, svg.editavel.f-poligono, svg.editavel.f-item, svg.editavel.f-token,
  svg.editavel.f-revelar, svg.editavel.f-cobrir { cursor: crosshair; }
  .chao { fill: var(--mapa-chao); }
  .grid { stroke: var(--mapa-grid); stroke-width: 0.02; fill: none; pointer-events: none; }
  .grid line { stroke: inherit; stroke-width: inherit; }
  .parede { stroke-linecap: round; }
  .sel { filter: drop-shadow(0 0 0.06px #f5b400) drop-shadow(0 0 0.06px #f5b400); }
  line.sel { stroke: #f5b400 !important; }
  .forma.sel { stroke: #f5b400; stroke-width: 0.06; }
  .tranca { fill: #c0392b; stroke: #fff; stroke-width: 0.03; }
  .item text, .token text { text-anchor: middle; dominant-baseline: middle; fill: #fff; font-weight: 700; pointer-events: none; }
  .item circle { stroke: #fff; stroke-width: 0.04; }
  .token circle { stroke: #fff; stroke-width: 0.06; }
  .token.npc circle { stroke: var(--mapa-npc); }
  .token.oculto { opacity: 0.45; }
  .token .nome { fill: var(--mapa-rotulo); font-weight: 600; paint-order: stroke; stroke: var(--mapa-contorno); stroke-width: 0.06; }
  .item.sel circle, .token.sel circle { stroke: #f5b400; stroke-width: 0.1; }
  .previa { stroke-width: 0.1; stroke-opacity: 0.6; stroke-linecap: round; pointer-events: none; }
  .previa-forma { fill: rgba(47, 93, 140, 0.15); stroke: var(--mapa-guia); stroke-width: 0.05; stroke-dasharray: 0.15 0.1; pointer-events: none; }
  .mira { fill: var(--mapa-guia); pointer-events: none; }
  .nevoa { fill: var(--mapa-nevoa); pointer-events: none; }
  .hachura { stroke: #fff; stroke-opacity: 0.35; stroke-width: 0.06; }
  .sem-ponteiro { pointer-events: none; }
  .revelado-fundo { fill: rgba(245, 180, 0, 0.12); pointer-events: none; }
  .revelado { fill: none; stroke: #d99a00; stroke-width: 0.07; stroke-dasharray: 0.2 0.12; stroke-linecap: round; pointer-events: none; }
  .pincel { fill: rgba(245, 180, 0, 0.15); stroke: #f5b400; stroke-width: 0.05; pointer-events: none; }
  .pincel.cobrir { fill: rgba(42, 47, 54, 0.25); stroke: #2a2f36; }
  .caminho { fill: none; stroke: var(--mapa-guia); stroke-width: 0.12; stroke-linecap: round; stroke-linejoin: round;
             stroke-dasharray: 0.01 0.22; pointer-events: none; }
  .caminho.bloqueado { stroke: #9b2c2c; stroke-dasharray: 0.2 0.15; stroke-width: 0.06; }
  .custo { text-anchor: middle; font-weight: 700; fill: var(--mapa-rotulo); paint-order: stroke; stroke: var(--mapa-contorno);
           stroke-linejoin: round; pointer-events: none; }
  .custo.bloqueado { fill: #9b2c2c; }
  .zoom { position: absolute; right: 0.5rem; bottom: 0.5rem; display: flex; flex-direction: column; gap: 0.25rem; }
  .zoom button { width: 2.2rem; height: 2.2rem; padding: 0; font-size: 1.1rem; background: var(--papel); }
</style>

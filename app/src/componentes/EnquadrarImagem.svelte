<script lang="ts">
  // Janela para enquadrar uma imagem num quadrado: arrastar move; o controle, a roda do mouse
  // ou a pinça aproximam; as setas movem e + e − aproximam pelo teclado. "Usar" devolve o
  // recorte em 256×256 (lib/imagem.ts).
  import { onDestroy, onMount } from 'svelte'
  import { aproximar, centralizar, escalaMinima, limitar, recortar, recorteDe, type Enquadramento } from '../lib/imagem'

  let { src, titulo = 'Enquadrar o retrato', lado = 256, redondo = false, circular = false, aoUsar, aoCancelar }: {
    /** a imagem (data URL ou URL de objeto) */
    src: string
    titulo?: string
    lado?: number
    /** mostra também o círculo do token, para conferir */
    redondo?: boolean
    /** o quadro é um círculo (a foto da conta aparece redonda) */
    circular?: boolean
    aoUsar: (dataUrl: string) => void
    aoCancelar: () => void
  } = $props()

  const V = 280                       // o quadro, em px da tela
  let img = $state<HTMLImageElement | null>(null)
  let erro = $state('')
  let e = $state<Enquadramento>({ s: 1, x: 0, y: 0 })
  const w = $derived(img?.naturalWidth ?? 1)
  const h = $derived(img?.naturalHeight ?? 1)
  const min = $derived(escalaMinima(w, h, V))
  // o controle vai de 1× (a imagem toda) a 4×
  const zoom = $derived(e.s / min)

  onMount(() => {
    const i = new Image()
    i.onload = () => { img = i; e = centralizar(i.naturalWidth, i.naturalHeight, V) }
    i.onerror = () => (erro = 'Não foi possível abrir essa imagem.')
    i.src = src
  })

  // ---- arrastar e pinçar ----
  const ponteiros = new Map<number, { x: number; y: number }>()
  let pinca: { d: number; s: number } | null = null
  const posNoQuadro = (ev: PointerEvent | WheelEvent, el: HTMLElement) => {
    const r = el.getBoundingClientRect()
    return [ev.clientX - r.left, ev.clientY - r.top] as const
  }
  function baixo(ev: PointerEvent) {
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId)
    ponteiros.set(ev.pointerId, { x: ev.clientX, y: ev.clientY })
    if (ponteiros.size === 2) {
      const [a, b] = [...ponteiros.values()]
      pinca = { d: Math.hypot(a.x - b.x, a.y - b.y), s: e.s }
    }
  }
  function mover(ev: PointerEvent) {
    const antes = ponteiros.get(ev.pointerId)
    if (!antes) return
    ponteiros.set(ev.pointerId, { x: ev.clientX, y: ev.clientY })
    if (pinca && ponteiros.size === 2) {
      const [a, b] = [...ponteiros.values()]
      const [px, py] = posNoQuadro(ev, ev.currentTarget as HTMLElement)
      e = aproximar(e, pinca.s * Math.hypot(a.x - b.x, a.y - b.y) / pinca.d, px, py, w, h, V)
      return
    }
    e = limitar({ ...e, x: e.x + ev.clientX - antes.x, y: e.y + ev.clientY - antes.y }, w, h, V)
  }
  function cima(ev: PointerEvent) {
    ponteiros.delete(ev.pointerId)
    if (ponteiros.size < 2) pinca = null
  }
  function roda(ev: WheelEvent) {
    ev.preventDefault()
    const [px, py] = posNoQuadro(ev, ev.currentTarget as HTMLElement)
    e = aproximar(e, e.s * Math.exp(-ev.deltaY * 0.0015), px, py, w, h, V)
  }
  function tecla(ev: KeyboardEvent) {
    const passo = ev.shiftKey ? 30 : 8
    const d: Record<string, [number, number]> = { ArrowLeft: [passo, 0], ArrowRight: [-passo, 0], ArrowUp: [0, passo], ArrowDown: [0, -passo] }
    if (d[ev.key]) { ev.preventDefault(); e = limitar({ ...e, x: e.x + d[ev.key][0], y: e.y + d[ev.key][1] }, w, h, V) }
    else if (ev.key === '+' || ev.key === '=') { ev.preventDefault(); e = aproximar(e, e.s * 1.1, V / 2, V / 2, w, h, V) }
    else if (ev.key === '-') { ev.preventDefault(); e = aproximar(e, e.s / 1.1, V / 2, V / 2, w, h, V) }
  }
  function usar() {
    if (!img) return
    aoUsar(recortar(img, recorteDe(e, V), lado))
  }

  // Esc cancela; o foco volta para onde estava
  let antesDoFoco: Element | null = null
  let caixa = $state<HTMLElement>()
  onMount(() => { antesDoFoco = document.activeElement; caixa?.focus() })
  onDestroy(() => (antesDoFoco as HTMLElement | null)?.focus?.())
</script>

<svelte:window onkeydown={(ev) => { if (ev.key === 'Escape') aoCancelar() }} />

<div class="fundo" role="presentation" onclick={(ev) => { if (ev.target === ev.currentTarget) aoCancelar() }}>
  <div class="janela painel" role="dialog" aria-modal="true" aria-labelledby="titulo-enquadrar" tabindex="-1" bind:this={caixa}>
    <h2 id="titulo-enquadrar">{titulo}</h2>
    {#if erro}
      <p class="erro" role="alert">{erro}</p>
    {:else}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
      <div class="quadro" class:circular style:width="{V}px" style:height="{V}px" tabindex="0" role="application"
           aria-label="Área do recorte: arraste ou use as setas para mover; + e − para aproximar"
           onpointerdown={baixo} onpointermove={mover} onpointerup={cima} onpointercancel={cima}
           onwheel={roda} onkeydown={tecla}>
        {#if img}
          <img {src} alt="" draggable="false"
               style:width="{w * e.s}px" style:height="{h * e.s}px" style:transform="translate({e.x}px, {e.y}px)" />
        {/if}
        {#if redondo}<span class="circulo" aria-hidden="true"></span>{/if}
      </div>
      <label class="zoom">
        <span>Aproximar</span>
        <input type="range" min="1" max="4" step="0.01" value={zoom} disabled={!img}
               oninput={(ev) => (e = aproximar(e, min * Number((ev.currentTarget as HTMLInputElement).value), V / 2, V / 2, w, h, V))} />
      </label>
      <p class="pequeno mudo">Arraste para mover. A roda do mouse, a pinça ou o controle aproximam.</p>
    {/if}
    <div class="botoes">
      <button class="primario" onclick={usar} disabled={!img}>Usar</button>
      <button class="sutil" onclick={aoCancelar}>Cancelar</button>
    </div>
  </div>
</div>

<style>
  .fundo { position: fixed; inset: 0; background: rgba(20, 24, 30, 0.55); display: grid; place-items: center; z-index: 100; padding: 1rem; }
  .janela { display: grid; gap: 0.75rem; justify-items: center; max-width: 100%; outline: none; }
  .janela h2 { margin: 0; font-size: 1.15rem; justify-self: start; }
  .quadro { position: relative; overflow: hidden; border-radius: 22%; background: #222; cursor: grab; touch-action: none;
            box-shadow: 0 0 0 1px var(--linha); max-width: 100%; }
  .quadro.circular { border-radius: 50%; }
  .quadro:active { cursor: grabbing; }
  .quadro:focus-visible { outline: 3px solid var(--tinta); outline-offset: 3px; }
  .quadro img { position: absolute; left: 0; top: 0; max-width: none; user-select: none; pointer-events: none; transform-origin: 0 0; }
  .circulo { position: absolute; inset: 8%; border-radius: 50%; box-shadow: 0 0 0 999px rgba(0, 0, 0, 0.25); border: 2px dashed rgba(255, 255, 255, 0.8); pointer-events: none; }
  .zoom { display: flex; gap: 0.6rem; align-items: center; width: 100%; }
  .zoom input { flex: 1; }
  .botoes { display: flex; gap: 0.5rem; justify-self: end; }
</style>

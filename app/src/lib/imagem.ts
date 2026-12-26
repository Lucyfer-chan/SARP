// Imagens no próprio aparelho, antes de subir: a foto da conta e o retrato da ficha passam pela
// janela de enquadrar (EnquadrarImagem.svelte, com a conta abaixo); o fundo do mapa só é reduzido.
export function escolherImagem(): Promise<File | null> {
  return new Promise((ok) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.onchange = () => ok(input.files?.[0] ?? null)
    input.click()
  })
}

/**
 * Prepara a imagem de fundo de um mapa: reduz até caber em ~700 KB (o limite de um documento
 * da nuvem é 1 MB, e o base64 cresce um terço). Devolve a imagem e o tamanho dela, em pixels.
 */
/** A imagem original do retrato (sem recorte): lado maior até 1200 px, até ~300 KB. */
export const prepararOriginal = (arquivo: File) => prepararFundo(arquivo, 300_000, [1200, 1024, 800, 640])

export async function prepararFundo(arquivo: File, maximo = 950_000, lados = [2400, 2000, 1600, 1280, 1024, 800]): Promise<{ dataUrl: string; largura: number; altura: number }> {
  if (!arquivo.type.startsWith('image/')) throw new Error('Escolha uma imagem (JPG, PNG ou WebP).')
  const url = URL.createObjectURL(arquivo)
  try {
    const img = await new Promise<HTMLImageElement>((ok, falha) => {
      const i = new Image()
      i.onload = () => ok(i)
      i.onerror = () => falha(new Error('Não foi possível abrir essa imagem.'))
      i.src = url
    })
    // tenta tamanhos e qualidades cada vez menores até caber
    for (const lado of lados) {
      const escala = Math.min(1, lado / Math.max(img.naturalWidth, img.naturalHeight))
      const largura = Math.round(img.naturalWidth * escala), altura = Math.round(img.naturalHeight * escala)
      const canvas = document.createElement('canvas')
      canvas.width = largura; canvas.height = altura
      const ctx = canvas.getContext('2d')!
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, 0, 0, largura, altura)
      for (const q of [0.85, 0.7, 0.55]) {
        let dataUrl = canvas.toDataURL('image/webp', q)
        if (!dataUrl.startsWith('data:image/webp')) dataUrl = canvas.toDataURL('image/jpeg', q)
        if (dataUrl.length <= maximo) return { dataUrl, largura, altura }
      }
    }
    throw new Error('Não foi possível deixar a imagem pequena o bastante.')
  } finally {
    URL.revokeObjectURL(url)
  }
}

// ---------------------------------------------------------------------------
// Enquadrar: a pessoa move e aproxima a imagem atrás de um quadro quadrado (de V px na tela);
// o recorte sai do que está dentro do quadro. A conta é toda em pixels da tela:
//   s = escala (px da tela por px da imagem); (x, y) = canto de cima à esquerda da imagem no quadro.
// ---------------------------------------------------------------------------
export interface Enquadramento { s: number; x: number; y: number }

/** A menor escala: a imagem cobre o quadro inteiro (o lado menor encosta no quadro). */
export const escalaMinima = (w: number, h: number, V: number) => V / Math.min(w, h)

/** Mantém a imagem cobrindo o quadro: nem escala menor que a mínima, nem borda vazia. */
export function limitar(e: Enquadramento, w: number, h: number, V: number, zoomMaximo = 4): Enquadramento {
  const min = escalaMinima(w, h, V)
  const s = Math.min(min * zoomMaximo, Math.max(min, e.s))
  const x = Math.min(0, Math.max(V - w * s, e.x))
  const y = Math.min(0, Math.max(V - h * s, e.y))
  return { s, x, y }
}

/** O enquadramento inicial: a imagem toda na escala mínima, centrada. */
export function centralizar(w: number, h: number, V: number): Enquadramento {
  const s = escalaMinima(w, h, V)
  return { s, x: (V - w * s) / 2, y: (V - h * s) / 2 }
}

/** Aproxima ou afasta mantendo parado o ponto (px, py) do quadro (o centro, a roda, a pinça). */
export function aproximar(e: Enquadramento, novaEscala: number, px: number, py: number, w: number, h: number, V: number): Enquadramento {
  const ix = (px - e.x) / e.s, iy = (py - e.y) / e.s   // o ponto da imagem sob (px, py)
  return limitar({ s: novaEscala, x: px - ix * novaEscala, y: py - iy * novaEscala }, w, h, V)
}

/** O pedaço da imagem (em px dela) que está dentro do quadro. */
export const recorteDe = (e: Enquadramento, V: number) => ({ sx: 0 - e.x / e.s, sy: 0 - e.y / e.s, lado: V / e.s })

/** Desenha o recorte num quadrado de `lado` px e devolve em WebP (ou JPEG, onde não há WebP). */
export function recortar(img: CanvasImageSource, r: { sx: number; sy: number; lado: number }, lado = 256): string {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = lado
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, r.sx, r.sy, r.lado, r.lado, 0, 0, lado, lado)
  const webp = canvas.toDataURL('image/webp', 0.85)
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.85)
}

/** O retrato em JPEG sobre fundo branco, para o PDF da ficha (o PDF não aceita WebP). */
export async function emJpeg(dataUrl: string, lado = 256): Promise<string | null> {
  try {
    const img = new Image()
    img.src = dataUrl
    await img.decode()
    const c = document.createElement('canvas')
    c.width = c.height = lado
    const x = c.getContext('2d')!
    x.fillStyle = '#fff'; x.fillRect(0, 0, lado, lado)
    x.drawImage(img, 0, 0, lado, lado)
    return c.toDataURL('image/jpeg', 0.88)
  } catch { return null }
}

/** Miniatura quadrada (ex.: o retrato de um personagem nos destaques do perfil), pequena para caber no perfil. */
export async function miniatura(dataUrl: string, lado = 96): Promise<string | null> {
  try {
    const img = new Image()
    img.src = dataUrl
    await img.decode()
    const c = document.createElement('canvas')
    c.width = c.height = lado
    const l = Math.min(img.naturalWidth, img.naturalHeight)
    c.getContext('2d')!.drawImage(img, (img.naturalWidth - l) / 2, (img.naturalHeight - l) / 2, l, l, 0, 0, lado, lado)
    const webp = c.toDataURL('image/webp', 0.82)
    return webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/jpeg', 0.82)
  } catch { return null }
}

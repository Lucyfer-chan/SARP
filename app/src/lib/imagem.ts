// Prepara a foto do avatar (e o retrato da ficha) no próprio aparelho: recorta o centro
// em quadrado e reduz para 256×256, para subir leve (alguns KB).
export async function prepararAvatar(arquivo: File, lado = 256): Promise<string> {
  if (!arquivo.type.startsWith('image/')) throw new Error('Escolha uma imagem (JPG, PNG ou WebP).')
  const url = URL.createObjectURL(arquivo)
  try {
    const img = await new Promise<HTMLImageElement>((ok, falha) => {
      const i = new Image()
      i.onload = () => ok(i)
      i.onerror = () => falha(new Error('Não foi possível abrir essa imagem.'))
      i.src = url
    })
    const menor = Math.min(img.naturalWidth, img.naturalHeight)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = lado
    const ctx = canvas.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, (img.naturalWidth - menor) / 2, (img.naturalHeight - menor) / 2, menor, menor, 0, 0, lado, lado)
    const webp = canvas.toDataURL('image/webp', 0.85)
    return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.85)
  } finally {
    URL.revokeObjectURL(url)
  }
}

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
export async function prepararFundo(arquivo: File, maximo = 950_000): Promise<{ dataUrl: string; largura: number; altura: number }> {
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
    for (const lado of [2400, 2000, 1600, 1280, 1024, 800]) {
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

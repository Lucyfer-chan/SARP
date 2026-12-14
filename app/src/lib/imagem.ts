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

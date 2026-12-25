// Imagens no chat da mesa. O projeto não usa o Firebase Storage (ele exige o plano Blaze): cada
// imagem vai para o Firestore em base64, num cabeçalho (mesas/{mid}/anexos/{aid}) e em até 4 pedaços
// de 900.000 caracteres (…/pedacos/{0..3}), 2,5 MB por imagem no máximo.
// - GIF vai como veio (o canvas perderia a animação); acima de 2,5 MB, é recusado.
// - PNG, JPEG e WebP grandes são reduzidos (lado maior até 1600 px) e viram WebP (ou JPEG).

export const TIPOS_IMAGEM = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const
export type TipoImagem = (typeof TIPOS_IMAGEM)[number]
export const MAX_BYTES = 2.5 * 1024 * 1024          // 2.621.440: o mesmo número das regras
export const PEDACO = 900_000                       // caracteres de base64 por pedaço (< 1 MiB por documento)
export const MAX_PEDACOS = 4
export const MAX_IMAGENS = 4
export const LADO_MAXIMO = 1600                     // fotos maiores são reduzidas
/** As imagens do chat ficam guardadas este tanto; depois a manutenção diária apaga (menos as fixadas). */
export const VALIDADE_DIAS = 30
const DIA = 24 * 60 * 60 * 1000

/** Quantos dias faltam para a imagem enviada em `quando` ser apagada (0: sai na próxima manutenção). */
export function diasRestantes(quando: number, agora = Date.now()): number {
  return Math.max(0, Math.ceil((quando + VALIDADE_DIAS * DIA - agora) / DIA))
}
const MANTER_ATE = 400 * 1024                       // foto pequena e dentro do lado máximo vai como veio

/** O que a mensagem leva de cada imagem (o arquivo fica no anexo). */
export interface ImagemMensagem { id: string; tipo: TipoImagem; largura: number; altura: number }
/** Uma imagem pronta para enviar. */
export interface AnexoPronto { tipo: TipoImagem; dados: string; largura: number; altura: number; bytes: number }

export class ErroAnexo extends Error {}

export const ehTipoImagem = (t: string): t is TipoImagem => (TIPOS_IMAGEM as readonly string[]).includes(t)

/** Quantos bytes um texto em base64 representa. */
export function bytesDeBase64(b64: string): number {
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0
  return Math.floor((b64.length * 3) / 4) - pad
}

/** Corta o base64 em pedaços do tamanho que cabe num documento. */
export function dividir(b64: string, tamanho = PEDACO): string[] {
  const r: string[] = []
  for (let i = 0; i < b64.length; i += tamanho) r.push(b64.slice(i, i + tamanho))
  return r
}

/** Confere um anexo antes de gravar: tipo de imagem, tamanho e número de pedaços. */
export function conferirAnexo(a: { tipo: string; dados: string; largura: number; altura: number }): string | null {
  if (!ehTipoImagem(a.tipo)) return 'Só imagens: PNG, JPEG, WebP ou GIF.'
  if (!a.dados || !/^[A-Za-z0-9+/]+={0,2}$/.test(a.dados)) return 'A imagem veio corrompida.'
  if (bytesDeBase64(a.dados) > MAX_BYTES) return 'A imagem passa de 2,5 MB.'
  if (dividir(a.dados).length > MAX_PEDACOS) return 'A imagem passa de 2,5 MB.'
  const ok = (n: number) => Number.isInteger(n) && n > 0 && n <= 10000
  if (!ok(a.largura) || !ok(a.altura)) return 'Não deu para ler o tamanho da imagem.'
  return null
}

/** Limpa a lista de imagens de uma mensagem que veio da nuvem (no máximo 4, com os campos certos). */
export function imagensDaMensagem(v: unknown): ImagemMensagem[] {
  if (!Array.isArray(v)) return []
  return v.flatMap((x) => {
    if (!x || typeof x !== 'object') return []
    const { id, tipo, largura, altura } = x as Record<string, unknown>
    if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id) || typeof tipo !== 'string' || !ehTipoImagem(tipo)) return []
    const n = (v: unknown) => (typeof v === 'number' && v > 0 && v <= 10000 ? Math.round(v) : 1)
    return [{ id, tipo, largura: n(largura), altura: n(altura) }]
  }).slice(0, MAX_IMAGENS)
}

/** Tamanho reduzido para caber no lado máximo, sem aumentar. */
export function reduzir(w: number, h: number, lado = LADO_MAXIMO): { largura: number; altura: number } {
  const e = Math.min(1, lado / Math.max(w, h))
  return { largura: Math.max(1, Math.round(w * e)), altura: Math.max(1, Math.round(h * e)) }
}

// ---------------------------------------------------------------------------
// No navegador: ler o arquivo, reduzir a foto e montar a imagem de volta
// ---------------------------------------------------------------------------

function base64DeBlob(b: Blob): Promise<string> {
  return new Promise((ok, falha) => {
    const r = new FileReader()
    r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, ''))
    r.onerror = () => falha(new ErroAnexo('Não deu para ler a imagem.'))
    r.readAsDataURL(b)
  })
}

async function medir(b: Blob): Promise<{ largura: number; altura: number; img: ImageBitmap | HTMLImageElement }> {
  try {
    const img = await createImageBitmap(b, { imageOrientation: 'from-image' })
    return { largura: img.width, altura: img.height, img }
  } catch {
    const url = URL.createObjectURL(b)
    try {
      const img = new Image()
      await new Promise((ok, falha) => { img.onload = ok; img.onerror = falha; img.src = url })
      return { largura: img.naturalWidth, altura: img.naturalHeight, img }
    } catch { throw new ErroAnexo('Não deu para abrir a imagem.') }
    finally { URL.revokeObjectURL(url) }
  }
}

function paraBlob(c: HTMLCanvasElement, tipo: string, q: number): Promise<Blob | null> {
  return new Promise((ok) => c.toBlob(ok, tipo, q))
}

/** Prepara um arquivo para o chat: confere o tipo, mantém o GIF e reduz fotos grandes. */
export async function prepararAnexo(arquivo: File | Blob): Promise<AnexoPronto> {
  const tipo = arquivo.type
  if (!ehTipoImagem(tipo)) throw new ErroAnexo('Só imagens: PNG, JPEG, WebP ou GIF.')
  const m = await medir(arquivo)
  if (tipo === 'image/gif' || (arquivo.size <= MANTER_ATE && Math.max(m.largura, m.altura) <= LADO_MAXIMO)) {
    if (arquivo.size > MAX_BYTES) throw new ErroAnexo(tipo === 'image/gif'
      ? `O GIF tem ${(arquivo.size / 1048576).toFixed(1).replace('.', ',')} MB: o limite é 2,5 MB.`
      : 'A imagem passa de 2,5 MB.')
    return { tipo, dados: await base64DeBlob(arquivo), largura: m.largura, altura: m.altura, bytes: arquivo.size }
  }
  // foto: reduz e regrava (WebP; se o navegador não gravar WebP, JPEG; PNG com transparência fica PNG)
  const { largura, altura } = reduzir(m.largura, m.altura)
  const c = document.createElement('canvas')
  c.width = largura; c.height = altura
  c.getContext('2d')!.drawImage(m.img, 0, 0, largura, altura)
  if ('close' in m.img) m.img.close()
  for (const q of [0.85, 0.75, 0.6, 0.45]) {
    let b = await paraBlob(c, 'image/webp', q)
    if (!b || b.type !== 'image/webp') b = await paraBlob(c, tipo === 'image/png' ? 'image/png' : 'image/jpeg', q)
    if (b && b.size <= MAX_BYTES && ehTipoImagem(b.type))
      return { tipo: b.type, dados: await base64DeBlob(b), largura, altura, bytes: b.size }
  }
  throw new ErroAnexo('A imagem passa de 2,5 MB, mesmo reduzida.')
}

/** Monta a imagem de volta a partir do base64 (para mostrar no chat). */
export function blobDeBase64(b64: string, tipo: string): Blob {
  const bin = atob(b64)
  const u = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i)
  return new Blob([u], { type: tipo })
}

/** As imagens de uma transferência (colar ou arrastar), só os arquivos de imagem. */
export function imagensDe(dt: DataTransfer | null): File[] {
  if (!dt) return []
  const fs = [...(dt.files ?? [])]
  const dosItens = fs.length ? [] : [...(dt.items ?? [])].filter((i) => i.kind === 'file').map((i) => i.getAsFile()).filter((f): f is File => !!f)
  return [...fs, ...dosItens].filter((f) => f.type.startsWith('image/'))
}

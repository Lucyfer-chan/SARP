// Peças usadas por todo o servidor.
import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto'

export const DIA = 24 * 60 * 60 * 1000
export const USUARIO_VALIDO = /^[A-Za-z0-9_.-]{3,32}$/
export const EMAIL_VALIDO = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/
export const COR_VALIDA = /^#[0-9a-fA-F]{6}$/

export class ErroHttp extends Error {
  constructor(status, mensagem) { super(mensagem); this.status = status }
}

export function gerarHashSenha(senha) {
  const sal = randomBytes(16)
  const hash = scryptSync(senha, sal, 64)
  return `${sal.toString('hex')}:${hash.toString('hex')}`
}

export function conferirSenha(senha, guardada) {
  const [salHex, hashHex] = String(guardada).split(':')
  if (!salHex || !hashHex) return false
  const esperado = Buffer.from(hashHex, 'hex')
  const obtido = scryptSync(String(senha), Buffer.from(salHex, 'hex'), esperado.length)
  return timingSafeEqual(esperado, obtido)
}

export const sha256 = (t) => createHash('sha256').update(t).digest('hex')

/** Código de 6 números para e-mail (confirmação, recuperar senha). */
export const codigoNumerico = () => String(randomInt(0, 1_000_000)).padStart(6, '0')

export function validarSenhaNova(senha) {
  if (String(senha ?? '').length < 6) throw new ErroHttp(400, 'A senha precisa ter pelo menos 6 caracteres.')
  if (String(senha).length > 200) throw new ErroHttp(400, 'Senha longa demais.')
}

/** Nome do aparelho a partir do que o app informa e do navegador. */
export function nomeAparelho(informado, userAgent = '') {
  const ua = String(userAgent)
  const sistema = /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iOS'
    : /Windows/i.test(ua) ? 'Windows' : /Mac OS/i.test(ua) ? 'macOS' : /Linux/i.test(ua) ? 'Linux' : ''
  const navegador = /Firefox\//.test(ua) ? 'Firefox' : /Edg\//.test(ua) ? 'Edge'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : ''
  if (informado === 'android') return 'App Android'
  if (informado === 'desktop') return `Programa${sistema ? ` (${sistema})` : ''}`
  return [navegador || 'Navegador', sistema && `no ${sistema}`].filter(Boolean).join(' ') || 'Aparelho desconhecido'
}

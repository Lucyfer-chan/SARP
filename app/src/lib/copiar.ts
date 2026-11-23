// Copiar texto para a área de transferência.
// navigator.clipboard só existe em HTTPS ou localhost; pela rede de casa (http://192.168…)
// ele não está disponível, então usamos o método antigo (textarea + execCommand).
export async function copiarTexto(texto: string): Promise<boolean> {
  if (window.isSecureContext && navigator.clipboard) {
    try { await navigator.clipboard.writeText(texto); return true } catch { /* tenta o método antigo */ }
  }
  const area = document.createElement('textarea')
  area.value = texto
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.top = '0'
  area.style.opacity = '0'
  document.body.appendChild(area)
  area.focus()
  area.select()
  area.setSelectionRange(0, texto.length) // iOS
  let ok = false
  try { ok = document.execCommand('copy') } catch { ok = false }
  area.remove()
  return ok
}

/** Seleciona o conteúdo de um elemento, para a pessoa copiar à mão. */
export function selecionar(el: Element | null) {
  if (!el) return
  const sel = window.getSelection()
  const r = document.createRange()
  r.selectNodeContents(el)
  sel?.removeAllRanges()
  sel?.addRange(r)
}

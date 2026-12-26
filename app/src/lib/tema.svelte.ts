// Tema do app: claro, escuro ou automático (segue o sistema). A escolha fica no aparelho; a raiz
// da página recebe data-tema="claro" ou "escuro", que o app.css usa. O index.html aplica a
// escolha antes de o app carregar, para a página não piscar branca ao abrir no escuro.
export type Tema = 'auto' | 'claro' | 'escuro'
export const NOME_TEMA: Record<Tema, string> = { auto: 'automático', claro: 'claro', escuro: 'escuro' }
/** O botão do menu passa por estes, nesta ordem. */
export const proximoTema = (t: Tema): Tema => (t === 'auto' ? 'claro' : t === 'claro' ? 'escuro' : 'auto')
const CHAVE = 'sarp-tema'
const COR_BARRA = { claro: '#1b2430', escuro: '#17191c' }

function ler(): Tema {
  try {
    const t = localStorage.getItem(CHAVE)
    return t === 'claro' || t === 'escuro' ? t : 'auto'
  } catch { return 'auto' }
}

const sistemaEscuro = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null

export const tema = $state({ escolha: ler() as Tema })

/** O tema que vale agora (o automático vira claro ou escuro). */
export const temaAtual = (): 'claro' | 'escuro' =>
  tema.escolha === 'auto' ? (sistemaEscuro?.matches ? 'escuro' : 'claro') : tema.escolha

export function aplicarTema() {
  const t = temaAtual()
  document.documentElement.dataset.tema = t
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', COR_BARRA[t])
}

export function escolherTema(t: Tema) {
  tema.escolha = t
  try { if (t === 'auto') localStorage.removeItem(CHAVE); else localStorage.setItem(CHAVE, t) } catch { /* sem armazenamento */ }
  aplicarTema()
}

// no automático, acompanha quando o sistema muda de claro para escuro (e o contrário)
sistemaEscuro?.addEventListener('change', () => { if (tema.escolha === 'auto') aplicarTema() })

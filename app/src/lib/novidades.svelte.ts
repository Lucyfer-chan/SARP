// Novidades: lê o app/NOVIDADES.md (uma seção por versão) para a página Novidades e o ponto no menu.
//
//   ## 0.14.0 — 24/12/2026
//   Uma frase que resume a versão.
//
//   - **Assunto:** o que mudou.
//
// No texto, só **negrito** e `código`.
import texto from '../../NOVIDADES.md?raw'

export interface Versao { versao: string; data: string; resumo: string; itens: string[] }

/** Lê as seções de versão do Markdown. O que vem antes da primeira (título, comentário) fica de fora. */
export function lerNovidades(md: string): Versao[] {
  const versoes: Versao[] = []
  let atual: Versao | null = null
  let item: string[] | null = null
  const fecharItem = () => { if (atual && item) atual.itens.push(item.join(' ').trim()); item = null }
  const semComentarios = md.replace(/<!--[\s\S]*?-->/g, '')
  for (const linha of semComentarios.split(/\r?\n/)) {
    const cab = /^##\s+(\d+\.\d+\.\d+)\s*(?:[—–-]\s*(.+))?$/.exec(linha.trim())
    if (cab) {
      fecharItem()
      atual = { versao: cab[1], data: (cab[2] ?? '').trim(), resumo: '', itens: [] }
      versoes.push(atual)
      continue
    }
    if (!atual) continue
    const marca = /^\s*[-*]\s+(.*)$/.exec(linha)
    if (marca) { fecharItem(); item = [marca[1]]; continue }
    if (!linha.trim()) { fecharItem(); continue }
    if (item) item.push(linha.trim())                      // continuação do item (linha quebrada)
    else atual.resumo = `${atual.resumo} ${linha.trim()}`.trim()
  }
  fecharItem()
  return versoes
}

const escapar = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** O texto de um item em HTML seguro: escapa tudo e só depois põe <strong> e <code>. */
export function emHtml(s: string): string {
  return escapar(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
}

/** Compara versões "1.2.3": negativo se a < b. */
export function compararVersoes(a: string, b: string): number {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0)
  return 0
}

export const novidades: Versao[] = lerNovidades(texto)

// ---- o que este aparelho já viu ----
const CHAVE = 'sarp-novidades-vistas'
function lerVista(): string | null { try { return localStorage.getItem(CHAVE) } catch { return null } }

/** Há novidade que o aparelho ainda não viu? Num aparelho novo, nada é "não visto": começa da versão atual. */
export const vistas = $state({ ate: lerVista() })
export function temNovidade(): boolean {
  const topo = novidades[0]?.versao
  return !!topo && !!vistas.ate && compararVersoes(topo, vistas.ate) > 0
}
export function marcarVistas() {
  const topo = novidades[0]?.versao
  if (!topo) return
  vistas.ate = topo
  try { localStorage.setItem(CHAVE, topo) } catch { /* sem armazenamento: o ponto volta na próxima vez */ }
}

// primeira vez neste aparelho: a versão atual já conta como vista (sem ponto no menu de quem acabou de chegar)
if (vistas.ate === null && typeof window !== 'undefined') marcarVistas()

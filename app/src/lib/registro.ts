// Registro da sessão: as rolagens e as falas da mesa num texto só, para virar uma nota do diário.
import type { Mensagem, Rolagem } from './estado.svelte'

export interface OpcoesRegistro {
  /** o nome que aparece para cada usuário (o da conta, se não houver) */
  nome: (usuario: string) => string
  /** pôr as rolagens secretas do mestre (só numa nota privada) */
  secretas: boolean
  /** pôr também o off topic */
  offTopic: boolean
}

export const LIMITE_TEXTO = 50000      // o mesmo das regras das notas

const hora = (t: number) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
const dia = (t: number) => new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })

/** Uma rolagem em uma linha, do jeito que aparece no chat. */
export function linhaDaRolagem(r: Rolagem, nome: (u: string) => string): string {
  const quem = r.personagem && r.personagem !== nome(r.usuario ?? '') ? `${r.personagem} (${nome(r.usuario ?? '')})` : nome(r.usuario ?? '')
  const segredo = r.secreta ? '[secreta] ' : ''
  if (r.modo === 'livre') return `${segredo}${quem} rolou ${r.teste}: ${r.escolhido}${r.detalhe ? ` (${r.detalhe})` : ''}`
  if (r.modo === 'local') return `${segredo}${quem} rolou o local do golpe: ${r.grauNome || r.escolhido}`
  const modo = r.modo === 'vantagem' ? ', com vantagem' : r.modo === 'desvantagem' ? ', com desvantagem' : ''
  const dados = r.dados?.length > 1 ? ` (${r.dados.join(' e ')})` : ''
  return `${segredo}${quem} rolou ${r.teste} (nível ${r.nivel}${modo}): ${r.escolhido}${dados}, ${r.grauNome || r.grau}${r.dano ? `, ${r.dano}` : ''}`
}

/** O texto do registro, em ordem de hora, com o dia separando quando a sessão passa da meia-noite. */
export function montarRegistro(rolagens: Rolagem[], mensagens: Mensagem[], o: OpcoesRegistro): { texto: string; itens: number; cortado: boolean } {
  type Item = { quando: number; texto: string }
  const itens: Item[] = [
    ...rolagens.filter((r) => o.secretas || !r.secreta).map((r) => ({ quando: r.quando ?? 0, texto: linhaDaRolagem(r, o.nome) })),
    ...mensagens.filter((m) => m.canal === 'mesa' || o.offTopic).map((m) => {
      const imgs = m.imagens?.length ? `[${m.imagens.length === 1 ? '1 imagem' : `${m.imagens.length} imagens`}]` : ''
      const canal = m.canal === 'off' ? '(off) ' : ''
      return { quando: m.quando, texto: `${canal}${o.nome(m.usuario)}: ${[m.texto.trim(), imgs].filter(Boolean).join(' ')}` }
    }),
  ].sort((a, b) => a.quando - b.quando)
  if (!itens.length) return { texto: '', itens: 0, cortado: false }
  const linhas: string[] = []
  let diaAtual = ''
  for (const i of itens) {
    const d = dia(i.quando)
    if (d !== diaAtual) { if (linhas.length) linhas.push(''); linhas.push(`— ${d} —`); diaAtual = d }
    linhas.push(`${hora(i.quando)}  ${i.texto}`)
  }
  let texto = linhas.join('\n')
  let cortado = false
  if (texto.length > LIMITE_TEXTO) {
    const aviso = '\n\n(O registro passou do tamanho de uma nota e foi cortado aqui. Gere outro a partir daqui.)'
    texto = texto.slice(0, LIMITE_TEXTO - aviso.length)
    texto = texto.slice(0, texto.lastIndexOf('\n')) + aviso
    cortado = true
  }
  return { texto, itens: itens.length, cortado }
}

export function tituloDoRegistro(inicio: number): string {
  return `Registro da sessão de ${dia(inicio)}`
}

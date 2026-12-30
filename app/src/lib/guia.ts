// O guia de criação de personagem: a ficha passo a passo, com o que fazer em cada passo e o
// trecho do livro de regras ao lado. Cada passo mostra uma aba da ficha (as mesmas telas do
// editor) e diz o que ainda falta.
import type { FichaCalc } from './motor/ficha'
import type { Ficha, Sistema } from './motor/tipos'

export interface Passo {
  id: string
  /** a aba da ficha que o passo mostra */
  aba: 'personagem' | 'atributos' | 'pericias' | 'itens' | 'pronto'
  titulo: string
  /** o que fazer, em poucas frases */
  explicacao: string[]
  /** caminhos de títulos no livro do sistema e, se nenhum existir lá, no Manuel */
  noCenario: string[]
  noManuel: string[]
}

export const PASSOS: Passo[] = [
  {
    id: 'personagem', aba: 'personagem', titulo: 'Quem é o personagem',
    explicacao: [
      'Comece pelo nome e por uma ideia: quem é, o que faz, o que quer.',
      'Depois escolha a origem, de cima para baixo. Cada parte (a espécie ou origem, a cultura, a posição na sociedade) dá bônus e traços. Quando uma delas pede uma decisão, ela aparece em Escolhas, com a marca "faltam".',
      'Não precisa decidir tudo agora: dá para voltar a este passo a qualquer hora.',
    ],
    noCenario: ['Criação de personagem>O conceito', 'Criação de personagem>Origem', 'Criação de personagem>Geração',
      'Criação de personagem>A origem', 'Criação de personagem>Classe', 'Criação de personagem>Coalizão',
      'Criação de personagem>Disciplinas', 'Criação de personagem>Qualidades'],
    noManuel: ['A origem, em camadas', 'Traços'],
  },
  {
    id: 'atributos', aba: 'atributos', titulo: 'Atributos',
    explicacao: [
      'Os atributos dizem o que o corpo e a cabeça do personagem fazem bem: força, agilidade, inteligência e os outros.',
      'Distribua os pontos na coluna do valor. A conta de cima mostra quantos pontos já foram e o máximo de cada um. Os bônus da origem entram sozinhos no total.',
      'Na dúvida, ponha mais pontos no que combina com a ideia do personagem e não deixe nenhum muito baixo.',
    ],
    noCenario: ['Criação de personagem>Atributos'],
    noManuel: ['Preenchendo a ficha de personagem>Atributos', 'Atributos'],
  },
  {
    id: 'pericias', aba: 'pericias', titulo: 'Perícias',
    explicacao: [
      'As perícias são o que o personagem aprendeu: lutar, dirigir, convencer, investigar.',
      'Todas começam com o valor inicial. Distribua os pontos nas que combinam com a história dele; a conta de cima mostra quantos faltam.',
    ],
    noCenario: ['Criação de personagem>Perícias'],
    noManuel: ['Preenchendo a ficha de personagem>Perícias', 'Perícias'],
  },
  {
    id: 'itens', aba: 'itens', titulo: 'Equipamento',
    explicacao: [
      'Escolha o que o personagem carrega: armas, armadura e o resto. As armas aparecem prontas na aba Combate.',
      'Este passo pode ficar para depois: o mestre costuma dizer o que vale na primeira sessão.',
    ],
    noCenario: ['Criação de personagem>Equipamento', 'Equipamento'],
    noManuel: [],
  },
  {
    id: 'pronto', aba: 'pronto', titulo: 'Pronto para jogar',
    explicacao: [
      'Aqui fica o que ainda falta na ficha. Quando a lista estiver vazia, o personagem está pronto.',
      'Para jogar, toque no total de um atributo ou de uma perícia: o app rola o d20 e diz o grau do resultado na Tabela de Acerto.',
    ],
    noCenario: ['Criação de personagem>Os toques finais', 'Criação de personagem>Os contadores'],
    noManuel: ['Mecânicas básicas', 'Tabela de Acerto'],
  },
]

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

/** O que ainda falta (ou passou do limite) em cada passo. */
export function pendencias(passo: Passo['id'], s: Sistema, f: Ficha, c: FichaCalc): string[] {
  const r: string[] = []
  const cr = c.criacao
  if (passo === 'personagem' || passo === 'pronto') {
    const nome = f.ficha.nome?.trim()
    if (!nome || nome === 'Novo personagem') r.push('Falta o nome.')
    if (s.especies?.length && !c.especie) r.push('Falta escolher a origem.')
    if (c.origem.pendentes) r.push(`Faltam ${plural(c.origem.pendentes, 'escolha', 'escolhas')} da origem.`)
  }
  if (passo === 'atributos' || passo === 'pronto') {
    if (cr.compra) {
      const resto = cr.compra.pontos - cr.compra.gastos
      if (resto > 0) r.push(`Faltam ${plural(resto, 'ponto', 'pontos')} de atributo.`)
      if (resto < 0) r.push(`Os atributos passaram ${plural(-resto, 'ponto', 'pontos')} do limite.`)
    }
    for (const a of cr.avisos) if (c.atributos.some((l) => a.startsWith(l.nome + ':'))) r.push(a)
  }
  if (passo === 'pericias' || passo === 'pronto') {
    const resto = cr.pontosPericias - cr.periciasGastos
    if (resto > 0) r.push(`Faltam ${plural(resto, 'ponto', 'pontos')} de perícia.`)
    if (resto < 0) r.push(`As perícias passaram ${plural(-resto, 'ponto', 'pontos')} do limite.`)
    for (const a of cr.avisos) if (c.pericias.some((l) => a.startsWith(l.nome + ':'))) r.push(a)
  }
  if ((passo === 'itens' || passo === 'pronto') && s.moedas?.inicial && f.inicio?.itens && !f.inicio.dinheiro)
    r.push('Falta rolar o dinheiro inicial, em Itens, Começo do personagem.')
  if (passo === 'pronto') r.push(...c.erros)
  return r
}

export const passoDaRota = (aba: string): number | null => {
  const m = /^guia-(\d)$/.exec(aba)
  if (!m) return null
  const n = Number(m[1])
  return n >= 1 && n <= PASSOS.length ? n : 1
}

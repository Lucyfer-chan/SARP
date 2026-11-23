// Tipos do SARP 2. Espelham o formato dos pacotes YAML (ver LEIAME.md).

export interface MetaPacote {
  id: string
  nome: string
  versao?: string
  tipo: 'core' | 'modulo' | 'cenario'
  herda?: string
  requer?: string
  modulos?: string[]
}

/** Um pacote como está no arquivo YAML. */
export type Pacote = { pacote: MetaPacote } & Record<string, unknown>

export interface Grau { id: string; nome: string; multiplicador: number }
export interface Faixa {
  de: number; ate: number; catastrofica_ate: number
  parcial: number; moderado: number; sucesso: number; excepcional: number; critico: number
}
export interface Atributo { id: string; sigla: string; nome: string; grupo: string }
export interface Pericia { id: string; nome: string; grupo: string }
export interface Derivado { id: string; nome: string; formula: string }
export interface Membro {
  id: string; nome: string; fator: number; localizacao: number[]
  ao_zerar?: string; ao_destruir?: string
}
export interface Anatomia { id: string; nome: string; dado_localizacao: string; membros: Membro[] }
export interface Acao { id: string; nome: string; custo: number | 'arma'; custo_desarmado?: number }
export interface TipoDano { id: string; nome: string }
export interface Item {
  id: string; nome: string; tipo?: string
  peso_kg?: number; raridade?: string; descricao?: string
  mod_dano?: number; tipo_dano?: string; energia?: number
  alcance_m?: number; alcance_efetivo_m?: number; alcance_maximo_m?: number
  cartucho?: number; disparos_por_turno?: number; energia_recarga?: number
  mod_agilidade?: number; durabilidade?: number; membros?: string[]
  resistencia?: Record<string, number>
  [campo: string]: unknown
}
export interface Subespecie { id: string; nome: string; bonus?: Record<string, number> }
export interface Especie extends Subespecie {
  tiefling?: boolean
  pontos_especie?: number
  subespecies?: Subespecie[]
}

/** Sistema completo: Core + módulos + cenário, já mesclados. */
export interface Sistema {
  pacote: MetaPacote
  graus: Grau[]
  teste: { dado: string; nivel_minimo: number; nivel_maximo: number }
  tabela_acerto: { faixas: Faixa[] }
  atributos: Atributo[]
  atributo_valor_inicial?: number
  pericias: Pericia[]
  pericia_valor_inicial?: number
  derivados: Derivado[]
  anatomias: Anatomia[]
  acoes: Acao[]
  tipos_dano: TipoDano[]
  dano: { base_por_mod: number }
  criacao: {
    pontos_especie: number
    atributos: { maximo_na_criacao: number }
    pericias: { pontos: number; maximo_na_criacao: number }
  }
  esquema_itens: Record<string, string[]>
  especies?: Especie[]
  povos?: string[]
  itens?: Item[]
  moedas?: { nome?: string; unidades: string[] }
  raridades?: string[]
  [chave: string]: unknown
}

export interface Bonus { alvo: string; valor: number; origem?: string }
export interface ItemEquipado {
  item: string
  equipado?: boolean
  quantidade?: number
  guardado?: boolean   // fora do corpo (baú, carroça, casa): não pesa na carga
  nota?: string
}

/** Ficha de personagem — mesmo formato do arquivo fichas/*.yaml. */
export interface Ficha {
  ficha: {
    sistema: string
    nome: string
    especie?: string
    subespecie?: string
    tiefling?: boolean
    anatomia?: string
    povo?: string
    idade?: string
    altura?: number
    pele?: string
    olhos?: string
    cabelo?: string
    mesa?: string       // id da mesa no servidor, se a ficha estiver numa
  }
  atributos: Record<string, number>
  bonus?: Bonus[]
  pericias?: Record<string, number>
  equipamento?: ItemEquipado[]
  itens_proprios?: Item[]          // itens criados só nesta ficha
  dinheiro?: Record<string, number> // quantidade por unidade de moeda
  estado?: {
    dano?: Record<string, number>
    agravado?: Record<string, number>
    energia_gasta?: number
  }
  anotacoes?: string
}

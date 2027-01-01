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
export interface Pericia { id: string; nome: string; grupo: string; atributos?: string[] }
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
  preco?: number              // na moeda do cenário; sem ele, o item não se compra nem se vende
  peso_kg?: number; raridade?: string; descricao?: string
  mod_dano?: number; tipo_dano?: string; energia?: number
  alcance_m?: number; alcance_efetivo_m?: number; alcance_maximo_m?: number
  cartucho?: number; disparos_por_turno?: number; energia_recarga?: number
  mod_agilidade?: number      // legado: no Core 1.7 a armadura tira Mobilidade, não Agilidade
  durabilidade?: number; membros?: string[]
  resistencia?: Record<string, number>
  classe?: string             // armadura: leve, media, pesada (limita quanto absorve de cada golpe)
  mobilidade?: number         // armadura/escudo: −5 por ponto em Esquiva, Acrobacia, Furtividade, Atletismo
  proficiencia?: string       // arma ou item que exige esta proficiência (sem ela: Desvantagem)
  ignora_mp?: boolean         // arma de mecanismo (besta, arma de fogo): o MP não limita o Mod
  mp_minimo?: number          // arma de mecanismo: abaixo deste MP, o coice dá Desvantagem (se o cenário usar coice)
  sem_fadiga?: boolean        // implante, exoesqueleto motorizado: não pesa na carga nem na Fadiga
  mp_bonus?: number           // equipado, soma ao Modificador de Porte
  /** implante: membros a mais, com Durabilidade própria, cada um preso a um membro da anatomia */
  traz_membros?: { id: string; nome: string; durabilidade: number; junto: string }[]
  /** implante: troca membros da anatomia; "escolher": quantos deles (sem isto, todos) */
  troca_membro?: { durabilidade: number; membros: string[]; escolher?: number }
  /** implante: tira isto de cada golpe do tipo, em todos os membros, depois da armadura (sem teto nem desgaste) */
  reducao?: Record<string, number>
  /** armadura que também cobre os membros a mais dos implantes */
  cobre_membros_extras?: boolean
  [campo: string]: unknown
}
/**
 * Uma escolha que o jogador faz na criação: "+2 em um atributo físico",
 * "+5 em uma perícia entre X e Y", "uma língua a mais", "um traço".
 * opcoes vazia = qualquer um; para atributos, pode ser o nome de um grupo (fisico).
 * tipo beneficio: opcoes com prefixo "traco:" ou "pericia:".
 */
export interface Escolha {
  id: string
  nome?: string
  tipo: 'atributo' | 'pericia' | 'lingua' | 'traco' | 'beneficio' | 'proficiencia'
  valor?: number         // quanto soma (atributo/perícia)
  quantidade?: number    // quantas opções diferentes escolher (padrão 1)
  opcoes?: string[]
  /** escolha que não precisa ser feita (não conta como pendente) */
  opcional?: boolean
  /** ids de traços que deixam de valer quando esta escolha é feita (ex.: trocar o traço da posição) */
  substitui?: string[]
}

/** O que uma camada de origem dá (espécie, cultura, posição, traço…). */
export interface Concessao {
  bonus?: Record<string, number>     // atributos
  pericias?: Record<string, number>  // bônus em perícias
  tracos?: string[]
  linguas?: string[]
  escolhas?: Escolha[]
  membros_extra?: Membro[]           // ex.: cauda
  proficiencias?: string[]           // ex.: armadura_media, espadas
  /** pontos para o jogador distribuir entre estas perícias (cultura, antecedente);
   *  livres: quantos deles podem ir para qualquer perícia */
  pontos_pericia?: PontosPericia
  /** poderes que esta camada libera por caminho restrito (ex.: {dom: [zourgia, fitourgia]}; "*" = qualquer) */
  poderes_caminho?: Record<string, string[]>
  /** pontos a mais para comprar traços (soma ao total geral de regras_tracos) */
  pontos_tracos?: number
  /** nível mínimo de traços compráveis (ex.: a Classe pede {recursos: 3}); em níveis, não em custo */
  tracos_minimos?: Record<string, number>
  /** itens com que quem é desta origem começa (só nas camadas da origem, não nos traços) */
  itens?: ItemInicial[]
  /** quanto esta camada soma à BASE do dinheiro inicial (moedas.inicial) */
  dinheiro?: number
}
/** Um item do começo: um id, ou "um_de" para o jogador escolher (ex.: a arma simples do kit). */
export interface ItemInicial { item?: string; um_de?: string[]; quantidade?: number; equipado?: boolean }
/** A conta do dinheiro inicial. Variáveis: BASE (soma do "dinheiro" das camadas), DADO e cada traço, com o id em maiúsculas. */
export interface DinheiroInicial {
  dado: string                         // ex.: 1d10
  formula: string                      // ex.: "BASE + DADO * 1000 * RECURSOS"
  /** traço → valor por nível; o primeiro é o de quem não tem o traço */
  tracos?: Record<string, number[]>
  moeda?: string                       // uma das unidades; sem isto, a primeira
}
/** Conjunto de itens com preço fechado, comprado na aba Itens. */
export interface KitPronto { id: string; nome: string; preco: number; itens: ItemInicial[]; descricao?: string; moeda?: string }
export interface GrupoTracos { id: string; nome: string; categorias: string[]; pontos: number; maximo_negativos?: number }
export interface PontosPericia { pontos: number; pericias: string[]; livres?: number }

export interface Traco extends Concessao {
  id: string; nome: string; descricao?: string; a_definir?: boolean
  /** traço comprável: custo em pontos (negativo = Defeito, dá pontos); [mín, máx] se varia */
  custo?: number | [number, number]
  /** custo acumulado de cada nível (ex.: [1, 2, 3, 4, 6]): a ficha grava o custo, e só esses valores valem */
  custos_por_nivel?: number[]
  categoria?: string
  requisito?: string
  /** só para estas origens (ids de espécie ou cultura); vazio = qualquer uma */
  de?: string[]
  /** proibido para estas origens */
  exceto?: string[]
  /** bônus que só vale sob a condição da descrição: o app mostra ao lado da perícia */
  condicional?: Record<string, number>
  /**
   * muda o descanso: multiplicador da cura (0,5 metade, 0 nada; sem ele, 1); salvo_se: ressalva que
   * o jogador marca (anula o multiplicador); contadores: somam aos da regra da origem ao despertar
   */
  descanso?: { multiplicador?: number; salvo_se?: string; contadores?: Record<string, number> }
  /**
   * muda o custo dos implantes (ver Sistema.implantes): custo = quanto cada implante prende (Rejeição
   * Violenta: 2; vale o maior entre os traços); ancorados = quantos implantes deixam de prender (Implante
   * Ancorado: 1, por compra)
   */
  implantes?: { custo?: number; ancorados?: number }
}

/**
 * Como a origem recupera a vida no descanso (Combate → Saúde → Descansar). Vale a da
 * subespécie, senão a da espécie, senão a do sistema. O dano agravado só sara com "agravado".
 *  - por_hora: cada hora cura "formula" pontos em cada parte do corpo (Core: VIDA);
 *  - completo: um descanso cura todo o dano comum; com "condicao", só se o jogador marcar;
 *  - recarga: as horas não curam nada (ex.: um corpo mecânico).
 */
export interface RegraDescanso {
  modo: 'por_hora' | 'completo' | 'recarga'
  formula?: string
  condicao?: string
  /** modo completo: quanto cada descanso tira do dano agravado de cada membro (ex.: "VIG * 5"); membro destruído não volta */
  agravado?: string | number
  /** quantas horas fazem um descanso completo: abaixo disso, os contadores "max" não voltam */
  horas?: number
  /** ao despertar: soma no contador (ex.: {fome: 1}), ou "max" para devolvê-lo ao máximo (ex.: {vontade: max}) */
  contadores?: Record<string, number | 'max'>
  descricao?: string
}
export interface Lingua { id: string; nome: string; escrita?: string; descricao?: string }

export interface Subespecie extends Concessao {
  id: string; nome: string; descricao?: string
  /** gerações que esta origem pode ter (ex.: mortais só a 7ª); vazio = todas */
  geracoes?: number[]
  /** cultura de origem: a ficha a preenche ao escolher a subespécie (ou a espécie sem subespécie) */
  cultura?: string
  /** como esta origem cura no descanso (senão, a da espécie ou a do sistema) */
  descanso?: RegraDescanso
}
export interface Variante extends Concessao { id: string; nome: string; descricao?: string }
export interface Especie extends Subespecie {
  tiefling?: boolean        // legado: use variantes
  pontos_especie?: number
  subespecies?: Subespecie[]
  variantes?: Variante[]    // ex.: caudato
  idade?: string
  tamanho?: string
}

/** Condição de um membro zerado ou destruído. "como": a condição do Core com que ela se parece, para o
 *  estado geral e o simulador (ex.: torpor breve, como inconsciente). */
export interface Condicao { id: string; nome: string; descricao?: string; como?: string }

export interface OpcaoCultura extends Concessao {
  id: string; nome: string; descricao?: string
  /** os outros jogadores não veem que ela foi escolhida (ex.: um infiltrado): só o dono da ficha e o Mestre */
  secreta?: boolean
}
export interface Cultura extends Concessao {
  id: string; nome: string; descricao?: string
  letramento?: string; religiao?: string; lacuna?: string
  opcoes?: OpcaoCultura[]   // escolha interna (ex.: orc da estepe ou da cidade)
}
export interface Posicao extends Concessao {
  id: string; nome: string; descricao?: string
  recursos?: string; contatos?: string; onde?: string; letramento?: string
}

/** Teste a mais depois de usar um poder (ex.: o preço do prodígio). */
export interface TesteExtra {
  pericia: string        // perícia do teste
  falha: string          // o que acontece na falha; {fórmula} vira número (ex.: "{VIDA * 5} de dano agravado")
}
/** Regras de um nível que valem para todos os poderes (regras_poderes.niveis). */
export interface RegraNivelPoder {
  energia?: number
  grau_minimo?: string   // id do grau (parcial, moderado…): abaixo dele, o poder falha
  teste_extra?: TesteExtra
}
/** Caminho pelo qual se tem um poder; cada um testa com uma perícia (ex.: dom → Convicção). */
export interface CaminhoPoder {
  id: string; nome: string; pericia: string; descricao?: string
  /** só quem tem um destes traços pode ter poderes por este caminho */
  exige_traco?: string[]
  /** só aceita os poderes que alguma camada da origem liberou (poderes_caminho) */
  restrito?: boolean
}

/** Um nível de um poder (ex.: Disciplina nível 3). */
export interface NivelPoder extends RegraNivelPoder {
  nivel: number; nome: string; efeito?: string
  /** quanto o uso muda cada contador (ex.: {fome: 1}) */
  contadores?: Record<string, number>
}
/** Poder com níveis (Disciplina, escola de magia…). */
export interface Poder {
  id: string; nome: string; tipo?: string; descricao?: string
  /** quem pode ter sem restrição (ids de espécie/clã); vazio = qualquer um */
  de?: string[]
  /** true: só quem está em "de" pode ter */
  exclusivo?: boolean
  pericia?: string             // perícia ligada (sem caminhos)
  caminhos?: string[]          // caminhos aceitos (ids de regras_poderes.caminhos); vazio = todos
  bonus_por_nivel?: number     // bônus na perícia ligada por nível (padrão 5)
  fadiga_mult?: number         // multiplica a Fadiga de quem tem o poder (ex.: 0.5)
  /** origens que também podem ter este poder, além das de regras_poderes.origens (ex.: carniçal) */
  origens?: string[]
  niveis: NivelPoder[]
}
export interface PoderNaFicha { nivel: number; caminho?: string }
/** Lê o poder da ficha nos dois formatos (número ou {nivel, caminho}). */
export function poderDaFicha(v: number | PoderNaFicha | undefined): PoderNaFicha {
  if (v === undefined || v === null) return { nivel: 0 }
  return typeof v === 'number' ? { nivel: v } : { nivel: Number(v.nivel) || 0, caminho: v.caminho }
}

/** Valor que muda durante o jogo (Fome, Virtude…). min/max/inicial: número ou fórmula. */
export interface Contador {
  id: string; nome: string; descricao?: string
  min?: number | string; max?: number | string; inicial?: number | string
  /** estados por valor: o nome (ex.: {0: Saciado, 5: Voraz}) ou {nome, efeito, nivel_maximo_poderes} */
  estados?: Record<string, string | EstadoContador>
  /** só existe para estas origens (ids de espécie ou subespécie); fora delas some e vale 0 nas fórmulas */
  de?: string[]
}
export interface EstadoContador {
  nome: string
  efeito?: string                  // o que o estado faz (aparece ao lado do contador)
  nivel_maximo_poderes?: number    // neste estado, poderes só até este nível
}
/** Teste definido pelo pacote (ex.: Teste contra a Besta). */
export interface TestePacote {
  id: string; nome: string; descricao?: string
  de?: string[]                    // só para estas origens (espécie ou subespécie)
  nivel: string | number           // fórmula do nível do teste
  falha_se?: string                // na falha, o texto_falha só aparece se esta fórmula der verdadeiro (≠ 0)
  texto_falha?: string             // aceita {fórmula}
}

/** Um nível de geração: o que não estiver aqui segue o pacote (criacao, regras_tracos). */
export interface NivelGeracao {
  valor: number; nome: string; descricao?: string
  pontos_atributos?: number     // pontos do método de compra
  maximo_atributo?: number      // máximo de atributo (base + pontos, antes dos bônus da origem), na criação e depois
  pontos_pericias?: number
  maximo_pericia?: number       // máximo de pontos numa perícia na criação
  pontos_tracos?: number        // troca regras_tracos.pontos
  grupos?: Record<string, number> // troca os pontos de cada grupo de traços (ex.: {antecedentes: 9})
  niveis_poderes?: number       // níveis de poder a mais, de graça, acima dos níveis iniciais
}

/** Uma fonte de cor (metal, composto ou mineral) da dieta que colore as escamas. */
export interface FonteCor {
  id: string; fonte: string; forma?: string; cor: string
  toxicidade: string            // um dos "niveis"
  efeito?: string               // efeito colateral na falha do teste
  permanente?: boolean          // a cor não sai na muda
  furta_cor?: boolean; brilho?: boolean; comum?: boolean
}
/** Regras da cor das escamas (Aerthe, draconianos): dieta, cor e toxicidade. */
export interface RegrasCores {
  nome?: string
  especies?: string[]           // quem tem o campo; vazio = todos
  pericia: string               // perícia do teste de toxicidade
  niveis: string[]              // do menos ao mais tóxico
  testes: Record<string, string> // nível → grau mínimo do teste
  reducao?: Record<string, number> // traço → quantos níveis a toxicidade cai
  sem_escolha?: string
  fontes: FonteCor[]
}

/** Sistema completo: Core + módulos + cenário, já mesclados. */
// ---------------------------------------------------------------------------
// Assets: o que o pacote traz pronto para as mesas, separado por tipo (hoje, NPCs; depois, mapas).
// Não passam de pai para filho (o NPC do Core não aparece no Aerthe); os módulos do pacote somam
// os deles. O resolver marca em cada um o pacote de onde veio (origem).
// ---------------------------------------------------------------------------
/** Um NPC pronto do cenário: a ficha inteira (como em fichas/*.yaml, sem 'sistema') e como achá-lo. */
export interface NpcDoCenario {
  id: string
  /** como ele aparece na lista do Mestre (ex.: "Líder da Casa Drakul") */
  papel?: string
  /** para agrupar e filtrar a lista (ex.: "Casa Drakul") */
  grupo?: string
  ficha: Omit<Ficha, 'ficha'> & { ficha: Omit<Ficha['ficha'], 'sistema'> & { sistema?: string } }
  /** pacote de onde veio (o resolver preenche) */
  origem?: string
}
export interface Assets {
  npcs?: NpcDoCenario[]
}

export interface Sistema {
  pacote: MetaPacote
  /** os assets do pacote e dos módulos dele (não os do pai) */
  assets?: Assets
  graus: Grau[]
  teste: { dado: string; nivel_minimo: number; nivel_maximo: number }
  tabela_acerto: { faixas: Faixa[] }
  atributos: Atributo[]
  atributo_valor_inicial?: number
  /** papel do Core → sigla do atributo (ex.: vida: VIG) */
  papeis?: Record<string, string>
  pericias: Pericia[]
  pericia_valor_inicial?: number
  /** a cura do descanso que vale quando a origem não define outra */
  descanso?: RegraDescanso
  /** implantes: seção própria na ficha e, para algumas origens, um contador preso */
  implantes?: RegrasImplantes
  condicoes?: Condicao[]
  /** o que acontece ao zerar ou destruir um membro, para algumas origens (o resto segue a anatomia) */
  membros_por_origem?: { de: string[]; membros: Record<string, { ao_zerar?: string; ao_destruir?: string }> }[]
  /** membros de implante (motor/membros.ts): como se consertam */
  membros_implante?: {
    conserto?: {
      pericia: string
      item?: string                    // sem este item, não dá para tentar
      graus: Record<string, number>    // grau → fração da Durabilidade máxima (negativa: perde)
      /** origens cujo corpo também se conserta assim, em vez de sarar: uma lista (o corpo todo), ou
       *  origem → membros (ex.: {biologica: [braco_esquerdo, braco_direito]}); "todos" = o corpo todo */
      corpo?: string[] | Record<string, string[] | 'todos'>
    }
  }
  /** Crítico Natural, treino e XP */
  evolucao?: RegrasEvolucao
  /** o golpe desarmado, que todo personagem tem (um item de id "desarmado" vale no lugar) */
  desarmado?: Partial<Item>
  derivados: Derivado[]
  anatomias: Anatomia[]
  acoes: Acao[]
  tipos_dano: TipoDano[]
  dano: { base_por_mod: number; ataque_surpresa?: number }
  criacao: {
    pontos_especie?: number
    pontos_cultura?: number
    atributos: { maximo_na_criacao: number }
    /** teto_atributo: o teto de cada perícia é o maior atributo ligado × este número, até o nível máximo (ex.: 5) */
    pericias: { pontos: number; maximo_na_criacao: number; teto_atributo?: number
                /** false: o teto limita só os pontos; os bônus da origem ficam por cima (padrão: contam) */
                teto_conta_origem?: boolean }
  }
  esquema_itens: Record<string, string[]>
  especies?: Especie[]
  culturas?: Cultura[]
  posicoes?: Posicao[]
  tracos?: Traco[]
  linguas?: Lingua[]
  /** cultura de origem + adoção: o que vem da cultura de origem */
  adocao?: { descricao?: string; linguas_da_origem?: number; beneficios_da_origem?: number }
  povos?: string[]
  itens?: Item[]
  moedas?: { nome?: string; unidades: string[]; inicial?: DinheiroInicial
    /** fração do preço que a venda de um item devolve (0 a 1), com exceções por raridade; sem isto, não há Vender */
    revenda?: { padrao: number; raridades?: Record<string, number> } }
  /** itens com que todo personagem começa */
  itens_iniciais?: ItemInicial[]
  kits?: KitPronto[]
  raridades?: string[]
  poderes?: Poder[]
  /** nome dos poderes neste cenário (ex.: Disciplinas) e regras da criação */
  regras_poderes?: {
    nome?: string                  // como os poderes se chamam no cenário (ex.: Campos arcanos)
    niveis_iniciais?: number
    maximo?: number                // nível máximo fixo (padrão 5)
    nivel_maximo?: number | string // teto por fórmula; pode usar perícias pelo id (ex.: "arred_baixo(conviccao / 10)")
    caminhos?: CaminhoPoder[]
    niveis?: RegraNivelPoder[]     // [nível 1, nível 2, …]: Energia, grau mínimo, teste extra
    origens?: string[]             // quem pode ter poderes (espécie ou subespécie); vazio = todos
    /** dois poderes na mesma perícia: "soma" os bônus (padrão) ou vale o "maior" */
    bonus_pericia?: 'soma' | 'maior'
  }
  testes?: TestePacote[]
  /** Gerações (ou outra escala de idade/poder): cada uma troca os limites da criação */
  geracoes?: { rotulo?: string; padrao?: number; niveis: NivelGeracao[] }
  contadores?: Contador[]
  /** como o cenário chama as camadas de origem (ex.: especie: Clã) */
  rotulos?: Record<string, string>
  /** proficiências que existem no cenário e as que todo personagem tem */
  proficiencias?: { id: string; nome: string; descricao?: string }[]
  proficiencias_iniciais?: string[]
  cores_escamas?: RegrasCores
  /** regras de armadura (Core 1.7): classes com o teto do que absorvem, Mobilidade, proficiência */
  armadura?: {
    classes?: Record<string, { nome?: string; teto: number }>
    teto_sem_classe?: number
    exige_proficiencia?: boolean
    mobilidade?: { por_ponto: number; pericias: string[] }
    [chave: string]: unknown
  }
  /** coice: arma de mecanismo com MP abaixo do mp_minimo ataca com Desvantagem */
  mp?: { coice?: boolean }
  /** traços que o jogador compra com pontos (Qualidades, Defeitos…) */
  regras_tracos?: {
    pontos?: number; maximo_negativos?: number; nome?: string
    /** categorias de traços com total próprio (ex.: Antecedentes, 15 pontos) */
    grupos?: GrupoTracos[]
  }
  [chave: string]: unknown
}

export interface Bonus { alvo: string; valor: number; origem?: string }
export interface ItemEquipado {
  item: string
  equipado?: boolean
  quantidade?: number
  guardado?: boolean   // fora do corpo (baú, carroça, casa): não pesa na carga
  nota?: string
  /** implante (Sistema.implantes): instalado antes da marca (ex.: Antes do Abraço): não prende o contador */
  antes?: boolean
  /** implante ancorado por um traço (ex.: Implante Ancorado): não prende o contador */
  ancorado?: boolean
  /** implante que para nessas origens (campo "para" do item) e foi reativado */
  funcionando?: boolean
  /** implante com troca_membro: os membros que ele troca */
  lados?: string[]
  /** o mesmo implante com traz_membros mais de uma vez: 2, 3… */
  copia?: number
}

/**
 * Implantes: itens de um tipo (padrão "implante") que a ficha mostra à parte, pelo lugar do corpo (campo
 * "onde" do item). Para as origens de "de" (ex.: os vampiros), cada implante instalado depois da marca
 * prende "custo" pontos do máximo do "contador" (ex.: Vontade), salvo os marcados "antes" ou "ancorado";
 * e o item com o campo "para" verdadeiro (ex.: para_no_abraco) não funciona, salvo se for reativado.
 */
export interface RegrasImplantes {
  tipo?: string            // tipo de item que é implante (padrão: implante)
  de?: string[]            // origens em que valem as marcas e o custo
  contador?: string        // contador cujo máximo cai
  custo?: number           // quanto cada implante prende (padrão 1)
  marca_antes?: string     // nome da marca (ex.: Antes do Abraço)
  para?: string            // campo do item: verdadeiro = para nessas origens (ex.: para_no_abraco)
}

/** Ficha de personagem — mesmo formato do arquivo fichas/*.yaml. */
/** Como o personagem melhora depois da criação. Custos: número ou fórmula. */
export interface RegrasEvolucao {
  /** pontos que um Crítico Natural dá na perícia ou no atributo testado */
  critico_natural?: number
  /** +1 ponto de perícia leva dias ÷ o atributo deste papel */
  treino?: { dias: number; papel: string }
  /** o que o XP compra. NOVO = o valor (ou nível) a que se chega; CUSTO = os pontos do traço */
  xp?: {
    contador: string                 // o contador que guarda o XP disponível
    pericia?: number | string        // +1 ponto
    atributo?: number | string       // +1
    poder_novo?: number | string; poder_novo_fora?: number | string   // da origem (campo "de") e de fora
    poder?: number | string; poder_fora?: number | string             // +1 nível
    traco?: number | string          // traço novo de custo positivo
    tirar_traco?: number | string    // tirar um traço de custo negativo
    grupos?: Record<string, number | string>  // grupo de regras_tracos: +1 nível
    nao_compra?: string[]            // traços que só mudam pela história
  }
}
/** Uma melhoria feita depois da criação (ficha.evolucao). */
/** O +1 de um Crítico Natural que o Mestre ainda não confirmou. Ao confirmar, vira Melhoria com o mesmo id. */
export interface CriticoPendente { id: string; quando: number; tipo: 'atributo' | 'pericia'; alvo: string }

export interface Melhoria {
  id: string
  quando: number
  tipo: 'atributo' | 'pericia' | 'poder' | 'traco'
  alvo: string                 // sigla do atributo ou id
  /** atributo, perícia e poder: quanto somou; traço: o custo que passou a valer (0 = tirado) */
  valor: number
  meio: 'xp' | 'critico' | 'treino'
  custo?: number               // XP gasto
  dias?: number                // dias de treino
  nota?: string
}

export interface Ficha {
  ficha: {
    sistema: string
    nome: string
    especie?: string
    subespecie?: string
    variante?: string        // ex.: caudato
    cores?: string[]         // fontes de cor da dieta (cores_escamas); duas ou mais = multicor
    tiefling?: boolean       // legado
    cultura?: string
    cultura_opcao?: string
    cultura_origem?: string  // criado em outra cultura (origem + adoção)
    geracao?: number         // geração (Cybervamp): muda os limites da criação; vazio = a padrão
    posicao?: string
    anatomia?: string
    povo?: string
    idade?: string
    altura?: number
    pele?: string
    olhos?: string
    cabelo?: string
    mesa?: string       // id da mesa no servidor, se a ficha estiver numa
    encontro?: string   // id do encontro preparado que trouxe este NPC (para recolher)
    publicada?: string  // id do item na Oficina, se a ficha foi publicada
    /** retrato do personagem: imagem quadrada (data URL, 256×256), escolhida pelo dono da ficha */
    retrato?: string
    /** a imagem inteira de onde saiu o retrato (data URL, lado maior até 1200 px): abre ao tocar no retrato */
    retrato_original?: string
  }
  atributos: Record<string, number>
  /** escolhas da criação: chave "fonte/escolha" → opções escolhidas */
  escolhas?: Record<string, string[]>
  linguas_extras?: string[]   // línguas aprendidas depois (texto livre ou id)
  /** pontos de perícia da origem: chave da camada (cultura, cultura_opcao, posicao) → perícia → pontos */
  pontos_origem?: Record<string, Record<string, number>>
  bonus?: Bonus[]
  pericias?: Record<string, number>
  /** poderes e o nível de cada um (ex.: {dominio: 2}), ou {nivel, caminho} quando há caminhos */
  poderes?: Record<string, number | PoderNaFicha>
  /** traços comprados e o custo pago (ex.: {sorte: 3, inimigo: -2}) */
  tracos_comprados?: Record<string, number>
  proficiencias?: string[]         // treinadas depois da criação
  equipamento?: ItemEquipado[]
  itens_proprios?: Item[]          // itens criados só nesta ficha
  dinheiro?: Record<string, number> // quantidade por unidade de moeda
  estado?: {
    dano?: Record<string, number>
    agravado?: Record<string, number>
    energia_gasta?: number
    /** Durabilidade gasta de cada armadura (id do item) */
    desgaste?: Record<string, number>
    /** quanto cada contador está acima (+) ou abaixo (−) do valor inicial */
    contadores?: Record<string, number>
    /** membros que já tiveram a tentativa de conserto do dia */
    consertos?: string[]
    /** efeitos colaterais das fontes de cor (falha no teste de toxicidade) */
    intoxicacao?: { fonte: string; permanente?: boolean }[]
  }
  /** o que o personagem já recebeu no começo (motor/comeco.ts); sem "itens", eles ainda não foram dados */
  inicio?: { itens?: { item: string; quantidade: number }[]; escolhas?: Record<string, string>; dinheiro?: { dado: number; total: number } }
  /** melhorias depois da criação, da mais velha para a mais nova (motor/evolucao.ts) */
  evolucao?: Melhoria[]
  /** Críticos Naturais rolados numa mesa, esperando o Mestre confirmar o ponto */
  criticos?: CriticoPendente[]
  anotacoes?: string
}

# SARP 2 — Pacotes de sistema

Cada sistema de RPG que roda no SARP é um conjunto de arquivos YAML. O app lê esses arquivos e monta a ficha, a tabela de acerto e as contas de combate a partir deles. Criar um homebrew é escrever um arquivo novo que herda de outro.

```
SARP/
├── CLAUDE.md                 regras para as três frentes de trabalho (App, Aerthe, Cybervamp)
├── pacotes/
│   ├── sarp-core.yaml        regras Core neutras, do Manual 1.7 (todo sistema herda daqui)
│   ├── modulo-magia.yaml     módulo opcional: Arcanismo, Percepção Arcana
│   ├── aerthe.yaml           cenário de fantasia: atributos, perícias e origens; liga o Módulo Magia
│   └── cybervamp-2277.yaml   cenário completo: clãs, coalizões, classes, Disciplinas, Qualidades, itens
├── fichas/
│   └── exemplo-cybervamp.yaml ficha de exemplo (Cybervamp 2277)
└── ferramentas/
    └── sarp.py               valida pacotes e calcula fichas
```

## YAML em 2 minutos (para quem vem do FORTRAN)

O YAML é só dados, sem lógica. A estrutura vem da **indentação** (espaços, nunca TAB), como a coluna fixa do FORTRAN 77, só que com significado.

```yaml
# comentário, como o "!" do FORTRAN 90
nome: Aerthe                 # chave: valor  (string não precisa de aspas)
versao: 0.1.0
pontos: 120                  # número
tiefling: true               # lógico (.TRUE.)

atributos:                   # lista: cada item começa com "- "
  - id: agilidade
    sigla: AGI
  - id: forca
    sigla: FOR

bonus: {CON: 4, FOR: 4}      # mesma coisa numa linha só (forma compacta)
valores: [4, 7, 8, 10]       # lista numa linha só
```

Pense numa lista de objetos como um vetor de `TYPE`. Cada item tem um `id` único, que é por onde os outros arquivos se referem a ele.

## Herança: como um cenário muda o Core

No cabeçalho, `herda: sarp-core` faz o cenário começar com tudo do Core, e `modulos: [modulo-magia]` liga os módulos. Depois disso, o arquivo só escreve **o que muda**:

| Você escreve no cenário | Resultado |
| --- | --- |
| Uma chave que o Core não tem (ex.: `especies`) | É adicionada |
| Um item de lista com `id` novo | É acrescentado à lista |
| Um item com `id` que já existe | Só os campos escritos mudam; o resto vem do Core |
| Um item com `remover: true` | Sai da lista |
| Um valor simples (número, texto) | Substitui o do Core |

Exemplos:

```yaml
pericias:
  - {id: ocultismo, nome: Ocultismo, grupo: saber}   # perícia nova
  - {id: caca, remover: true}                        # tira Caça do cenário
  - {id: conducao, nome: Pilotagem}                  # renomeia Condução

acoes:
  - {id: investida, custo: 15}                       # só muda o custo
```

## Origem do personagem: espécie, cultura e posição

O Core aceita três camadas de origem, e cada cenário usa as que quiser:
- **espécie** (`especies`) é o corpo; pode ter `subespecies` e `variantes` (ex.: caudato);
- **cultura** (`culturas`) é a criação; pode ter `opcoes` internas (ex.: orc da estepe ou da cidade). Com `secreta: true`, a opção não aparece para os outros jogadores (ex.: um infiltrado): o resumo da mesa mostra só a cultura, e a ficha continua completa para o dono e o Mestre. O segredo está no pacote e na ficha: no PDF e numa ficha publicada na Oficina ele vai junto, e o app avisa antes de publicar;
- **posição** (`posicoes`) é o lugar na sociedade.

Cada camada pode dar `bonus` (atributos), `pericias` (bônus fixo no nível), `tracos`, `linguas`, `membros_extra` (ex.: uma cauda) e `escolhas`. Os traços ficam numa lista própria (`tracos`) e também podem dar bônus e escolhas, como os talentos. As línguas ficam em `linguas`.

Uma escolha é algo que o jogador decide na criação:

```yaml
escolhas:
  - {id: fisico, nome: +2 em um atributo físico, tipo: atributo, valor: 2, opcoes: [fisico]}
  - {id: livres, nome: +1 em quatro atributos, tipo: atributo, valor: 1, quantidade: 4}
  - {id: pericia, nome: "+5 em comércio ou registros", tipo: pericia, valor: 5, opcoes: [comercio, investigacao]}
  - {id: lingua, nome: Uma língua a mais, tipo: lingua}        # sem opcoes = qualquer uma
```

Os tipos são `atributo`, `pericia`, `lingua`, `traco` e `proficiencia`. Uma escolha com `opcional: true` pode ficar em branco sem contar como pendente. Com `substitui: [traço]`, a opção escolhida entra **no lugar** desses traços (ex.: no antecedente, "Dom arcano" em vez do traço que ele dá); a escolha fica na mesma camada que dá o traço. Em `opcoes`, o nome de um grupo de atributos (`fisico`, `mental`, `social`) vale pelo grupo todo. Na ficha, as escolhas ficam em `escolhas:`, com a chave `camada/id` (ex.: `especie/fisico: [AGI]`).

`criacao.pontos_especie` e `criacao.pontos_cultura` dizem quantos pontos de atributo cada espécie e cada cultura devem somar (bônus fixos mais escolhas); o `validar` confere. Com `adocao:` no pacote, a ficha pode ter uma **cultura de origem**, que dá a língua base e um traço dessa cultura.

Outros campos de uma camada:

- **`pontos_pericia: {pontos: 20, pericias: [...], livres: 5}`**: pontos que o jogador distribui entre essas perícias (no Aerthe, 20 da cultura e 10 do antecedente). `livres` diz quantos deles podem ir para qualquer perícia. Na ficha, ficam em `pontos_origem:`, por camada (`cultura`, `cultura_opcao`, `posicao`).
- **`cultura:`** numa subespécie (ou numa espécie sem subespécie): a cultura de origem, que a ficha preenche ao escolher a subespécie.
- Num traço, **`condicional: {pericia: 5}`** é um bônus que só vale sob a condição da descrição. Ele não entra no total: o app mostra ao lado da perícia, e o jogador soma na hora da rolagem. Já `pericias:` soma sempre.
- **`cores_escamas:`** (Aerthe): as fontes de cor da dieta dos draconianos, com cor e toxicidade. Na ficha, as fontes escolhidas ficam em `ficha.cores` (duas ou mais = multicor) e os efeitos colaterais em `estado.intoxicacao`. O app mostra a cor, o teste de toxicidade de cada estação e o grau que ele precisa.

**Cuidado com vírgulas:** dentro de `{ … }`, um texto com vírgula precisa de aspas (`descricao: "Lanças, arcos."`). Sem aspas, o YAML corta o texto na vírgula; o `validar` avisa quando isso acontece.

## Vantagem e desvantagem

No Core (Manual 1.7), vantagem rola dois d20 e fica com o maior; desvantagem fica com o menor. Um cenário pode trocar para a regra antiga de um d20 só, em que o grau **sobe um passo** (Falha → Sucesso Parcial → Moderado…), com `teste: {vantagem: sobe_um_grau}`.

## Fórmulas

Valores derivados usam as siglas dos atributos (valor total), `+ - * /`, parênteses e as funções `min()`, `max()`, `arred_cima()` e `arred_baixo()`. Por exemplo, `formula: "AGI * 2.5"`.

### Core neutro e papéis

O Core não tem atributos nem perícias de cenário: só as perícias básicas de combate (combate, esquiva, iniciativa, mira, furtividade) e as regras do Manual 1.7. As fórmulas do Core usam **papéis** em maiúsculas (`AGILIDADE`, `FOLEGO`, `VIDA`, `FORCA`, `APRENDIZADO`, `SOCIAL`), e cada cenário diz qual atributo faz cada papel:

```yaml
papeis: {agilidade: AGI, folego: VIG, vida: VIG, forca: FOR, aprendizado: INT}
```

Sem `papeis`, vale AGI, CON (fôlego e vida), FOR, INT e SOC. As fórmulas também podem usar `FADIGA` e `PESO` (o peso carregado), que o app calcula a partir do equipamento. `agilidade`, `vida` e `forca` são obrigatórios quando o cenário tem atributos. O papel `vida` é o atributo que multiplica a saúde dos membros.

Regras do Core 1.7 (Manual do Jogador beta 1.7):
- **Dano** = 200 × Mod × grau; ataque surpresa dobra o dano e o alvo não reage. **Atacar**, na aba Combate, já mostra o dano do grau que saiu, e quanto sobra se o alvo esquivar sem igualar; na mesa, o dano vai junto da rolagem.
- **Golpe desarmado:** todo personagem tem, sem item (`desarmado: {nome, mod_dano, tipo_dano, alcance_m}`, no Core com Mod 0,5 e Impacto; a Energia é o `custo_desarmado` da ação Atacar). Um cenário troca os números na mesma chave ou com um item de id `desarmado`, como o Aerthe.
- **Modificador de Porte** (FORÇA ÷ 5 + 1): com uma arma de Mod acima do MP, o dano é calculado como se o Mod fosse o MP. Armas com `ignora_mp: true` (bestas e armas de fogo) não têm esse limite. Com `mp: {coice: true}` no cenário, uma arma assim com `mp_minimo` acima do MP ataca com Desvantagem (coice). `mp_bonus` num item equipado soma ao MP (exoesqueleto +2).
- **Energia:** inicial `20 + AGILIDADE`, sem recuperar na primeira rodada; máxima `20 + AGILIDADE × 2`; recuperação `5 + (AGILIDADE + FÔLEGO) ÷ 4 − Fadiga`, nunca menos que 2. Quem passa o turno sem gastar Energia recupera o dobro (botão "Recuperar o fôlego").
- **Fadiga** = peso carregado (kg) ÷ FORÇA, com uma casa decimal. O que está guardado não conta, nem itens com `sem_fadiga: true` (implantes, exoesqueleto motorizado), que também não pesam na carga. Um poder com `fadiga_mult` multiplica a Fadiga (a Potência do Cybervamp, 0,5).
- **Variáveis das fórmulas:** além das siglas e dos papéis, `FADIGA`, `PESO` e o valor atual de cada contador pelo id em maiúsculas (ex.: `FOME`). O Cybervamp usa isso para cortar a recuperação pela metade com Fome 4 ou 5.
- **Armadura:** cada uma tem `classe` (`leve` absorve até 25% do golpe, `media` 50%, `pesada` 60%) e `mobilidade` (−5 por ponto em Esquiva, Acrobacia, Furtividade e Atletismo). Ela não tira mais Agilidade. Peças no mesmo membro não se somam: vale a que mais protege.
- **Proficiência:** uma arma com `proficiencia: espadas` ataca com Desvantagem para quem não tem `espadas`. Armadura sem a proficiência na classe (`armadura_leve`, `armadura_media`, `armadura_pesada`) conta em dobro na Fadiga e dá Desvantagem na Esquiva. Proficiências vêm de `proficiencias_iniciais` do cenário, de `proficiencias:` em espécies, culturas, posições e traços, e das treinadas na ficha.
- **Ações:** falar 0, mover 1,5 m 2, sacar 4, usar objeto 4, aparar 6, esquivar 8, levantar 8, atacar 10 (ou a arma), disparo 8, rajada 12, ação de perícia 10, investida 15, recarregar (a arma).

### Recursos novos dos pacotes

- **`poderes`** (Disciplinas, magias inatas…): cada poder tem `niveis`, e cada nível pode custar `energia`, mexer em `contadores` (ex.: `{fome: 1}`) e dar bônus a uma `pericia` (+5 por nível). `de: [clã]` limita a quem vem daquela origem e `exclusivo` impede de comprar fora dela. `regras_poderes` dá o nome da seção (`nome`) e o nível máximo (`maximo`). `bonus_por_nivel: 0` faz o poder não somar nada na perícia (ela só serve de teste).
  - **Caminhos:** `regras_poderes.caminhos: [{id, nome, pericia}]` são os jeitos de lançar um poder (no Aerthe, Dom → Convicção e Estudo → Arcanismo). Um poder com `caminhos: [estudo]` só aceita esses; sem a lista, aceita todos. Na ficha, o poder vira `{nivel: 2, caminho: estudo}` (sem caminhos, continua só o número), e a perícia do teste e do bônus é a do caminho.
  - **Caminho com requisito:** num caminho, `exige_traco: [dom_arcano]` faz o app avisar quando o personagem tem um poder por ele sem um desses traços. Com `restrito: true`, o caminho só aceita os poderes que a origem liberou: qualquer camada (espécie, subespécie, variante, cultura, posição, traço) pode ter `poderes_caminho: {dom: [zourgia, fitourgia]}`, com `["*"]` para qualquer um, e as listas de todas as camadas somam. Fora da lista é aviso, não erro (o Mestre pode abrir exceção).
  - **Teto por fórmula:** `regras_poderes.nivel_maximo` é um número ou uma fórmula que enxerga as perícias pelo id (ex.: `"arred_baixo(conviccao / 10)"`). O app avisa quando a ficha passa dele.
  - **Regras por nível:** `regras_poderes.niveis` é uma lista (posição 1 = nível 1) com `energia`, `grau_minimo` e `teste_extra: {pericia, falha}` que vale para todo poder; o que o nível do próprio poder disser vence. Ao lançar, o app mostra se a rolagem chegou ao grau mínimo e oferece o teste extra, com o lembrete `falha` em caso de falha. Em `falha`, `{fórmula}` vira o valor (ex.: `"{VIDA * 5}"`).
- **`contadores`** (Fome, Vontade, Virtude, Mácula…): `min`, `max` e `inicial` são número ou fórmula; `estados` nomeiam faixas de valor. Na ficha, `estado.contadores` guarda a diferença em relação ao inicial.
  - Um estado pode ser só o nome (`3: Faminto`) ou `{nome, efeito, nivel_maximo_poderes}`. O efeito aparece ao lado do contador. Com `nivel_maximo_poderes`, os botões dos níveis acima ficam bloqueados enquanto o contador estiver nesse estado.
  - `de: [espécies ou subespécies]`: o contador só existe para essas origens. Fora delas, ele não aparece na ficha nem na mesa e vale 0 nas fórmulas.
- **Traços compráveis** (Qualidades e Defeitos): um traço com `custo` (número ou `[min, max]`, negativo para Defeito) pode ser comprado na criação, com `de` e `exceto` para limitar por origem. `regras_tracos` dá os `pontos`, o `maximo_negativos` e o nome. Na ficha, ficam em `tracos_comprados`.
  - `regras_tracos.grupos: [{id, nome, categorias, pontos, maximo_negativos}]`: traços dessas categorias gastam de um total próprio (no Cybervamp, os Antecedentes têm um total próprio: 7 na 7ª geração), separado do geral.
  - `pontos_tracos: N` numa camada de origem (espécie, subespécie, cultura, posição, traço) soma N pontos ao total geral.
  - `custos_por_nivel: [1, 2, 3, 4, 6]` num traço: o custo acumulado de cada nível. A tela mostra Nível 1 a 5 e grava o custo; um custo fora da lista vira aviso.
  - `tracos_minimos: {recursos: 3}` numa camada de origem: o nível mínimo daquele traço (em níveis, não em custo). Sem ele, a ficha recebe um aviso; ao escolher a posição, a tela já preenche o mínimo. O maior mínimo entre as camadas vale.
- **Começo do personagem** (`app/src/lib/motor/comeco.ts`): itens iniciais, dinheiro inicial e kits prontos. O pacote que não usa nada disto continua igual.
  - **Itens iniciais:** `itens_iniciais` no sistema (todo personagem) e `itens` em qualquer camada da origem (espécie, subespécie, variante, cultura, opção de cultura, posição). Cada linha é `{item, quantidade, equipado}`, ou `{um_de: [a, b, c]}` para o jogador escolher (sem escolha, vale o primeiro). Os `itens` da espécie e os da subespécie se somam. Implante entra instalado.
  - A ficha nova já nasce com os itens de todos, e os da origem entram ao escolhê-la; ao trocar de origem, só os dela trocam. Numa ficha que já existia, nada muda sozinho: há o botão **Pôr na ficha**, que não repete o que ela já tem.
  - **Dinheiro inicial:** `moedas.inicial: {dado, formula, tracos, moeda}`. As variáveis da fórmula são `BASE` (a soma do campo `dinheiro` das camadas da origem), `DADO` e uma por traço de `tracos`, com o id em maiúsculas. Em `tracos`, a lista traz o valor de quem não tem o traço e depois o de cada nível. Sem `moeda`, vale a primeira das `unidades`.
  - **Preço dos itens** (`app/src/lib/motor/comercio.ts`): um item com `preco` pode ser comprado com o dinheiro da ficha, na moeda do cenário (`moedas.inicial.moeda` ou a primeira das `unidades`). O que vem entre parênteses no nome da moeda é a abreviação (`Créditos (Cr)` → `554 Cr`). Item sem `preco` só se adiciona.
  - **Revenda:** `moedas.revenda: {padrao: 0.4, raridades: {Ilegal: 0.25}}` é a fração do preço que o personagem recebe ao vender (de 0 a 1), com exceções por raridade. Sem ela, não há botão Vender. A compra arredonda para cima, e a venda, para baixo.
  - **Kits prontos:** `kits: [{id, nome, preco, itens, descricao, moeda}]`, com `itens` no mesmo formato. **Comprar** põe os itens e desconta o preço; sem dinheiro, o botão fica desligado.
  - Exemplo:
    ```yaml
    moedas:
      unidades: [Créditos (Cr)]
      inicial: {dado: 1d10, formula: "BASE + DADO * 1000 * RECURSOS", tracos: {recursos: [1, 5, 15, 50, 200, 800]}}
    itens_iniciais:
    - {item: roupa_reforcada, equipado: true}
    - {um_de: [faca_ou_canivete, taco_ou_cano, porrete], equipado: true}
    posicoes:
    - {id: operario, dinheiro: 5000}
    kits:
    - {id: clinico, nome: Clínico, preco: 13000, itens: [{item: kit_medico}, {item: taser}]}
    ```
- **Evolução** (`evolucao`): como o personagem melhora depois da criação. O Core traz `critico_natural: 1` (o ponto que um 20 natural dá na perícia ou no atributo testado) e `treino: {dias: 50, papel: aprendizado}`. Um cenário com Experiência acrescenta `xp: {contador, pericia, atributo, poder_novo, poder_novo_fora, poder, poder_fora, traco, tirar_traco, grupos, nao_compra}`: o contador que guarda o XP e o custo de cada melhoria, em número ou fórmula. `NOVO` é o valor (ou nível) a que se chega, e `CUSTO`, os pontos do traço (ex.: `atributo: NOVO * 2`). "Fora" é o poder que não é da origem do personagem (campo `de`), e `nao_compra` lista os traços que só mudam pela história.
- **Gerações** (`geracoes: {rotulo, padrao, niveis}`): cada nível (`valor`, `nome`) pode trocar `pontos_atributos` (do método de compra), `maximo_atributo` (vale na criação e depois; conta a origem e os bônus da ficha, não o equipamento), `pontos_pericias`, `maximo_pericia` (na criação), `pontos_tracos`, os pontos de cada grupo de traços (`grupos: {antecedentes: 9}`) e `niveis_poderes` (níveis de poder de graça, acima dos iniciais). O que faltar segue `criacao` e `regras_tracos`. Na ficha, `ficha.geracao`; sem ela, vale a `padrao`. Uma espécie ou subespécie com `geracoes: [7]` só aceita essas, e as outras viram aviso.
- **Teto de perícia** (`criacao.pericias.teto_atributo: 5`): o teto de cada perícia é o maior atributo ligado a ela (sem o equipamento) × esse número, até o nível máximo (100). Contra o teto contam os pontos e os bônus da origem (espécie, cultura, posição, traços); os bônus de poderes, de equipamento e a Mobilidade não. Com `teto_conta_origem: false`, o teto limita só os pontos, e os bônus da origem também ficam por cima. Passar dele dá o aviso "Acima do teto". Uma perícia sem `atributos` não tem teto. Sem o campo no pacote, não há teto.
- **Máximos da criação:** o máximo (`maximo_atributo` e `maximo_pericia` da geração, ou `maximo_na_criacao` em `criacao`) vale para a base mais os pontos, antes dos bônus da origem. É o número que aparece na caixa das páginas Atributos e Perícias. Um atributo acima dele recebe o aviso "Acima do máximo"; uma perícia acima dele aparece nos avisos da criação. Com o método de compra, a ficha nova já começa com cada atributo na `base`, e a página Atributos conta os pontos do que passa dela.
- **Dois poderes na mesma perícia** (`regras_poderes.bonus_pericia`): `soma` (o padrão) junta os bônus; `maior` usa só o maior.
- **Membros por origem** (`membros_por_origem`): troca o que acontece ao zerar ou destruir um membro para algumas origens. O que não for dito segue a anatomia. As condições novas entram em `condicoes`, e `como` diz com qual do Core cada uma se parece, para o estado geral na mesa e o simulador:

    ```yaml
    condicoes:
    - {id: torpor_breve, nome: Torpor breve, como: inconsciente, descricao: Acorda com um dia no sepulcro ou um gole de sangue.}
    - {id: torpor_longo, nome: Torpor longo, como: inconsciente, descricao: Dura 1d10 anos.}
    membros_por_origem:
    - {de: [casa_drakul, os_orlok], membros: {tronco: {ao_zerar: torpor_breve, ao_destruir: torpor_longo}}}
    ```
- **`descanso`** (no sistema, numa espécie ou numa subespécie; vale a mais específica): como a origem cura no botão **Descansar** da aba Combate. O dano agravado só sara com `agravado`.
  - `modo: por_hora` com `formula` (pontos por hora em cada parte do corpo; o Core usa `VIDA`);
  - `modo: completo`: um descanso cura todo o dano comum; com `condicao` (ex.: `Dormiu no sepulcro`), só cura se o jogador marcar;
  - `modo: recarga`: as horas não curam;
  - `agravado: VIG * 5` (só no modo `completo`): quanto cada descanso tira do agravado de cada membro, em número ou fórmula. O `multiplicador` dos traços também vale para ele, e um membro destruído não volta;
  - `contadores: {fome: 1, vontade: max}`: ao despertar, soma no contador ou o devolve ao máximo (o que está preso em implantes continua preso). O `max` pede um descanso completo: a `condicao` marcada e, se houver `horas: 8`, pelo menos essas horas; `descricao`: o texto da caixa.
  - Num traço, `descanso: {multiplicador: 0.5}` corta a cura pela metade, e `{multiplicador: 0, salvo_se: 'Terra natal no sepulcro'}` zera a cura, a não ser que o jogador marque a ressalva.
  - Num traço, `descanso: {contadores: {fome: 1}}` soma aos contadores da regra da origem ao despertar (no Cybervamp, a Sede Constante faz a Fome subir 2 em vez de 1). Dá para juntar com `multiplicador`.
  - O cenário herda o `descanso` do Core e muda só o que escrever; troque também a `descricao`.
  - Descansar também devolve toda a Energia.
- **`assets`**: o que o pacote traz pronto para as mesas, numa lista por tipo. Hoje, `npcs`; depois virão `mapas` e outros, cada um na sua lista.
  - Cada NPC tem `id`, `grupo` (para agrupar e filtrar: facção, lugar, capítulo), `papel` (uma linha dizendo quem ele é) e `ficha`: a ficha inteira, no mesmo formato de `fichas/*.yaml`, sem `sistema`, que vale o da mesa.
  - **Não passam de pai para filho:** o NPC de exemplo do Core não aparece no Aerthe nem no Cybervamp; cada cenário escreve os seus. Os **módulos** do pacote somam os deles, e o pacote pode mudar um NPC do módulo pelo `id`.
  - A validação confere espécie, cultura, posição, atributos, perícias, poderes, traços, proficiências e itens da ficha. Para ver as fichas calculadas: `python3 ferramentas/sarp.py npcs <pacote>` (ou `npcs <pacote> <id>`).
  - Exemplo no fim de `pacotes/sarp-core.yaml`.
- **`rotulos`** renomeia as camadas de origem na tela (o Cybervamp chama espécie de Clã, cultura de Coalizão e posição de Classe). `rotulos.subespecie` renomeia a subespécie.
- **Quem pode ter poderes:** `regras_poderes.origens: [espécies ou subespécies]` diz quem pode ter qualquer poder; `poder.origens` acrescenta origens só para aquele poder (ex.: o carniçal com Potência). Fora disso, o poder aparece com aviso e some da lista para escolher. Isso é diferente de `de` + `exclusivo`, que continua valendo para "poder do clã".
- **`testes`** do pacote (ex.: Teste contra a Besta): `{id, nome, descricao, de, nivel, falha_se, texto_falha}`. O `nivel` é uma fórmula. O app mostra um botão na aba Combate e no cartão da mesa e rola na Tabela de Acerto. Na falha, mostra o `texto_falha` (com `{fórmula}` trocada pelo valor); com `falha_se`, só quando essa fórmula der verdadeiro.
- **Comparações nas fórmulas:** `>=`, `<=`, `>`, `<`, `==` e `!=` dão 1 (verdadeiro) ou 0 (falso), por exemplo `FOME >= 4`.
- **Desgaste de armadura:** o que a peça absorve de cada golpe sai da Durabilidade dela (`estado.desgaste`); o app tem o botão Consertar.

## Ferramenta

Precisa de Python 3 com PyYAML (`pip install pyyaml`).

```
python3 ferramentas/sarp.py validar aerthe                 # confere o sistema todo
python3 ferramentas/sarp.py ficha fichas/exemplo-cybervamp.yaml
python3 ferramentas/sarp.py rolar aerthe 21 14             # nível 21, d20 = 14 → grau
```

O `validar` confere:
- se a Tabela de Acerto cobre os níveis 1 a 100 sem buracos;
- se cada espécie e cada cultura somam os pontos certos;
- se traços, línguas, perícias e escolhas citados existem;
- se as fórmulas só usam siglas e papéis que existem;
- se os papéis apontam para atributos que existem;
- se poderes, contadores e testes citam perícias, contadores, caminhos, graus, origens e fórmulas válidos, se os estados dos contadores têm nome, se uma categoria de traço não está em dois grupos, se `substitui` e `exige_traco` citam traços que existem, e se `poderes_caminho` cita caminhos e poderes que existem;
- se o dado de localização cobre todos os membros;
- se os itens usam tipos de dano e membros que existem.

O `sarp.py` também é a referência das regras: o app vai ser testado contra ele.

O `simulador.py` roda duelos golpe a golpe com as regras do core e o catálogo de um pacote. O `simular_cybervamp.py` repete os testes usados para calibrar o Cybervamp (custo das armas brancas, armaduras contra pistola, vampiro contra soldado):

```
python3 ferramentas/simular_cybervamp.py
```

## Pendências nos pacotes

- **Cybervamp 2277:** os pesos de todos os itens são propostas (não estavam nos dados). A classe das armaduras vem da proteção, não do peso, e nenhuma arma ou armadura exige proficiência (`armadura: {exige_proficiencia: false}`). Armas brancas: Mod 1 custa 4 de Energia, Mod 2 custa 6, as outras 10, calibrado no simulador.
- **Aerthe:** espécies, subespécies, culturas, antecedentes, catálogo e cores das escamas seguem o doc "Aerthe — Base do módulo de fantasia" e a planilha "Aerthe — Catálogo de Equipamento" (30/11/2026). Falta: a armadura de escamas dos draconianos e o "Pequeno" dos goblins ainda são só texto; especializações de Conhecimento e Ofícios; a cultura de origem do Orc Xamanista; o Mod da Cauda de espinhos (a calibrar); o câmbio das moedas Koronan; preços; magia.
- **Cybervamp 2277:** o teto da perícia por atributo ainda não é cobrado pelo app. O conjunto de pontos de Antecedentes está aproximado em 10 pontos de Qualidades. As posições de cada grau da Qualidade Status de Coalizão ficam para depois.

## Livros de regras (pasta `livros/`)

Os livros são escritos em Markdown, e essa é a versão oficial de cada um:
- `manuel-do-jogador.md`: o **Manuel do Jogador**, as regras do core.
- `cybervamp-2277-livro-do-jogador.md`: o **Livro do Jogador do Cybervamp 2277**.

O PDF de cada livro sai com capa e índice com as páginas: `python3 livros/gerar_pdf.py livros/<livro>.md saida.pdf` (precisa de pandoc, poppler-utils, Python com playwright e um Chrome; `CHROME=/caminho` aponta o Chrome). Ninguém precisa gerar à mão para o grupo: a cada merge que mexe em `livros/`, os PDFs vão para o site (https://sarp-openproject.web.app/livros/, também no item **Livros** do menu do topo do app no navegador), e cada Release leva os PDFs junto com os instaladores.

## App (pasta `app/`)

O app é feito em TypeScript com Svelte e Vite. Ele lê os pacotes direto da pasta `pacotes/`, então uma mudança num YAML aparece no app sem mexer no código. Funciona sem internet depois do primeiro acesso, e no celular dá para usar "Adicionar à tela inicial".

Precisa do Node.js 20 ou mais novo.

```
cd app
npm install          # só na primeira vez
npm run dev          # abre em http://localhost:5173 e recarrega a cada mudança
npx vitest run       # testes do motor (comparam com a planilha e com o sarp.py)
npm run build        # gera a versão final em app/dist
```

Onde fica cada coisa:

| Pasta ou arquivo | O que tem |
| --- | --- |
| `src/lib/motor/` | Regras: herança de pacotes, fórmulas, Tabela de Acerto, cálculo da ficha, validação. Não depende da interface. |
| `src/lib/motor/motor.test.ts` | Testes: a tabela tem que ser idêntica às cores da planilha em todos os 2000 casos, e as fichas de teste têm que bater com o `sarp.py`. |
| `src/lib/estado.svelte.ts` | Fichas e pacotes importados, salvos no aparelho. |
| `src/componentes/` | Telas: lista de fichas, editor (abas), rolagem, sistemas. |

As fichas ficam guardadas no navegador do aparelho. Use **Exportar** para tirar uma cópia em YAML, que também funciona com o `sarp.py`.

**Guia de criação:** em **Nova ficha**, a opção **Criar com o guia passo a passo** (marcada no começo; o aparelho lembra a escolha) abre a ficha nova em cinco passos: Quem é o personagem, Atributos, Perícias, Equipamento e Pronto para jogar. Cada passo mostra a aba da ficha de sempre, com o que fazer em poucas frases, o que ainda falta (nome, origem, escolhas, pontos de atributo e de perícia) e os trechos do livro de regras sobre aquele assunto. O último passo junta tudo o que falta. O link **Guia de criação**, nas abas da ficha, reabre o guia. A lista dos passos, os textos e os títulos procurados nos livros ficam em `app/src/lib/guia.ts`.

**Trechos dos livros:** o app traz os livros de `livros/` e mostra uma seção pelo título (`app/src/lib/livros.ts`, componente `TrechoLivro`). Cada sistema usa o livro de mesmo nome (`livros/<id do pacote>-livro-do-jogador.md`); o Core e os sistemas sem livro usam o Manuel do Jogador. O caminho `Criação de personagem>Atributos` acha o título "Atributos" dentro de "Criação de personagem", sem contar número, acento nem pontuação ("3. Atributos" também vale). Por isso, quem renomear um título num livro deve conferir se o guia ainda o acha: os testes (`livros.test.ts`) conferem os principais.

**Regras com um toque:** na ficha, o nome de cada atributo e perícia, dos traços da origem e da condição de um membro (Inconsciente, Morrendo…) tem um sublinhado pontilhado. Um toque abre uma janela com a regra: a descrição do pacote, se houver, e o trecho do livro (o do sistema ou, se lá não tiver, o Manuel). O app procura um título igual ao nome, a linha de uma tabela que começa com ele (as colunas viram uma lista) ou um item em negrito que começa com ele (`verbete` em `app/src/lib/livros.ts`). Para uma perícia ou qualidade aparecer, basta o livro tê-la numa tabela ou num item **em negrito**, com o mesmo nome do pacote.

**Menu do topo:** todas as telas têm, no topo, o menu **Fichas**, **Mesas**, **Mapas** (Meus mapas) e **Amigos** (com conta), **Oficina**, **Sistemas** e **Livros** (só no navegador), com o item da tela atual aceso. À esquerda, a versão do app, ao lado de SARP, leva às Novidades; à direita ficam o ícone do tema e a conta (foto, nome e um ponto com a cor da sincronização). **Amigos** mostra quantas conversas não lidas e pedidos de amizade esperam. Em telas estreitas, até 1080 px, os itens ficam no botão **Menu**. Os editores de mapa ocupam a tela toda e ficam sem o menu. Fica tudo em `app/src/App.svelte`.

**Novidades:** a página `#/novidades`, no site e nos apps, mostra o que mudou em cada versão, da mais nova para a mais velha, e marca qual é a do aparelho.
- **De onde vem:** do arquivo `app/NOVIDADES.md`, uma seção `## 1.2.3 — dd/mm/aaaa` por versão, com uma frase de resumo e os itens em lista (só **negrito** e `código`), escritos para quem joga.
- **Ponto no menu:** quando o app ou o site chega a uma versão que o aparelho ainda não viu, o número da versão, ao lado de SARP, ganha um ponto, que some ao abrir a página. Num aparelho novo, a versão atual já conta como vista.
- **Release:** as notas de cada Release saem da mesma seção, antes das instruções de instalação.
- **Ao publicar uma versão**, a frente do App escreve a seção dela no topo do arquivo. O teste `novidades.test.ts` falha se a versão do topo não for a do `package.json`, e confere a ordem e as datas.

**Evolução:** a aba **Evolução** da ficha cuida do que muda depois da criação.
- **Gastar XP** (nos cenários com `evolucao.xp`): mostra tudo o que o XP compra, com o custo, e o que está no teto. O jogador compra na hora, com uma anotação opcional de como aconteceu.
- **Crítico Natural:** um 20 no d20, numa perícia, num atributo, num ataque ou num poder rolado pela ficha, soma +1 e entra no histórico. Fora de uma mesa, o ponto entra na hora. **Numa mesa, o mestre confirma:** o pedido fica em `criticos`, na ficha do jogador, e aparece no topo do painel do mestre, com Confirmar e Recusar; nas rolagens do próprio mestre, a janela pergunta. Dá para desfazer no histórico.
- **Treinar:** calcula os dias (50 ÷ o atributo do aprendizado) e soma os pontos, até o teto.
- **Histórico:** toda melhoria fica registrada, e a última de cada coisa pode ser desfeita (o XP volta). O mestre abre a ficha do jogador pela mesa e desfaz do mesmo jeito.
- **Dar XP:** na tela da mesa, o mestre soma o XP da sessão para os personagens marcados, e o chat da mesa avisa.
- **Por dentro:** as melhorias ficam em `ficha.evolucao`, uma lista à parte. Os pontos da criação (`atributos`, `pericias`, `poderes`, `tracos_comprados`) não mudam, então os limites da criação continuam certos. A sincronização junta os históricos dos dois lados. O código fica em `app/src/lib/motor/evolucao.ts` (com testes, que comparam com o `sarp.py`) e `AbaEvolucao.svelte`.

**Ficha em PDF:** o botão **PDF**, no topo da ficha, faz um A4 em preto e branco para imprimir. Ao lado do total de cada teste vai o menor d20 para cada grau, então a mesa joga sem a Tabela de Acerto. Há espaço para anotar dano, Energia e contadores, e as descrições dos traços e poderes são opcionais. O app desenha o PDF no aparelho, sem internet (`app/src/lib/fichaPdf.ts`, com jsPDF). O arquivo é baixado no site, salvo onde a pessoa escolher no computador e em `Documentos/SARP` no Android. As fontes do PDF só têm letras latinas: `paraPdf` troca o resto (− vira -, Γ vira Gama) e tira os emojis.

**Origem dos bônus e penalidades:** nas abas Atributos e Perícias, o número da coluna **Outros** abre a conta do teste, com o que cada fonte soma ou tira (origem, traços, poderes, peças de armadura, bônus da ficha). Um quadro no topo junta as **Penalidades** por fonte. No motor, cada `Linha` traz `partes`, que somam `bonus + extra`; uma fonte nova de bônus precisa entrar nas `partes` (o `partes.test.ts` confere a soma).

**Implantes:** a aba Itens da ficha tem uma seção **Implantes**, separada do equipamento. Ela lista os itens do tipo `implante` (ou o `tipo` de `implantes` no pacote) pelo lugar do corpo (o campo `onde` do item), com o efeito (`descricao`), e instala um implante novo por uma lista agrupada pelo lugar do corpo. Um implante está sempre no corpo: não pesa (`sem_fadiga`) e o `mp_bonus` vale sem marcar "equipado". Um pacote pode prender um contador com os implantes:

```yaml
implantes:
  de: [casa_drakul, …]          # origens em que valem as marcas e o custo
  contador: vontade             # o máximo dele cai
  custo: 1                      # por implante (padrão 1)
  marca_antes: Antes do Abraço  # a marca que dispensa o custo
  para: para_no_abraco          # campo do item: verdadeiro = para nessas origens
```

Nessas origens, cada implante tem a marca de `marca_antes` (não prende) e, se o item tem o campo `para` verdadeiro, **Funcionando**: sem ela, o implante está parado e não dá nada (o MP, por exemplo). Um traço muda o custo com `implantes: {custo: 2}` (vale o maior) ou ancora implantes com `implantes: {ancorados: 1}`, por compra (custo pago ÷ custo do traço). Cada implante ancorado também ganha a marca **Ancorado** e não prende. O que os implantes prendem sai do máximo do contador (até o mínimo), e o Combate mostra quantos pontos estão presos. O `sarp.py` calcula o mesmo e mostra a seção IMPLANTES.

**Membros de implante** (`app/src/lib/motor/membros.ts`): um implante pode trazer membros a mais ou trocar os da anatomia. Eles aparecem na Saúde com Durabilidade no lugar de pontos de vida:

```yaml
# no item (tipo implante)
traz_membros:                   # não é "membros", que nas armaduras diz o que elas cobrem
- {id: braco_extra_esquerdo, nome: Braço extra esquerdo, durabilidade: 3000, junto: braco_esquerdo}
troca_membro: {durabilidade: 3000, membros: [braco_esquerdo, braco_direito], escolher: 1}   # sem escolher, troca todos
# numa armadura
cobre_membros_extras: true      # sem isto, ela não protege os membros a mais (os trocados, sim)
# em qualquer implante (ex.: a Derme blindada)
reducao: {cortante: 300, perfurante: 300, balistico: 300}
# no sistema
membros_implante:
  conserto:
    pericia: cibernetica
    item: kit_de_cirurgia_cibernetica
    corpo: {mecanica: todos, biologica: [braco_esquerdo, braco_direito]}   # opcional: corpo que se conserta em vez de sarar
    graus: {parcial: 0.25, moderado: 0.5, sucesso: 0.75, excepcional: 1, critico: 1, catastrofica: -0.1}
```

- **Dano:** sempre comum, e o excesso se perde. Em 0, o membro é destruído e não tem conserto. O implante com todos os membros destruídos para de funcionar (perde o `mp_bonus`).
- **`reducao`:** tira isso de cada golpe do tipo, em todos os membros (os de implante também), depois da armadura. Não tem teto de classe nem se desgasta. Implantes diferentes somam; o mesmo, duas vezes, não. Se o implante para ou quebra, a redução acaba.
- **Local do golpe:** se o dado cai num membro com extras presos a ele (`junto`), uma segunda rolagem sorteia entre eles.
- **Conserto:** botão no membro (aba Combate), uma tentativa por dia; Descansar ou **Novo dia** liberam outra. O grau devolve a fração da Durabilidade máxima. Um sucesso que falta na lista vale o de baixo, e a falha não devolve nada. O descanso não sara estes membros.
- **Instalar e remover:** o implante novo chega inteiro, e o removido leva o dano dele. Tirar um implante que trocava um membro devolve o original, para desfazer um engano: quem perdeu o braço deixa o implante destruído na ficha.
- **`corpo`** diz quais origens têm partes que se consertam: `origem: todos`, `origem: [membros]` ou só uma lista de origens (o corpo todo). Essas partes não saram no descanso. O conserto devolve a fração do máximo do membro, tirando primeiro o dano comum e depois o agravado.

**Rolador de dados:** o botão **Dados**, fixo no canto de baixo de todas as telas, abre uma janela que não cobre a página:
- **Dados:** os botões d4 a d100 montam a fórmula (dois toques no d6 dão `2d6`; toque duplo rola só aquele dado), ou o jogador digita: `2d6+3`, `d%`, `4d6dl1` (tira o menor), `2d20kh1` (fica com o maior); também `kl` e `dh`.
- **d20 na Tabela de Acerto:** um nível de 1 a 100, com Vantagem ou Desvantagem, e o grau.
- **Atalhos do SARP:** o local do golpe (o dado e as partes da anatomia do sistema) e os atributos da criação (6d4, tira o menor, −1, um para cada atributo do sistema).

O sistema usado é o da ficha aberta, o das suas fichas na mesa ou, fora disso, o Core. Dentro de uma mesa (com conta), cada rolagem também vai para o chat da mesa, e o mestre pode marcar **Secreta**. A rolagem livre vai com `modo: 'livre'`: a fórmula em `teste`, o total em `escolhido` e os dados em `detalhe`; os apps antigos a mostram como uma rolagem comum. O histórico da janela fica só na memória, até fechar o app. A leitura das fórmulas fica em `app/src/lib/dados.ts` (com testes), e a janela, em `app/src/componentes/JanelaDados.svelte`.

**Tema:** o ícone no menu do topo passa, a cada toque, por **Automático** (segue o claro ou escuro do sistema), **Claro** e **Escuro**, com base num cinza bem escuro. A escolha fica no aparelho. As cores ficam nas variáveis do `app/src/app.css` (`:root` e `:root[data-tema='escuro']`); o mapa tem as suas no `Tabuleiro.svelte`. Uma tela nova usa as variáveis, sem cor escrita direto, e o fundo de botão ativo é `--forte` com o texto `--sobre-forte`.

**Lista ou grade:** Fichas, Mesas (Minhas mesas e Encontrar mesas) e Oficina têm os botões **Lista** e **Grade**, junto da lista. Em grade, as fichas viram cartões com o retrato em cima e as mesas mostram só o resumo (mestre, rostos de quem joga, suas fichas e o botão de abrir; o resto fica na mesa e nas Configurações). Em lista, a Oficina mostra uma linha por item. Cada tela guarda a sua escolha no aparelho (`sarp.exibicao`): Fichas e Mesas começam em lista, a Oficina em grade, como eram. O código fica em `app/src/lib/exibicao.svelte.ts` (com teste) e `AlternarExibicao.svelte`.

**Retrato:** na aba Personagem, **Escolher retrato** põe uma imagem do personagem na ficha (o jogador na dele, o mestre nos NPCs). Uma janela mostra o quadro do recorte: arrastar move a imagem; o controle, a roda do mouse ou a pinça aproximam (até 4×); pelo teclado, as setas movem e + e − aproximam. O círculo tracejado mostra o que aparece no token do mapa. O recorte vira 256×256 no próprio aparelho, então fica com poucos KB. A ficha também guarda a **imagem original**, sem recorte, reduzida no aparelho (lado maior até 1200 px, até ~300 KB), em `ficha.retrato_original`. **Ajustar** reenquadra a partir dela (as fichas de antes da original guardam só o recorte: aí dá para aproximar e mover, mas não afastar além dele). O retrato fica em `ficha.retrato` e vai junto com a ficha: aparece na lista de fichas, no cartão da mesa, na prévia da Oficina e nos tokens do mapa. Uma ficha de `assets.npcs` também pode trazer `retrato`.

**Ver o retrato grande:** um toque no retrato abre a imagem original (ou o recorte, numa ficha sem original). Isso vale na própria ficha, na lista de fichas, no cartão da mesa (para o mestre), no token do mapa e na faixa **Na mesa**.
- **Token do mapa:** o jogador toca no token de outro personagem ou de um NPC e vê o nome e o retrato; o seu aparece no painel dele.
- **Abrir a ficha pelo nome:** no cartão, na iniciativa e no resumo (o jogador, a dele; o mestre, todas). A seta de voltar leva ao lugar de onde a pessoa veio (`app/src/lib/volta.ts`).
- **Tirar da mesa:** no cartão de cada personagem ou NPC. A ficha continua com o dono, o jogador segue na mesa, e os tokens dela saem dos mapas e da iniciativa.
- **Um token por jogador em cada mapa.** NPCs e tokens livres não têm limite.
- **Resumo dos personagens:** na tela da mesa, os jogadores veem um cartão de cada personagem, com retrato, nome, origem e estado (Ileso, Ferido, Grave, Inconsciente, Morrendo, Morto).
  - O mestre escolhe em **⚙ Configurações**: só o estado (o padrão), também os números de vida e Energia, ou nada. Esconder vale na hora.
  - **NPCs** ficam de fora. Para mostrar um (nome, retrato e estado, nunca os números), marque **Mostrar aos jogadores** no cartão dele.
  - As fichas continuam privadas: o app do mestre, com a mesa ou o mapa abertos, publica só o resumo em `mesas/{id}/resumos` (`app/src/lib/resumos.ts`). Com o app do mestre fechado, o resumo fica como estava.
- **Faixa Na mesa:** na tela da mesa, os jogadores veem os personagens e os NPCs do mapa ativo, com o nome e o retrato. A faixa respeita a névoa e os tokens escondidos.

Como os jogadores não leem as fichas dos outros, o app do mestre copia o retrato da ficha para o token. A original vai à parte, em `mesas/{mid}/mapas/{mapa}/originais/{token}`, e o token guarda só a marca dela (`original`). A original só é baixada quando alguém toca no retrato. As regras deixam o mestre gravar e todos da mesa ler; ela some com o token e com o mapa.

### Itens e carga

Na aba **Itens** da ficha:
- **Adicionar item do sistema** traz os itens do pacote, separados por tipo. **Criar item** faz um item só desta ficha (nome, peso, tipo, dano…). Ele aparece com a etiqueta "próprio" e some quando é removido.
- Cada item fica **Equipado**, **Carregando** ou **Guardado**. Guardado (baú, carroça, casa) não pesa na carga e não aparece no combate; armadura guardada não muda a AGI.
- A barra de **carga** compara o peso carregado com o derivado `carga_kg` (FOR × 5 no Core). Acima do limite, aparece o aviso "Sobrecarregado"; a penalidade fica com o mestre.
- **Dinheiro:** se o cenário tem `moedas` (Aerthe: Koronan), aparece um campo para cada moeda.
- **Comprar** põe o item (ou instala o implante) e desconta o preço; sem dinheiro, o botão mostra quanto falta. **Adicionar** e **Instalar** continuam de graça, para o que foi achado, roubado ou dado pelo mestre. **Vender** aparece se o cenário tiver `revenda`, vende uma unidade por vez e não vale para implantes nem itens próprios. Os dois têm **Desfazer**.
- **Começo do personagem** e **Kits prontos:** aparecem se o cenário os tiver. O dinheiro inicial se rola no app ou se digita o dado; dá para desfazer, e se a origem mudar depois, o app oferece ajustar a conta com o mesmo dado.
- Cada item tem uma **nota** livre (ex.: "7 virotes", "emprestado do Bob").

Na ficha YAML, isso vira `itens_proprios`, `dinheiro` e os campos `guardado` e `nota` no `equipamento`.

### Editor de sistemas: editar pacotes sem YAML

Em **Sistemas**, **Criar pacote** faz um cenário (que herda de outro) ou um módulo. **Editar** abre o editor de sistemas em qualquer pacote, com abas:
- **Geral:** nome, versão, de quem herda e módulos ligados.
- **Regras:** valores iniciais, pontos de criação e dano base. Campo vazio = usa o herdado.
- **Listas:** povos, raridades e moedas.
- **Espécies** (com subespécies e a soma dos bônus conferida na hora), **Atributos**, **Perícias**, **Itens** (os campos mudam com o tipo), **Valores derivados** (a fórmula é testada enquanto você digita), **Tipos de dano**, **Ações de combate**, **Modelos de NPC** e **Condições**.

Cada item mostra se é **herdado**, **novo**, **alterado** ou **removido**. O pacote guarda só a diferença: mudar o nome de uma perícia herdada grava `{id: combate, nome: Luta}`, e remover grava `{id: arcanismo, remover: true}`. "Desfazer mudança" e "Restaurar" voltam ao herdado. Os erros de validação aparecem no topo do editor.

Os pacotes editados ficam no aparelho. **Baixar YAML** gera o arquivo, que pode ir para a pasta `pacotes/` ou para uma mesa. Editar um pacote que vem com o app cria uma cópia sua com o mesmo id; "Voltar ao original" apaga a cópia. A Tabela de Acerto e as anatomias ainda se editam só no YAML.

**Simulador:** a aba **Simulador** do editor (em cenários, não em módulos) faz duelos entre dois lutadores com as regras do pacote, já com as mudanças salvas no aparelho. É a versão do navegador do `ferramentas/simulador.py`, para testar custos de Energia, armaduras e pesos sem o terminal.
- **Os lutadores:** cada um pode ser o **Lutador padrão** (todos os atributos e as perícias de combate num valor só) ou uma ficha do aparelho ou de exemplo, deste sistema.
- **O que dá para trocar:** a arma, as armaduras, os tipos de dano que chegam pela metade (o vampiro do Cybervamp contra balístico e perfurante) e a recuperação de Energia pela metade (Fome 4 ou mais).
- **O teste:** a distância inicial, quantos duelos (de 500 a 10 mil) e a semente (o mesmo número repete o resultado). **Comparar** roda o teste com cada arma ou cada armadura do pacote na mão de A e ordena do melhor para o pior.
- **O resultado:** quantas lutas cada um vence, os empates (ninguém caiu em 60 rodadas), a duração média em turnos e o membro que tirou o perdedor do combate.
- **As regras do duelo** (`app/src/lib/simulador.ts`): cada lutador é a ficha calculada pelo motor (PV de cada membro, Energia e recuperação, dano da arma por grau, armaduras com o teto da classe). Quem tem arma de mão corre até o outro; cada ataque gasta a Energia da arma e precisa de Sucesso Parcial; o alvo apara (se tiver arma de mão e for melhor nisso) ou esquiva; o dano cai num membro sorteado pelo dado de localização da anatomia. A diferença para o `simulador.py`: o membro atingido sai do dado da anatomia (no Core, d6, um membro por face), e não dos pesos fixos do script.

## Apps instalados: Android, Windows e Linux

O mesmo app vira programa de desktop (Tauri) e app de Android (Capacitor). Nas duas formas ele já vem dentro do instalador e funciona totalmente sem internet. As fichas ficam no aparelho; com uma conta, elas também ficam na nuvem do SARP.

**Baixar:** no GitHub, abra o repositório SARP e entre em *Releases* (coluna da direita):
- **Android:** `SARP-android.apk`. Abra o arquivo no celular. Se ele pedir, permita "instalar apps desconhecidos" para o navegador ou o gerenciador de arquivos.
- **Windows:** `SARP_x.y.z_x64-setup.exe`. Instala só para o seu usuário, sem pedir administrador.
- **Linux:** `.deb` (Ubuntu, Mint, Debian: `sudo apt install ./SARP_….deb`), `.rpm` (Fedora) ou `.AppImage` (qualquer distribuição: `chmod +x` e abrir).

**Atualizar:** o app instalado procura versão nova ao abrir, a cada 6 horas e ao voltar para ele (se a última busca foi há mais de 30 minutos; no Android, voltar ao app não o abre de novo). Quando acha, mostra um aviso no topo, com o que mudou:
- **Windows e Linux:** **Atualizar** baixa e instala a versão nova, e o SARP abre de novo. No `.deb` e no `.rpm` o Linux pede a senha de administrador, como em qualquer instalação.
- **Android:** o Android não deixa um app se instalar sozinho. **Baixar** abre o APK novo no navegador; abra o arquivo baixado para instalar por cima.
- **Depois** esconde o aviso até o app abrir de novo.
- **Quem instalou uma versão anterior à 0.15.0** precisa baixar e instalar à mão uma vez. Dali em diante, é automático.

**Conta:** em **Entrar para sincronizar**, entre com o e-mail e a senha da sua conta. O app instalado fala com a mesma nuvem que o site.

**Arquivos:** no app instalado, "Salvar arquivo" (ficha) e "Fazer backup de tudo" salvam assim:
- **Desktop:** abre a janela para você escolher onde salvar.
- **Android:** salva em `Documentos/SARP`.

**Backup:** "Fazer backup de tudo", no fim da lista de fichas, gera um arquivo só com todas as fichas e os pacotes importados. "Restaurar backup" traz tudo de volta em outro aparelho ou depois de reinstalar o app. Se uma ficha já existir, ela só é trocada pela do backup quando a do backup for mais nova.

**Backup automático:**
- **Windows, Linux e Android:** uma vez por semana, o app grava sozinho o mesmo arquivo do "Fazer backup de tudo" em `Documentos/SARP/backups` e guarda os 4 mais novos. A lista de fichas mostra a data do último.
- **Site:** o navegador não deixa gravar arquivo sem perguntar. Para quem joga sem conta (as fichas só existem naquele navegador), a lista de fichas lembra de fazer o backup depois de 30 dias sem um. **Agora não** adia o lembrete por 7 dias.

**Rolagens sem conexão:** numa ficha ligada a uma mesa, as rolagens feitas sem conexão ficam guardadas. Elas sobem para o histórico quando a internet voltar, com a hora em que foram roladas.

### Como sai uma versão nova

A compilação roda no GitHub (aba *Actions*), de graça, em computadores Linux, Windows e Android do próprio GitHub:
- **A cada envio:** só roda os testes.
- **Para gerar os instaladores:** use o botão *Run workflow* na aba Actions, ou faça um envio com `[compilar]` na mensagem (`git commit -m "Versão 0.3.0 [compilar]"`). Em uns 15 a 20 minutos aparece uma Release com o número de versão do `app/package.json` e o APK e os instaladores.

Antes de criar a tag, atualize a versão nestes três lugares:
- `app/src-tauri/tauri.conf.json`, em `version`;
- `app/android/app/build.gradle`, em `versionName`, e some 1 em `versionCode`;
- `app/package.json`, em `version`.

### Atualização automática (desktop)

O programa de computador usa o atualizador do Tauri:
1. A compilação assina cada instalador (`.exe`, `.msi`, `.AppImage`, `.deb`, `.rpm`) e manda a assinatura (`.sig`) para a Release.
2. No fim, o job **atualizador** monta o `latest.json` (`ferramentas/latest_json.py`): a versão, as notas da seção dela no `app/NOVIDADES.md` e o endereço de cada instalador.
3. O programa lê `https://github.com/Lucyfer-chan/SARP/releases/latest/download/latest.json`. Se a versão for mais nova, baixa o instalador do seu tipo e só instala se a assinatura conferir com a chave pública em `app/src-tauri/tauri.conf.json` (`plugins.updater.pubkey`).

**Chave de assinatura das atualizações:** garante que o programa só instala atualizações feitas pelo SARP.
- A parte pública fica no `tauri.conf.json`. A parte privada e a senha dela ficam nos secrets `TAURI_SIGNING_PRIVATE_KEY` e `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` do GitHub e numa cópia guardada pela pessoa dona do projeto. Elas nunca entram no git.
- Para gerar (uma vez só): na pasta `app`, rode `npx tauri signer generate -w ~/.tauri/sarp.key`. Ele pede uma senha e cria `sarp.key` (privada) e `sarp.key.pub` (pública).
- **Não perca a chave privada nem a senha.** Sem elas, os programas já instalados não aceitam mais atualizações, e todo mundo precisa reinstalar à mão.
- Sem o secret, a compilação ainda gera os instaladores, mas sem assinatura e sem `latest.json`: essa versão não chega sozinha aos programas instalados.

### Testes de tela

Os testes em `app/testes-tela/*.tela.ts` abrem o app compilado num Chromium de verdade, no tamanho de computador e de celular:
- **Sem conta:** abrir uma ficha de exemplo, rolar uma fórmula no rolador de dados (e ver o aviso de uma fórmula errada) e a versão no topo da página Novidades.
- **Com a nuvem:** duas pessoas criam conta, o mestre cria uma mesa, o jogador entra pelo código e vê a mensagem do mestre no chat. Esse usa os emuladores do Firebase, com as regras de verdade.
- **Com duas pessoas, uma de conta antiga** (`contas.tela.ts`): amigos, vitrine, agenda, XP, encontros e Oficina. As contas que vieram do servidor antigo têm uid com hífen (`sarp-12`) e já deram erro que as novas não davam: um teste novo com a nuvem deve usar `pessoaAntiga` para um dos lados (`pessoas.ts`).

O workflow **Testes de tela** roda tudo em cada Pull Request que mexe em `app/` ou `firebase/`. Se um teste falhar, o relatório, com a foto da tela e o passo a passo, fica em *Artifacts*, na página da execução. No seu computador: `cd app && npx playwright install chromium && npm run test:tela` (o teste da mesa é pulado sem os emuladores; com eles: `cd firebase && npx firebase emulators:exec --only firestore,auth --project demo-sarp "cd ../app && npm run test:tela"`).

### Compilar no seu computador (opcional)

- **Linux:**
  1. Instale o Rust (https://rustup.rs).
  2. Instale as bibliotecas: `sudo apt install libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev`.
  3. Na pasta `app`, rode `npm run desktop:build`. Os instaladores saem em `app/src-tauri/target/release/bundle/`.
  4. Para testar sem instalar, use `npm run desktop`.
- **Android:**
  1. Instale o Android Studio.
  2. Na pasta `app`, rode `npm run android:sync` e depois `npm run android:abrir`.
  3. No Android Studio, use *Build → Build APK*.
- **Windows:** só compila em Windows. O mais simples é deixar o GitHub fazer.

**Chave de assinatura do Android:** o APK da Release é assinado no GitHub, com duas chaves que ficam nos secrets, fora do repositório:
- **A chave antiga** (`ANDROID_CHAVE_ANTIGA`, o arquivo `.jks` em base64, e `ANDROID_CHAVE_ANTIGA_SENHA`): a primeira chave do SARP. Ela ficou exposta quando o repositório virou público, mas ainda assina para o Android 7 e 8 e prova a troca para a nova.
- **A chave nova** (`ANDROID_CHAVE_NOVA` e `ANDROID_CHAVE_NOVA_SENHA`): assina para o Android 9 em diante. Gerada com `keytool -genkeypair -v -keystore sarp-nova.jks -alias sarp -keyalg RSA -keysize 4096 -validity 10000`.
- **Como a troca funciona:** é a rotação de chave do Android (APK Signature Scheme v3). O APK leva uma "linhagem" em que a chave antiga assina a nova. O celular aceita a atualização por cima, sem desinstalar e sem perder as fichas. Depois disso, um APK assinado só com a chave antiga não instala mais por cima no Android 9 em diante.
- **Não perca a chave nova nem a senha dela.** Guarde uma cópia fora do GitHub. Sem ela, uma versão nova do app não instala por cima da antiga, e desinstalar apaga as fichas do celular.
- **Compilar no seu computador:** um `app/android/app/assinatura.properties` (que o git ignora) aponta para uma chave sua. Sem ele, o APK de release sai sem assinatura; para testar no celular, use o de debug.

## SARP na nuvem (pasta `firebase/`)

As contas, as fichas sincronizadas, as mesas e a Oficina ficam no **Firebase**, do Google, no plano gratuito (Spark). Não há servidor para ligar: o site fica em **https://sarp-openproject.web.app**, e os apps instalados falam com a mesma nuvem. O app continua funcionando sem internet: as mudanças ficam guardadas no aparelho e sobem quando a conexão volta.

Como funciona por dentro:
- **O "servidor dentro do app"** (`app/src/lib/nuvem/`): o app fala com a conta por uma função só, `chamar()` em `sync.ts`, com rotas como `/api/fichas` e `/api/mesas`. Essas rotas são atendidas dentro do próprio app, lendo e gravando no Firestore.
- **As regras de segurança** (`firebase/firestore.rules`) fazem o papel do servidor: dizem quem lê e quem escreve cada coisa. Elas têm testes no emulador (`firebase/testes/`).
- **Leituras ao vivo:** a mesa, as fichas da conta e a vitrine da Oficina ficam em "vigias" (listeners) que recebem só o que muda. O plano gratuito dá 50 mil leituras e 20 mil gravações por dia; o uso aparece no console do Firebase, em Firestore → Uso.
- **Publicação:** a cada merge no `main` que mexe em `app/`, `pacotes/` ou `firebase/`, o workflow **Publicar no Firebase** compila o app e publica o site, as regras e os índices. Ele usa o secret `FIREBASE_SERVICE_ACCOUNT` (a chave de serviço do projeto, que fica fora do git).
- **Manutenção diária:** o plano grátis não tem funções agendadas nem apagamento automático (TTL), então o workflow **Manutenção da nuvem** roda todo dia às 03:17 (Brasília), com a mesma chave de serviço. Ele roda o `firebase/manutencao.mjs`, que:
  - apaga as imagens do chat com mais de 30 dias, menos as fixadas pelo mestre;
  - conta o uso da nuvem (imagens, contas, fichas, mesas, mapas, mensagens, rolagens) e grava em `config/uso`.
  A página **Administração** mostra esses números em **Uso da nuvem**. As leituras e gravações do dia só aparecem no console do Firebase. Também dá para rodar a manutenção à mão em Actions.

Testes da nuvem (precisam do Java, para os emuladores; o GitHub roda em cada PR):

```
cd firebase && npm install
npm test             # regras de segurança
npm run test:app     # o app (lib/nuvem) contra os emuladores
```

O modelo de dados e a história da mudança estão no documento **Migração para o Firebase**, no projeto SARP.

### Contas

- **Entrar:** com o **e-mail** e a senha. O nome de usuário é como a mesa encontra você (aparece nas mesas e na Oficina) e não muda.
- **Criar conta:** usuário, e-mail e senha (e o código de convite, se o cadastro for por convite). Chega um link para confirmar o e-mail.
- **Esqueci minha senha:** chega um link no e-mail para criar uma senha nova.
- **Minha conta** (menu do topo → sua foto):
  - **Perfil:** foto (enquadrada num quadro redondo, como aparece, e reduzida no próprio aparelho para 256×256 antes de subir), o nome que aparece para a mesa (livre, com espaço e acento) e sua cor. Os três aparecem no histórico de rolagens, na iniciativa, na lista de membros e no painel do mestre.
  - **E-mail:** trocar o e-mail manda um link para o endereço novo; a troca só vale depois do clique.
  - **Senha:** trocar a senha desconecta os outros aparelhos.
  - **Seus dados:** "Baixar meus dados" gera um arquivo com a conta e as fichas. "Excluir minha conta" pede a senha e apaga a conta, as fichas na nuvem e as mesas em que você é mestre. As fichas continuam no aparelho.
- **Relatar um problema** (no menu do celular, em Novidades e em Minha conta): a pessoa conta o que houve, e o app junta a versão, o aparelho, a tela e os últimos erros (até 12, guardados só na memória). Tudo aparece antes do envio; e-mails e tokens são trocados, e fichas, mensagens e senha não vão. Sem conta, dá para copiar o relato. Fica em `relatos/{uid}-{hora}`, e some quando a pessoa exclui a conta.
- **Administração do SARP** (link em Minha conta, para quem é administração):
  - **Problemas relatados:** ler, copiar, marcar como resolvido e apagar. Um ponto ao lado do nome, no menu, avisa quando há relato esperando.
  - **Cadastro:** aberto, só com convite (o app pede um código de 8 letras, que vale uma vez) ou fechado.
  - **Convites:** gere um código para cada pessoa, com validade de 1 a 30 dias.
  - **Contas:** mandar o link de senha nova, bloquear e dar ou tirar administração. Para apagar a conta de outra pessoa: bloqueie no app e apague o login no console do Firebase (Authentication).
  - **A primeira administração** se faz no console do Firebase: Firestore → `contas` → o documento da conta → `admin: true`. As outras, pelo app.

Como funciona a sincronização:
- Cada ficha guarda a hora da última mudança, e a versão mais nova vence.
- Se dois aparelhos mudarem a mesma ficha sem conexão, fica a mudança feita por último, inteira. O dano e a energia que o mestre muda pela mesa se somam aos do jogador.
- **O mestre abre a ficha completa** de um jogador da mesa: o botão **Abrir ficha**, no cartão do personagem, leva para `#/mesa/{mesa}/ficha/{dono}/{ficha}`.
  - Lá está o mesmo editor de sempre, com todas as abas. As mudanças vão direto para a ficha do jogador, menos de um segundo depois da última tecla.
  - O dano, a Energia e os contadores juntam o que os dois mudaram desde que o mestre abriu. O resto vale o que foi gravado por último.
  - A ficha continua na mesa: o campo Mesa fica travado, e a nuvem confere.
  - As regras deixam o mestre gravar a ficha inteira de quem está na mesa dele, marcando `mestre_em` com a data da mudança.
  - O app do jogador sincroniza assim que a ficha muda na nuvem e mostra, na ficha, "O mestre da mesa mudou esta ficha em…", com **Entendi**.
- Apagar uma ficha apaga nos outros aparelhos na próxima sincronização.
- O app sincroniza sozinho: ao abrir, 1,5 s depois de cada mudança, a cada 30 s, e quando a conexão volta.
- **Pacotes importados:** um pacote importado em Sistemas fica só naquele aparelho. Para todos da mesa receberem, o mestre envia o pacote pela tela Mesas (veja abaixo).

### Oficina

A **Oficina** é a página de compartilhar, como a oficina da Steam. Ela fica no menu do topo. Ela fica na nuvem: quem tem conta vê o que as outras pessoas publicaram.

- **Publicar:** uma ficha vira **Personagem** ou **NPC** (botão **Publicar** no topo da ficha), e um pacote seu vira **Sistema** ou **Módulo** (botão **Publicar** em Sistemas). Os pacotes que vêm com o app não podem ser publicados. Vai sem o que é pessoal: a mesa e o dano. O id de um pacote fica reservado para quem o publicou primeiro.
- **Versões:** publicar de novo a mesma ficha ou o mesmo pacote lança uma **versão nova**, com número e "o que mudou". Quem está inscrito recebe na próxima sincronização. Cada versão pode ter até 900 KB.
- **Inscrever:** o item fica no aparelho, funciona sem conexão e se atualiza sozinho. Sistemas e módulos inscritos aparecem em Sistemas como "da Oficina"; NPCs inscritos aparecem no **Novo NPC** da mesa, em "Da Oficina". Se o autor apagar o item, a cópia continua no aparelho, sem atualizações.
- **Copiar para mim:** vira uma ficha ou um pacote seu, para mudar à vontade, sem atualizações.
- **Mapas:** um mapa de **Meus mapas** vira um item **Mapa** (botão **Publicar na Oficina** no editor; publicar de novo lança uma versão nova). Vai o desenho (paredes, portas, formas, itens, a névoa revelada) e a imagem de fundo, sem tokens; mapa e imagem juntos têm o limite de 900 KB. Mapas não têm inscrição: a página do item mostra uma prévia e o botão **Copiar para Meus mapas**, e a cópia não recebe as versões novas.
- **Explorar:** busca por nome, descrição, etiqueta ou autor; filtros por tipo e sistema; ordem por mais inscritos, melhor avaliados, atualizados ou mais novos.
- **Avaliação** de 1 a 5 estrelas (não dá para avaliar o que você publicou) e **comentários**. Quem publicou pode apagar comentários no próprio item.
- **Moderação:** qualquer pessoa denuncia um item ou comentário. As denúncias aparecem em **Administração do SARP**, onde dá para esconder o item ou o comentário, ou arquivar. Item escondido some para os outros, e o autor vê o motivo. Quem está inscrito fica com a versão que tem e não recebe as novas.
- Excluir a conta não apaga o que ela publicou: apague os itens antes, se quiser que sumam.


### Mesas

Com a conta conectada, o menu do topo ganha o item **Mesas**. A página tem duas abas: **Encontrar mesas** (a vitrine, abaixo) e **Minhas mesas** (as mesas em que você está, **Criar uma mesa** e **Entrar numa mesa** com o código).

1. **O mestre cria a mesa** e recebe um código de 6 letras (ex.: `P8KPPU`). O botão "Trocar código" invalida o anterior.
2. **Os jogadores entram** com o código, cada um na própria conta.
3. **Cada jogador liga a ficha à mesa** pelo campo Mesa, na aba Personagem.
4. **Todos abrem a mesa** pelo botão em Mesas: o mestre vê o painel completo, e os jogadores veem a iniciativa e o histórico de rolagens. A tela se atualiza a cada 3 segundos.
5. **Pacotes da mesa:** o mestre envia um pacote YAML (um homebrew, por exemplo) e ele chega nos aparelhos de todos da mesa na próxima sincronização, funcionando também sem conexão depois disso. Em Sistemas, aparece como "da mesa …".

**Configurações da mesa:** o mestre abre pelo link **⚙ Configurações**, no cartão da mesa em Minhas mesas ou no topo da tela da mesa (`#/mesas/<id>/configuracoes`). Ali ficam: o **nome** da mesa (o anúncio da vitrine muda junto), o **código de convite** (copiar, trocar ou mandar para um amigo), a **publicação** na vitrine (com os pedidos para entrar), os **jogadores** (com **Remover**) e **Apagar a mesa**. O cartão da mesa mostra só um resumo: se está na vitrine, como se entra e quantos pedidos esperam. O código fica em `app/src/componentes/ConfigMesa.svelte`.

**Próxima sessão:** no topo da tela da mesa, o mestre marca o dia, a hora e um recado, e pode avisar no chat. Cada jogador responde **Vou**, **Talvez** ou **Não vou**, ali ou no cartão da mesa em Mesas, e todos veem quem confirmou. A hora aparece no fuso de cada aparelho. Mudar a data zera as respostas; mudar só o recado, não. Na nuvem, a data fica em `mesas/{mid}.sessao` (`id`, `quando`, `nota`) e a resposta em `mesas/{mid}/membros/{uid}.presenca`, documentos que o app já acompanha: a agenda não gasta leituras a mais. O código fica em `app/src/lib/agenda.ts` (com testes) e `SessaoMesa.svelte`.

**Vitrine de mesas:** o mestre publica a mesa para outros jogadores a encontrarem. Em **Configurações da mesa**, **Publicar na vitrine** pede:
- **como os jogadores entram:** **Só por convite** (aparece, mas só entra quem tem o código), **Aberta para amigos** (os amigos do mestre, em Amigos, entram direto), **Por solicitação** (o jogador pede, com uma mensagem, e o mestre aceita ou recusa nas configurações da mesa) ou **Aberta** (qualquer pessoa com conta entra direto);
- **o sistema**, a **data prevista de início**, a **frequência** (toda semana, a cada 15 dias, uma vez por mês, sessão única ou a combinar), o **dia e horário** e um texto **sobre a mesa** (até 600 caracteres).

Em **Encontrar mesas**, cada mesa mostra o nome, o mestre, o sistema, o início, a frequência, o texto e como se entra, com o botão que vale para você: **Entrar na mesa**, **Pedir para entrar** (ou **Cancelar pedido**), **Abrir a mesa** (se você já está nela) ou a explicação de por que não dá para entrar direto. Dá para procurar por texto, filtrar por sistema e ver só as que aceitam jogadores agora. **Editar anúncio** e **Tirar da vitrine** ficam nas configurações da mesa; o código de convite nunca aparece na vitrine e continua valendo. Apagar a mesa tira o anúncio.

Na nuvem: `mesasPublicas/{mid}` (o anúncio; todo mundo com conta lê, só o mestre grava) e `mesas/{mid}/pedidos/{uid}`. As regras dos membros aceitam a entrada direta só quando o anúncio diz **Aberta**, ou **Aberta para amigos** e há uma amizade aceita com o mestre, e o mestre só põe alguém na mesa se houver um pedido dessa pessoa. O código fica em `app/src/lib/nuvem/mesasPublicas.ts`.

**Chat:** ao lado do painel, o chat da mesa tem duas abas. **Mesa** é a conversa do jogo, junto com as rolagens; **Off topic** é a conversa de fora do jogo. A aba que não está aberta mostra quantas mensagens novas chegaram. Enter envia, Shift+Enter quebra a linha, e cada mensagem tem até 1.000 caracteres. Cada pessoa apaga as próprias mensagens; o mestre apaga qualquer uma. Ninguém edita. A tela mostra as últimas 120 mensagens dos dois canais.

**Imagens no chat:** uma mensagem pode levar até 4 imagens ou GIFs, com ou sem texto. Para anexar, há o botão de imagem (no celular, ele oferece a galeria ou a câmera), colar (Ctrl+V) e arrastar e soltar no campo de escrever. A imagem aparece reduzida na mensagem; um toque a abre grande, com **Baixar**. Os limites:
- **Tipos:** só PNG, JPEG, WebP e GIF.
- **Tamanho:** até 2,5 MB cada.
- **GIF:** vai como veio, e continua animado. O GIF acima de 2,5 MB é recusado.
- **Fotos:** as grandes são reduzidas no aparelho (lado maior até 1600 px) e viram WebP. As pequenas, de até 400 KB e dentro de 1600 px, vão como vieram.
- **Validade:** cada imagem fica 30 dias na nuvem. A janela da imagem grande diz quantos dias faltam. O mestre pode **Fixar** uma imagem para ela ficar guardada (e **Desafixar** depois). A mensagem fica; no lugar de uma imagem vencida, o app avisa que ela não está mais guardada.

Como o Firebase Storage agora exige o plano Blaze, as imagens ficam no Firestore, em base64:
- o cabeçalho fica em `mesas/{mid}/anexos/{aid}` (`autor`, `mensagem`, `tipo`, `bytes`, `pedacos`, `largura` e `altura`);
- o arquivo fica em `…/anexos/{aid}/pedacos/{0..3}`, com até 900.000 caracteres por pedaço;
- a mensagem guarda só a lista `imagens`: `id`, `tipo`, `largura` e `altura` de cada uma.

O app grava o cabeçalho e os pedaços de cada imagem num lote só, e depois a mensagem. Se algo falhar no meio, apaga o que já subiu.

As regras conferem:
- o tipo;
- o tamanho (no máximo 2.621.440 bytes e 4 pedaços);
- o tamanho de cada pedaço;
- que o pedaço é do autor do cabeçalho (`getAfter`).

Quem é da mesa vê; ninguém edita; o autor ou o mestre apaga. Apagar a mensagem leva os anexos junto, e apagar a mesa (ou a conta do mestre) também. Cada imagem é baixada só quando aparece na tela, uma vez por sessão. Cada leitura custa 1 + o número de pedaços da cota grátis de leituras. O código fica em `app/src/lib/anexos.ts` (com testes) e `app/src/componentes/ImagemChat.svelte`.

**Rolagens:** toda rolagem feita numa ficha ligada à mesa aparece na aba Mesa do chat, que todos veem ao vivo. O mestre também rola pelo painel, tocando num atributo ou perícia do personagem. Ele pode marcar a rolagem como **secreta**, e aí só ele a vê.

**Dano e energia pelo mestre:** no cartão de cada personagem, o mestre toca no membro (ou rola o d6 do local do golpe), digita o valor e aplica Dano ou Cura. O dano agravado é calculado pelas regras do sistema. Também dá para gastar energia ou recuperar a de um turno.

O mestre manda só a diferença ("+300 de dano no tronco"), nunca a ficha inteira. Por isso, se o jogador também mexer na ficha ao mesmo tempo, mesmo sem conexão, nada se perde. O dano e a energia dos dois lados se somam, e o resto da ficha fica com a versão mais nova.

**NPCs:** no painel, **Novo NPC** abre um formulário:
- **Modelo** (Guarda, Soldado, Bandido, Mercador…): os pontos de atributo e perícia seguem a criação de personagem do sistema, multiplicados pelo **nível** (Fraco 0,5 · Comum 1 · Experiente 1,5 · Veterano 2 · Lendário 3). Os atributos principais do modelo recebem mais pontos, e os itens do cenário já vêm equipados.
- **Espécie:** nenhuma, uma escolhida ou sorteada (a subespécie é sorteada).
- **Quantos:** cria um grupo de uma vez ("Guarda", "Guarda 2", "Guarda 3"…).
- **Em branco:** cria a ficha vazia e abre o editor, como antes.

Os modelos ficam em `modelos_npc` nos pacotes: o Core define os papéis e o cenário acrescenta os itens. Dá para criar os seus no editor de sistemas. "Duplicar" continua fazendo cópias numeradas com a saúde cheia.

**Encontros preparados:** no painel, **Encontros** guarda grupos de NPCs montados antes da sessão. Só o mestre vê a lista.
- **Montar:** um nome, anotações, um mapa da mesa (opcional) e até 12 tipos de NPC, com a quantidade de cada um (40 no total). Os NPCs vêm dos modelos do sistema (com nível e espécie), do cenário, das inscrições na Oficina ou das fichas do mestre.
- **Trazer à mesa:** cria as fichas e, se houver mapa, põe os tokens em casas livres perto do meio, escondidos dos jogadores até o mestre mostrar. Dá para abrir o mapa para os jogadores junto.
- **Recolher:** tira da mesa as fichas daquele encontro, os tokens e a vez deles no combate. O encontro continua guardado para outra vez.
- **Por dentro:** os encontros ficam em `mesas/{mid}/encontros/{id}`, que as regras só deixam o mestre ler. Cada ficha criada leva `ficha.encontro`, que é como o Recolher acha as dele. O código fica em `app/src/lib/encontros.ts` (com testes), `app/src/lib/nuvem/encontros.ts` e `Encontros.svelte`.

**NPCs do cenário:** o botão **NPCs do cenário**, ao lado de **Novo NPC**, mostra os NPCs prontos que o cenário e os módulos dele trazem (`assets.npcs`), separados por grupo, com busca e filtro. **Trazer à mesa** cria uma cópia da ficha como NPC do mestre, com a saúde cheia. Se já houver um com o mesmo nome, o app pergunta e numera o novo ("Viktor Drakul 2"). A cópia não muda quando o cenário muda. Só o mestre vê a lista. **NPCs do cenário** e **Novo NPC** usam o sistema da mesa: o das fichas dos jogadores (sem jogadores, o das fichas do mestre; sem fichas, o dos pacotes enviados à mesa). Só aparece a escolha de sistema se a mesa ainda não tiver nenhum, ou se as fichas forem de sistemas diferentes.

**Diário:** o botão **Diário** na tela da mesa abre as notas da campanha. Todos da mesa leem e escrevem; quem escreveu ou o mestre editam e apagam. O mestre pode marcar uma nota como **privada** (só ele vê) e **fixar** notas no topo. Se duas pessoas editarem a mesma nota, quem salvar por último é avisado e escolhe se fica com o próprio texto. Sem conexão, o diário mostra a última cópia guardada.

**Registro da sessão:** no Diário, o botão **Registro da sessão** junta as rolagens e as falas do chat da mesa de um período (da última hora até as últimas 24) numa nota nova, em ordem de hora e com o dia separando quando passa da meia-noite. A nota abre no formulário, para a pessoa revisar e mudar antes de salvar.
- **Opções:** incluir o off topic; para o mestre, incluir as rolagens secretas (a nota já vem marcada como privada).
- **Imagens:** o registro diz quantas a mensagem tinha. As imagens não vão para a nota.
- **Tamanho:** uma nota guarda até 50 mil caracteres. Um registro maior é cortado, com um aviso no fim.
- **Como funciona:** a rota `GET /api/mesas/{id}/registro/{desde}` (`nuvem/mesa.ts`) busca até mil rolagens e mil mensagens desde aquela hora; os jogadores só recebem as rolagens abertas. O texto sai de `lib/registro.ts`.

**Meus mapas:** o editor de mapas livre, fora das mesas (item **Mapas** do menu do topo, com conta). Os mapas ficam na conta. Cada um abre no mesmo editor do mapa da mesa (sem tokens e sem jogadores), vai para a Oficina pelo botão **Publicar na Oficina** e serve de começo para o mapa de uma mesa: no mapa da mesa, **Novo mapa** → **Começar de** um dos seus mapas (a mesa recebe uma cópia). O caminho contrário também existe: **Este mapa** → **Salvar uma cópia em Meus mapas**. Os tokens nunca vão junto: eles são de cada mesa.

**Amigos:** a aba **Amigos** do menu (com conta) junta os amigos e as conversas privadas.
- **Adicionar:** pelo nome de usuário. A outra pessoa vê o pedido em **Pedidos para você** e aceita ou recusa; quem pediu vê o pedido em **Esperando resposta** e pode cancelar. Se os dois pedirem, o segundo pedido já aceita o primeiro.
- **Conversa:** texto (Enter envia, Shift+Enter quebra a linha), com o dia separando as mensagens. A lista mostra a última mensagem de cada amigo e marca as não lidas.
- **Rolar dados na conversa:** com a conversa aberta, o rolador (botão **Dados**, no canto ou na própria conversa) manda cada rolagem para ela, como faz numa mesa. Dá para desmarcar e rolar só para si.
- **Compartilhar:** o botão **Compartilhar** da conversa manda um convite de uma mesa de que você é mestre (o amigo entra com um toque) ou uma criação da Oficina (as suas e as em que você se inscreveu; abre na Oficina). O mesmo cartão sai do botão **Convidar um amigo**, ao lado do código de convite em Mesas, e do **Mandar para um amigo**, na página de cada criação da Oficina.
- **Deixar de ser amigo e bloquear** (menu ⋯ da conversa): desfazer a amizade tira a conversa da lista dos dois. Bloquear também impede a pessoa de mandar pedidos de novo.
- **Perfil:** o nome e a foto das pessoas são links para o perfil delas (`#/perfil/<usuario>`): nas mesas, no chat e nas rolagens da mesa, no diário, na vitrine, nos pedidos e nas conversas. Onde a tela não tem a foto da pessoa à mão (a vitrine, os pedidos para entrar), o link busca o perfil público e guarda por 5 minutos. O perfil mostra a foto, o nome, os pronomes, a bio, os itens em destaque, as mesas em comum e o botão que vale (**Adicionar como amigo**, **Aceitar**, **Cancelar pedido**, **Conversar**), para quem joga junto virar amigo com um toque. Na nuvem, a rota `GET /api/perfis/{usuario}` lê `perfis/{uid}`. O código fica em `app/src/componentes/Perfil.svelte` e `LinkPerfil.svelte`.
- **Sobre você** (Minha conta): o que aparece no perfil além do nome e da foto.
  - **Pronomes:** um da lista (ela/dela, ele/dele, elu/delu, ela/ele, qualquer pronome), personalizados (até 30 caracteres) ou nenhum.
  - **Bio:** até 250 caracteres, com emojis (cada emoji conta 1) e quebras de linha (no máximo uma linha em branco seguida).
  - **Em destaque:** até 3 itens, escolhidos entre as fichas, os mapas de Meus mapas, os sistemas e os módulos, na ordem que a pessoa quiser. O que está publicado na Oficina vira link para a página dele, e o personagem aparece com o retrato da ficha (uma miniatura de 96 × 96 guardada no perfil, atualizada ao abrir Minha conta). Um item publicado depois de escolhido ganha o link ao publicar (ou ao abrir Minha conta).
  - Na nuvem, ficam em `perfis/{uid}` (`pronomes`, `bio` e `destaques`, cada destaque com `tipo`, `titulo`, `detalhe`, `origem`, `oficina` e `imagem`). As regras conferem o formato e os limites. O código fica em `app/src/lib/perfil.ts` (com testes), `SobreVoce.svelte` e `DestaquesPerfil.svelte`.
- **Botão Chat:** com conta, o botão **Chat** fica no canto de baixo, logo acima do **Dados**, com o número de conversas não lidas e pedidos de amizade. Ele abre uma janela com as conversas (a conversa abre ali mesmo, com rolagens e Compartilhar), os pedidos esperando e um atalho para o chat de cada mesa. Com uma conversa aberta nessa janela, o rolador de dados manda as rolagens para ela. Esc fecha. O código fica em `app/src/componentes/ChatFlutuante.svelte`.
- **Na nuvem:** `amizades/{par}` (o par são os dois uids em ordem), `conversas/{par}/mensagens` e `bloqueios/{quem}_{bloqueado}`. As regras deixam só os dois lerem a conversa e só amigos escreverem, e o convite de mesa só sai do mestre dela, com o código de verdade. Excluir a conta desfaz as amizades. O código fica em `app/src/lib/nuvem/amigos.ts` e `app/src/lib/amigos.svelte.ts`.

**Mapa:** o botão **Mapa** na tela da mesa abre o mapa. Cada casa vale 1,5 m.
- **O mestre** cria mapas (grid de quadrados ou hexágonos, até 120 × 120 casas) e desenha com a barra de ferramentas:
  - **paredes** em três espessuras, ligando cantos de casas (a parede continua do último canto; duplo clique ou Esc para parar; Alt solta do grid);
  - **portas e janelas**, abertas, fechadas ou trancadas;
  - **formas** (retângulo, círculo, polígono) com cor e opacidade, que podem marcar terreno que não deixa passar;
  - **itens**, com ícone, descrição e o que acontece ao interagir;
  - **tokens** das fichas da mesa, de NPCs ou livres, de 1, 2 ou 3 casas, que podem ficar escondidos dos jogadores;
  - **imagem de fundo**, reduzida no aparelho até ~700 KB.
- **Os jogadores** veem o mapa que o mestre mostrar ("Mostrar aos jogadores"), ao vivo, e **arrastam o token da própria ficha**:
  - enquanto arrasta, o mapa mostra o caminho, as casas e o custo; o caminho desvia de paredes, portas e janelas fechadas e terreno que não deixa passar, e não corta quinas na diagonal;
  - fora de combate, mover é livre;
  - em combate, só na vez da ficha, e cada casa custa a Energia da ação "Mover (1,5 m)" do sistema (2 no Core), descontada da ficha. Sem Energia para o caminho todo, o token não sai do lugar;
  - não dá para terminar numa casa com outro token à vista;
  - as regras do Firestore conferem que o jogador só muda a posição do token da própria ficha, e só na vez dela.
- **O mestre** move qualquer token a qualquer hora, sem custo.
- **Névoa de guerra** (liga e desliga em "Este mapa"):
  - cada jogador vê só o que os tokens dele enxergam; paredes e portas fechadas bloqueiam a visão, janelas e portas abertas não. Com "Cada jogador vê também o que os outros personagens enxergam", a visão é do grupo todo;
  - o mestre revela ou cobre áreas com os pincéis ☀ e ☁ (1, 3 ou 7 casas), ou com "Revelar tudo" e "Cobrir tudo"; o revelado fica à vista mesmo longe dos tokens;
  - tokens e itens na névoa não aparecem para os jogadores;
  - o botão **Névoa** no topo do mapa liga e desliga; o mestre vê tudo, com o que os jogadores não veem hachurado e as áreas que ele revelou com contorno amarelo (a legenda fica ao lado), e **Ver como os jogadores** mostra o mapa exatamente como eles veem;
  - a névoa é desenhada no aparelho de cada um: o mapa inteiro chega a todos da mesa, então ela esconde da tela, não dos dados.
- **Desfazer:** Ctrl+Z ou o botão Desfazer. **Apagar:** Delete. Arrastar move tokens e itens; a roda do mouse ou a pinça dá zoom.
- **Agir pelo mapa** (o jogador clica no próprio token; o mestre seleciona um NPC com ficha):
  - **Atacar:** "Atacar com…" a arma e um clique no alvo. O app confere o alcance (corpo a corpo até o alcance da arma, 1,5 m sem ele; à distância até o alcance máximo) e a linha de visão (paredes e portas fechadas no meio impedem), rola Combate ou Mira (com Desvantagem sem proficiência ou com coice) e gasta a Energia da arma. Os tiros precisam da **dificuldade** do mapa ("Este mapa" → Tiros; Sucesso Parcial se o mestre não escolher), um grau a mais além do alcance efetivo (ou Desvantagem, se o sistema tiver `distancia: {alem_alcance_efetivo: desvantagem}`);
  - **o app do mestre resolve:** a melhor reação que o alvo pode pagar (aparar, aparar com escudo ou esquivar; contra tiros, esquiva com Desvantagem; no empate, vence quem reage), o local do golpe, a armadura e o dano, gravados na ficha do alvo. O jogador não pode mudar a ficha de outra pessoa, então o pedido fica esperando até o app do mestre estar aberto na mesa ou no mapa;
  - **portas e janelas:** junto delas (até 1,5 m), um clique abre ou fecha; trancadas, só o mestre abre. O app do mestre confirma;
  - **itens:** junto deles, um clique mostra o que o mestre escreveu em "Ao interagir";
  - em combate, tudo só na vez da ficha e com a Energia da ação (portas e itens custam a de "Usar um objeto");
  - o **Registro**, ao lado do mapa, mostra as últimas ações e os resultados; o mestre pode limpá-lo.

**Iniciativa:** "Rolar iniciativa" rola a perícia Iniciativa de todos os personagens da mesa, NPCs incluídos, e monta a ordem:
- quem tira o maior grau vai primeiro;
- no empate de grau, vence o maior d20;
- se ainda empatar, vence o maior nível.

"Próxima vez" passa para o seguinte e, ao fim da ordem, começa a próxima rodada. Com "Recuperar energia no começo da vez" marcado, cada personagem recupera a energia de um turno quando chega a vez dele. Os jogadores veem a ordem e de quem é a vez.

**Aviso de vez:** quando chega a vez de um personagem do jogador (não de um NPC), o app avisa em qualquer tela, não só na da mesa:
- **Sempre:** uma faixa no topo ("É a vez de Mara · rodada 3 em…", com **Abrir a mesa**), um som curto e, no celular, uma vibração. A faixa some quando a vez passa.
- **Com o app escondido:** uma notificação do sistema (navegador, Windows, Linux ou Android), se a pessoa marcou **Avisar no aparelho quando for a vez do meu personagem**, em Mesas, ou tocou em **Avisar também com o app escondido**, na faixa. Marcar pede a permissão do aparelho.
- **Com o app fechado, não há aviso:** o plano grátis do Firebase não tem servidor para mandar notificações.
- **Como funciona:** o app vigia o documento do combate de cada mesa em que a pessoa tem personagem e não é mestre. Ele só lê quando o combate muda (`vigiarCombates`, em `nuvem/mesa.ts`; `lib/avisoVez.svelte.ts`).

Quem pode fazer o quê:
- **Só o mestre:** o painel com os personagens, dano e energia nas fichas, NPCs, iniciativa, rolagens secretas, notas privadas, pacotes, código, remover jogadores e apagar a mesa.
- **O jogador:** edita a própria ficha, vê a iniciativa e o histórico, escreve no diário e pode sair da mesa quando quiser.

As rolagens são feitas no aparelho de quem rola. Numa mesa entre amigos isso basta, mas não é à prova de quem quiser trapacear mexendo no navegador.

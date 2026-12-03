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
- **cultura** (`culturas`) é a criação; pode ter `opcoes` internas (ex.: orc da estepe ou da cidade);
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
- **Dano** = 200 × Mod × grau; ataque surpresa dobra o dano e o alvo não reage.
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
  - `regras_tracos.grupos: [{id, nome, categorias, pontos, maximo_negativos}]`: traços dessas categorias gastam de um total próprio (no Cybervamp, os Antecedentes têm 15 pontos), separado do geral.
  - `pontos_tracos: N` numa camada de origem (espécie, subespécie, cultura, posição, traço) soma N pontos ao total geral.
  - `custos_por_nivel: [1, 2, 3, 4, 6]` num traço: o custo acumulado de cada nível. A tela mostra Nível 1 a 5 e grava o custo; um custo fora da lista vira aviso.
  - `tracos_minimos: {recursos: 3}` numa camada de origem: o nível mínimo daquele traço (em níveis, não em custo). Sem ele, a ficha recebe um aviso; ao escolher a posição, a tela já preenche o mínimo. O maior mínimo entre as camadas vale.
- **Gerações** (`geracoes: {rotulo, padrao, niveis}`): cada nível (`valor`, `nome`) pode trocar `pontos_atributos` (do método de compra), `maximo_atributo` (vale na criação e depois; conta a origem e os bônus da ficha, não o equipamento), `pontos_pericias`, `maximo_pericia` (na criação), `pontos_tracos`, os pontos de cada grupo de traços (`grupos: {antecedentes: 9}`) e `niveis_poderes` (níveis de poder de graça, acima dos iniciais). O que faltar segue `criacao` e `regras_tracos`. Na ficha, `ficha.geracao`; sem ela, vale a `padrao`. Uma espécie ou subespécie com `geracoes: [7]` só aceita essas, e as outras viram aviso.
- **Teto de perícia** (`criacao.pericias.teto_atributo: 5`): o teto de cada perícia é o maior atributo ligado a ela (sem o equipamento) × esse número, até o nível máximo (100). Contra o teto contam os pontos e os bônus da origem (espécie, cultura, posição, traços); os bônus de poderes, de equipamento e a Mobilidade não. Passar dele dá o aviso "Acima do teto". Uma perícia sem `atributos` não tem teto. Sem o campo no pacote, não há teto.
- **Máximos da criação:** um atributo acima do máximo (`maximo_atributo` da geração ou `criacao.atributos.maximo_na_criacao`) recebe o aviso "Acima do máximo"; uma perícia com mais pontos que o máximo da criação aparece nos avisos da criação.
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

### Itens e carga

Na aba **Itens** da ficha:
- **Adicionar item do sistema** traz os itens do pacote, separados por tipo. **Criar item** faz um item só desta ficha (nome, peso, tipo, dano…). Ele aparece com a etiqueta "próprio" e some quando é removido.
- Cada item fica **Equipado**, **Carregando** ou **Guardado**. Guardado (baú, carroça, casa) não pesa na carga e não aparece no combate; armadura guardada não muda a AGI.
- A barra de **carga** compara o peso carregado com o derivado `carga_kg` (FOR × 5 no Core). Acima do limite, aparece o aviso "Sobrecarregado"; a penalidade fica com o mestre.
- **Dinheiro:** se o cenário tem `moedas` (Aerthe: Koronan), aparece um campo para cada moeda.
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

## Apps instalados: Android, Windows e Linux

O mesmo app vira programa de desktop (Tauri) e app de Android (Capacitor). Nas duas formas ele já vem dentro do instalador e funciona totalmente sem internet. As fichas ficam no aparelho, e o servidor da mesa é opcional.

**Baixar:** no GitHub, abra o repositório SARP e entre em *Releases* (coluna da direita):
- **Android:** `SARP-android.apk`. Abra o arquivo no celular. Se ele pedir, permita "instalar apps desconhecidos" para o navegador ou o gerenciador de arquivos.
- **Windows:** `SARP_x.y.z_x64-setup.exe`. Instala só para o seu usuário, sem pedir administrador.
- **Linux:** `.deb` (Ubuntu, Mint, Debian: `sudo apt install ./SARP_….deb`), `.rpm` (Fedora) ou `.AppImage` (qualquer distribuição: `chmod +x` e abrir).

**Para entrar no servidor da mesa** pelo app instalado, use **Entrar para sincronizar** e digite o endereço que o servidor mostra ao ligar (ex.: `http://192.168.0.10:2277`). O app guarda o último endereço usado.

**Arquivos:** no app instalado, "Salvar arquivo" (ficha) e "Fazer backup de tudo" salvam assim:
- **Desktop:** abre a janela para você escolher onde salvar.
- **Android:** salva em `Documentos/SARP`.

**Backup:** "Fazer backup de tudo", no fim da lista de fichas, gera um arquivo só com todas as fichas e os pacotes importados. "Restaurar backup" traz tudo de volta em outro aparelho ou depois de reinstalar o app. Se uma ficha já existir, ela só é trocada pela do backup quando a do backup for mais nova.

**Rolagens sem conexão:** numa ficha ligada a uma mesa, as rolagens feitas sem conexão ficam guardadas. Elas sobem para o histórico quando o servidor voltar, com a hora em que foram roladas.

### Como sai uma versão nova

A compilação roda no GitHub (aba *Actions*), de graça, em computadores Linux, Windows e Android do próprio GitHub:
- **A cada envio:** só roda os testes.
- **Para gerar os instaladores:** use o botão *Run workflow* na aba Actions, ou faça um envio com `[compilar]` na mensagem (`git commit -m "Versão 0.3.0 [compilar]"`). Em uns 15 a 20 minutos aparece uma Release com o número de versão do `app/package.json` e o APK e os instaladores.

Antes de criar a tag, atualize a versão nestes três lugares:
- `app/src-tauri/tauri.conf.json`, em `version`;
- `app/android/app/build.gradle`, em `versionName`, e some 1 em `versionCode`;
- `app/package.json`, em `version`.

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

**Chave de assinatura do Android:** o arquivo `app/android/app/sarp-release.jks` e a senha dele, em `assinatura.properties`, assinam o APK.
- **Não perca esse arquivo.** Sem ele, uma versão nova do app não instala por cima da antiga, e desinstalar apaga as fichas do celular.
- Ele está no repositório porque o repositório é privado. Se um dia o repositório ficar público, gere uma chave nova antes.

## Servidor da mesa (pasta `servidor/`)

O servidor guarda as contas e as fichas, e serve o próprio app. Com ele, a mesma ficha aparece no computador e no celular, e o que um aparelho muda chega no outro. O app continua funcionando sem o servidor: as mudanças ficam guardadas no aparelho e sobem quando ele voltar.

Precisa só do Node.js 22.13 ou mais novo, sem `npm install`.

```
cd app && npm run build      # compila o app (uma vez, e de novo quando o app mudar)
cd ../servidor && npm start  # liga o servidor
```

Ao ligar, ele mostra os endereços:

```
SARP rodando.
  Neste computador:  http://localhost:2277
  Na rede de casa:   http://192.168.0.10:2277
```

Abra o endereço "na rede de casa" no celular (ele precisa estar no mesmo Wi-Fi). Em **Entrar para sincronizar**, no rodapé da lista, crie a conta no primeiro aparelho e entre com ela nos outros.

**Atualizar e ligar de uma vez:** `ferramentas/atualizar-servidor.sh` desliga o servidor, faz backup do banco (em `servidor/backups`, os 10 mais novos), baixa o `main` do GitHub, recompila o app se ele mudou e liga de novo, junto com o túnel (abaixo). Com `--fundo`, liga em segundo plano (log em `servidor/servidor.log`); `--parar` só desliga; `--ligar` liga sem atualizar. Numa pasta que ainda não é cópia do git, ele guarda tudo num `.tar.gz` ao lado e a transforma em cópia. `config.json` e o banco nunca são tocados. Precisa do git com acesso ao repositório privado (o jeito mais fácil: `gh auth login` e `gh auth setup-git`).

**Acesso de fora de casa:** o script também abre um **túnel rápido da Cloudflare** (`trycloudflare.com`), que dá um endereço `https://…trycloudflare.com` para quem está fora da rede de casa, sem abrir porta no roteador e mesmo com CGNAT. Na primeira vez, ele baixa o `cloudflared` oficial para `~/.local/bin`. O endereço **muda cada vez que o servidor liga**: o script mostra o novo (e avisa por notificação quando roda sem terminal), e ele fica em `servidor/endereco-externo.txt` para você mandar ao grupo. Para ligar só na rede de casa, use `--sem-tunel`. Às vezes a Cloudflare recusa criar o túnel (erro 429); o script tenta de novo até 4 vezes, esperando cada vez mais, e `--tunel` reabre só o túnel, sem desligar o servidor. O túnel rápido é um serviço de teste da Cloudflare, sem garantia de funcionamento; para um endereço fixo, é preciso um domínio próprio na Cloudflare. Pelo túnel, o limite de tentativas de login usa o IP real de quem entra (cabeçalho `CF-Connecting-IP`), aceito só em conexões do próprio computador.

A configuração fica num arquivo `servidor/config.json`, que é opcional. Copie o `config.exemplo.json` e ajuste. As variáveis de ambiente, se definidas, têm prioridade.

| Configuração | Padrão | Para que serve |
| --- | --- | --- |
| `porta` (`PORTA`) | 2277 | Porta do servidor |
| `dados` (`SARP_DADOS`) | `servidor/sarp.db` | Arquivo do banco. **Faça backup dele**: são todas as contas e fichas. |
| `cadastro` (`SARP_CADASTRO`) | `aberto` | Modo de cadastro **inicial** (`aberto`, `convite` ou `fechado`). Depois a administração muda pelo app. |
| `smtp` (`SARP_SMTP_*`) | desligado | Envio de e-mail (veja abaixo) |

### Contas

- **Administração:** a **primeira conta** criada no servidor vira a administração. Em bancos antigos, vira a conta mais antiga. Quem é administração vê o link **Administração do servidor** em Minha conta.
- **Minha conta** (rodapé da lista → seu nome):
  - **Perfil:** foto (reduzida no próprio aparelho para 256×256 antes de subir), o nome que aparece para a mesa (livre, com espaço e acento) e sua cor. Os três aparecem no histórico de rolagens, na iniciativa, na lista de membros e no painel do mestre. O usuário de login não muda.
  - **E-mail:** cadastre e confirme com o código de 6 números que chega por e-mail. Com o e-mail confirmado, "Esqueci minha senha", na tela de entrar, manda um código para redefinir a senha.
  - **Senha:** trocar a senha desconecta os outros aparelhos; o aparelho em uso continua conectado.
  - **Aparelhos conectados:** onde a conta está logada e quando foi o último acesso. Dá para desconectar um aparelho ou todos os outros.
  - **Seus dados:** "Baixar meus dados" gera um arquivo com conta, fichas, mesas e rolagens. "Excluir minha conta" pede a senha e apaga a conta, as fichas no servidor e as mesas em que você é mestre. As fichas continuam no aparelho.
- **Administração do servidor:**
  - **Cadastro:** aberto (qualquer um da rede cria conta), só com convite (o app pede um código de 8 letras, que vale uma vez) ou fechado.
  - **Convites:** gere um código para cada pessoa, com validade de 1 a 30 dias.
  - **Contas:** redefinir a senha de quem esqueceu (funciona mesmo sem e-mail), bloquear (desconecta na hora), dar ou tirar administração e excluir. O servidor nunca fica sem pelo menos uma administração.
- **Esqueceu a senha da administração (e não tem e-mail)?** No computador do servidor, na pasta `servidor/`, rode `npm run senha`. Ele mostra as contas, pergunta qual e a senha nova. Funciona com o servidor ligado ou desligado.

### Ligar o e-mail com o Gmail

O servidor manda os códigos de confirmação e de recuperação de senha usando uma conta do Gmail. Use uma conta só para isso, se preferir.

1. A conta Google precisa de **verificação em duas etapas** ligada (https://myaccount.google.com/security).
2. Crie uma **senha de app** em https://myaccount.google.com/apppasswords. Dê um nome, como "SARP", e copie os 16 caracteres.
3. Copie `servidor/config.exemplo.json` para `servidor/config.json` e preencha:
   ```json
   {
     "smtp": {
       "host": "smtp.gmail.com",
       "porta": 465,
       "usuario": "seu.email@gmail.com",
       "senha": "abcd efgh ijkl mnop",
       "remetente": "SARP <seu.email@gmail.com>"
     }
   }
   ```
4. Reinicie o servidor. Ele deve mostrar `E-mail: smtp.gmail.com (seu.email@gmail.com)`.

O `config.json` tem a senha de app: ele fica **fora** do repositório (está no `.gitignore`). Sem e-mail configurado, tudo continua funcionando; só a confirmação e a recuperação por e-mail ficam desligadas, e quem esquecer a senha pede para a administração redefinir.

Como funciona a sincronização:
- Cada ficha guarda a hora da última mudança, e a versão mais nova vence.
- Se dois aparelhos mudarem a mesma ficha sem conexão, fica a mudança feita por último, inteira.
- Apagar uma ficha apaga nos outros aparelhos na próxima sincronização.
- O app sincroniza sozinho: ao abrir, 1,5 s depois de cada mudança, a cada 30 s, e quando a conexão volta.

Limites desta versão:
- **Fora de casa:** o servidor só é visto na rede de casa. Para acessar de fora, o jeito mais simples e seguro é o [Tailscale](https://tailscale.com), que liga os seus aparelhos numa rede privada. Abrir a porta no roteador não é recomendado, porque a conexão não é criptografada (é HTTP, não HTTPS).
- **App offline no celular:** pela rede de casa (HTTP), o celular não guarda o app para abrir sem o servidor ligado. As fichas continuam salvas, mas a página precisa do servidor para carregar. No computador, por `localhost`, isso funciona. Com Tailscale e HTTPS, funciona também no celular.
- **Pacotes importados:** um pacote importado em Sistemas fica só naquele aparelho. Para todos da mesa receberem, o mestre envia o pacote pela tela Mesas (veja abaixo).

### Oficina

A **Oficina** é a página de compartilhar, como a oficina da Steam. O link fica no rodapé da lista de fichas. Ela mora no servidor: quem tem conta nele vê o que as outras pessoas publicaram.

- **Publicar:** uma ficha vira **Personagem** ou **NPC** (botão **Publicar** no topo da ficha), e um pacote seu vira **Sistema** ou **Módulo** (botão **Publicar** em Sistemas). Os pacotes que vêm com o app não podem ser publicados. Vai sem o que é pessoal: a mesa e o dano. O id de um pacote fica reservado para quem o publicou primeiro.
- **Versões:** publicar de novo a mesma ficha ou o mesmo pacote lança uma **versão nova**, com número e "o que mudou". Quem está inscrito recebe na próxima sincronização.
- **Inscrever:** o item fica no aparelho, funciona sem conexão e se atualiza sozinho. Sistemas e módulos inscritos aparecem em Sistemas como "da Oficina"; NPCs inscritos aparecem no **Novo NPC** da mesa, em "Da Oficina". Se o autor apagar o item, a cópia continua no aparelho, sem atualizações.
- **Copiar para mim:** vira uma ficha ou um pacote seu, para mudar à vontade, sem atualizações.
- **Explorar:** busca por nome, descrição, etiqueta ou autor; filtros por tipo e sistema; ordem por mais inscritos, melhor avaliados, atualizados ou mais novos.
- **Avaliação** de 1 a 5 estrelas (não dá para avaliar o que você publicou) e **comentários**. Quem publicou pode apagar comentários no próprio item.
- **Moderação:** qualquer pessoa denuncia um item ou comentário. As denúncias aparecem em **Administração do servidor**, onde dá para esconder o item ou o comentário, ou arquivar. Item escondido some para os outros, e o autor vê o motivo. Quem está inscrito fica com a versão que tem e não recebe as novas.
- Excluir a conta apaga o que ela publicou; "Baixar meus dados" inclui as publicações.

**Oficina central:** a API da Oficina (`/api/oficina`) é separada do resto e não depende de mesas nem de fichas. Hoje o app usa a Oficina do próprio servidor da conta; um servidor SARP na internet pode servir de Oficina central quando o app ganhar a opção de apontar para outro endereço.

### Mesas

Com a conta conectada, o rodapé da lista ganha o link **Mesas**.

1. **O mestre cria a mesa** e recebe um código de 6 letras (ex.: `P8KPPU`). O botão "Trocar código" invalida o anterior.
2. **Os jogadores entram** com o código, cada um na própria conta.
3. **Cada jogador liga a ficha à mesa** pelo campo Mesa, na aba Personagem.
4. **Todos abrem a mesa** pelo botão em Mesas: o mestre vê o painel completo, e os jogadores veem a iniciativa e o histórico de rolagens. A tela se atualiza a cada 3 segundos.
5. **Pacotes da mesa:** o mestre envia um pacote YAML (um homebrew, por exemplo) e ele chega nos aparelhos de todos da mesa na próxima sincronização, funcionando também sem conexão depois disso. Em Sistemas, aparece como "da mesa …".

**Rolagens:** toda rolagem feita numa ficha ligada à mesa vai para o histórico, que todos veem ao vivo. O mestre também rola pelo painel, tocando num atributo ou perícia do personagem. Ele pode marcar a rolagem como **secreta**, e aí só ele a vê.

**Dano e energia pelo mestre:** no cartão de cada personagem, o mestre toca no membro (ou rola o d6 do local do golpe), digita o valor e aplica Dano ou Cura. O dano agravado é calculado pelas regras do sistema. Também dá para gastar energia ou recuperar a de um turno.

O mestre manda só a diferença ("+300 de dano no tronco"), nunca a ficha inteira. Por isso, se o jogador também mexer na ficha ao mesmo tempo, mesmo sem conexão, nada se perde. O dano e a energia dos dois lados se somam, e o resto da ficha fica com a versão mais nova.

**NPCs:** no painel, **Novo NPC** abre um formulário:
- **Modelo** (Guarda, Soldado, Bandido, Mercador…): os pontos de atributo e perícia seguem a criação de personagem do sistema, multiplicados pelo **nível** (Fraco 0,5 · Comum 1 · Experiente 1,5 · Veterano 2 · Lendário 3). Os atributos principais do modelo recebem mais pontos, e os itens do cenário já vêm equipados.
- **Espécie:** nenhuma, uma escolhida ou sorteada (a subespécie é sorteada).
- **Quantos:** cria um grupo de uma vez ("Guarda", "Guarda 2", "Guarda 3"…).
- **Em branco:** cria a ficha vazia e abre o editor, como antes.

Os modelos ficam em `modelos_npc` nos pacotes: o Core define os papéis e o cenário acrescenta os itens. Dá para criar os seus no editor de sistemas. "Duplicar" continua fazendo cópias numeradas com a saúde cheia.

**Diário:** o botão **Diário** na tela da mesa abre as notas da campanha. Todos da mesa leem e escrevem; quem escreveu ou o mestre editam e apagam. O mestre pode marcar uma nota como **privada** (só ele vê) e **fixar** notas no topo. Se duas pessoas editarem a mesma nota, quem salvar por último é avisado e escolhe se fica com o próprio texto. Sem conexão, o diário mostra a última cópia guardada.

**Iniciativa:** "Rolar iniciativa" rola a perícia Iniciativa de todos os personagens da mesa, NPCs incluídos, e monta a ordem:
- quem tira o maior grau vai primeiro;
- no empate de grau, vence o maior d20;
- se ainda empatar, vence o maior nível.

"Próxima vez" passa para o seguinte e, ao fim da ordem, começa a próxima rodada. Com "Recuperar energia no começo da vez" marcado, cada personagem recupera a energia de um turno quando chega a vez dele. Os jogadores veem a ordem e de quem é a vez.

Quem pode fazer o quê:
- **Só o mestre:** o painel com os personagens, dano e energia nas fichas, NPCs, iniciativa, rolagens secretas, notas privadas, pacotes, código, remover jogadores e apagar a mesa.
- **O jogador:** edita a própria ficha, vê a iniciativa e o histórico, escreve no diário e pode sair da mesa quando quiser.

As rolagens são feitas no aparelho de quem rola. Numa mesa entre amigos isso basta, mas não é à prova de quem quiser trapacear mexendo no navegador.

Para o servidor ligar junto com o computador (Linux com systemd), crie `~/.config/systemd/user/sarp.service`:

```ini
[Unit]
Description=Servidor do SARP

[Service]
WorkingDirectory=%h/Documentos/SARP/SARP 2/servidor
ExecStart=/usr/bin/env node --no-warnings=ExperimentalWarning servidor.js
Restart=on-failure

[Install]
WantedBy=default.target
```

Depois rode `systemctl --user enable --now sarp` e `loginctl enable-linger $USER`.

Testes do servidor: `cd servidor && npm test`.

# SARP 2 — Pacotes de sistema

Cada sistema de RPG que roda no SARP é um conjunto de arquivos YAML. O app lê esses arquivos e monta a ficha, a tabela de acerto e as contas de combate a partir deles. Criar um homebrew é escrever um arquivo novo que herda de outro.

```
SARP/
├── pacotes/
│   ├── sarp-core.yaml        regras Core (todo sistema herda daqui)
│   ├── modulo-magia.yaml     módulo opcional: Arcanismo, Percepção Arcana
│   ├── aerthe.yaml           cenário: herda o Core e liga o Módulo Magia
│   └── cybervamp-2277.yaml   cenário: esqueleto, só o que já está definido
├── fichas/
│   └── dany-devito-sama.yaml ficha de exemplo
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

## Fórmulas

Valores derivados usam as siglas dos atributos (valor total), `+ - * /`, parênteses e as funções `min()`, `max()`, `arred_cima()` e `arred_baixo()`. Por exemplo, `formula: "AGI * 2.5"`.

## Ferramenta

Precisa de Python 3 com PyYAML (`pip install pyyaml`).

```
python3 ferramentas/sarp.py validar aerthe                 # confere o sistema todo
python3 ferramentas/sarp.py ficha fichas/dany-devito-sama.yaml
python3 ferramentas/sarp.py rolar aerthe 21 14             # nível 21, d20 = 14 → grau
```

O `validar` confere:
- se a Tabela de Acerto cobre os níveis 1 a 100 sem buracos;
- se cada espécie soma os pontos certos;
- se as fórmulas só usam siglas que existem;
- se o dado de localização cobre todos os membros;
- se os itens usam tipos de dano e membros que existem.

O `sarp.py` também é a referência das regras: o app vai ser testado contra ele.

## Pendências nos pacotes

- **Aerthe:** o que a opção Tiefling dá; o câmbio das moedas Koronan. O tipo de dano das três armas é uma suposição.
- **Cybervamp 2277:** espécies e linhagens, implantes, disciplinas, ocultismo.
- **Ficha do Dany:** a origem do bônus de +53 em Carisma.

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
| `src/lib/motor/motor.test.ts` | Testes: a tabela tem que ser idêntica às cores da planilha em todos os 2000 casos, e a ficha do Dany tem que bater com o `sarp.py`. |
| `src/lib/estado.svelte.ts` | Fichas e pacotes importados, salvos no aparelho. |
| `src/componentes/` | Telas: lista de fichas, editor (abas), rolagem, sistemas. |

As fichas ficam guardadas no navegador do aparelho. Use **Exportar** para tirar uma cópia em YAML, que também funciona com o `sarp.py`.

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

| Configuração | Padrão | Para que serve |
| --- | --- | --- |
| `PORTA` | 2277 | Porta do servidor |
| `SARP_DADOS` | `servidor/sarp.db` | Arquivo do banco. **Faça backup dele**: são todas as contas e fichas. |
| `SARP_CADASTRO` | `aberto` | `fechado` impede contas novas. Depois de criar as contas da mesa, ligue com `SARP_CADASTRO=fechado npm start`. |

Como funciona a sincronização:
- Cada ficha guarda a hora da última mudança, e a versão mais nova vence.
- Se dois aparelhos mudarem a mesma ficha sem conexão, fica a mudança feita por último, inteira.
- Apagar uma ficha apaga nos outros aparelhos na próxima sincronização.
- O app sincroniza sozinho: ao abrir, 1,5 s depois de cada mudança, a cada 30 s, e quando a conexão volta.

Limites desta versão:
- **Fora de casa:** o servidor só é visto na rede de casa. Para acessar de fora, o jeito mais simples e seguro é o [Tailscale](https://tailscale.com), que liga os seus aparelhos numa rede privada. Abrir a porta no roteador não é recomendado, porque a conexão não é criptografada (é HTTP, não HTTPS).
- **App offline no celular:** pela rede de casa (HTTP), o celular não guarda o app para abrir sem o servidor ligado. As fichas continuam salvas, mas a página precisa do servidor para carregar. No computador, por `localhost`, isso funciona. Com Tailscale e HTTPS, funciona também no celular.
- **Pacotes importados:** um pacote importado em Sistemas fica só naquele aparelho. Para todos da mesa receberem, o mestre envia o pacote pela tela Mesas (veja abaixo).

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

**NPCs:** no painel, "Novo NPC" cria uma ficha do mestre já ligada à mesa e abre o editor para preencher. "Duplicar" cria cópias numeradas ("Goblin 2", "Goblin 3"…), com a saúde cheia.

**Iniciativa:** "Rolar iniciativa" rola a perícia Iniciativa de todos os personagens da mesa, NPCs incluídos, e monta a ordem:
- quem tira o maior grau vai primeiro;
- no empate de grau, vence o maior d20;
- se ainda empatar, vence o maior nível.

"Próxima vez" passa para o seguinte e, ao fim da ordem, começa a próxima rodada. Com "Recuperar energia no começo da vez" marcado, cada personagem recupera a energia de um turno quando chega a vez dele. Os jogadores veem a ordem e de quem é a vez.

Quem pode fazer o quê:
- **Só o mestre:** o painel com os personagens, dano e energia nas fichas, NPCs, iniciativa, rolagens secretas, pacotes, código, remover jogadores e apagar a mesa.
- **O jogador:** edita a própria ficha, vê a iniciativa e o histórico, e pode sair da mesa quando quiser.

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

# Instruções para quem trabalha neste repositório

Este repositório é o SARP: o app (site, Android, iOS, Windows e Linux), a
nuvem (Firebase), as regras do Core e os cenários. Ele é mantido por três frentes de
trabalho, cada uma num chat diferente, que não veem o que as outras fazem. As
regras abaixo existem para que uma frente não desfaça o trabalho da outra.

Escreva sempre em português do Brasil: commits, Pull Requests, comentários e
textos do app.

## As três frentes

| Frente | Pode mexer em | Não mexe em |
| --- | --- | --- |
| **App** | `app/`, `firebase/`, `ferramentas/`, `pacotes/sarp-core.yaml`, o Manuel do Jogador em `livros/` (`manuel-do-jogador.md` e `estilo-sarp.css`), versão e Releases | nos pacotes dos cenários, salvo para acompanhar uma mudança do Core (ver abaixo) |
| **Aerthe** | `pacotes/aerthe.yaml`, `pacotes/modulo-magia.yaml` (só o Aerthe usa), fichas de exemplo do Aerthe | Core, motor do app, `sarp.py`, outros cenários |
| **Cybervamp** | `pacotes/cybervamp-2277.yaml`, `fichas/exemplo-cybervamp.yaml`, o livro do Cybervamp em `livros/` (o `.md`, o estilo `.css` e as imagens `cybervamp-2277-*`) | Core, motor do app, `sarp.py`, outros cenários |

- O **Core e o motor** são os arquivos que todas as frentes usam:
  `pacotes/sarp-core.yaml`, `app/src/lib/motor/` (`ficha.ts`, `tipos.ts`,
  `validar.ts`, `origem.ts`) e `ferramentas/sarp.py`. Só a frente do App mexe
  neles.
- Se um cenário precisar de um recurso novo no motor (um campo novo nos itens,
  uma variável nova nas fórmulas), a frente do cenário **não implementa**:
  descreve o que precisa e pede à pessoa que leve o pedido à frente do App. O
  cenário só passa a usar o recurso depois que ele estiver no `main`.
- Quando a frente do App muda uma regra do Core que obriga a ajustar um
  cenário (por exemplo, um campo renomeado), ela pode fazer esse ajuste mínimo
  no pacote do cenário, no mesmo Pull Request, e diz isso na descrição.
- O LEIAME é de todos, mas cada frente só edita a parte do seu assunto.

## Fluxo de trabalho com o git

1. **Comece sempre do `main` atualizado.** Antes de qualquer tarefa, rode
   `git fetch origin` e confira o que entrou no `main` desde a última vez
   (`git log` e os Pull Requests abertos). Se algo mudou na sua área, leia
   antes de começar.
2. **Um branch por tarefa**, criado a partir do `origin/main`, com um nome que
   comece pela frente e diga o assunto (ex.: `cybervamp-pesos`, `aerthe-catalogo`,
   `app-mesa-online`). O começo do nome importa: a verificação **Frentes**
   (`ferramentas/frentes.py`), que roda em cada Pull Request, usa ele para saber
   de que frente é o PR. Ela falha quando uma frente de cenário mexe no Core, no
   motor, no app ou em outro cenário, e avisa quando a frente do App mexe num cenário.
3. **Nunca envie (push) direto para o `main`.** Entregue por Pull Request. Quem
   faz o merge é a pessoa dona do projeto. A exceção é a frente do **App**: a
   pessoa dona autorizou que ela faça o merge dos próprios PRs depois que todas
   as verificações passarem. Essa autorização não vale para as frentes de
   cenário nem para PRs de outra frente.
4. **Pull Requests pequenos e frequentes.** Um branch que fica dias aberto
   acaba em conflito.
5. **Antes de abrir o Pull Request**, atualize o branch com o `main`
   (`git rebase origin/main` ou merge). Se der conflito num arquivo de outra
   frente, não resolva escolhendo o seu lado: pare e pergunte à pessoa.
6. **Não apague nem reescreva branches de outra frente.**
7. Só faça commit e push quando a pessoa pedir ou quando a tarefa pedida for
   justamente entregar algo no app.

## Versão e Releases

Só a frente do **App** muda a versão e publica Releases. Uma versão nova muda
em todos estes lugares:

- `app/package.json` e `app/package-lock.json` (`npm install --package-lock-only`)
- `app/src-tauri/Cargo.toml`
- `app/src-tauri/tauri.conf.json`
- `app/android/app/build.gradle` (`versionName` e `versionCode`, que sobe 1)
- `app/NOVIDADES.md`: a seção da versão nova no topo, com o que mudou em palavras de quem joga (vira a página Novidades e as notas da Release)

Para publicar a Release com os instaladores, ponha `[compilar]` na mensagem do
commit ou no título do Pull Request (o título vai para a mensagem do merge).

O programa de computador e o Android se atualizam sozinhos, então a frente do
App não espera juntar mudanças para lançar:

- Quando um PR muda algo que chega ao programa ou ao APK, ele mesmo traz a
  versão nova (todos os lugares da lista acima) e `[compilar]` no título.
- **Correção** sobe o último número (0.16.0 → 0.16.1); **recurso novo** sobe o
  do meio (0.16.0 → 0.17.0).
- Mudanças que não chegam aos instaladores (regras da nuvem, testes,
  documentação, ferramentas) não mudam a versão: o site recebe sozinho no merge.
- Vários PRs seguidos no mesmo dia podem ir numa versão só, para não disparar
  uma atualização a cada PR.

O site (https://sarp-openproject.web.app), as regras e os índices do Firestore
são publicados sozinhos a cada merge no `main` que mexe em `app/`, `pacotes/`
ou `firebase/` (workflow "Publicar no Firebase"). Uma mudança num pacote chega
ao site no merge, sem precisar de versão nova.

## Pacotes dos cenários

- Os arquivos YAML de `pacotes/` são **editados à mão** (ou pelo editor de
  sistemas do app). Não existe gerador: não crie um script que regrave o
  pacote inteiro, porque ele apagaria as edições de outras frentes.
- Depois de editar um pacote, valide:
  `python3 ferramentas/sarp.py validar <pacote>` (0 erros) e
  `python3 ferramentas/sarp.py ficha <ficha de exemplo>`. Se o pacote tiver
  NPCs prontos (`assets.npcs`), confira também `python3 ferramentas/sarp.py npcs <pacote>`.
- Números de balanceamento (custos de Energia, classes de armadura, pesos) se
  testam no simulador antes de mudar:
  `python3 ferramentas/simular_cybervamp.py` (ou um script parecido para o
  Aerthe, usando `ferramentas/simulador.py`).
  Também dá para testar no app, sem terminal: aba **Simulador** do editor de
  sistemas (Sistemas → Editar), com as mudanças salvas no aparelho.

## Testes antes de entregar

Rode o que vale para o que você mexeu:

```
python3 ferramentas/sarp.py validar sarp-core
python3 ferramentas/sarp.py validar aerthe
python3 ferramentas/sarp.py validar cybervamp-2277
cd app && npx vitest run && npm run check && npm run build
cd app && npm run test:tela                    # testes de tela (Playwright); o GitHub roda em cada PR, com a mesa
cd firebase && npm test && npm run test:app   # precisam do Java; o GitHub roda em cada PR
```

Os testes do motor (`app/src/lib/motor/motor.test.ts`) comparam o app com o
`sarp.py` usando as fichas de exemplo. Uma mudança num pacote de cenário pode
mudar esses números: atualize o teste no mesmo Pull Request e explique.

## Onde ficam as regras

- A versão oficial de cada livro de regras é o Markdown da pasta `livros/`, no
  Git. Os documentos no Claude (projeto SARP, Claude Docs) são só cópias para
  leitura: quem muda uma regra muda o livro no Git.
  - Cybervamp 2277: `livros/cybervamp-2277-livro-do-jogador.md`.
  - Core: `livros/manuel-do-jogador.md` (o **Manuel do Jogador 1.9**).
- Cada frente edita só o livro do seu assunto. `livros/gerar_pdf.py` é de todos:
  cada frente só acrescenta ou muda a capa do seu livro (em `CAPAS`) e o seu
  arquivo de estilo.
- O PDF não entra no Git: ele é gerado com
  `python3 livros/gerar_pdf.py livros/<livro>.md <saida>.pdf`. Os PDFs de todos
  os livros com capa em `CAPAS` são gerados sozinhos (`livros/gerar_todos.sh`):
  vão para cada Release e para o site, em
  https://sarp-openproject.web.app/livros/, a cada merge que mexe em `livros/`.
- Uma decisão de regra tomada numa conversa deve ir para o livro
  correspondente, de preferência no mesmo Pull Request que muda o pacote: as
  outras frentes leem os livros, não a conversa.
- Se o código e o livro discordarem, pergunte à pessoa qual vale antes de
  mudar qualquer um dos dois.

## Segurança

- As chaves que assinam o APK do Android ficam nos secrets `ANDROID_CHAVE_ANTIGA`,
  `ANDROID_CHAVE_ANTIGA_SENHA`, `ANDROID_CHAVE_NOVA` e `ANDROID_CHAVE_NOVA_SENHA`
  do GitHub (ver LEIAME). Nunca faça commit de um `.jks` nem do
  `assinatura.properties`, e nunca peça que sejam colados no chat.
- A chave de serviço do Firebase (o arquivo `.json` da conta de serviço) é
  secreta: fica no computador da pessoa dona do projeto e no secret
  `FIREBASE_SERVICE_ACCOUNT` do GitHub. Nunca faça commit dela nem peça que
  seja colada no chat.
- A chave privada que assina as atualizações do programa de computador fica nos
  secrets `TAURI_SIGNING_PRIVATE_KEY` e `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` do
  GitHub. A mesma regra vale para ela: nunca entra no git nem no chat. Só a parte
  pública fica em `app/src-tauri/tauri.conf.json`.
- A configuração do app web em `app/src/lib/nuvem/config.ts` não é segredo.
  Quem protege os dados são as regras de `firebase/firestore.rules`: toda
  mudança nelas vem com teste em `firebase/testes/`.

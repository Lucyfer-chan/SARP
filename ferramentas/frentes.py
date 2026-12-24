#!/usr/bin/env python3
"""Confere se um Pull Request respeita a divisão entre as frentes (ver CLAUDE.md).

A frente vem do começo do nome do branch: app-…, aerthe-… ou cybervamp-…. Cada arquivo
mudado tem uma frente dona. O resultado:
  - erro: uma frente de cenário mexeu no Core, no motor, no app ou em outro cenário;
  - aviso: a frente do App mexeu num cenário (vale só para acompanhar uma mudança do Core,
    e a descrição do PR precisa dizer isso), um arquivo sem dono conhecido, ou um branch
    sem o nome de uma frente.

Uso:
  python3 ferramentas/frentes.py <branch> <arquivo> [<arquivo> ...]
  git diff --name-only origin/main...HEAD | python3 ferramentas/frentes.py <branch> -
Sai com 1 se houver erro. No GitHub, escreve as mensagens como anotações (::error, ::warning).
"""
import fnmatch
import os
import sys

FRENTES = ('app', 'aerthe', 'cybervamp')
NOMES = {'app': 'App', 'aerthe': 'Aerthe', 'cybervamp': 'Cybervamp'}

# arquivo -> frente dona (o primeiro padrão que casa). "todas": qualquer frente edita a sua parte.
DONOS = [
    ('LEIAME.md', 'todas'),
    ('README.md', 'todas'),
    ('livros/gerar_pdf.py', 'todas'),
    # os testes do motor comparam o app com as fichas de exemplo: uma mudança de cenário pode
    # obrigar a atualizar os números (CLAUDE.md, "Testes antes de entregar")
    ('app/src/lib/motor/*.test.ts', 'todas'),
    ('pacotes/aerthe.yaml', 'aerthe'),
    ('pacotes/modulo-magia.yaml', 'aerthe'),
    ('fichas/*aerthe*', 'aerthe'),
    ('livros/aerthe-*', 'aerthe'),
    ('livros/estilo-aerthe.css', 'aerthe'),
    ('livros/imagens/aerthe-*', 'aerthe'),
    ('pacotes/cybervamp-2277.yaml', 'cybervamp'),
    ('fichas/*cybervamp*', 'cybervamp'),
    ('livros/cybervamp-2277-*', 'cybervamp'),
    ('livros/estilo-cybervamp-2277.css', 'cybervamp'),
    ('livros/imagens/cybervamp-2277-*', 'cybervamp'),
    ('app/*', 'app'),
    ('firebase/*', 'app'),
    ('ferramentas/*', 'app'),
    ('pacotes/sarp-core.yaml', 'app'),
    ('livros/manuel-do-jogador.md', 'app'),
    ('livros/estilo-sarp.css', 'app'),
    ('livros/gerar_todos.sh', 'app'),
    ('.github/*', 'app'),
    ('CLAUDE.md', 'app'),
    ('.gitignore', 'app'),
]

CORE = ('pacotes/sarp-core.yaml', 'ferramentas/sarp.py', 'app/src/lib/motor/')


def dono(arquivo: str) -> str | None:
    for padrao, frente in DONOS:
        if fnmatch.fnmatchcase(arquivo, padrao):
            return frente
    return None


def frente_do_branch(branch: str) -> str | None:
    inicio = branch.split('/')[-1].split('-')[0].lower()
    return inicio if inicio in FRENTES else None


def conferir(branch: str, arquivos: list[str]) -> tuple[list[str], list[str]]:
    """Devolve (erros, avisos)."""
    erros, avisos = [], []
    frente = frente_do_branch(branch)
    if frente is None:
        avisos.append(f'O branch "{branch}" não começa com o nome de uma frente (app-, aerthe-, cybervamp-): '
                      'não dá para conferir a divisão.')
        return erros, avisos
    for arq in arquivos:
        d = dono(arq)
        if d is None:
            avisos.append(f'{arq}: arquivo sem frente dona conhecida. Confira se é mesmo da frente {NOMES[frente]}.')
        elif d in ('todas', frente):
            continue
        elif frente == 'app':
            avisos.append(f'{arq}: é da frente {NOMES[d]}. A frente do App só mexe num cenário para acompanhar '
                          'uma mudança do Core, e diz isso na descrição do PR.')
        else:
            parte = 'do Core e do motor' if arq.startswith(CORE) else f'da frente {NOMES[d]}'
            erros.append(f'{arq}: é {parte}. A frente {NOMES[frente]} não mexe nele: descreva o que precisa '
                         'e peça à pessoa que leve o pedido à frente dona.')
    return erros, avisos


def main(argv: list[str]) -> int:
    if len(argv) < 2:
        print(__doc__)
        return 2
    branch, resto = argv[0], argv[1:]
    arquivos = [l.strip() for l in sys.stdin] if resto == ['-'] else resto
    arquivos = [a for a in arquivos if a]
    erros, avisos = conferir(branch, arquivos)
    no_github = bool(os.environ.get('GITHUB_ACTIONS'))
    for tipo, lista in (('error', erros), ('warning', avisos)):
        for m in lista:
            print(f'::{tipo}::{m}' if no_github else f'{"ERRO" if tipo == "error" else "aviso"}: {m}')
    if not erros and not avisos:
        n = len(arquivos)
        print(f'Tudo certo: {"o arquivo é" if n == 1 else f"os {n} arquivos são"} da frente {NOMES.get(frente_do_branch(branch) or "", "?")} ou de todas.')
    resumo = os.environ.get('GITHUB_STEP_SUMMARY')
    if resumo:
        with open(resumo, 'a', encoding='utf-8') as f:
            f.write('## Divisão entre as frentes\n\n')
            if not erros and not avisos:
                f.write('Tudo certo.\n')
            for m in erros:
                f.write(f'- **Erro:** {m}\n')
            for m in avisos:
                f.write(f'- Aviso: {m}\n')
    return 1 if erros else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))

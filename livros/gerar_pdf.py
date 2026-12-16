#!/usr/bin/env python3
"""Gera o PDF de um livro a partir do Markdown desta pasta.

    python3 livros/gerar_pdf.py livros/cybervamp-2277-livro-do-jogador.md saida.pdf

O livro ganha uma capa, um índice com o número de página de cada capítulo e de
cada seção, e o estilo do arquivo .css de mesmo cenário (ex.:
estilo-cybervamp-2277.css). A conta das páginas é feita em duas passadas: a
primeira mede onde cada título caiu, a segunda escreve o índice.

Precisa de: pandoc, poppler-utils (pdfinfo e pdftotext), Python com o pacote
playwright e um Chrome ou Chromium (playwright install chromium, ou o caminho
em CHROME=/caminho/do/chrome).
"""
import asyncio, html as H, os, re, subprocess, sys, tempfile
from pathlib import Path

LIVROS = Path(__file__).resolve().parent

# capa de cada livro: título, subtítulo, linha de apoio, autoria e licença
CAPAS = {
    'manuel-do-jogador': {
        'estilo': 'estilo-sarp.css',
        'titulo': 'O Manuel do Jogador', 'sub': 'SARP beta 1.8',
        'apoio': 'Sistema Aberto de Role-Play: as regras do core', 'autor': 'Lucifer',
        'licenca': '',
    },
    'cybervamp-2277-livro-do-jogador': {
        'estilo': 'estilo-cybervamp-2277.css',
        'titulo': 'Cybervamp 2277', 'sub': 'Livro do Jogador',
        'apoio': 'Um cenário de horror cyberpunk para o SARP', 'autor': 'Lucifer',
        'licenca': '“Cybervamp 2277” de Lucifer está licenciado com uma Licença Creative Commons - '
                   'Atribuição-NãoComercial-CompartilhaIgual 4.0 Internacional.',
    },
    'aerthe-livro-do-jogador': {
        'estilo': 'estilo-aerthe.css',
        'titulo': 'Aerthe', 'sub': 'Livro do Jogador (provisório)',
        'apoio': 'Um cenário de baixa fantasia para o SARP', 'autor': 'Lucifer',
        'licenca': '',
    },
}


def corpo_html(md: Path) -> str:
    """Markdown → HTML (só o corpo), sem o título do livro, que vai para a capa."""
    htm = subprocess.run(['pandoc', str(md), '-f', 'gfm', '-t', 'html5', '--columns=100000'],
                         capture_output=True, text=True, check=True).stdout
    return re.sub(r'^\s*<h1[^>]*>.*?</h1>\s*', '', htm, count=1, flags=re.S)


def svg_em_linha(htm: str) -> str:
    """As imagens SVG da pasta entram no HTML como figura (o Chrome não precisa achar o arquivo)."""
    def troca(m):
        caminho = LIVROS / m.group(1)
        return f'<figure class="grafico">{caminho.read_text(encoding="utf-8")}</figure>'
    htm = re.sub(r'<figure>\s*<img src="([^"]+\.svg)"[^>]*>.*?</figure>', troca, htm, flags=re.S)
    return re.sub(r'<img src="([^"]+\.svg)"[^>]*/?>', troca, htm)


def main(md: Path, saida: Path):
    capa = CAPAS[md.stem]
    css = (LIVROS / capa['estilo']).read_text(encoding='utf-8')
    corpo = svg_em_linha(corpo_html(md))

    titulos = []   # (nível, texto) de cada h2 e h3, na ordem
    def marca(m):
        titulos.append((m.group(1), H.unescape(re.sub(r'<[^>]+>', '', m.group(3)))))
        return f'<h{m.group(1)} id="t{len(titulos) - 1}">{m.group(3)}</h{m.group(1)}>'
    corpo = re.sub(r'<h([23])( id="[^"]*")?>(.*?)</h\1>', marca, corpo, flags=re.S)

    def documento(paginas):
        linhas = ''.join(f'<a class="n{n}" href="#t{i}"><span>{H.escape(t)}</span><b>{paginas.get(i, "")}</b></a>'
                         for i, (n, t) in enumerate(titulos))
        c = {k: H.escape(v) for k, v in capa.items()}
        return (f'<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">'
                f'<title>{c["titulo"]} — {c["sub"]}</title><style>{css}</style></head><body>'
                f'<section class="capa"><div class="titulo">{c["titulo"]}</div><div class="sub">{c["sub"]}</div>'
                f'<div class="sist">{c["apoio"]}</div><div class="autor">{c["autor"]}</div>'
                f'<div class="lic">{c["licenca"]}</div></section>'
                f'<section class="indice"><h1>Índice</h1>{linhas}</section><main>{corpo}</main></body></html>')

    async def render(htm, pdf):
        from playwright.async_api import async_playwright
        with tempfile.NamedTemporaryFile('w', suffix='.html', encoding='utf-8', delete=False) as f:
            f.write(htm)
        try:
            async with async_playwright() as p:
                chrome = os.environ.get('CHROME')
                b = await p.chromium.launch(**({'executable_path': chrome} if chrome else {}))
                pg = await b.new_page()
                await pg.goto(Path(f.name).as_uri())
                await pg.wait_for_timeout(500)
                await pg.pdf(path=str(pdf), prefer_css_page_size=True, print_background=True, tagged=True, outline=True)
                await b.close()
        finally:
            os.unlink(f.name)

    def paginas_dos_titulos(pdf):
        n = int(re.search(r'Pages:\s+(\d+)', subprocess.run(['pdfinfo', str(pdf)], capture_output=True, text=True).stdout).group(1))
        norm = lambda s: re.sub(r'\s+', ' ', s).strip()
        linhas = [[norm(l) for l in subprocess.run(['pdftotext', '-layout', '-f', str(i), '-l', str(i), str(pdf), '-'],
                                                   capture_output=True, text=True).stdout.splitlines() if l.strip()]
                  for i in range(1, n + 1)]
        atual = next(i for i, ls in enumerate(linhas) if i > 1 and norm(titulos[0][1]) in ls)   # depois do índice
        res = {}
        for k, (_, texto) in enumerate(titulos):
            alvo = norm(texto)
            for i in range(atual, n):
                if any(l == alvo or l.startswith(alvo) for l in linhas[i]):
                    res[k] = i + 1; atual = i; break
            else:
                print('Aviso: não achei a página de', texto)
        return res, n

    with tempfile.TemporaryDirectory() as tmp:
        rascunho = Path(tmp) / 'passo1.pdf'
        asyncio.run(render(documento({k: 999 for k in range(len(titulos))}), rascunho))
        paginas, _ = paginas_dos_titulos(rascunho)
    asyncio.run(render(documento(paginas), saida))
    conferido, total = paginas_dos_titulos(saida)
    print(f'{saida}: {total} páginas' + ('' if conferido == paginas else ' (o índice mudou na 2ª passada: rode de novo)'))


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve())

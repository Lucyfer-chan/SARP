#!/usr/bin/env bash
# Gera o PDF de todos os livros desta pasta (os que têm capa em gerar_pdf.py) em uma pasta de saída,
# mais uma página index.html com a lista, para o site.
#   livros/gerar_todos.sh <pasta de saída>
# Usado pelos workflows Compilar (anexa os PDFs à Release) e Publicar no Firebase (site, em /livros/).
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"
SAIDA="${1:?Uso: livros/gerar_todos.sh <pasta de saída>}"
mkdir -p "$SAIDA"
livros=$(python3 -c "import sys; sys.path.insert(0, '$AQUI'); import gerar_pdf; print(' '.join(gerar_pdf.CAPAS))")
itens=""
for nome in $livros; do
  python3 "$AQUI/gerar_pdf.py" "$AQUI/$nome.md" "$SAIDA/$nome.pdf"
  titulo=$(python3 -c "import sys; sys.path.insert(0, '$AQUI'); import gerar_pdf; c = gerar_pdf.CAPAS['$nome']; print(c['titulo'] + ' — ' + c['sub'])")
  itens="$itens<li><a href=\"$nome.pdf\">$titulo</a></li>"
done
cat > "$SAIDA/index.html" <<HTML
<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Livros do SARP</title>
<style>body{font-family:system-ui,sans-serif;max-width:40rem;margin:3rem auto;padding:0 1rem;color:#1b2430;line-height:1.5}
a{color:#2f5d8c;font-weight:700}li{margin:.5rem 0}</style></head><body>
<h1>Livros do SARP</h1><p>As regras em PDF. A versão oficial de cada livro é o texto no repositório; estes PDFs são gerados dele a cada atualização.</p>
<ul>$itens</ul><p><a href="/">Voltar para o app</a></p></body></html>
HTML
echo "Livros em $SAIDA: $livros"

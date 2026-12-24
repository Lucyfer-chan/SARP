#!/usr/bin/env python3
"""Monta o latest.json que o programa de computador lê para se atualizar.

A compilação (.github/workflows/compilar.yml) assina cada instalador e manda o
.sig para a Release. Este script junta as assinaturas num latest.json, no formato
do atualizador do Tauri, e a Release o publica. O programa procura em
https://github.com/<repo>/releases/latest/download/latest.json

Uso:
  python3 ferramentas/latest_json.py --versao 0.15.0 --repo Lucyfer-chan/SARP \\
      --sigs pasta-com-os-sig --notas notas.md > latest.json

Cada .sig vira uma "plataforma": o programa procura primeiro a do seu tipo de
instalador (ex.: linux-x86_64-deb) e depois a geral (linux-x86_64).
"""
import argparse
import datetime
import json
import pathlib
import sys
import urllib.parse

# fim do nome do instalador -> plataformas que ele atende
TIPOS = [
    ('-setup.exe', ['windows-x86_64-nsis', 'windows-x86_64']),
    ('.msi', ['windows-x86_64-msi']),
    ('.AppImage', ['linux-x86_64-appimage', 'linux-x86_64']),
    ('.deb', ['linux-x86_64-deb']),
    ('.rpm', ['linux-x86_64-rpm']),
]


def montar(versao: str, repo: str, sigs: pathlib.Path, notas: str, data: str) -> dict:
    tag = f'v{versao}'
    plataformas = {}
    for sig in sorted(sigs.glob('*.sig')):
        instalador = sig.name[:-len('.sig')]
        for fim, nomes in TIPOS:
            if instalador.endswith(fim):
                url = f'https://github.com/{repo}/releases/download/{tag}/{urllib.parse.quote(instalador)}'
                for nome in nomes:
                    plataformas[nome] = {'signature': sig.read_text().strip(), 'url': url}
                break
    return {'version': versao, 'notes': notas.strip(), 'pub_date': data, 'platforms': plataformas}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--versao', required=True)
    ap.add_argument('--repo', required=True)
    ap.add_argument('--sigs', required=True, type=pathlib.Path)
    ap.add_argument('--notas', type=pathlib.Path)
    a = ap.parse_args()
    notas = a.notas.read_text(encoding='utf-8') if a.notas else ''
    data = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')
    dados = montar(a.versao, a.repo, a.sigs, notas, data)
    if not dados['platforms']:
        print('Nenhum .sig encontrado: a Release não tem instaladores assinados.', file=sys.stderr)
        return 1
    print('Plataformas:', ', '.join(sorted(dados['platforms'])), file=sys.stderr)
    json.dump(dados, sys.stdout, ensure_ascii=False, indent=2)
    print()
    return 0


if __name__ == '__main__':
    sys.exit(main())

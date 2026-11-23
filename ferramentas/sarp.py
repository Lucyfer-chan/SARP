#!/usr/bin/env python3
"""
SARP 2 — verificador de pacotes e calculadora de fichas (protótipo de referência).

Uso:
    python3 sarp.py validar aerthe
    python3 sarp.py ficha ../fichas/dany-devito-sama.yaml
    python3 sarp.py rolar aerthe 21 14        (nível 21, d20 = 14 -> grau)

Requer PyYAML:  pip install pyyaml

Este script é a referência das regras para o app: o app em TypeScript deve
dar exatamente os mesmos resultados.
"""
import ast
import operator
import sys
from pathlib import Path

import yaml

PASTA_PACOTES = Path(__file__).resolve().parent.parent / "pacotes"


# ---------------------------------------------------------------------------
# Carregar e mesclar pacotes
# ---------------------------------------------------------------------------
def ler_pacote(pid):
    for arq in PASTA_PACOTES.glob("*.yaml"):
        dados = yaml.safe_load(arq.read_text(encoding="utf-8"))
        if dados.get("pacote", {}).get("id") == pid:
            return dados
    raise SystemExit(f"Pacote não encontrado: {pid}")


def mesclar(base, novo):
    """Regras de herança:
    - mapas: mescla chave por chave (o novo vence);
    - listas de objetos com 'id': mescla por id; item com 'remover: true' sai;
    - qualquer outra coisa: o novo substitui o antigo.
    """
    if isinstance(base, dict) and isinstance(novo, dict):
        r = dict(base)
        for k, v in novo.items():
            r[k] = mesclar(base[k], v) if k in base else v
        return r
    if (isinstance(base, list) and isinstance(novo, list)
            and all(isinstance(x, dict) and "id" in x for x in base + novo)):
        r = {x["id"]: x for x in base}
        for x in novo:
            if x.get("remover"):
                r.pop(x["id"], None)
            elif x["id"] in r:
                r[x["id"]] = mesclar(r[x["id"]], x)
            else:
                r[x["id"]] = x
        return list(r.values())
    return novo


def resolver(pid, visto=None):
    """Devolve o sistema completo: Core + módulos + cenário, já mesclados."""
    visto = visto or []
    if pid in visto:
        raise SystemExit(f"Herança circular: {' -> '.join(visto + [pid])}")
    p = ler_pacote(pid)
    meta = p.get("pacote", {})
    pai = meta.get("herda") or meta.get("requer")
    sistema = resolver(pai, visto + [pid]) if pai else {}
    for mod in meta.get("modulos", []):
        sistema = mesclar(sistema, {k: v for k, v in ler_pacote(mod).items() if k != "pacote"})
    sistema = mesclar(sistema, {k: v for k, v in p.items() if k != "pacote"})
    sistema["pacote"] = meta
    return sistema


# ---------------------------------------------------------------------------
# Fórmulas: só aritmética, siglas de atributo e algumas funções
# ---------------------------------------------------------------------------
_OPS = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul,
        ast.Div: operator.truediv, ast.USub: operator.neg}
_FUNCS = {"min": min, "max": max,
          "arred_cima": lambda x: -(-x // 1), "arred_baixo": lambda x: x // 1}


def avaliar(formula, variaveis):
    def ev(n):
        if isinstance(n, ast.Expression):
            return ev(n.body)
        if isinstance(n, ast.Constant) and isinstance(n.value, (int, float)):
            return n.value
        if isinstance(n, ast.Name):
            if n.id not in variaveis:
                raise ValueError(f"variável desconhecida '{n.id}' em '{formula}'")
            return variaveis[n.id]
        if isinstance(n, ast.BinOp) and type(n.op) in _OPS:
            return _OPS[type(n.op)](ev(n.left), ev(n.right))
        if isinstance(n, ast.UnaryOp) and type(n.op) in _OPS:
            return _OPS[type(n.op)](ev(n.operand))
        if isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id in _FUNCS:
            return _FUNCS[n.func.id](*[ev(a) for a in n.args])
        raise ValueError(f"expressão não permitida em '{formula}'")
    return ev(ast.parse(str(formula), mode="eval"))


# ---------------------------------------------------------------------------
# Tabela de Acerto
# ---------------------------------------------------------------------------
GRAUS_LIMIAR = ["parcial", "moderado", "sucesso", "excepcional", "critico"]


def faixa(sistema, nivel):
    t = sistema["teste"]
    nivel = max(t["nivel_minimo"], min(t["nivel_maximo"], int(nivel)))
    for f in sistema["tabela_acerto"]["faixas"]:
        if f["de"] <= nivel <= f["ate"]:
            return f
    raise ValueError(f"nível {nivel} fora da tabela")


def grau(sistema, nivel, d20):
    f = faixa(sistema, nivel)
    if d20 <= f["catastrofica_ate"]:
        return "catastrofica"
    resultado = "falha"
    for g in GRAUS_LIMIAR:
        if d20 >= f[g]:
            resultado = g
    return resultado


# ---------------------------------------------------------------------------
# Validação do sistema
# ---------------------------------------------------------------------------
def validar(sistema):
    erros, avisos = [], []
    siglas = {a["sigla"] for a in sistema["atributos"]}

    # Tabela cobre 1..100 sem buracos e com limiares em ordem
    esperado = sistema["teste"]["nivel_minimo"]
    for f in sistema["tabela_acerto"]["faixas"]:
        if f["de"] != esperado:
            erros.append(f"Tabela: esperava faixa começando em {esperado}, achei {f['de']}")
        lim = [f["catastrofica_ate"]] + [f[g] for g in GRAUS_LIMIAR]
        if lim != sorted(lim) or len(set(lim)) != len(lim):
            erros.append(f"Tabela: limiares fora de ordem nos níveis {f['de']}-{f['ate']}: {lim}")
        esperado = f["ate"] + 1
    if esperado - 1 != sistema["teste"]["nivel_maximo"]:
        erros.append(f"Tabela termina em {esperado - 1}, não em {sistema['teste']['nivel_maximo']}")

    # Fórmulas usam só siglas conhecidas
    valores_teste = {s: 10 for s in siglas}
    for d in sistema.get("derivados", []):
        try:
            avaliar(d["formula"], valores_teste)
        except ValueError as e:
            erros.append(f"Derivado {d['id']}: {e}")

    # Anatomias: o dado de localização cobre todas as faces uma vez
    for an in sistema.get("anatomias", []):
        n = int(an["dado_localizacao"].lstrip("d"))
        faces = sorted(x for m in an["membros"] for x in m["localizacao"])
        if faces != list(range(1, n + 1)):
            erros.append(f"Anatomia {an['id']}: faces {faces} não cobrem 1..{n}")

    # Espécies somam o número certo de pontos
    padrao = sistema["criacao"]["pontos_especie"]
    for esp in sistema.get("especies", []):
        alvo = esp.get("pontos_especie", padrao)
        for s in esp.get("subespecies", [esp]):
            b = s.get("bonus", {})
            fora = set(b) - siglas
            if fora:
                erros.append(f"Espécie {s['id']}: siglas desconhecidas {fora}")
            if sum(b.values()) != alvo:
                erros.append(f"Espécie {s['id']}: bônus soma {sum(b.values())}, esperado {alvo}")

    # Itens: campos conhecidos e referências válidas
    esquema = sistema["esquema_itens"]
    tipos_dano = {t["id"] for t in sistema["tipos_dano"]}
    membros = {m["id"] for an in sistema.get("anatomias", []) for m in an["membros"]}
    for it in sistema.get("itens", []):
        permitidos = set(esquema["comum"]) | {"id", "tipo"} | set(esquema.get(it.get("tipo"), []))
        extras = set(it) - permitidos
        if extras:
            avisos.append(f"Item {it['id']}: campos fora do esquema {sorted(extras)}")
        if "tipo_dano" in it and it["tipo_dano"] not in tipos_dano:
            erros.append(f"Item {it['id']}: tipo de dano '{it['tipo_dano']}' não existe")
        for t in it.get("resistencia", {}):
            if t not in tipos_dano:
                erros.append(f"Item {it['id']}: resistência a '{t}' não existe")
        for m in it.get("membros", []):
            if m not in membros:
                erros.append(f"Item {it['id']}: membro '{m}' não existe")

    # Modelos de NPC: referências a siglas, perícias e itens
    pericias = {p["id"] for p in sistema["pericias"]}
    itens = {i["id"] for i in sistema.get("itens", [])}
    for mo in sistema.get("modelos_npc", []):
        for x in mo.get("atributos", []):
            if x not in siglas:
                avisos.append(f"Modelo de NPC {mo['id']}: atributo '{x}' não existe")
        for x in mo.get("pericias", []):
            if x not in pericias:
                avisos.append(f"Modelo de NPC {mo['id']}: perícia '{x}' não existe")
        for x in mo.get("itens", []):
            if x not in itens:
                avisos.append(f"Modelo de NPC {mo['id']}: item '{x}' não existe")
    return erros, avisos


# ---------------------------------------------------------------------------
# Ficha
# ---------------------------------------------------------------------------
def achar_especie(sistema, ficha):
    for esp in sistema.get("especies", []):
        if esp["id"] == ficha.get("especie"):
            if ficha.get("subespecie"):
                for s in esp.get("subespecies", []):
                    if s["id"] == ficha["subespecie"]:
                        return s
                raise SystemExit(f"Subespécie não encontrada: {ficha['subespecie']}")
            return esp
    raise SystemExit(f"Espécie não encontrada: {ficha.get('especie')}")


def calcular_ficha(caminho):
    dados = yaml.safe_load(Path(caminho).read_text(encoding="utf-8"))
    cab = dados["ficha"]
    sistema = resolver(cab["sistema"])
    itens = {i["id"]: i for i in sistema.get("itens", []) + dados.get("itens_proprios", [])}
    especie = achar_especie(sistema, cab)

    # Atributos: base + bônus + espécie + armaduras equipadas
    totais = {}
    inicial_attr = sistema.get("atributo_valor_inicial", 1)
    for a in sistema["atributos"]:
        s = a["sigla"]
        total = inicial_attr + dados["atributos"].get(s, 0) + especie.get("bonus", {}).get(s, 0)
        total += sum(b["valor"] for b in dados.get("bonus", []) if b["alvo"] == s)
        totais[s] = total
    for eq in dados.get("equipamento", []):
        it = itens.get(eq["item"])
        if it is None:
            raise SystemExit(f"Item não existe no sistema: {eq['item']}")
        if eq.get("equipado") and not eq.get("guardado") and "mod_agilidade" in it:
            totais["AGI"] += it["mod_agilidade"]

    print(f"\n{cab['nome']} — {sistema['pacote']['nome']} — {especie['nome']}\n")

    def linha(nome, nivel):
        f = faixa(sistema, nivel)
        lim = "  ".join(f"{f[g]:>3}" for g in GRAUS_LIMIAR)
        return f"  {nome:<22}{nivel:>4}   {lim}"

    cab_tab = "  " + " " * 22 + "Nív   25%  50%  75% 100% CRIT"
    print("ATRIBUTOS"); print(cab_tab)
    for a in sistema["atributos"]:
        print(linha(a["nome"], totais[a["sigla"]]))

    print("\nPERÍCIAS"); print(cab_tab)
    inicial = sistema.get("pericia_valor_inicial", 1)
    for p in sistema["pericias"]:
        total = inicial + dados.get("pericias", {}).get(p["id"], 0)
        total += sum(b["valor"] for b in dados.get("bonus", []) if b["alvo"] == p["id"])
        print(linha(p["nome"], total))

    print("\nDERIVADOS")
    for d in sistema["derivados"]:
        v = avaliar(d["formula"], totais)
        print(f"  {d['nome']:<45}{v:>8.1f}")

    an = next(a for a in sistema["anatomias"] if a["id"] == cab.get("anatomia", "humanoide"))
    print("\nSAÚDE (PV por membro)")
    for m in an["membros"]:
        base = totais["CON"] * m["fator"] - dados.get("estado", {}).get("agravado", {}).get(m["id"], 0)
        atual = base - dados.get("estado", {}).get("dano", {}).get(m["id"], 0)
        print(f"  {m['nome']:<22}{atual:>6} / {base}")

    print("\nARMAS (dano por grau)")
    base_mod = sistema["dano"]["base_por_mod"]
    graus = {g["id"]: g["multiplicador"] for g in sistema["graus"]}
    print("  " + " " * 22 + "Base    25%   50%   75%  100%  CRIT")
    for eq in dados.get("equipamento", []):
        it = itens[eq["item"]]
        if it.get("tipo") == "arma" and not eq.get("guardado"):
            b = base_mod * it["mod_dano"]
            cols = "".join(f"{b * graus[g]:>6.0f}" for g in GRAUS_LIMIAR)
            print(f"  {it['nome']:<22}{b:>4.0f} {cols}")
    print()


# ---------------------------------------------------------------------------
def main():
    if len(sys.argv) < 3:
        print(__doc__)
        return
    cmd = sys.argv[1]
    if cmd == "validar":
        sistema = resolver(sys.argv[2])
        erros, avisos = validar(sistema)
        for a in avisos:
            print("AVISO:", a)
        for e in erros:
            print("ERRO: ", e)
        print(f"{sistema['pacote']['nome']}: {len(erros)} erro(s), {len(avisos)} aviso(s).")
        sys.exit(1 if erros else 0)
    elif cmd == "ficha":
        calcular_ficha(sys.argv[2])
    elif cmd == "rolar":
        sistema = resolver(sys.argv[2])
        g = grau(sistema, int(sys.argv[3]), int(sys.argv[4]))
        print(next(x["nome"] for x in sistema["graus"] if x["id"] == g))
    else:
        print(__doc__)


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""
SARP 2 — verificador de pacotes e calculadora de fichas (protótipo de referência).

Uso:
    python3 sarp.py validar aerthe
    python3 sarp.py ficha ../fichas/exemplo-cybervamp.yaml
    python3 sarp.py npcs cybervamp-2277        (as fichas dos NPCs prontos do pacote; ou: npcs <pacote> <id>)
    python3 sarp.py rolar aerthe 21 14        (nível 21, d20 = 14 -> grau)

Requer PyYAML:  pip install pyyaml

Este script é a referência das regras para o app: o app em TypeScript deve
dar exatamente os mesmos resultados.
"""
import ast
from collections import defaultdict
import operator
import sys
import re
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
    # Os assets (NPCs prontos, depois mapas) são de cada pacote: os do pai não passam para o
    # filho, os módulos do pacote somam os deles, e cada um leva o id do pacote de onde veio.
    assets = {}
    for mod in meta.get("modulos", []):
        assets = mesclar(assets, assets_proprios(ler_pacote(mod)))
    sistema["assets"] = mesclar(assets, assets_proprios(p))
    sistema["pacote"] = meta
    return sistema


def assets_proprios(p):
    """Os assets escritos no próprio pacote, cada um marcado com o pacote de origem."""
    a = p.get("assets") or {}
    if not isinstance(a, dict):
        return {}
    return {tipo: [dict(x, origem=p["pacote"]["id"]) if isinstance(x, dict) else x for x in lista]
            if isinstance(lista, list) else lista
            for tipo, lista in a.items()}


# ---------------------------------------------------------------------------
# Fórmulas: só aritmética, siglas de atributo e algumas funções
# ---------------------------------------------------------------------------
_OPS = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul,
        ast.Div: operator.truediv, ast.USub: operator.neg}
_CMP = {ast.GtE: operator.ge, ast.LtE: operator.le, ast.Gt: operator.gt, ast.Lt: operator.lt,
        ast.Eq: operator.eq, ast.NotEq: operator.ne}   # comparações dão 1 ou 0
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
        if isinstance(n, ast.Compare) and len(n.ops) == 1 and type(n.ops[0]) in _CMP:
            return 1 if _CMP[type(n.ops[0])](ev(n.left), ev(n.comparators[0])) else 0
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
PAPEIS_PADRAO = {"agilidade": "AGI", "folego": "CON", "vida": "CON", "forca": "FOR", "aprendizado": "INT", "social": "SOC"}


def sigla_do_papel(sistema, papel):
    """Papéis de atributo do Core (ex.: vida → CON). Sem papel declarado, usa a sigla antiga."""
    return (sistema.get("papeis") or {}).get(papel) or PAPEIS_PADRAO.get(papel, papel.upper())


def variaveis(sistema, totais):
    """Variáveis das fórmulas: as siglas e os papéis em maiúsculas (AGILIDADE, VIDA…)."""
    v = dict(totais)
    for papel in set(PAPEIS_PADRAO) | set(sistema.get("papeis") or {}):
        sigla = sigla_do_papel(sistema, papel)
        if sigla in totais:
            v[papel.upper()] = totais[sigla]
    return v


def geracao_da_ficha(sistema, cab):
    """A geração da ficha (ou a padrão do pacote); None se o pacote não tem gerações."""
    g = sistema.get("geracoes") or {}
    niveis = g.get("niveis") or []
    if not niveis:
        return None
    v = cab.get("geracao", g.get("padrao", niveis[0]["valor"]))
    return next((n for n in niveis if n["valor"] == v), None)


def nivel_do_traco(t, custo):
    """Nível de um traço comprado a partir do custo pago (custos_por_nivel), ou o próprio custo."""
    lista = (t or {}).get("custos_por_nivel")
    if not lista:
        return custo
    return lista.index(custo) + 1 if custo in lista else None


def da_origem(cab, lista):
    """A ficha é de uma destas origens (espécie ou subespécie)? Lista vazia ou ausente = todas."""
    return not lista or any(x and x in lista for x in (cab.get("especie"), cab.get("subespecie")))


def poder_da_ficha(v):
    """Na ficha, um poder é só o nível (2) ou {nivel, caminho}."""
    return v if isinstance(v, dict) else {"nivel": v}


def interpolar(texto, vars_):
    """Troca cada {fórmula} do texto pelo valor (ex.: "{VIDA * 5} de dano" → "60 de dano")."""
    def troca(m):
        try:
            v = avaliar(m.group(1), vars_)
            return f"{round(v * 100) / 100:g}"
        except Exception:
            return m.group(0)
    return re.sub(r"\{([^{}]+)\}", troca, texto)


def validar_comeco(sistema):
    """Itens iniciais, dinheiro inicial e kits prontos (mesmas checagens de app/src/lib/motor/comeco.ts)."""
    erros = []
    itens = {i["id"] for i in sistema.get("itens") or []}
    numero = lambda x: isinstance(x, (int, float)) and not isinstance(x, bool)

    def lista(onde, l):
        if l is None:
            return
        if not isinstance(l, list):
            erros.append(f"{onde}: itens precisa ser uma lista")
            return
        for x in l:
            x = x if isinstance(x, dict) else {}
            ids = x.get("um_de") or ([x["item"]] if x.get("item") else [])
            if not ids:
                erros.append(f"{onde}: cada item inicial precisa de item ou um_de")
            for i in ids:
                if i not in itens:
                    erros.append(f"{onde}: o item '{i}' não existe")
            q = x.get("quantidade", 1)
            if not (isinstance(q, int) and not isinstance(q, bool) and q >= 1):
                erros.append(f"{onde}: quantidade precisa ser um inteiro de 1 para cima")

    def camada(onde, c):
        lista(onde, c.get("itens"))
        if "dinheiro" in c and not numero(c["dinheiro"]):
            erros.append(f"{onde}: dinheiro precisa ser um número")

    lista("itens_iniciais", sistema.get("itens_iniciais"))
    for e in sistema.get("especies") or []:
        camada(f"Espécie {e['id']}", e)
        for x in e.get("subespecies") or []:
            camada(f"Espécie {x['id']}", x)
        for x in e.get("variantes") or []:
            camada(f"Variante {e['id']}/{x['id']}", x)
    for c in sistema.get("culturas") or []:
        camada(f"Cultura {c['id']}", c)
        for x in c.get("opcoes") or []:
            camada(f"Cultura {c['id']}/{x['id']}", x)
    for p in sistema.get("posicoes") or []:
        camada(f"Posição {p['id']}", p)

    m = sistema.get("moedas") or {}
    moedas = m.get("unidades") or []
    r = m.get("inicial")
    if r:
        if "moeda" in r and r["moeda"] not in moedas:
            erros.append(f"moedas.inicial: a moeda '{r['moeda']}' não está em unidades")
        if not moedas:
            erros.append("moedas.inicial: faltam as unidades da moeda")
        d = re.fullmatch(r"(\d*)[dD](\d+)", str(r.get("dado", "")).strip())
        if not d or not 1 <= int(d.group(1) or 1) <= 100 or int(d.group(2)) < 2:
            erros.append(f"moedas.inicial.dado: '{r.get('dado')}' não é um dado (ex.: 1d10)")
        nomes = {"BASE": 0, "DADO": 1}
        for k, v in (r.get("tracos") or {}).items():
            t = next((x for x in sistema.get("tracos") or [] if x["id"] == k), None)
            nomes[k.upper()] = 1
            if t is None:
                erros.append(f"moedas.inicial.tracos cita o traço '{k}', que não existe")
            if not isinstance(v, list) or not v or not all(numero(x) for x in v):
                erros.append(f"moedas.inicial.tracos.{k} precisa ser uma lista de números (a primeira é sem o traço)")
            elif t and t.get("custos_por_nivel") and len(v) != len(t["custos_por_nivel"]) + 1:
                erros.append(f"moedas.inicial.tracos.{k}: esperava {len(t['custos_por_nivel']) + 1} valores (sem o traço e um por nível), achei {len(v)}")
        try:
            avaliar(str(r.get("formula", "")), nomes)
        except Exception as e:
            erros.append(f"moedas.inicial.formula: {e}")
    rv = m.get("revenda")
    if rv:
        fracao = lambda x: numero(x) and 0 <= x <= 1
        if not fracao(rv.get("padrao")):
            erros.append("moedas.revenda.padrao precisa ser um número de 0 a 1")
        for k, v in (rv.get("raridades") or {}).items():
            if sistema.get("raridades") and k not in sistema["raridades"]:
                erros.append(f"moedas.revenda.raridades: a raridade '{k}' não existe")
            if not fracao(v):
                erros.append(f"moedas.revenda.raridades.{k} precisa ser um número de 0 a 1")
    for i in sistema.get("itens") or []:
        if "preco" in i and not (numero(i["preco"]) and i["preco"] >= 0):
            erros.append(f"Item {i['id']}: preco precisa ser um número de 0 para cima")
    for k in sistema.get("kits") or []:
        onde = f"Kit {k['id']}"
        if not k.get("nome"):
            erros.append(f"{onde}: falta o nome")
        if not (numero(k.get("preco")) and k["preco"] >= 0):
            erros.append(f"{onde}: preco precisa ser um número de 0 para cima")
        if not k.get("itens"):
            erros.append(f"{onde}: não tem itens")
        if "moeda" in k and k["moeda"] not in moedas:
            erros.append(f"{onde}: a moeda '{k['moeda']}' não está em moedas.unidades")
        if k.get("preco") and not moedas:
            erros.append(f"{onde}: tem preço, mas o sistema não tem moedas")
        lista(onde, k.get("itens"))
    return erros


def validar(sistema):
    erros, avisos = [], []
    siglas = {a["sigla"] for a in sistema["atributos"]}

    # Contadores e poderes
    contadores_ids = {c["id"] for c in sistema.get("contadores", [])}
    pers = {p["id"] for p in sistema["pericias"]}
    rp = sistema.get("regras_poderes") or {}
    caminhos = {c["id"] for c in rp.get("caminhos", [])}
    tracos_todos = {t["id"] for t in sistema.get("tracos", [])}
    for c in rp.get("caminhos", []):
        if c.get("pericia") not in pers:
            erros.append(f"Caminho {c['id']}: perícia '{c.get('pericia')}' não existe")
        for t in c.get("exige_traco", []):
            if t not in tracos_todos:
                erros.append(f"Caminho {c['id']}: exige o traço '{t}', que não existe")
    teste_poder = {**variaveis(sistema, {x: 10 for x in siglas}), "FADIGA": 0, "PESO": 0}
    if not siglas:
        teste_poder.update({p.upper(): 10 for p in PAPEIS_PADRAO})
    teste_poder.update({c["id"].upper(): 0 for c in sistema.get("contadores", [])})
    teste_poder.update({p: 10 for p in pers})
    graus_ids = {g["id"] for g in sistema["graus"]}

    def conferir_nivel(onde, n):
        if n.get("grau_minimo") and n["grau_minimo"] not in graus_ids:
            erros.append(f"{onde}: grau mínimo '{n['grau_minimo']}' não existe")
        te = n.get("teste_extra")
        if te:
            if te.get("pericia") not in pers:
                erros.append(f"{onde}: perícia do teste extra '{te.get('pericia')}' não existe")
            for m in re.finditer(r"\{([^{}]+)\}", te.get("falha", "")):
                try:
                    avaliar(m.group(1), teste_poder)
                except ValueError as e:
                    erros.append(f"{onde}, teste extra: {e}")

    origens_ids = {x["id"] for e in sistema.get("especies", []) for x in [e] + e.get("subespecies", [])}

    def conferir_origens(onde, lista):
        for o in lista or []:
            if o not in origens_ids:
                erros.append(f"{onde}: origem '{o}' não existe (espécie ou subespécie)")

    conferir_origens("Regras dos poderes", rp.get("origens"))
    for pd in sistema.get("poderes", []):
        conferir_origens(f"Poder {pd['id']}", pd.get("origens"))
    for c in sistema.get("contadores", []):
        conferir_origens(f"Contador {c['id']}", c.get("de"))
        for k, v in (c.get("estados") or {}).items():
            if not isinstance(v, str) and not (isinstance(v, dict) and v.get("nome")):
                erros.append(f"Contador {c['id']}, estado {k}: falta o nome")
    teste_testes = {**teste_poder, **{d["id"]: 10 for d in sistema.get("derivados", [])}}
    for t in sistema.get("testes", []):
        conferir_origens(f"Teste {t['id']}", t.get("de"))
        for campo in ("nivel", "falha_se"):
            if isinstance(t.get(campo), str):
                try:
                    avaliar(t[campo], teste_testes)
                except ValueError as e:
                    erros.append(f"Teste {t['id']}, {campo}: {e}")
        for m in re.finditer(r"\{([^{}]+)\}", t.get("texto_falha", "")):
            try:
                avaliar(m.group(1), teste_testes)
            except ValueError as e:
                erros.append(f"Teste {t['id']}, texto_falha: {e}")
    des = sistema.get("desarmado")
    if des:
        if not isinstance(des.get("mod_dano"), (int, float)):
            erros.append("desarmado.mod_dano precisa ser um número")
        if des.get("tipo_dano") and des["tipo_dano"] not in {t["id"] for t in sistema.get("tipos_dano", [])}:
            erros.append(f"desarmado.tipo_dano: '{des['tipo_dano']}' não existe")
    erros.extend(validar_comeco(sistema))
    # Evolução: Crítico Natural, treino e custos em XP
    ev = sistema.get("evolucao") or {}
    if ev:
        cn = ev.get("critico_natural", 0)
        if not (isinstance(cn, (int, float)) and cn >= 0):
            erros.append("evolucao.critico_natural precisa ser um número de 0 para cima")
        tr = ev.get("treino")
        if tr and not (isinstance(tr.get("dias"), (int, float)) and tr["dias"] > 0):
            erros.append("evolucao.treino.dias precisa ser um número maior que 0")
        siglas_ev = {a["sigla"] for a in sistema["atributos"]}
        if tr and siglas_ev and sigla_do_papel(sistema, tr.get("papel")) not in siglas_ev:
            erros.append(f"evolucao.treino: falta o atributo do papel '{tr.get('papel')}'")
        xp = ev.get("xp")
        if xp:
            if xp.get("contador") not in {c["id"] for c in sistema.get("contadores", [])}:
                erros.append(f"evolucao.xp.contador cita '{xp.get('contador')}', que não é um contador")
            nomes_custo = ("pericia", "atributo", "poder_novo", "poder_novo_fora", "poder", "poder_fora", "traco", "tirar_traco")
            custos_ev = [(k, v) for k, v in xp.items() if k not in ("contador", "grupos", "nao_compra")]
            custos_ev += [(f"grupos.{g}", v) for g, v in (xp.get("grupos") or {}).items()]
            for k, v in custos_ev:
                if not k.startswith("grupos.") and k not in nomes_custo:
                    erros.append(f"evolucao.xp.{k} não existe (use {', '.join(nomes_custo)}, grupos ou nao_compra)")
                    continue
                if not isinstance(v, (int, float)):
                    try:
                        avaliar(str(v), {"NOVO": 1, "CUSTO": 1})
                    except Exception as e:
                        erros.append(f"evolucao.xp.{k}: {e}")
            grupos_tr = {g["id"] for g in (sistema.get("regras_tracos") or {}).get("grupos", [])}
            for g in xp.get("grupos") or {}:
                if g not in grupos_tr:
                    erros.append(f"evolucao.xp.grupos: o grupo de traços '{g}' não existe")
            ids_tr = {t["id"] for t in sistema.get("tracos", [])}
            for t in xp.get("nao_compra") or []:
                if t not in ids_tr:
                    erros.append(f"evolucao.xp.nao_compra: o traço '{t}' não existe")
    ta = sistema["criacao"]["pericias"].get("teto_atributo")
    if ta is not None and not (isinstance(ta, (int, float)) and ta > 0):
        erros.append("criacao.pericias.teto_atributo precisa ser um número maior que 0")
    gers = sistema.get("geracoes") or {}
    vals = [g["valor"] for g in gers.get("niveis", [])]
    grupos_ids = {g["id"] for g in (sistema.get("regras_tracos") or {}).get("grupos", [])}
    for g in gers.get("niveis", []):
        if vals.count(g["valor"]) > 1:
            erros.append(f"Geração {g['valor']}: repetida")
        for gid in (g.get("grupos") or {}):
            if gid not in grupos_ids:
                erros.append(f"Geração {g['valor']}: o grupo de traços '{gid}' não existe")
    if gers and gers.get("padrao") is not None and gers["padrao"] not in vals:
        erros.append(f"Gerações: a padrão ({gers['padrao']}) não está na lista")
    for e in sistema.get("especies", []):
        for x in [e] + e.get("subespecies", []):
            for v in x.get("geracoes", []):
                if v not in vals:
                    erros.append(f"{x['nome']}: a geração {v} não existe")
    # Descanso: no sistema, em cada espécie e subespécie; e o modificador dos traços
    teste_desc = {**variaveis(sistema, {x: 10 for x in siglas}), "FADIGA": 0, "PESO": 0}
    if not siglas:
        teste_desc.update({p.upper(): 10 for p in PAPEIS_PADRAO})
    teste_desc.update({c.upper(): 0 for c in contadores_ids})
    def conferir_descanso(nome, r):
        if not r:
            return
        if r.get("modo") not in ("por_hora", "completo", "recarga"):
            erros.append(f"{nome}: descanso.modo precisa ser por_hora, completo ou recarga")
        if r.get("modo") == "por_hora":
            if not r.get("formula"):
                erros.append(f"{nome}: descanso por_hora precisa de formula (ex.: VIDA)")
            else:
                try:
                    avaliar(str(r["formula"]), teste_desc)
                except Exception as e:
                    erros.append(f"{nome}: descanso.formula: {e}")
        for c, v in (r.get("contadores") or {}).items():
            if c not in contadores_ids:
                erros.append(f"{nome}: descanso.contadores cita '{c}', que não é um contador")
            if not isinstance(v, (int, float)) and v != "max":
                erros.append(f"{nome}: descanso.contadores.{c} precisa ser um número ou max")
            if v == "max" and not any(x["id"] == c and "max" in x for x in sistema.get("contadores", [])):
                erros.append(f"{nome}: descanso.contadores.{c}: max, mas o contador não tem máximo")
        if r.get("agravado") is not None:
            if r.get("modo") != "completo":
                erros.append(f"{nome}: descanso.agravado só vale no modo completo")
            try:
                avaliar(str(r["agravado"]), teste_desc)
            except Exception as e:
                erros.append(f"{nome}: descanso.agravado: {e}")
        if r.get("horas") is not None and not (isinstance(r["horas"], (int, float)) and r["horas"] > 0):
            erros.append(f"{nome}: descanso.horas precisa ser um número maior que 0")
    conferir_descanso("Sistema", sistema.get("descanso"))
    for e in sistema.get("especies", []):
        for x in [e] + e.get("subespecies", []):
            conferir_descanso(f"Espécie {x['id']}", x.get("descanso"))
    for t in sistema.get("tracos", []):
        d = t.get("descanso")
        if d is None:
            continue
        m = d.get("multiplicador")
        if m is not None and not (isinstance(m, (int, float)) and m >= 0):
            erros.append(f"Traço {t['id']}: descanso.multiplicador precisa ser um número de 0 para cima")
        if m is None and not d.get("contadores"):
            erros.append(f"Traço {t['id']}: descanso precisa de multiplicador ou de contadores")
        for c, v in (d.get("contadores") or {}).items():
            if c not in contadores_ids:
                erros.append(f"Traço {t['id']}: descanso.contadores cita '{c}', que não é um contador")
            if not isinstance(v, (int, float)):
                erros.append(f"Traço {t['id']}: descanso.contadores.{c} precisa ser um número")
    regra_imp = sistema.get("implantes")
    if regra_imp is not None:
        if regra_imp.get("contador") and regra_imp["contador"] not in contadores_ids:
            erros.append(f"implantes.contador cita '{regra_imp['contador']}', que não é um contador")
        if "custo" in regra_imp and not (isinstance(regra_imp["custo"], (int, float)) and regra_imp["custo"] >= 0):
            erros.append("implantes.custo precisa ser um número de 0 para cima")
        if regra_imp.get("contador") and not regra_imp.get("de"):
            erros.append("implantes: com contador, diga em 'de' as origens em que ele fica preso")
    for t in sistema.get("tracos", []):
        im = t.get("implantes")
        if im is None:
            continue
        for k, v in im.items():
            if k not in ("custo", "ancorados"):
                erros.append(f"Traço {t['id']}: implantes.{k} não existe (use custo ou ancorados)")
            elif not (isinstance(v, (int, float)) and v >= 0):
                erros.append(f"Traço {t['id']}: implantes.{k} precisa ser um número de 0 para cima")
    for t in sistema.get("tracos", []):
        c = t.get("custos_por_nivel")
        if c and any(c[i] <= c[i - 1] for i in range(1, len(c))):
            erros.append(f"Traço {t['id']}: custos_por_nivel precisa crescer a cada nível")
    cats = {t.get("categoria") for t in sistema.get("tracos", [])}
    em_grupo = {}
    for g in (sistema.get("regras_tracos") or {}).get("grupos", []):
        for c in g.get("categorias", []):
            if c not in cats:
                avisos.append(f"Grupo de traços {g['id']}: nenhum traço tem a categoria '{c}'")
            if c in em_grupo:
                erros.append(f"Grupo de traços {g['id']}: a categoria '{c}' já está no grupo {em_grupo[c]}")
            em_grupo[c] = g["id"]

    for i, n in enumerate(rp.get("niveis", [])):
        conferir_nivel(f"Regras dos poderes, nível {i + 1}", n)
    if isinstance(rp.get("nivel_maximo"), str):
        try:
            avaliar(rp["nivel_maximo"], teste_poder)
        except ValueError as e:
            erros.append(f"Nível máximo dos poderes: {e}")
    for pd in sistema.get("poderes", []):
        if pd.get("pericia") and pd["pericia"] not in pers:
            erros.append(f"Poder {pd['id']}: perícia '{pd['pericia']}' não existe")
        for c in pd.get("caminhos", []):
            if c not in caminhos:
                erros.append(f"Poder {pd['id']}: caminho '{c}' não existe em regras_poderes.caminhos")
        if not pd.get("niveis"):
            erros.append(f"Poder {pd['id']}: sem níveis")
        for n in pd.get("niveis", []):
            conferir_nivel(f"Poder {pd['id']}, nível {n['nivel']}", n)
            for k in n.get("contadores", {}):
                if k not in contadores_ids:
                    erros.append(f"Poder {pd['id']}, nível {n['nivel']}: contador '{k}' não existe")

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

    # Papéis apontam para atributos que existem
    for papel, sigla in (sistema.get("papeis") or {}).items():
        if sigla not in siglas:
            erros.append(f"Papel {papel}: atributo '{sigla}' não existe")
    if siglas:
        for papel in ("agilidade", "vida", "forca"):
            if sigla_do_papel(sistema, papel) not in siglas:
                erros.append(f"Falta o atributo do papel '{papel}' (declare em papeis)")

    # Fórmulas usam só siglas e papéis conhecidos
    valores_teste = variaveis(sistema, {s: 10 for s in siglas})
    valores_teste.update({"FADIGA": 0, "PESO": 0})   # o app calcula a partir do equipamento
    valores_teste.update({c["id"].upper(): 0 for c in sistema.get("contadores", [])})   # valor atual
    if not siglas:  # Core sozinho: ainda sem atributos, os papéis valem 10
        valores_teste.update({p.upper(): 10 for p in PAPEIS_PADRAO})
    for d in sistema.get("derivados", []):
        try:
            avaliar(d["formula"], valores_teste)
        except ValueError as e:
            erros.append(f"Derivado {d['id']}: {e}")

    for c in sistema.get("contadores", []):
        for campo in ("min", "max", "inicial"):
            if isinstance(c.get(campo), str):
                try:
                    avaliar(c[campo], valores_teste)
                except ValueError as e:
                    erros.append(f"Contador {c['id']}, {campo}: {e}")

    # Anatomias: o dado de localização cobre todas as faces uma vez
    for an in sistema.get("anatomias", []):
        n = int(an["dado_localizacao"].lstrip("d"))
        faces = sorted(x for m in an["membros"] for x in m["localizacao"])
        if faces != list(range(1, n + 1)):
            erros.append(f"Anatomia {an['id']}: faces {faces} não cobrem 1..{n}")

    # Espécies (espécie + subespécie) e culturas (cultura + opção) somam os pontos certos
    pericias_ids = {p["id"] for p in sistema["pericias"]}
    tracos_ids = {t["id"] for t in sistema.get("tracos", [])}
    linguas_ids = {l["id"] for l in sistema.get("linguas", [])}

    profs_ids = {p["id"] for p in sistema.get("proficiencias", [])}

    caminhos_ids = {c["id"] for c in (sistema.get("regras_poderes") or {}).get("caminhos", [])}
    poderes_ids = {p["id"] for p in sistema.get("poderes", [])}

    def conferir(nome, c):
        for k, n in (c.get("tracos_minimos") or {}).items():
            t = next((x for x in sistema.get("tracos", []) if x["id"] == k), None)
            if t is None:
                erros.append(f"{nome}: tracos_minimos cita o traço '{k}', que não existe")
            elif "custo" not in t and not t.get("custos_por_nivel"):
                erros.append(f"{nome}: o traço '{k}' de tracos_minimos não é comprável")
            elif t.get("custos_por_nivel") and n > len(t["custos_por_nivel"]):
                erros.append(f"{nome}: tracos_minimos pede {t['nome']} {n}, mas ele só vai até {len(t['custos_por_nivel'])}")
        for k in c.get("proficiencias", []):
            if k not in profs_ids:
                erros.append(f"{nome}: proficiência '{k}' não existe")
        for k in c.get("bonus", {}):
            if k not in siglas:
                erros.append(f"{nome}: atributo '{k}' não existe")
        for k in c.get("pericias", {}):
            if k not in pericias_ids:
                erros.append(f"{nome}: perícia '{k}' não existe")
        for k in c.get("tracos", []):
            if k not in tracos_ids:
                erros.append(f"{nome}: traço '{k}' não existe")
        for k in (c.get("pontos_pericia") or {}).get("pericias", []):
            if k not in pericias_ids:
                erros.append(f"{nome}: perícia '{k}' dos pontos não existe")
        if c.get("cultura") and c["cultura"] not in {x["id"] for x in sistema.get("culturas", [])}:
            erros.append(f"{nome}: cultura de origem '{c['cultura']}' não existe")
        for k in c.get("condicional", {}):
            if k not in pericias_ids:
                erros.append(f"{nome}: perícia '{k}' do bônus condicional não existe")
        for k in c.get("linguas", []):
            if k not in linguas_ids:
                erros.append(f"{nome}: língua '{k}' não existe")
        for cam, ps in c.get("poderes_caminho", {}).items():
            if cam not in caminhos_ids:
                erros.append(f"{nome}: poderes_caminho cita o caminho '{cam}', que não existe")
            for p_ in ps:
                if p_ != "*" and p_ not in poderes_ids:
                    erros.append(f"{nome}: poderes_caminho cita o poder '{p_}', que não existe")
        for e in c.get("escolhas", []):
            ops = opcoes_de(sistema, e)
            valido = {"atributo": siglas, "pericia": pericias_ids, "lingua": linguas_ids, "traco": tracos_ids,
                      "proficiencia": {p["id"] for p in sistema.get("proficiencias", [])}}.get(e["tipo"])
            for o in ops:
                if valido is not None and o not in valido:
                    erros.append(f"{nome}, escolha {e['id']}: '{o}' não existe")
                if e["tipo"] == "beneficio":
                    t, _, i = o.partition(":")
                    if i not in {"traco": tracos_ids, "pericia": pericias_ids}.get(t, set()):
                        erros.append(f"{nome}, escolha {e['id']}: '{o}' não existe")
            for t in e.get("substitui", []):
                if t not in tracos_ids:
                    erros.append(f"{nome}, escolha {e['id']}: substitui o traço '{t}', que não existe")
            if ops and e.get("quantidade", 1) > len(ops):
                erros.append(f"{nome}, escolha {e['id']}: pede {e.get('quantidade')} de {len(ops)} opções")

    padrao = sistema["criacao"].get("pontos_especie")
    for esp in sistema.get("especies", []):
        alvo = esp.get("pontos_especie", padrao)
        conferir(f"Espécie {esp['id']}", esp)
        base = pontos_de_atributo(esp)
        for sub in esp.get("subespecies", []):
            conferir(f"Espécie {sub['id']}", sub)
        for v in esp.get("variantes", []):
            conferir(f"Variante {esp['id']}/{v['id']}", v)
        for sub in esp.get("subespecies") or [None]:
            soma = base + (pontos_de_atributo(sub) if sub else 0)
            if alvo is not None and soma != alvo:
                erros.append(f"Espécie {(sub or esp)['id']}: bônus soma {soma}, esperado {alvo}")
    pc = sistema["criacao"].get("pontos_cultura")
    for c in sistema.get("culturas", []):
        conferir(f"Cultura {c['id']}", c)
        for o in c.get("opcoes", []):
            conferir(f"Cultura {c['id']}/{o['id']}", o)
            if "secreta" in o and not isinstance(o["secreta"], bool):
                erros.append(f"Cultura {c['id']}/{o['id']}: secreta precisa ser true ou false")
        if pc is None:
            continue
        base = pontos_de_atributo(c)
        com_bonus = [o for o in c.get("opcoes", []) if pontos_de_atributo(o) > 0]
        for o in com_bonus or [None]:
            soma = base + (pontos_de_atributo(o) if o else 0)
            if soma != pc:
                erros.append(f"Cultura {c['id']}{'/' + o['id'] if o else ''}: bônus soma {soma}, esperado {pc}")
    for p in sistema.get("posicoes", []):
        conferir(f"Posição {p['id']}", p)
    for t in sistema.get("tracos", []):
        conferir(f"Traço {t['id']}", t)
        if t.get("a_definir"):
            avisos.append(f"Traço {t['id']}: efeito a definir")

    # Chave sem valor dentro de { … } quase sempre é uma vírgula num texto sem aspas
    def procurar(x, onde):
        if isinstance(x, list):
            for y in x:
                procurar(y, onde)
        elif isinstance(x, dict):
            aqui = f"{onde}/{x['id']}" if isinstance(x.get("id"), str) else onde
            for k, v in x.items():
                if v is None:
                    avisos.append(f'{aqui}: "{str(k)[:40]}" ficou sem valor (texto com vírgula sem aspas?)')
                else:
                    procurar(v, aqui)
    procurar(sistema, sistema["pacote"]["id"])

    membros = {m["id"] for an in sistema.get("anatomias", []) for m in an["membros"]}

    # O que acontece com os membros em cada origem, e as condições
    conds = {c["id"] for c in sistema.get("condicoes", [])}
    origens_ids = {x["id"] for e in sistema.get("especies", []) for x in [e] + e.get("subespecies", [])}
    for c in sistema.get("condicoes", []):
        if c.get("como") and c["como"] not in conds:
            erros.append(f"Condição {c['id']}: como '{c['como']}' não existe")
    for r in sistema.get("membros_por_origem") or []:
        if not r.get("de"):
            erros.append('membros_por_origem precisa de "de" (as origens)')
        for o in r.get("de") or []:
            if o not in origens_ids:
                erros.append(f"membros_por_origem: origem '{o}' não existe")
        for m, x in (r.get("membros") or {}).items():
            if m not in membros:
                erros.append(f"membros_por_origem: membro '{m}' não existe")
            for c in (x.get("ao_zerar"), x.get("ao_destruir")):
                if c and c not in conds:
                    erros.append(f"membros_por_origem: condição '{c}' não existe")
    if (sistema.get("regras_poderes") or {}).get("bonus_pericia", "soma") not in ("soma", "maior"):
        erros.append("regras_poderes.bonus_pericia precisa ser soma ou maior")
    if not isinstance(sistema["criacao"]["pericias"].get("teto_conta_origem", True), bool):
        erros.append("criacao.pericias.teto_conta_origem precisa ser true ou false")

    # O conserto dos membros de implante
    mc = (sistema.get("membros_implante") or {}).get("conserto")
    if mc:
        if mc.get("pericia") not in pericias_ids:
            erros.append(f"membros_implante.conserto: perícia '{mc.get('pericia')}' não existe")
        if mc.get("item") and mc["item"] not in {i["id"] for i in sistema.get("itens", [])}:
            erros.append(f"membros_implante.conserto: item '{mc['item']}' não existe")
        corpo = mc.get("corpo") or {}
        for o, ms in (corpo.items() if isinstance(corpo, dict) else [(o, "todos") for o in corpo]):
            if o not in origens_ids:
                erros.append(f"membros_implante.conserto.corpo: origem '{o}' não existe")
            for m in ([] if ms == "todos" else ms):
                if m not in membros:
                    erros.append(f"membros_implante.conserto.corpo: membro '{m}' não existe")
        for g, v in (mc.get("graus") or {}).items():
            if g not in {x["id"] for x in sistema["graus"]} | {"falha", "catastrofica"}:
                erros.append(f"membros_implante.conserto: grau '{g}' não existe")
            if not isinstance(v, (int, float)) or not -1 <= v <= 1:
                erros.append(f"membros_implante.conserto: {g} precisa ser um número de -1 a 1")
        for g in ("parcial", "moderado", "sucesso", "excepcional", "critico"):
            if g not in (mc.get("graus") or {}):
                avisos.append(f"membros_implante.conserto: falta o grau '{g}' (vale o de baixo)")

    # Itens: campos conhecidos e referências válidas
    esquema = sistema["esquema_itens"]
    tipos_dano = {t["id"] for t in sistema["tipos_dano"]}
    for it in sistema.get("itens", []):
        permitidos = set(esquema["comum"]) | {"id", "tipo"} | set(esquema.get(it.get("tipo"), []))
        if it.get("tipo") == (sistema.get("implantes") or {}).get("tipo", "implante"):
            permitidos |= {"traz_membros", "troca_membro", "reducao"}
        extras = set(it) - permitidos
        if extras:
            avisos.append(f"Item {it['id']}: campos fora do esquema {sorted(extras)}")
        if "tipo_dano" in it and it["tipo_dano"] not in tipos_dano:
            erros.append(f"Item {it['id']}: tipo de dano '{it['tipo_dano']}' não existe")
        for t in it.get("resistencia", {}):
            if t not in tipos_dano:
                erros.append(f"Item {it['id']}: resistência a '{t}' não existe")
        erros.extend(validar_membros(it, membros))
        for t, v in (it.get("reducao") or {}).items():
            if t not in tipos_dano:
                erros.append(f"Item {it['id']}: reducao cita '{t}', que não é um tipo de dano")
            if not (isinstance(v, (int, float)) and v > 0):
                erros.append(f"Item {it['id']}: reducao.{t} precisa ser um número maior que 0")
        for m in it.get("membros", []):
            if m not in membros:
                erros.append(f"Item {it['id']}: membro '{m}' não existe")
        if it.get("classe") and it["classe"] not in (sistema.get("armadura", {}).get("classes") or {}):
            erros.append(f"Item {it['id']}: classe de armadura '{it['classe']}' não existe")
        if it.get("proficiencia") and it["proficiencia"] not in {p["id"] for p in sistema.get("proficiencias", [])}:
            erros.append(f"Item {it['id']}: proficiência '{it['proficiencia']}' não existe")

    # Assets: NPCs prontos do cenário (as referências da ficha precisam existir no sistema)
    def ids(lista):
        return {x["id"] for x in lista or []}
    especies, culturas, posicoes = ids(sistema.get("especies")), ids(sistema.get("culturas")), ids(sistema.get("posicoes"))
    subespecies = {x["id"] for e in sistema.get("especies", []) for x in e.get("subespecies", [])}
    poderes, tracos = ids(sistema.get("poderes")), ids(sistema.get("tracos"))
    profs = ids(sistema.get("proficiencias"))
    todos_itens = ids(sistema.get("itens"))
    vistos_npc = set()
    for n in (sistema.get("assets") or {}).get("npcs", []):
        onde = f"NPC do cenário {n.get('id', '(sem id)')}"
        if not n.get("id"):
            erros.append("NPC do cenário sem id")
            continue
        if n["id"] in vistos_npc:
            erros.append(f"{onde}: id repetido")
        vistos_npc.add(n["id"])
        f = n.get("ficha") or {}
        cab = f.get("ficha") or {}
        if not cab.get("nome"):
            erros.append(f"{onde}: a ficha precisa de 'ficha: {{nome: …}}'")
            continue
        if cab.get("sistema"):
            avisos.append(f"{onde}: 'sistema' na ficha é ignorado (vale o da mesa)")
        for campo, conjunto, nome in (("especie", especies, "espécie"), ("subespecie", subespecies, "subespécie"),
                                      ("cultura", culturas, "cultura"), ("posicao", posicoes, "posição")):
            if cab.get(campo) and cab[campo] not in conjunto:
                erros.append(f"{onde}: {nome} '{cab[campo]}' não existe")
        for campo, conjunto, nome in (("atributos", siglas, "atributo"), ("pericias", pericias_ids, "perícia"),
                                      ("poderes", poderes, "poder"), ("tracos_comprados", tracos, "traço")):
            for x in f.get(campo) or {}:
                if x not in conjunto:
                    erros.append(f"{onde}: {nome} '{x}' não existe")
        for x in f.get("proficiencias") or []:
            if x not in profs:
                erros.append(f"{onde}: proficiência '{x}' não existe")
        proprios = ids(f.get("itens_proprios"))
        for eq in f.get("equipamento") or []:
            if eq.get("item") not in todos_itens and eq.get("item") not in proprios:
                erros.append(f"{onde}: item '{eq.get('item')}' não existe")

    # Modelos de NPC: referências a siglas, perícias e itens
    pericias = pericias_ids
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
# Origem: espécie → cultura → posição, mais traços (igual a app/src/lib/motor/origem.ts)
# ---------------------------------------------------------------------------
def opcoes_de(sistema, e):
    o = e.get("opcoes", [])
    t = e["tipo"]
    if t == "atributo":
        if not o:
            return [a["sigla"] for a in sistema["atributos"]]
        r = []
        for x in o:
            grupo = [a["sigla"] for a in sistema["atributos"] if a["grupo"] == x]
            r += grupo or [x]
        return r
    if t == "pericia":
        return o or [p["id"] for p in sistema["pericias"]]
    if t == "lingua":
        return o or [l["id"] for l in sistema.get("linguas", [])]
    if t == "traco":
        return o or [x["id"] for x in sistema.get("tracos", [])]
    return o


def pontos_de_atributo(c):
    fixos = sum(v or 0 for v in c.get("bonus", {}).values())
    esc = sum(e.get("valor", 0) * e.get("quantidade", 1) for e in c.get("escolhas", []) if e["tipo"] == "atributo")
    return fixos + esc


def fontes(sistema, cab):
    lista = []
    esp = next((e for e in sistema.get("especies", []) if e["id"] == cab.get("especie")), None)
    if cab.get("especie") and esp is None:
        raise SystemExit(f"Espécie não encontrada: {cab['especie']}")
    if esp:
        lista.append(("especie", esp["nome"], {k: v for k, v in esp.items() if k not in ("subespecies", "variantes")}))
        if esp.get("subespecies"):
            sub = next((x for x in esp["subespecies"] if x["id"] == cab.get("subespecie")), None)
            if sub:
                lista.append(("subespecie", sub["nome"], sub))
            elif cab.get("subespecie"):
                raise SystemExit(f"Subespécie não encontrada: {cab['subespecie']}")
        if cab.get("variante"):
            v = next(x for x in esp.get("variantes", []) if x["id"] == cab["variante"])
            lista.append(("variante", v["nome"], v))
    cult = next((c for c in sistema.get("culturas", []) if c["id"] == cab.get("cultura")), None)
    if cult:
        lista.append(("cultura", cult["nome"], {k: v for k, v in cult.items() if k != "opcoes"}))
        if cab.get("cultura_opcao"):
            op = next(x for x in cult.get("opcoes", []) if x["id"] == cab["cultura_opcao"])
            lista.append(("cultura_opcao", f"{cult['nome']}: {op['nome']}", op))
    co = cab.get("cultura_origem")
    if co and co != cab.get("cultura"):
        orig = next(c for c in sistema.get("culturas", []) if c["id"] == co)
        ad = sistema.get("adocao", {})
        ben = [f"traco:{t}" for t in orig.get("tracos", [])]
        ben += [f"pericia:{p}" for p in orig.get("pericias", {})]
        ben += [f"pericia:{p}" for e in orig.get("escolhas", []) if e["tipo"] == "pericia" for p in opcoes_de(sistema, e)]
        ben += [f"traco:{t}" for o in orig.get("opcoes", []) for t in o.get("tracos", [])]
        ben = list(dict.fromkeys(ben))
        lista.append(("origem", f"Origem: {orig['nome']}", {
            "linguas": orig.get("linguas", [])[:ad.get("linguas_da_origem", 1)],
            "escolhas": [{"id": "heranca", "tipo": "beneficio", "valor": 5,
                          "quantidade": ad.get("beneficios_da_origem", 1), "opcoes": ben}]}))
    pos = next((p for p in sistema.get("posicoes", []) if p["id"] == cab.get("posicao")), None)
    if pos:
        lista.append(("posicao", pos["nome"], pos))
    return lista


def calcular_origem(sistema, dados):
    """Soma as camadas. Devolve bônus de atributo, de perícia, traços, línguas e membros extras.
    Uma escolha feita com `substitui` tira os traços listados (ex.: "Dom arcano" no lugar
    do traço da posição); por isso a conta roda de novo sem eles."""
    primeira = _calcular_origem(sistema, dados, set())
    if not primeira["_tirar"]:
        return primeira
    return _calcular_origem(sistema, dados, primeira["_tirar"])


def _calcular_origem(sistema, dados, tirados):
    tracos = {t["id"]: t for t in sistema.get("tracos", [])}
    escolhidas = dados.get("escolhas", {})
    r = {"atributos": {}, "pericias": {}, "tracos": [], "linguas": [], "membros_extra": [],
         "proficiencias": list(sistema.get("proficiencias_iniciais", [])), "pools": [], "condicionais": [],
         "tracos_ids": [], "_tirar": set(), "poderes_caminho": {}, "pontos_tracos": 0, "tracos_minimos": {}}
    fila = list(fontes(sistema, dados["ficha"]))
    vistos = set()

    def dar_traco(i):
        if i in vistos or i in tirados:
            return
        vistos.add(i)
        r["tracos"].append(tracos[i]["nome"])
        r["tracos_ids"].append(i)
        for p, v in tracos[i].get("condicional", {}).items():
            r["condicionais"].append((p, v, i, tracos[i]["nome"]))
        fila.append((f"traco:{i}", tracos[i]["nome"], tracos[i]))

    def dar_lingua(i):
        if i not in r["linguas"]:
            r["linguas"].append(i)

    # traços comprados com pontos (Qualidades, Defeitos…) entram como os outros
    for i in dados.get("tracos_comprados", {}):
        dar_traco(i)

    k = 0
    while k < len(fila):
        chave, nome_camada, c = fila[k]
        k += 1
        for a, v in c.get("bonus", {}).items():
            r["atributos"][a] = r["atributos"].get(a, 0) + v
        for p, v in c.get("pericias", {}).items():
            r["pericias"][p] = r["pericias"].get(p, 0) + v
        for l in c.get("linguas", []):
            dar_lingua(l)
        for m in c.get("membros_extra", []):
            if m["id"] not in [x["id"] for x in r["membros_extra"]]:
                r["membros_extra"].append({"localizacao": [], **m})
        for t in c.get("tracos", []):
            dar_traco(t)
        for pr in c.get("proficiencias", []):
            if pr not in r["proficiencias"]:
                r["proficiencias"].append(pr)
        for cam, ps in c.get("poderes_caminho", {}).items():
            r["poderes_caminho"].setdefault(cam, []).extend(ps)
        r["pontos_tracos"] += c.get("pontos_tracos", 0)
        for t, n in (c.get("tracos_minimos") or {}).items():
            if n > r["tracos_minimos"].get(t, (0, ""))[0]:
                r["tracos_minimos"][t] = (n, nome_camada)
        if c.get("pontos_pericia"):
            regra = c["pontos_pericia"]
            gastos = fora = 0
            for p, v in (dados.get("pontos_origem") or {}).get(chave, {}).items():
                if v and v > 0:
                    r["pericias"][p] = r["pericias"].get(p, 0) + v
                    gastos += v
                    fora += 0 if p in regra["pericias"] else v
            erro = (f"passou de {regra['pontos']} pontos" if gastos > regra["pontos"]
                    else "pontos fora da lista" if fora > regra.get("livres", 0) else None)
            r["pools"].append((nome_camada, gastos, regra["pontos"], erro))
        for e in c.get("escolhas", []):
            ops = opcoes_de(sistema, e)
            livre = e["tipo"] == "lingua" and not e.get("opcoes")
            feitas = [x for x in dict.fromkeys(escolhidas.get(f"{chave}/{e['id']}", [])) if x in ops or livre]
            if feitas:
                r["_tirar"].update(e.get("substitui", []))
            for x in feitas[:e.get("quantidade", 1)]:
                if e["tipo"] == "atributo":
                    r["atributos"][x] = r["atributos"].get(x, 0) + e.get("valor", 0)
                elif e["tipo"] == "pericia":
                    r["pericias"][x] = r["pericias"].get(x, 0) + e.get("valor", 0)
                elif e["tipo"] == "lingua":
                    dar_lingua(x)
                elif e["tipo"] == "traco":
                    dar_traco(x)
                elif e["tipo"] == "proficiencia":
                    if x not in r["proficiencias"]:
                        r["proficiencias"].append(x)
                elif x.startswith("traco:"):
                    dar_traco(x[6:])
                elif x.startswith("pericia:"):
                    r["pericias"][x[8:]] = r["pericias"].get(x[8:], 0) + e.get("valor", 5)
    for l in dados.get("linguas_extras", []):
        dar_lingua(l)
    for pr in dados.get("proficiencias", []):
        if pr not in r["proficiencias"]:
            r["proficiencias"].append(pr)
    return r


# ---------------------------------------------------------------------------
# Ficha
# ---------------------------------------------------------------------------
def regra_descanso(sistema, cab):
    """A regra de descanso que vale: a da subespécie, senão a da espécie, senão a do sistema."""
    esp = next((e for e in sistema.get("especies", []) if e["id"] == cab.get("especie")), None)
    sub = next((x for x in (esp or {}).get("subespecies", []) if x["id"] == cab.get("subespecie")), None)
    if sub and sub.get("descanso"):
        return sub["descanso"], sub["nome"]
    if esp and esp.get("descanso"):
        return esp["descanso"], esp["nome"]
    return (sistema["descanso"], sistema["pacote"]["nome"]) if sistema.get("descanso") else (None, None)


def condicao_do_membro(sistema, cab, m, base, atual):
    """O que um membro zerado ou destruído causa nesta origem (membros_por_origem troca o da anatomia)."""
    if atual > 0:
        return ""
    campo = "ao_destruir" if base <= 0 else "ao_zerar"
    cond = m.get(campo)
    for r in sistema.get("membros_por_origem") or []:
        if da_origem(cab, r["de"]):
            cond = (r.get("membros", {}).get(m["id"]) or {}).get(campo) or cond
    return next((c["nome"] for c in sistema.get("condicoes", []) if c["id"] == cond), cond or "")


def contadores_ao_despertar(sistema, cab, tracos_ids):
    """Quanto cada contador muda ao despertar: os da regra da origem mais os dos traços
    (ex.: Fome +1 de todo vampiro, +1 da Sede Constante). Igual a descansar() do app."""
    regra, _ = regra_descanso(sistema, cab)
    somas = dict((regra or {}).get("contadores") or {})
    partes = {c: ["ao máximo" if v == "max" else f"{v:+g} da origem"] for c, v in somas.items()}
    tracos = {t["id"]: t for t in sistema.get("tracos", [])}
    for i in tracos_ids:
        for c, v in ((tracos[i].get("descanso") or {}).get("contadores") or {}).items():
            if somas.get(c) != "max":
                somas[c] = somas.get(c, 0) + v
            partes.setdefault(c, []).append(f"{v:+g} de {tracos[i]['nome']}")
    return somas, partes


def achar_especie(sistema, ficha):
    if not ficha.get("especie"):
        return {}   # ficha sem espécie (um NPC em branco, um sistema sem espécies): como no app
    for esp in sistema.get("especies", []):
        if esp["id"] == ficha.get("especie"):
            if ficha.get("subespecie") and esp.get("subespecies"):
                for s in esp.get("subespecies", []):
                    if s["id"] == ficha["subespecie"]:
                        return s
                raise SystemExit(f"Subespécie não encontrada: {ficha['subespecie']}")
            return esp
    raise SystemExit(f"Espécie não encontrada: {ficha.get('especie')}")


def calcular_ficha(caminho):
    calcular_dados(yaml.safe_load(Path(caminho).read_text(encoding="utf-8")))


def calcular_npcs(pid, so=None):
    """Calcula as fichas dos NPCs prontos do pacote (assets.npcs), como se estivessem numa mesa dele."""
    sistema = resolver(pid)
    npcs = (sistema.get("assets") or {}).get("npcs", [])
    if so:
        npcs = [n for n in npcs if n["id"] == so]
        if not npcs:
            raise SystemExit(f"NPC não existe em {pid}: {so}")
    if not npcs:
        print(f"{sistema['pacote']['nome']}: nenhum NPC pronto (assets.npcs).")
    for n in npcs:
        dados = dict(n["ficha"])
        dados["ficha"] = dict(dados["ficha"], sistema=pid)
        dados.setdefault("atributos", {})
        print("=" * 72)
        print(f"[{n['id']}] {n.get('grupo') or 'Sem grupo'} — {n.get('papel') or ''} (de {n.get('origem', pid)})")
        calcular_dados(dados, sistema)


def calcular_implantes(sistema, dados, cab, origem, itens):
    """Implantes da ficha (como calcularImplantes do app): os itens do tipo implante no equipamento e,
    para as origens da regra (ex.: os vampiros), quanto cada um prende do contador (ex.: Vontade)."""
    r = sistema.get("implantes") or {}
    tipo = r.get("tipo", "implante")
    marcas = bool(r.get("de")) and da_origem(cab, r["de"])
    tracos = {t["id"]: t for t in sistema.get("tracos", [])}
    custo, ancorados = r.get("custo", 1), 0
    for i in origem["tracos_ids"]:
        im = tracos[i].get("implantes")
        if not im:
            continue
        if im.get("custo") is not None:
            custo = max(custo, im["custo"])
        if im.get("ancorados"):
            pago, base = (dados.get("tracos_comprados") or {}).get(i), tracos[i].get("custo")
            vezes = max(1, int(pago // base)) if isinstance(pago, (int, float)) and isinstance(base, (int, float)) and base > 0 else 1
            ancorados += im["ancorados"] * vezes
    lista, usados, avisos = [], 0, []
    for indice, e in enumerate(dados.get("equipamento", [])):
        it = itens.get(e["item"])
        if not it or it.get("tipo") != tipo or e.get("guardado"):
            continue
        antes = marcas and bool(e.get("antes"))
        ancorado = False
        if marcas and not antes and e.get("ancorado"):
            if usados < ancorados:
                ancorado, usados = True, usados + 1
            else:
                avisos.append(f"{it['nome']}: marcado como ancorado, mas os traços só ancoram {ancorados}")
        para = marcas and bool(r.get("para")) and it.get(r["para"]) is True
        funciona = not para or bool(e.get("funcionando"))
        preso = custo if marcas and r.get("contador") and not antes and not ancorado else 0
        lista.append({"indice": indice, "item": it, "onde": it.get("onde") or "Outros", "antes": antes,
                      "ancorado": ancorado, "para": para, "funciona": funciona, "preso": preso})
    return {"lista": lista, "marcas": marcas, "contador": r.get("contador"), "custo": custo,
            "ancorados": ancorados, "presos": sum(x["preso"] for x in lista), "avisos": avisos,
            "marca_antes": r.get("marca_antes", "Antes")}


def validar_membros(it, membros):
    """Os membros que um implante traz ou troca (como validarMembros do app)."""
    erros, vistos = [], set()
    positivo = lambda v: isinstance(v, (int, float)) and v > 0
    for m in it.get("traz_membros") or []:
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,60}", str(m.get("id", ""))) or not m.get("nome"):
            erros.append(f"Item {it['id']}: traz_membros precisa de id e nome")
            continue
        if m["id"] in membros or m["id"] in vistos:
            erros.append(f"Item {it['id']}: o membro '{m['id']}' de traz_membros já existe")
        vistos.add(m["id"])
        if not positivo(m.get("durabilidade")):
            erros.append(f"Item {it['id']}: {m['id']} precisa de durabilidade maior que 0")
        if m.get("junto") not in membros:
            erros.append(f"Item {it['id']}: {m['id']} está junto de '{m.get('junto')}', que não é um membro")
    t = it.get("troca_membro")
    if t:
        lista = t.get("membros") or []
        if not positivo(t.get("durabilidade")):
            erros.append(f"Item {it['id']}: troca_membro precisa de durabilidade maior que 0")
        if not lista:
            erros.append(f"Item {it['id']}: troca_membro precisa de membros")
        for m in lista:
            if m not in membros:
                erros.append(f"Item {it['id']}: troca_membro cita '{m}', que não é um membro")
        n = t.get("escolher")
        if n is not None and not (isinstance(n, int) and 1 <= n <= len(lista)):
            erros.append(f"Item {it['id']}: troca_membro.escolher precisa ser de 1 a {len(lista)}")
    return erros


def membros_de_implante(dados, anatomia, lista):
    """Membros com Durabilidade no lugar de vida (como membrosDeImplante do app):
    trocados {id: membro}, extras [membro] e os índices dos implantes quebrados."""
    eq = dados.get("equipamento", [])
    por_id = {m["id"]: m for m in anatomia}
    trocas = [x for x in lista if x["item"].get("troca_membro")]
    ocupado, lados = set(), {}
    quantos = lambda t: t.get("escolher", len(t["membros"]))
    for x in trocas:
        t, escolhidos = x["item"]["troca_membro"], []
        for m in eq[x["indice"]].get("lados", []):
            if m in t["membros"] and m in por_id and m not in ocupado and len(escolhidos) < quantos(t):
                escolhidos.append(m)
                ocupado.add(m)
        lados[x["indice"]] = escolhidos
    trocados, extras, avisos = {}, [], []
    for x in trocas:
        t, escolhidos = x["item"]["troca_membro"], lados[x["indice"]]
        for m in t["membros"]:
            if len(escolhidos) < quantos(t) and m in por_id and m not in ocupado:
                escolhidos.append(m)
                ocupado.add(m)
        if not escolhidos:
            avisos.append(f"{x['item']['nome']}: não há membro livre para trocar")
        for m in escolhidos:
            trocados[m] = {"id": m, "nome": por_id[m]["nome"], "durabilidade": t["durabilidade"], "indice": x["indice"]}
    com = [x for x in lista if x["item"].get("traz_membros")]
    usadas = {(x["item"]["id"], eq[x["indice"]]["copia"]) for x in com if eq[x["indice"]].get("copia")}
    for x in com:
        copia = eq[x["indice"]].get("copia")
        if not copia:
            copia = 1
            while (x["item"]["id"], copia) in usadas:
                copia += 1
            usadas.add((x["item"]["id"], copia))
        for m in x["item"]["traz_membros"]:
            extras.append({"id": m["id"] + (f"_{copia}" if copia > 1 else ""), "nome": m["nome"] + (f" ({copia})" if copia > 1 else ""),
                           "durabilidade": m["durabilidade"], "indice": x["indice"]})
    dano = (dados.get("estado") or {}).get("dano") or {}
    todos = [*trocados.values(), *extras]
    vivos = {m["indice"] for m in todos if dano.get(m["id"], 0) < m["durabilidade"]}
    return trocados, extras, {m["indice"] for m in todos} - vivos, avisos


def com_evolucao(dados):
    """A ficha como está hoje: os pontos da criação mais as melhorias de 'evolucao' (XP, treino,
    Crítico Natural). Igual a app/src/lib/motor/comEvolucao.ts."""
    if not dados.get("evolucao"):
        return dados
    r = {**dados, **{k: dict(dados.get(k) or {}) for k in ("atributos", "pericias", "poderes", "tracos_comprados")}}
    for m in dados["evolucao"]:
        alvo, v = m["alvo"], m["valor"]
        if m["tipo"] in ("atributo", "pericia"):
            campo = r["atributos" if m["tipo"] == "atributo" else "pericias"]
            campo[alvo] = campo.get(alvo, 0) + v
        elif m["tipo"] == "poder":
            p = poder_da_ficha(r["poderes"].get(alvo, 0))
            r["poderes"][alvo] = {**p, "nivel": p["nivel"] + v} if p.get("caminho") else p["nivel"] + v
        elif v == 0:
            r["tracos_comprados"].pop(alvo, None)
        else:
            r["tracos_comprados"][alvo] = v
    return r


def calcular_dados(dados, sistema=None):
    criacao = dados               # os limites da criação olham só para o que foi distribuído ao criar
    dados = com_evolucao(dados)
    cab = dados["ficha"]
    sistema = sistema or resolver(cab["sistema"])
    itens = {i["id"]: i for i in sistema.get("itens", []) + dados.get("itens_proprios", [])}
    especie = achar_especie(sistema, cab)
    origem = calcular_origem(sistema, dados)
    implantes = calcular_implantes(sistema, dados, cab, origem, itens)
    an = next((a for a in sistema.get("anatomias", []) if a["id"] == cab.get("anatomia", "humanoide")), None) or {"membros": []}
    trocados, extras_imp, quebrados, avisos_imp = membros_de_implante(dados, an["membros"], implantes["lista"])
    implantes["avisos"] += avisos_imp
    parados = {x["indice"] for x in implantes["lista"] if not x["funciona"]} | quebrados
    tipo_imp = (sistema.get("implantes") or {}).get("tipo", "implante")

    # Atributos: base + bônus + origem (espécie, cultura, traços…) + armaduras equipadas
    totais = defaultdict(int)   # sem o atributo (um sistema sem atributos, como o Core sozinho), vale 0, como no app
    inicial_attr = sistema.get("atributo_valor_inicial", 1)
    for a in sistema["atributos"]:
        s = a["sigla"]
        total = inicial_attr + dados["atributos"].get(s, 0) + origem["atributos"].get(s, 0)
        total += sum(b["valor"] for b in dados.get("bonus", []) if b["alvo"] == s)
        totais[s] = total
    geracao = geracao_da_ficha(sistema, cab)
    max_attr = (geracao or {}).get("maximo_atributo", sistema["criacao"]["atributos"].get("maximo_na_criacao"))
    # o máximo da criação vale para a base mais os pontos (a caixa da ficha), sem os bônus da origem
    acima_max = {a["sigla"] for a in sistema["atributos"]
                 if max_attr is not None and inicial_attr + (dados if (geracao or {}).get("maximo_atributo") else criacao)["atributos"].get(a["sigla"], 0) > max_attr}
    sem_equip = dict(totais)   # o teto de perícia usa os atributos sem o equipamento
    for eq in dados.get("equipamento", []):
        it = itens.get(eq["item"])
        if it is None:
            raise SystemExit(f"Item não existe no sistema: {eq['item']}")
        if eq.get("equipado") and not eq.get("guardado") and "mod_agilidade" in it:   # legado
            totais[sigla_do_papel(sistema, "agilidade")] += it["mod_agilidade"]

    # Equipamento (Core 1.7): Fadiga = peso carregado ÷ FORÇA, armadura sem
    # proficiência na classe em dobro; Mobilidade −5 por ponto em algumas perícias
    regras = sistema.get("armadura", {})
    profs = set(origem["proficiencias"])
    peso_fadiga = 0
    mobilidade = 0
    vistos = set()
    for eq in dados.get("equipamento", []):
        it = itens[eq["item"]]
        if eq.get("guardado"):
            continue
        peso = (it.get("peso_kg") or 0) * eq.get("quantidade", 1)
        if it.get("sem_fadiga"):   # implantes, exoesqueleto: não pesam
            peso = 0
        peso_fadiga += peso
        if eq.get("equipado") and it.get("tipo") in ("armadura", "escudo") and it["id"] not in vistos:
            vistos.add(it["id"])
            mobilidade += it.get("mobilidade", 0)
            if regras.get("exige_proficiencia") and it.get("classe") and f"armadura_{it['classe']}" not in profs:
                peso_fadiga += peso
    forca = totais.get(sigla_do_papel(sistema, "forca"), 0)
    mult = 1
    for pid, nv in dados.get("poderes", {}).items():
        pd = next((x for x in sistema.get("poderes", []) if x["id"] == pid), {})
        if poder_da_ficha(nv)["nivel"] > 0 and "fadiga_mult" in pd:
            mult *= pd["fadiga_mult"]
    fadiga = round(peso_fadiga / forca * mult, 1) if forca > 0 else 0
    regra_mob = regras.get("mobilidade") or {"por_ponto": 0, "pericias": []}
    penal_mob = mobilidade * regra_mob["por_ponto"]

    camadas = " — ".join(n for _c, n, _x in fontes(sistema, cab))
    print(f"\n{cab['nome']} — {sistema['pacote']['nome']} — {camadas}\n")
    if origem["tracos"]:
        print("TRAÇOS: " + ", ".join(origem["tracos"]))
    if origem["linguas"]:
        nomes = {l["id"]: l["nome"] for l in sistema.get("linguas", [])}
        print("LÍNGUAS: " + ", ".join(nomes.get(l, l) for l in origem["linguas"]))
    for fonte, gastos, pontos, erro in origem["pools"]:
        print(f"PONTOS DE PERÍCIA ({fonte}): {gastos} de {pontos}" + (f" — {erro}" if erro else ""))
    print()

    def linha(nome, nivel):
        f = faixa(sistema, nivel)
        lim = "  ".join(f"{f[g]:>3}" for g in GRAUS_LIMIAR)
        return f"  {nome:<22}{nivel:>4}   {lim}"

    cab_tab = "  " + " " * 22 + "Nív   25%  50%  75% 100% CRIT"
    print("ATRIBUTOS"); print(cab_tab)
    for a in sistema["atributos"]:
        print(linha(a["nome"], totais[a["sigla"]]) + (f"  — acima do máximo ({max_attr})" if a["sigla"] in acima_max else ""))

    # Poderes: cada nível dá bônus na perícia ligada
    # Com caminhos (dom, estudo…), a perícia é a do caminho escolhido na ficha.
    bonus_poder = {}
    poderes = {x["id"]: x for x in sistema.get("poderes", [])}
    rp = sistema.get("regras_poderes") or {}
    lista_poderes = []   # (poder, nível, caminho, perícia, aviso)
    for pid, nv in dados.get("poderes", {}).items():
        pd = poderes.get(pid)
        if pd is None:
            raise SystemExit(f"Poder não existe no sistema: {pid}")
        naf = poder_da_ficha(nv)
        n = max(0, min(naf["nivel"], len(pd["niveis"])))
        aceitos = [c for c in rp.get("caminhos", []) if not pd.get("caminhos") or c["id"] in pd["caminhos"]]
        caminho = next((c for c in aceitos if c["id"] == naf.get("caminho")), None)
        aviso = []
        if aceitos and not naf.get("caminho"):
            aviso.append("falta o caminho")
        elif naf.get("caminho") and not caminho:
            aviso.append(f"não aceita o caminho '{naf['caminho']}'")
        if caminho and caminho.get("exige_traco") and not set(caminho["exige_traco"]) & set(origem["tracos_ids"]):
            aviso.append(f"o caminho {caminho['nome']} exige o traço " + " ou ".join(caminho["exige_traco"]))
        if caminho and caminho.get("restrito"):
            liberados = origem["poderes_caminho"].get(caminho["id"], [])
            if "*" not in liberados and pid not in liberados:
                aviso.append(f"pelo {caminho['nome']}, a origem não dá {pd['nome']}")
        per = caminho["pericia"] if caminho else pd.get("pericia")
        if per:
            do_poder = n * pd.get("bonus_por_nivel", 5)
            bonus_poder[per] = (max(bonus_poder.get(per, 0), do_poder) if rp.get("bonus_pericia") == "maior"
                                else bonus_poder.get(per, 0) + do_poder)
        if not da_origem(cab, rp.get("origens")) and not (pd.get("origens") and da_origem(cab, pd["origens"])):
            aviso.append(f"a origem não pode ter {pd['nome']}")
        lista_poderes.append((pd, n, caminho, per, aviso))

    print("\nPERÍCIAS"); print(cab_tab)
    inicial = sistema.get("pericia_valor_inicial", 1)
    totais_per = {}
    for p in sistema["pericias"]:
        total = inicial + dados.get("pericias", {}).get(p["id"], 0) + origem["pericias"].get(p["id"], 0)
        total += bonus_poder.get(p["id"], 0)
        if p["id"] in regra_mob["pericias"]:
            total += penal_mob
        total += sum(b["valor"] for b in dados.get("bonus", []) if b["alvo"] == p["id"])
        totais_per[p["id"]] = total
        cond = "".join(f"  +{v} ({n})" for k, v, _i, n in origem["condicionais"] if k == p["id"])
        # teto: maior atributo ligado × teto_atributo, até o nível máximo; contam os pontos e a origem
        teto_mult = sistema["criacao"]["pericias"].get("teto_atributo")
        if teto_mult and p.get("atributos"):
            teto = min(sistema["teste"].get("nivel_maximo", 100), max(sem_equip.get(a, 0) for a in p["atributos"]) * teto_mult)
            da_orig = origem["pericias"].get(p["id"], 0) if sistema["criacao"]["pericias"].get("teto_conta_origem", True) else 0
            if inicial + dados.get("pericias", {}).get(p["id"], 0) + da_orig > teto:
                cond += f"  — acima do teto ({teto})"
        print(linha(p["nome"], total) + cond)

    print("\nDERIVADOS")
    vars_f = {**variaveis(sistema, totais), "FADIGA": fadiga, "PESO": peso_fadiga}
    for c in sistema.get("contadores", []):   # valor atual de cada contador vira variável (ex.: FOME)
        if not da_origem(cab, c.get("de")):   # contador de outra origem (ex.: Fome de mortal) vale 0
            vars_f[c["id"].upper()] = 0
            continue

        def num(x, padrao):
            return padrao if x is None else (x if isinstance(x, (int, float)) else avaliar(x, vars_f))
        mn, mx = num(c.get("min"), 0), num(c.get("max"), float("inf"))
        if implantes["marcas"] and implantes["contador"] == c["id"]:   # implantes presos descontam do máximo
            mx = max(mn, mx - implantes["presos"])
        ini = max(mn, min(mx, num(c.get("inicial"), mn)))
        vars_f[c["id"].upper()] = max(mn, min(mx, ini + dados.get("estado", {}).get("contadores", {}).get(c["id"], 0)))
    derivados = {}
    for d in sistema["derivados"]:
        try:
            v = avaliar(d["formula"], vars_f)
        except ValueError as e:   # como no app: o derivado fica sem valor e a ficha segue
            derivados[d["id"]] = float("nan")
            print(f"  {d['nome']:<45}{'—':>8}   ({e})")
            continue
        derivados[d["id"]] = v
        print(f"  {d['nome']:<45}{v:>8.1f}")
    print(f"  {'Fadiga':<45}{fadiga:>8.1f}")

    if implantes["lista"]:
        print("\nIMPLANTES")
        for x in sorted(implantes["lista"], key=lambda x: x["onde"]):
            marcas = [m for m, v in ((implantes["marca_antes"], x["antes"]), ("ancorado", x["ancorado"]),
                                     ("parado" if not x["funciona"] else "reativado", x["para"])) if v]
            presa = f"prende {x['preso']}" if x["preso"] else ""
            print(f"  {x['onde'] + ': ' + x['item']['nome']:<45}{presa:>12}" + (f"  ({', '.join(marcas)})" if marcas else ""))
        if implantes["marcas"] and implantes["contador"]:
            nome = next((c["nome"] for c in sistema.get("contadores", []) if c["id"] == implantes["contador"]), implantes["contador"])
            print(f"  {nome + ' presa':<45}{implantes['presos']:>12}")
        for a in implantes["avisos"]:
            print(f"  ⚠ {a}")

    if lista_poderes:
        vars_p = {**vars_f, **totais_per}
        nm = rp.get("nivel_maximo")
        teto = nm if isinstance(nm, (int, float)) else (int(avaliar(nm, vars_p) // 1) if isinstance(nm, str) else None)
        print(f"\n{rp.get('nome', 'Poderes').upper()}" + (f" (nível máximo {teto})" if teto is not None else ""))
        nomes_per = {p["id"]: p["nome"] for p in sistema["pericias"]}
        for pd, n, caminho, per, aviso in lista_poderes:
            if teto is not None and n > teto:
                aviso.append(f"Acima do nível máximo ({teto})")
            extra = " · ".join(x for x in [caminho["nome"] if caminho else "", nomes_per.get(per, "")] if x)
            print(f"  {pd['nome']:<22}{n:>4}   {extra}" + (f"  — {'; '.join(aviso)}" if aviso else ""))
    if mobilidade:
        print(f"  {'Mobilidade (penalidade nas perícias)':<45}{penal_mob:>8.0f}")

    # Traços comprados: categorias num grupo (ex.: Antecedentes) têm total próprio
    rt = sistema.get("regras_tracos") or {}
    if criacao.get("tracos_comprados"):
        cat = {t["id"]: t.get("categoria") for t in sistema.get("tracos", [])}
        grupo_de = {c: g["id"] for g in rt.get("grupos", []) for c in g.get("categorias", [])}
        somas = {}
        for i, v in criacao["tracos_comprados"].items():
            g = grupo_de.get(cat.get(i), "")
            gs, gn = somas.get(g, (0, 0))
            somas[g] = (gs + v, gn) if v > 0 else (gs, gn - v)
        gpts = (geracao or {}).get("grupos", {})
        totais_tr = [("", rt.get("nome", "Traços"), (geracao or {}).get("pontos_tracos", rt.get("pontos", 0)) + origem["pontos_tracos"],
                      rt.get("maximo_negativos"))]
        totais_tr += [(g["id"], g["nome"], gpts.get(g["id"], g["pontos"]), g.get("maximo_negativos")) for g in rt.get("grupos", [])]
        print()
        for gid, nome, pontos, maxneg in totais_tr:
            gs, gn = somas.get(gid, (0, 0))
            disp = pontos + (min(gn, maxneg) if maxneg is not None else gn)
            print(f"{nome.upper()}: {gs} de {disp} pontos" + ("  — passou do limite" if gs > disp else ""))

    # Avisos: custos que não são um nível, mínimos da origem, limites da criação
    tracos_sis = {t["id"]: t for t in sistema.get("tracos", [])}
    avisos = []
    for i, v in (criacao.get("tracos_comprados") or {}).items():
        t = tracos_sis.get(i, {})
        if t.get("custos_por_nivel") and nivel_do_traco(t, v) is None:
            avisos.append(f"{t['nome']}: o custo {v} não é um nível ({', '.join(map(str, t['custos_por_nivel']))})")
    for i, (n, de) in origem["tracos_minimos"].items():
        v = (criacao.get("tracos_comprados") or {}).get(i)
        nv = 0 if v is None else (nivel_do_traco(tracos_sis.get(i), v) or 0)
        if nv < n:
            avisos.append(f"{de} pede {tracos_sis.get(i, {}).get('nome', i)} {n} ou mais")
    esp = next((e for e in sistema.get("especies", []) if e["id"] == cab.get("especie")), {})
    sub = next((x for x in esp.get("subespecies", []) if x["id"] == cab.get("subespecie")), {})
    permitidas = sub.get("geracoes") or esp.get("geracoes")
    if geracao and permitidas and geracao["valor"] not in permitidas:
        avisos.append(f"{sub.get('nome') or esp.get('nome')} só pode ser da geração {', '.join(map(str, permitidas))}")
    max_per = (geracao or {}).get("maximo_pericia", sistema["criacao"]["pericias"].get("maximo_na_criacao"))
    inicial_per = sistema.get("pericia_valor_inicial", 1)
    for p in sistema["pericias"]:
        # o máximo vale para o valor da perícia (a base mais os pontos), não para os pontos
        v = inicial_per + criacao.get("pericias", {}).get(p["id"], 0)
        if max_per is not None and v > max_per:
            avisos.append(f"{p['nome']}: {v}, máximo {max_per} na criação")
    if geracao:
        print(f"\n{(sistema['geracoes'].get('rotulo') or 'Geração').upper()}: {geracao['nome']}")
    for a in avisos:
        print(f"AVISO: {a}")

    # Testes do pacote (ex.: contra a Besta)
    vars_t = {**vars_f, **derivados, **totais_per}
    testes = [t for t in sistema.get("testes", []) if da_origem(cab, t.get("de"))]
    if testes:
        print("\nTESTES")
        for t in testes:
            nv = round(t["nivel"] if isinstance(t["nivel"], (int, float)) else avaliar(t["nivel"], vars_t))
            txt = interpolar(t.get("texto_falha", ""), vars_t)
            if txt and t.get("falha_se") and not avaliar(t["falha_se"], vars_t):
                txt = ""
            print(linha(t["nome"], nv) + (f"  falha: {txt}" if txt else ""))

    # Descanso: a regra da origem, os traços que mudam a cura e os contadores ao despertar
    regra, de = regra_descanso(sistema, cab)
    if regra:
        tracos_por_id = {t["id"]: t for t in sistema.get("tracos", [])}
        modo = {"por_hora": f"{regra.get('formula')} por hora em cada parte", "completo": "cura todo o dano comum",
                "recarga": "as horas não curam"}.get(regra.get("modo"), regra.get("modo"))
        cond = f" (se: {regra['condicao']})" if regra.get("condicao") else ""
        print(f"\nDESCANSO ({de}): {modo}{cond}")
        if regra.get("agravado") is not None:
            print(f"  Agravado: até {int(avaliar(str(regra['agravado']), vars_f))} a menos em cada parte")
        for i in origem["tracos_ids"]:
            d = tracos_por_id[i].get("descanso") or {}
            if "multiplicador" in d and d["multiplicador"] != 1:
                print(f"  {tracos_por_id[i]['nome']}: cura × {d['multiplicador']:g}"
                      + (f", salvo se {d['salvo_se']}" if d.get("salvo_se") else ""))
        somas, partes = contadores_ao_despertar(sistema, cab, origem["tracos_ids"])
        for c, v in somas.items():
            if v:
                nome = next((x["nome"] for x in sistema.get("contadores", []) if x["id"] == c), c)
                print(f"  Ao despertar: {nome} " + ("ao máximo" if v == "max" else f"{v:+g}") + (f" ({', '.join(partes[c])})" if len(partes[c]) > 1 else ""))

    an = next(a for a in sistema["anatomias"] if a["id"] == cab.get("anatomia", "humanoide"))
    print("\nSAÚDE (PV por membro)")
    for m in an["membros"] + [x for x in origem["membros_extra"] if x["id"] not in {y["id"] for y in an["membros"]}]:
        if m["id"] in trocados:
            extras_imp.insert(0, trocados[m["id"]])   # Durabilidade no lugar de vida: sai com os implantes
            continue
        base = totais[sigla_do_papel(sistema, "vida")] * m["fator"] - dados.get("estado", {}).get("agravado", {}).get(m["id"], 0)
        atual = base - dados.get("estado", {}).get("dano", {}).get(m["id"], 0)
        cond = condicao_do_membro(sistema, cab, m, base, atual)
        print(f"  {m['nome']:<22}{atual:>6} / {base}" + (f"  ({cond})" if cond else ""))
    for m in extras_imp:
        atual = max(0, m["durabilidade"] - dados.get("estado", {}).get("dano", {}).get(m["id"], 0))
        print(f"  {m['nome']:<22}{atual:>6} / {m['durabilidade']}  (Durabilidade{', destruído' if not atual else ''})")

    print("\nARMAS (dano por grau)")
    base_mod = sistema["dano"]["base_por_mod"]
    graus = {g["id"]: g["multiplicador"] for g in sistema["graus"]}
    print("  " + " " * 22 + "Base    25%   50%   75%  100%  CRIT")
    # o golpe desarmado, que todo personagem tem: o item "desarmado" do cenário ou o do sistema
    punho = itens.get("desarmado") or (sistema.get("desarmado") and {"nome": "Desarmado", "tipo": "arma", **sistema["desarmado"]})
    ataques = [itens[eq["item"]] for eq in dados.get("equipamento", []) if not eq.get("guardado")]
    if punho and not any(it.get("id") == "desarmado" for it in ataques):
        ataques.append(punho)
    for it in ataques:
        if it.get("tipo") == "arma":
            mod = it["mod_dano"]
            nota = ""
            mp = derivados.get("modificador_porte")
            if mp is not None:
                mp += sum(itens[e["item"]].get("mp_bonus", 0) for i, e in enumerate(dados.get("equipamento", []))
                          if (e.get("equipado") or itens[e["item"]].get("tipo") == tipo_imp)   # implante: sempre no corpo
                          and not e.get("guardado") and i not in parados)
            if mp is not None and not it.get("ignora_mp") and mod > mp:
                mod, nota = mp, f"  (limitada pelo MP {mp:g})"
            if (mp is not None and (sistema.get("mp") or {}).get("coice") and it.get("ignora_mp")
                    and "mp_minimo" in it and mp < it["mp_minimo"]):
                nota += "  (coice: Desvantagem)"
            if it.get("proficiencia") and it["proficiencia"] not in profs:
                nota += "  (sem proficiência: Desvantagem)"
            b = round(base_mod * mod)
            cols = "".join(f"{round(b * graus[g]):>6}" for g in GRAUS_LIMIAR)
            print(f"  {it['nome']:<22}{b:>4} {cols}{nota}")

    rc = sistema.get("cores_escamas")
    if rc and (not rc.get("especies") or cab.get("especie") in rc["especies"]):
        fontes_cor = {x["id"]: x for x in rc["fontes"]}
        escolhidas = [fontes_cor[i] for i in cab.get("cores", []) if i in fontes_cor]
        reducao = rc.get("reducao") or {}
        red = max([n for t, n in reducao.items() if t in origem["tracos_ids"]] or [0])
        bonus = sum(v for k, v, i, _n in origem["condicionais"] if k == rc["pericia"] and i in reducao)
        nivel_teste = totais_per.get(rc["pericia"], 0) + bonus
        cores = [x["cor"] for x in escolhidas]
        desc = (rc.get("sem_escolha", "sem consagração") if not cores else cores[0] if len(cores) == 1
                else "multicor: " + ", ".join(cores[:-1]) + " e " + cores[-1])
        print(f"\n{rc.get('nome', 'Cor').upper()}: {desc}")
        for x in escolhidas:
            nivel = rc["niveis"][max(0, rc["niveis"].index(x["toxicidade"]) - red)]
            grau = rc["testes"].get(nivel)
            print(f"  {x['fonte']} ({x.get('forma', '')}): toxicidade {nivel}"
                  + (f", teste por estação: {grau} (nível {nivel_teste})" if grau else ""))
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
    elif cmd == "npcs":
        calcular_npcs(sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
    elif cmd == "rolar":
        sistema = resolver(sys.argv[2])
        g = grau(sistema, int(sys.argv[3]), int(sys.argv[4]))
        print(next(x["nome"] for x in sistema["graus"] if x["id"] == g))
    else:
        print(__doc__)


if __name__ == "__main__":
    main()

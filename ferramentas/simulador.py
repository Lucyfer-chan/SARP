"""Simulador de combate do SARP (core 1.7 revisado) com o catálogo do Cybervamp 2277.

Regras: as do Manuel do Jogador 1.7 (Fôlego, Fadiga, classes de armadura,
Mobilidade, MP que limita o dano) e as do Cybervamp (coice, vampiros com
metade do dano balístico e perfurante, Fome 4+ corta a recuperação).
"""
import random, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sarp

SIS = sarp.resolver(os.environ.get('SARP_SISTEMA', 'cybervamp-2277'))
ITENS = {i['id']: i for i in SIS['itens']}
ORDEM = ['catastrofica', 'falha', 'parcial', 'moderado', 'sucesso', 'excepcional', 'critico']
MULT = {g['id']: g['multiplicador'] for g in SIS['graus']}
MEMBROS = [('cabeca', 25, .10), ('tronco', 100, .40), ('braco_esquerdo', 45, .125),
           ('braco_direito', 45, .125), ('perna_esquerda', 55, .125), ('perna_direita', 55, .125)]
PESOS = [m[2] for m in MEMBROS]

# opções globais (variam por experimento)
_ARM = SIS.get('armadura') or {}
OPC = dict(tetos={**{'leve': .25, 'media': .5, 'pesada': .6},
                  **{k: v['teto'] for k, v in (_ARM.get('classes') or {}).items()}, None: _ARM.get('teto_sem_classe', .5)},
           custo_mod={},          # Mod -> Energia do ataque corpo a corpo (vazio = o do item)
           classe={},             # id da armadura -> classe (sobrepõe o item)
           peso={})               # id -> peso (sobrepõe o item)

_cache = {}
def tabela(nivel):
    nivel = max(1, min(100, int(nivel)))
    if nivel not in _cache:
        _cache[nivel] = [sarp.grau(SIS, nivel, d) for d in range(1, 21)]
    return _cache[nivel]

def rolar(nivel, modo=0):
    t = tabela(nivel)
    if modo == 0:
        return ORDEM.index(t[random.randint(1, 20) - 1])
    a = ORDEM.index(t[random.randint(1, 20) - 1]); b = ORDEM.index(t[random.randint(1, 20) - 1])
    return max(a, b) if modo > 0 else min(a, b)


def duas_maos(it):
    d = (it.get('descricao') or '')
    return 'Duas mãos' in d or (it.get('categoria') == 'Branca' and it.get('mod_dano', 0) >= 6) or \
        (it.get('categoria') == 'Fogo' and (it.get('alcance_efetivo_m', 0) >= 50 or 'escopeta' in it['id']
                                           or it['id'] in ('submetralhadora', 'lanca_chamas')))

def automatica(it):
    d = (it.get('descricao') or '').lower()
    return 'rajada' in d


class Lutador:
    def __init__(self, nome, FOR=13, AGI=13, VIG=13, combate=30, esquiva=25, mira=30,
                 arma='katana', armadura=(), escudo=None, vampiro=False, fome=2, potencia=False,
                 mochila=0.0):
        self.nome = nome; self.FOR = FOR; self.AGI = AGI; self.VIG = VIG
        self.combate = combate; self.esquiva = esquiva; self.mira = mira
        self.arma = ITENS[arma]; self.armadura = [ITENS[a] for a in armadura]
        self.escudo = ITENS[escudo] if escudo else None
        self.vampiro = vampiro; self.fome = fome; self.potencia = potencia; self.mochila = mochila
        self.mp = FOR / 5 + 1
        self.mp += sum(a.get('mp_bonus', 0) for a in self.armadura)

    def peso(self, it):
        return OPC['peso'].get(it['id'], it.get('peso_kg') or 0)

    def fadiga(self):
        kg = self.mochila + self.peso(self.arma)
        for a in self.armadura:
            if a.get('sem_fadiga'): continue   # exoesqueleto: carrega o próprio peso
            kg += self.peso(a)
        if self.escudo: kg += self.peso(self.escudo)
        f = kg / self.FOR
        return f / 2 if self.potencia else f

    def recuperacao(self):
        r = 5 + (self.AGI + self.VIG) / 4 - self.fadiga()
        if self.vampiro and self.fome >= 4: r /= 2
        return max(2, r)

    def mobilidade(self):
        m = sum(abs(a.get('mobilidade', a.get('mod_agilidade', 0)) or 0) for a in self.armadura)
        if self.escudo: m += abs(self.escudo.get('mobilidade', self.escudo.get('mod_agilidade', 0)) or 0)
        return -5 * m

    def custo_ataque(self):
        it = self.arma
        if it.get('categoria') == 'Branca':
            return OPC['custo_mod'].get(it['mod_dano'], it.get('energia', 10))
        return it.get('energia', 8)

    def mod_efetivo(self):
        m = self.arma['mod_dano']
        if self.arma.get('categoria') in ('Fogo', 'UV'):  # mecanismo: ignora o limite do MP
            return m
        return min(m, self.mp)

    def coice(self):
        return self.arma.get('categoria') in ('Fogo', 'UV') and self.mp < self.arma.get('mp_minimo', 0)

    def reset(self):
        self.pv = {m: self.VIG * f for m, f, _ in MEMBROS}
        self.desgaste = {}
        self.esc_dur = self.escudo.get('durabilidade', 0) if self.escudo else 0
        self.energia = 20 + self.AGI
        self.max = 20 + self.AGI * 2
        self.gastou = True
        self.municao = self.arma.get('cartucho') or 10 ** 9

    def fora(self):
        if self.pv['cabeca'] <= 0 or self.pv['tronco'] <= 0: return True
        if duas_maos(self.arma):
            return self.pv['braco_direito'] <= 0 or self.pv['braco_esquerdo'] <= 0
        return self.pv['braco_direito'] <= 0

    def absorver(self, membro, dano, tipo):
        melhor, peca = 0, None
        for a in self.armadura:
            if membro not in (a.get('membros') or []): continue
            cl = OPC['classe'].get(a['id'], a.get('classe'))
            teto = OPC['tetos'][cl] * dano
            r = min((a.get('resistencia') or {}).get(tipo, 0), a.get('durabilidade', 0) - self.desgaste.get(a['id'], 0), teto)
            if r > melhor: melhor, peca = r, a['id']
        if peca: self.desgaste[peca] = self.desgaste.get(peca, 0) + melhor
        return dano - melhor

    def sofrer(self, dano, tipo):
        membro = random.choices(MEMBROS, PESOS)[0][0]
        passa = self.absorver(membro, dano, tipo)
        if self.vampiro and tipo in ('balistico', 'perfurante'): passa /= 2
        self.pv[membro] -= passa
        return passa


def reagir(alvo, ataque_idx, distancia):
    """Devolve o multiplicador de dano que passa (0 = anulado)."""
    pen = alvo.mobilidade()
    perna = alvo.pv['perna_esquerda'] <= 0 or alvo.pv['perna_direita'] <= 0
    if not distancia and alvo.energia >= 6 and alvo.combate > alvo.esquiva + pen and alvo.arma.get('categoria') == 'Branca':
        alvo.energia -= 6; alvo.gastou = True
        d = rolar(alvo.combate)
        if d >= ataque_idx: return 0
        if alvo.escudo and alvo.esc_dur > 0:
            alvo.esc_dur -= (MULT[ORDEM[ataque_idx]] - MULT[ORDEM[d]]) * 1000
            return 0
        return MULT[ORDEM[ataque_idx]]
    if alvo.energia >= 8:
        alvo.energia -= 8; alvo.gastou = True
        modo = -1 if (distancia or perna) else 0
        d = rolar(alvo.esquiva + pen, modo)
        if d >= ataque_idx: return 0
        return max(0, MULT[ORDEM[ataque_idx]] - MULT[ORDEM[d]])
    return MULT[ORDEM[ataque_idx]]


def atacar(a, b, distancia):
    it = a.arma
    custo = a.custo_ataque()
    a.energia -= custo; a.gastou = True
    if it.get('categoria') == 'Branca':
        idx = rolar(a.combate)
        if idx < 2: return
    else:
        if a.municao <= 0:
            a.energia += custo
            rec = it.get('energia_recarga', 8)
            if a.energia >= rec: a.energia -= rec; a.municao = it.get('cartucho') or 1
            return
        a.municao -= 3 if automatica(it) else 1
        modo = -1 if (a.coice() or distancia > it.get('alcance_efetivo_m', 999)) else 0
        if 'escopeta' in it['id'] and distancia <= 10: modo = min(1, modo + 1)
        idx = rolar(a.mira, modo)
        if idx < 2: return   # dificuldade: Sucesso Parcial
    m = reagir(b, idx, distancia > 2 or it.get('categoria') != 'Branca')
    if m <= 0: return
    dano = SIS['dano']['base_por_mod'] * a.mod_efetivo() * m
    if automatica(it): dano *= 2
    if 'escopeta' in it['id'] and distancia > 10: dano /= 2
    b.sofrer(dano, it.get('tipo_dano', 'impacto'))


DIST = [1.5]

def turno(a, b, rodada, distancia):
    if rodada > 1:
        r = a.recuperacao() * (1 if a.gastou else 2)
        a.energia = min(a.max, a.energia + r)
    a.gastou = False
    feitos = 0
    distancia = DIST[0]
    if a.arma.get('categoria') == 'Branca':
        while DIST[0] > 1.5 and a.energia >= 2:      # corre com toda a Energia
            if a.energia >= 15 and DIST[0] >= 10.5:
                a.energia -= 15; DIST[0] -= 9
            else:
                a.energia -= 2; DIST[0] = max(1.5, DIST[0] - 1.5)
            a.gastou = True
        distancia = DIST[0]
        if distancia > 1.5: return
    elif distancia <= 1.5:
        distancia = 1.5
    custo = a.custo_ataque()
    while a.energia >= custo and (feitos == 0 or a.energia - custo >= 8):
        if 'disparos_por_turno' in a.arma and feitos >= (1 if automatica(a.arma) else a.arma['disparos_por_turno']):
            break
        atacar(a, b, distancia); feitos += 1
        if b.fora(): return


def duelo(a, b, distancia=1.5, max_rodadas=60):
    a.reset(); b.reset(); DIST[0] = distancia
    ini_a = rolar(30) >= rolar(30)
    ordem = (a, b) if ini_a else (b, a)
    for rodada in range(1, max_rodadas + 1):
        for x, y in (ordem, ordem[::-1]):
            turno(x, y, rodada, distancia)
            if y.fora(): return (x is a), rodada
    return None, max_rodadas


def taxa(fa, fb, n=3000, distancia=1.5):
    v = e = t = 0
    for _ in range(n):
        r, rod = duelo(fa(), fb(), distancia)
        t += rod
        if r is None: e += 1
        elif r: v += 1
    return (v + e / 2) / n, t / n

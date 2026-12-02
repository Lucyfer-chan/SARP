"""Roda os testes de combate do Cybervamp 2277 com o catálogo do pacote.

    python3 ferramentas/simular_cybervamp.py

Cada linha: vitórias do lutador testado e duração média em turnos.
"""
import random
from simulador import Lutador, SIS, taxa

random.seed(2277)
N = 3000
L = lambda **k: (lambda: Lutador('x', **k))

print('Armas brancas contra Katana (FOR 15), todos de jaqueta de couro sintético')
ref = L(FOR=15, arma='katana', armadura=['jaqueta_de_couro_sintetico'])
for arma, F in [('faca_ou_canivete', 15), ('facao', 15), ('machado', 15), ('montante', 25), ('motosserra', 35),
                ('montante', 15), ('motosserra', 15)]:
    w, t = taxa(L(FOR=F, arma=arma, armadura=['jaqueta_de_couro_sintetico']), ref, n=N)
    print(f'  {arma:18} FOR {F:2}: {w:4.0%}  {t:4.1f} turnos')

print('\nArmaduras: tiroteio de pistola pesada a 15 m contra quem veste jaqueta de couro')
ref = L(arma='pistola_pesada', armadura=['jaqueta_de_couro_sintetico'])
for nome, arm in [('nada', []), ('jaqueta de fibra', ['jaqueta_de_fibra']), ('colete balístico', ['colete_balistico']),
                  ('colete + capacete balístico', ['colete_balistico', 'capacete_balistico']),
                  ('armadura tática', ['armadura_tatica']), ('armadura de assalto', ['armadura_de_assalto']),
                  ('exoesqueleto', ['exoesqueleto_corporativo'])]:
    w, t = taxa(L(arma='pistola_pesada', armadura=arm), ref, n=N, distancia=15)
    print(f'  {nome:28}: {w:4.0%}  {t:4.1f} turnos')

print('\nVampiro de machado correndo contra soldado de rifle e armadura tática')
sold = L(FOR=13, AGI=13, VIG=13, combate=25, esquiva=25, mira=35, arma='rifle_de_assalto',
         armadura=['armadura_tatica', 'capacete_tatico_com_visor'])
for d in (10, 20, 40):
    for fome in (2, 4):
        v = L(FOR=15, AGI=15, VIG=15, combate=35, esquiva=30, arma='machado',
              armadura=['jaqueta_de_couro_sintetico'], vampiro=True, fome=fome)
        w, t = taxa(v, sold, n=N, distancia=d)
        print(f'  {d:2} m, Fome {fome}: {w:4.0%}  {t:4.1f} turnos')

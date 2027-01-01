"""Testes do validar de ferramentas/sarp.py com as opções que um cenário liga: python3 -m unittest ferramentas/test_validar.py"""
import copy
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(__file__))
import sarp  # noqa: E402

VAMPIRO = 'casa_drakul'


def com(**campos):
    """O Cybervamp com estas chaves trocadas."""
    return {**copy.deepcopy(sarp.resolver('cybervamp-2277')), **campos}


class TestValidar(unittest.TestCase):
    def erros(self, **campos):
        return sarp.validar(com(**campos))[0]

    def test_opcoes_validas(self):
        s = com()
        conds = [c for c in s['condicoes'] if c['id'] != 'torpor'] + [{'id': 'torpor', 'nome': 'Torpor', 'como': 'inconsciente'}]
        pericias = {**s['criacao'], 'pericias': {**s['criacao']['pericias'], 'teto_conta_origem': False}}
        self.assertEqual(self.erros(
            condicoes=conds, criacao=pericias,
            membros_por_origem=[{'de': [VAMPIRO], 'membros': {'tronco': {'ao_zerar': 'torpor'}}}],
            descanso={'modo': 'completo', 'agravado': 'VIG * 5', 'horas': 8, 'contadores': {'fome': 1, 'vontade': 'max'}},
            regras_poderes={**s['regras_poderes'], 'bonus_pericia': 'maior'},
            membros_implante={'conserto': {'pericia': 'cibernetica', 'graus': {'parcial': 0.25}, 'corpo': {'mecanica': 'todos', 'biologica': ['braco_direito']}}},
        ), [])

    def test_reducao(self):
        derme = {'id': 'derme_teste', 'nome': 'Derme', 'tipo': 'implante', 'reducao': {'cortante': 300, 'balistico': 300}}
        itens = com()['itens']
        self.assertEqual(self.erros(itens=itens + [derme]), [])
        self.assertEqual(len(self.erros(itens=itens + [{**derme, 'reducao': {'vento': 0}}])), 2)

    def test_erros(self):
        e = '\n'.join(self.erros(
            membros_por_origem=[{'de': ['elfo'], 'membros': {'asa': {'ao_zerar': 'sono'}}}],
            descanso={'modo': 'recarga', 'agravado': 'NADA * 2', 'horas': 0, 'contadores': {'fome': 'muito'}},
            membros_implante={'conserto': {'pericia': 'cibernetica', 'graus': {}, 'corpo': {'elfo': ['asa']}}}))
        for t in ("origem 'elfo'", "membro 'asa'", "condição 'sono'", 'só vale no modo completo', 'descanso.agravado:',
                  'descanso.horas', 'número ou max', "corpo: origem 'elfo'", "corpo: membro 'asa'"):
            self.assertIn(t, e)


if __name__ == '__main__':
    unittest.main()

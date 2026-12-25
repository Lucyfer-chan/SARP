"""Testes de ferramentas/frentes.py: python3 -m unittest ferramentas/test_frentes.py"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(__file__))
from frentes import conferir, dono, frente_do_branch  # noqa: E402


class TestFrentes(unittest.TestCase):
    def test_donos(self):
        self.assertEqual(dono('pacotes/aerthe.yaml'), 'aerthe')
        self.assertEqual(dono('fichas/exemplo-cybervamp.yaml'), 'cybervamp')
        self.assertEqual(dono('livros/cybervamp-2277-livro-do-jogador.md'), 'cybervamp')
        self.assertEqual(dono('livros/imagens/cybervamp-2277-cronologia.svg'), 'cybervamp')
        self.assertEqual(dono('app/src/lib/motor/ficha.ts'), 'app')
        self.assertEqual(dono('app/src/lib/motor/motor.test.ts'), 'todas')
        self.assertEqual(dono('LEIAME.md'), 'todas')
        self.assertIsNone(dono('qualquer/coisa.txt'))

    def test_branch(self):
        self.assertEqual(frente_do_branch('cybervamp-pesos'), 'cybervamp')
        self.assertEqual(frente_do_branch('app-mesa-online'), 'app')
        self.assertIsNone(frente_do_branch('instrucoes'))

    def test_cenario_no_seu_lugar(self):
        self.assertEqual(conferir('cybervamp-pesos', ['pacotes/cybervamp-2277.yaml', 'LEIAME.md', 'app/src/lib/motor/motor.test.ts']), ([], []))

    def test_cenario_no_core_e_erro(self):
        erros, _ = conferir('aerthe-magia', ['pacotes/aerthe.yaml', 'pacotes/sarp-core.yaml', 'ferramentas/sarp.py'])
        self.assertEqual(len(erros), 2)
        self.assertIn('Core e do motor', erros[0])

    def test_cenario_em_outro_cenario_e_erro(self):
        erros, _ = conferir('aerthe-x', ['pacotes/cybervamp-2277.yaml'])
        self.assertIn('frente Cybervamp', erros[0])

    def test_app_num_cenario_e_aviso(self):
        erros, avisos = conferir('app-campo-novo', ['pacotes/sarp-core.yaml', 'pacotes/aerthe.yaml'])
        self.assertEqual(erros, [])
        self.assertEqual(len(avisos), 1)

    def test_branch_sem_frente_e_aviso(self):
        erros, avisos = conferir('v0.8.0', ['app/package.json'])
        self.assertEqual(erros, [])
        self.assertEqual(len(avisos), 1)


if __name__ == '__main__':
    unittest.main()

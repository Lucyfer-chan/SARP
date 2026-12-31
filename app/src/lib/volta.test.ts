import { expect, it } from 'vitest'
import { lembrarVolta, voltaDe } from './volta'

it('volta para onde a pessoa estava, e trocar de aba ou passar por outra tela não muda isso', () => {
  expect(voltaDe('#/mesas/m1/configuracoes', '#/mesa/m1')).toBe('#/mesa/m1')
  lembrarVolta('#/mesas', '#/mesas/m1/configuracoes')
  expect(voltaDe('#/mesas/m1/configuracoes', '#/mesa/m1')).toBe('#/mesas')
  lembrarVolta('#/mesa/m1/mapa', '#/ficha/f1/atributos')
  lembrarVolta('#/ficha/f1/atributos', '#/ficha/f1/itens')
  lembrarVolta('#/relatar', '#/ficha/f1/itens')
  expect(voltaDe('#/ficha/f1/itens', '#/')).toBe('#/mesa/m1/mapa')
  lembrarVolta('', '#/ficha/f1/personagem')
  expect(voltaDe('#/ficha/f1', '#/x')).toBe('#/')
  expect(voltaDe('#/ficha/outra', '#/')).toBe('#/')
})

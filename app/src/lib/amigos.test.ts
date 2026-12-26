import { describe, expect, it } from 'vitest'
import { parDe, resumoDa } from './nuvem/amigos'
import { aceitos, amigos, avisosDeAmigos, pedidosEnviados, pedidosRecebidos, type Amigo } from './amigos.svelte'

const amigo = (x: Partial<Amigo>): Amigo => ({ par: 'a_b', usuario: 'bia', nome: 'Bia', cor: null, avatar: null, estado: 'aceita',
  enviado: false, criada: 1, ultima: null, naoLida: false, ...x })

describe('amigos', () => {
  it('o par é o mesmo dos dois lados', () => {
    expect(parDe('caio', 'bia')).toBe('bia_caio')
    expect(parDe('bia', 'caio')).toBe('bia_caio')
  })
  it('o resumo da última mensagem, para a lista', () => {
    expect(resumoDa({ tipo: 'texto', texto: 'Bora\n jogar   sábado?' })).toBe('Bora jogar sábado?')
    expect(resumoDa({ tipo: 'rolagem', rolagem: { teste: '2d6+3', escolhido: 11 } })).toBe('🎲 2d6+3: 11')
    expect(resumoDa({ tipo: 'convite', convite: { nome: 'Noite' } })).toBe('Convite para a mesa Noite')
    expect(resumoDa({ tipo: 'oficina', oficina: { titulo: 'Katana' } })).toBe('Oficina: Katana')
    expect(resumoDa({ tipo: 'texto', texto: 'x'.repeat(300) })).toHaveLength(120)
  })
  it('separa pedidos e amigos, ordena pela conversa mais recente e conta os avisos do menu', () => {
    amigos.lista = [
      amigo({ par: '1', criada: 5, ultima: { minha: true, quando: 10, resumo: '' } }),
      amigo({ par: '2', criada: 1, ultima: { minha: false, quando: 30, resumo: '' }, naoLida: true }),
      amigo({ par: '3', estado: 'pedido', enviado: false }),
      amigo({ par: '4', estado: 'pedido', enviado: true }),
    ]
    expect(aceitos().map((a) => a.par)).toEqual(['2', '1'])
    expect(pedidosRecebidos().map((a) => a.par)).toEqual(['3'])
    expect(pedidosEnviados().map((a) => a.par)).toEqual(['4'])
    expect(avisosDeAmigos()).toBe(2)
  })
})

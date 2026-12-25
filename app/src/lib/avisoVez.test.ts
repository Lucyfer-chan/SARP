import { describe, expect, it } from 'vitest'
import { estado } from './estado.svelte'
import { avisoVez, mesasParaVigiar, receberCombate, vezDe, type CombateVisto } from './avisoVez.svelte'

const combate = (vez: number, rodada = 1): CombateVisto => ({ rodada, vez, ordem: [
  { chave: 'a', nome: 'Mara', dono: 'Caio', npc: false },
  { chave: 'b', nome: 'Lobo', dono: 'Bia', npc: true },
  { chave: 'c', nome: 'Rex', dono: 'Bia', npc: false },
] })

describe('aviso de vez', () => {
  it('só é a vez da pessoa quando o personagem da vez é dela e não é NPC', () => {
    expect(vezDe(combate(0), 'caio')?.nome).toBe('Mara')          // sem diferença de maiúsculas
    expect(vezDe(combate(1), 'Bia')).toBeNull()                    // NPC da mestre
    expect(vezDe(combate(2), 'Bia')?.nome).toBe('Rex')
    expect(vezDe(combate(2), 'Caio')).toBeNull()
    expect(vezDe(null, 'Caio')).toBeNull()
  })
  it('avisa uma vez por vez, e a faixa some quando a vez passa', () => {
    ;(estado as any).conta = { usuario: 'Caio' }
    ;(estado as any).mesas = [{ id: 'm1', nome: 'Noite', souMestre: false }]
    receberCombate('m1', combate(0, 1))
    expect(avisoVez.atual).toMatchObject({ mesa: 'm1', personagem: 'Mara', rodada: 1, nomeMesa: 'Noite' })
    avisoVez.atual = null
    receberCombate('m1', combate(0, 1))                          // a mesma vez de novo: não avisa
    expect(avisoVez.atual).toBeNull()
    receberCombate('m1', combate(0, 2))                          // rodada nova: avisa
    expect(avisoVez.atual?.rodada).toBe(2)
    receberCombate('m1', combate(2, 2))                          // passou para o Rex
    expect(avisoVez.atual).toBeNull()
  })
  it('vigia só as mesas com personagem da pessoa em que ela não é a mestre', () => {
    ;(estado as any).mesas = [{ id: 'm1', souMestre: false }, { id: 'm2', souMestre: true }, { id: 'm3', souMestre: false }]
    estado.fichas = [{ id: 'f1', atualizada: 1, dados: { ficha: { mesa: 'm1' } } }, { id: 'f2', atualizada: 1, dados: { ficha: { mesa: 'm2' } } }] as any
    expect(mesasParaVigiar()).toEqual(['m1'])
  })
})

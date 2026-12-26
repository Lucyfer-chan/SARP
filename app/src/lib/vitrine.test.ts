import { describe, expect, it } from 'vitest'
import type { MesaPublica } from './estado.svelte'
import { dataDeInicio, filtrarVitrine } from './vitrine'

const mesa = (x: Partial<MesaPublica>): MesaPublica => ({ id: 'm', nome: 'Mesa', mestre: 'bia', mestreNome: 'Bia', atualizada: 1,
  ingresso: 'aberta', sistema: 'aerthe', sistemaNome: 'Aerthe', descricao: '', inicio: '', frequencia: 'semanal', horario: '',
  souMestre: false, souMembro: false, amigoDoMestre: false, pedidoEnviado: false, entraDireto: true, ...x })

describe('vitrine de mesas', () => {
  it('a data de início: a combinar, futura e já começada', () => {
    const hoje = new Date(2027, 0, 15)
    expect(dataDeInicio('', hoje)).toBe('A combinar')
    expect(dataDeInicio('2027-02-06', hoje)).toBe('6 de fev. de 2027')
    expect(dataDeInicio('2027-01-02', hoje)).toBe('Começou em 2 de jan. de 2027')
    expect(dataDeInicio('2027-01-15', hoje)).toBe('15 de jan. de 2027')
  })
  it('filtra por sistema e por texto (sem acento) e põe primeiro as que dá para entrar', () => {
    const ms = [
      mesa({ id: 'a', ingresso: 'convite', entraDireto: false, atualizada: 9 }),
      mesa({ id: 'b', ingresso: 'pedido', entraDireto: false, atualizada: 5, sistema: 'cybervamp-2277', descricao: 'Vampiros em Neo-Recife' }),
      mesa({ id: 'c', atualizada: 1 }),
      mesa({ id: 'd', souMembro: true, entraDireto: false, atualizada: 8 }),
    ]
    const tudo = { busca: '', sistema: '', soQueEntro: false }
    expect(filtrarVitrine(ms, tudo).map((m) => m.id)).toEqual(['b', 'c', 'a', 'd'])
    expect(filtrarVitrine(ms, { ...tudo, sistema: 'cybervamp-2277' }).map((m) => m.id)).toEqual(['b'])
    expect(filtrarVitrine(ms, { ...tudo, busca: 'NEO recife' }).map((m) => m.id)).toEqual(['b'])
    expect(filtrarVitrine(ms, { ...tudo, soQueEntro: true }).map((m) => m.id)).toEqual(['b', 'c'])
  })
})

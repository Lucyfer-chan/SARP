// Mapas da mesa contra os emuladores do Firebase (regras de verdade).
// Roda com: cd firebase && npm run test:app
import { describe, expect, it } from 'vitest'
import { criar, erro, nuvem, usarEmuladores } from './emulador'
import { apagarMapa, apagarToken, ativarMapa, criarMapa, gravarFundo, gravarOriginal, gravarToken, lerOriginal, ouvirMapa, ouvirMapaAtivo, salvarMapa } from './mapa'
import type { Mapa, Token } from '../mapa/geometria'

usarEmuladores()

const como = async (email: string) => {
  await nuvem('POST', '/api/sair', {})
  await nuvem('POST', '/api/entrar', { usuario: email, senha: 'segredo1' })
}
/** Espera o primeiro valor que passa no teste. */
function esperar<T>(assinar: (cb: (v: T) => void) => () => void, ok: (v: T) => boolean): Promise<T> {
  return new Promise((pronto, falha) => {
    const t = setTimeout(() => falha(new Error('o valor esperado não chegou')), 8000)
    const parar = assinar((v) => { if (ok(v)) { clearTimeout(t); setTimeout(() => parar(), 0); pronto(v) } })
  })
}

describe('mapas da mesa', () => {
  it('o Mestre cria, desenha, põe token e fundo e mostra; o jogador vê ao vivo e não grava', async () => {
    await criar('Caio', 'caio@exemplo.com')
    await nuvem('POST', '/api/sair', {})
    await criar('Bia', 'bia@exemplo.com')
    const m = await nuvem<{ id: string; convite: string }>('POST', '/api/mesas', { nome: 'Mesa' })
    const id = await criarMapa(m.id, 'Taverna', { tipo: 'hex', colunas: 12, linhas: 8 })
    const mapa: Mapa = { nome: 'Taverna', grade: { tipo: 'hex', colunas: 12, linhas: 8 }, criado: 1, atualizado: 1,
      paredes: [{ id: 'p1', a: [0, 0], b: [3, 0], tipo: 'porta', espessura: 2, estado: 'fechada' }],
      formas: [{ id: 'f1', tipo: 'poligono', pontos: [0, 0, 1, 0, 1, 1], cor: '#000', opacidade: 0.5 }],
      itens: [{ id: 'i1', x: 1, y: 1, nome: 'Baú', icone: '★', cor: '#b8860b', descricao: 'Velho', interacao: '30 moedas' }],
      fundo: { x: 0, y: 0, largura: 12.5, altura: 8, versao: 1 } }
    await salvarMapa(m.id, id, mapa)
    const token: Token = { id: 't1', x: 1.5, y: 0.5774, nome: 'Mara', cor: '#2f5d8c', tamanho: 1, npc: false, ficha: null }
    await gravarToken(m.id, id, token)
    await gravarFundo(m.id, id, 'data:image/webp;base64,AAAA')
    await ativarMapa(m.id, id)

    await como('caio@exemplo.com')
    await nuvem('POST', '/api/mesas/entrar', { convite: m.convite })
    expect(await esperar<string | null>((cb) => ouvirMapaAtivo(m.id, cb), (v) => v === id)).toBe(id)
    const visto = await new Promise<{ mapa: Mapa | null; tokens: Token[]; fundo: unknown }>((ok) => {
      const r: { mapa?: Mapa | null; tokens?: Token[]; fundo?: unknown } = {}
      const parar = ouvirMapa(m.id, id, {
        mapa: (x) => { r.mapa = x; fim() }, tokens: (x) => { r.tokens = x; fim() }, fundo: (x) => { r.fundo = x; fim() },
      })
      function fim() { if ('mapa' in r && 'tokens' in r && 'fundo' in r) { setTimeout(parar, 0); ok(r as never) } }
    })
    expect(visto.mapa?.paredes[0]).toMatchObject({ tipo: 'porta', a: [0, 0], b: [3, 0] })
    expect(visto.mapa?.itens[0].interacao).toBe('30 moedas')
    expect(visto.tokens.map((t) => t.nome)).toEqual(['Mara'])
    expect(visto.fundo).toMatchObject({ tipo: 'image/webp' })

    expect((await erro(salvarMapa(m.id, id, { ...mapa, nome: 'Meu' })))?.status).toBe(403)
    expect((await erro(gravarToken(m.id, id, { ...token, x: 5.5 })))?.status).toBe(403)

    // o Mestre apaga a mesa: os mapas (com tokens e fundo) vão junto
    await como('bia@exemplo.com')
    await nuvem('DELETE', `/api/mesas/${m.id}`)
    expect(await nuvem('GET', '/api/mesas')).toEqual({ mesas: [] })
  })
})

describe('encontros preparados', () => {
  it('o mestre guarda, põe os tokens no mapa e recolhe; o jogador não vê a lista', async () => {
    const { gravarEncontro, ouvirEncontros, porTokens, tirarTokens } = await import('./encontros')
    await criar('Caio', 'caio@exemplo.com')
    await nuvem('POST', '/api/sair', {})
    await criar('Bia', 'bia@exemplo.com')
    const m = await nuvem<{ id: string; convite: string }>('POST', '/api/mesas', { nome: 'Mesa' })
    const mapa = await criarMapa(m.id, 'Cais', { tipo: 'quadrado', colunas: 12, linhas: 8 })
    const grupos = [{ tipo: 'modelo' as const, sistema: 'cybervamp-2277', origem: 'capanga', nome: 'Capanga', qtd: 2 }]
    await gravarEncontro(m.id, { nome: 'Emboscada', nota: '', mapa, grupos })
    const l = await esperar<{ nome: string }[]>((cb) => ouvirEncontros(m.id, cb), (x) => x.length === 1)
    expect(l[0]).toMatchObject({ nome: 'Emboscada', mapa, grupos: [{ nome: 'Capanga', qtd: 2 }] })
    const npc = (id: string) => ({ id, dono: 'Bia', ficha: { ficha: { sistema: 'x', nome: id, retrato_original: 'data:image/webp;base64,AAAA' }, atributos: {} } })
    expect(await porTokens(m.id, mapa, [npc('n1'), npc('n2')], true)).toBe(2)
    await gravarToken(m.id, mapa, { id: 'outro', x: 0.5, y: 0.5, nome: 'Mara', cor: '#000', tamanho: 1, npc: false, ficha: null })
    const tokens = () => esperar<Token[]>((cb) => ouvirMapa(m.id, mapa, { mapa: () => {}, tokens: cb }), (t) => t.length > 0)
    const ts = await tokens()
    expect(ts.filter((t) => t.oculto).map((t) => t.nome).sort()).toEqual(['n1', 'n2'])
    expect(await lerOriginal(m.id, mapa, ts.find((t) => t.nome === 'n1')!.id)).toBe('data:image/webp;base64,AAAA')
    await tirarTokens(m.id, ['n1', 'n2'])
    expect((await tokens()).map((t) => t.nome)).toEqual(['Mara'])
    await como('caio@exemplo.com')
    await nuvem('POST', '/api/mesas/entrar', { convite: m.convite })
    // direto do servidor: neste teste, a cópia local ainda tem o que a Bia leu
    const { collection, getDocsFromServer, getFirestore } = await import('firebase/firestore')
    await expect(getDocsFromServer(collection(getFirestore(), 'mesas', m.id, 'encontros'))).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(gravarEncontro(m.id, { nome: 'Meu', nota: '', mapa: null, grupos })).rejects.toBeTruthy()
    await como('bia@exemplo.com')
    await nuvem('DELETE', `/api/mesas/${m.id}`)                      // apagar a mesa leva os encontros junto
  })
})

describe('Meus mapas', () => {
  it('a imagem original do retrato fica à parte: o jogador lê ao tocar; some com o token e com o mapa', async () => {
    await criar('Caio', 'caio@exemplo.com')
    await nuvem('POST', '/api/sair', {})
    await criar('Bia', 'bia@exemplo.com')
    const m = await nuvem<{ id: string; convite: string }>('POST', '/api/mesas', { nome: 'Mesa' })
    const mp = await criarMapa(m.id, 'Rua', { tipo: 'quadrado', colunas: 10, linhas: 10 })
    const original = 'data:image/webp;base64,' + 'A'.repeat(300000)
    await gravarOriginal(m.id, mp, 't1', original)
    await gravarToken(m.id, mp, { id: 't1', x: 1.5, y: 1.5, nome: 'Mara', cor: '#2f5d8c', tamanho: 1, npc: false,
      ficha: { dono: 'Caio', id: 'f1' }, imagem: 'data:image/webp;base64,BBBB', original: `${original.length}:x` })
    await gravarOriginal(m.id, mp, 't2', 'data:image/webp;base64,CCCC')
    await gravarToken(m.id, mp, { id: 't2', x: 3.5, y: 1.5, nome: 'Guarda', cor: '#7a2e2e', tamanho: 1, npc: true, ficha: null, original: '4:x' })
    await como('caio@exemplo.com')
    await nuvem('POST', '/api/mesas/entrar', { convite: m.convite })
    expect(await lerOriginal(m.id, mp, 't1')).toBe(original)
    await expect(gravarOriginal(m.id, mp, 't1', 'data:image/webp;base64,DDDD')).rejects.toBeTruthy()   // só o Mestre
    await como('bia@exemplo.com')
    await apagarToken(m.id, mp, 't1')
    expect(await lerOriginal(m.id, mp, 't1')).toBeNull()
    await apagarMapa(m.id, mp, false)
    expect(await lerOriginal(m.id, mp, 't2')).toBeNull()
  })

  it('o mapa pessoal é só do dono, vai para a mesa, volta e passa pela Oficina sem os tokens', async () => {
    const { copiarMapa, exportarMapa, importarMapa, lugarPessoal, oficinaDoMapa, vincularOficina } = await import('./mapa')
    const { lerMapaExportado } = await import('../mapa/exportar')
    await criar('Davi', 'davi@exemplo.com')
    await nuvem('POST', '/api/sair', {})
    await criar('Eva', 'eva@exemplo.com')
    const meu = await lugarPessoal()
    const id = await criarMapa(meu, 'Cripta', { tipo: 'quadrado', colunas: 10, linhas: 8 })
    const mapa: Mapa = { nome: 'Cripta', grade: { tipo: 'quadrado', colunas: 10, linhas: 8 }, criado: 1, atualizado: 1,
      paredes: [{ id: 'w1', a: [0, 0], b: [4, 0], tipo: 'parede', espessura: 2 }], formas: [], itens: [], fundo: null, nevoa: true }
    await salvarMapa(meu, id, mapa)
    await gravarFundo(meu, id, 'data:image/png;base64,AAAA')

    // para a mesa e de volta, sem tokens
    const m = await nuvem<{ id: string }>('POST', '/api/mesas', { nome: 'Mesa da Eva' })
    const naMesa = await copiarMapa(meu, id, m.id)
    await gravarToken(m.id, naMesa, { id: 't1', x: 0.5, y: 0.5, nome: 'Lobo', cor: '#000', tamanho: 1, npc: true, ficha: null })
    const deVolta = await copiarMapa(m.id, naMesa, meu, 'Cripta (da mesa)')
    const e = await exportarMapa(meu, deVolta)
    expect(e.mapa.nome).toBe('Cripta (da mesa)')
    expect(e.mapa.paredes).toHaveLength(1)
    expect(e.mapa.nevoa).toBe(true)
    expect(e.fundo).toMatchObject({ tipo: 'image/png', dados: 'AAAA' })

    // para a Oficina, como Mapa, e de lá para os mapas de outra pessoa
    const item = await nuvem<{ item: { id: string } }>('POST', '/api/oficina', {
      tipo: 'mapa', titulo: 'Cripta', descricao: '', tags: 'cripta', rotulo: '1', notas: '', conteudo: JSON.stringify(await exportarMapa(meu, id)) })
    await vincularOficina(meu, id, item.item.id)
    expect(await oficinaDoMapa(meu, id)).toBe(item.item.id)
    expect((await erro(nuvem('POST', '/api/oficina', { tipo: 'mapa', titulo: 'X', conteudo: '{"formato":"outro"}', rotulo: '1' })))?.status).toBe(400)

    await como('davi@exemplo.com')
    expect((await erro(exportarMapa(meu, id)))).toBeTruthy()          // o mapa da Eva não é do Davi
    const texto = await nuvem<{ conteudo: string }>('GET', `/api/oficina/${item.item.id}/conteudo`)
    const copia = await importarMapa(await lugarPessoal(), lerMapaExportado(texto.conteudo))
    const doDavi = await exportarMapa(await lugarPessoal(), copia)
    expect(doDavi.mapa.nome).toBe('Cripta')
    expect(doDavi.fundo?.dados).toBe('AAAA')
    expect((await erro(nuvem('POST', `/api/oficina/${item.item.id}/inscricao`, {})))?.status).toBe(400)
  })
})

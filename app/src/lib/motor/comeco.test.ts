import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse, stringify } from 'yaml'
import { acertarItens, acompanharOrigem, comprarKit, darDinheiro, desfazerDinheiro, devolverKit, dinheiroDoComeco, escolherItem, faltaParaKit, itensDoComeco, rolarDado, validarComeco } from './comeco'
import { mesclar, resolver } from './pacotes'
import type { Ficha, Pacote, Sistema } from './tipos'
import { validar } from './validar'

const RAIZ = join(__dirname, '../../../..')
const catalogo = new Map<string, Pacote>(readdirSync(join(RAIZ, 'pacotes')).filter((f) => f.endsWith('.yaml')).map((f) => {
  const p = parse(readFileSync(join(RAIZ, 'pacotes', f), 'utf8')) as Pacote
  return [p.pacote.id, p]
}))
// Os números do Livro do Jogador do Cybervamp, num pacote de teste: não dependem do pacote do cenário.
const CR = 'Créditos (Cr)'
const EXTRA = {
  moedas: { unidades: [CR], inicial: { dado: '1d10', formula: 'BASE + DADO * 1000 * RECURSOS', tracos: { recursos: [1, 5, 15, 50, 200, 800] } } },
  itens_iniciais: [{ item: 'roupa_reforcada', equipado: true }, { item: 'terminal_pessoal' }, { um_de: ['faca_ou_canivete', 'taco_ou_cano', 'porrete'], equipado: true }],
  especies: [{ id: 'casa_drakul', itens: [{ item: 'bolsa_de_sangue', quantidade: 2 }] }, { id: 'mortal', itens: [{ item: 'id_biometrico' }] }],
  posicoes: [{ id: 'operario', dinheiro: 5000 }, { id: 'elite', dinheiro: 1500000 }],
  kits: [{ id: 'clinico', nome: 'Clínico', preco: 13000, itens: [{ item: 'kit_medico' }, { item: 'terminal_pessoal' }] }],
}
const s = mesclar(resolver('cybervamp-2277', catalogo), EXTRA) as Sistema
const nova = (o: Partial<Ficha['ficha']> = {}): Ficha => ({ ficha: { sistema: 'x', nome: 'N', ...o }, atributos: {}, equipamento: [] } as unknown as Ficha)
const eq = (f: Ficha) => Object.fromEntries((f.equipamento ?? []).map((e) => [e.item, e.quantidade ?? 1]))

describe('itens do começo', () => {
  it('todos, mais os da origem; trocar de origem troca só os dela', () => {
    const f = nova({ especie: 'casa_drakul' })
    acertarItens(s, f)
    expect(eq(f)).toEqual({ roupa_reforcada: 1, terminal_pessoal: 1, faca_ou_canivete: 1, bolsa_de_sangue: 2 })
    expect(f.equipamento!.find((e) => e.item === 'roupa_reforcada')!.equipado).toBe(true)
    f.equipamento!.find((e) => e.item === 'bolsa_de_sangue')!.quantidade = 5       // comprou mais 3
    f.equipamento = f.equipamento!.filter((e) => e.item !== 'terminal_pessoal')    // jogou fora
    const antes = structuredClone(f)
    f.ficha.especie = 'mortal'
    acompanharOrigem(s, antes, f)
    expect(eq(f)).toEqual({ roupa_reforcada: 1, faca_ou_canivete: 1, bolsa_de_sangue: 3, id_biometrico: 1 })
  })
  it('"um de" troca a opção; mudar outra coisa não mexe em nada', () => {
    const f = nova()
    acertarItens(s, f)
    const arma = itensDoComeco(s, f).find((x) => x.opcoes.length > 1)!
    escolherItem(s, f, arma.chave, 'porrete')
    expect(eq(f)).toEqual({ roupa_reforcada: 1, terminal_pessoal: 1, porrete: 1 })
    const antes = structuredClone(f)
    f.ficha.nome = 'Outro'
    acompanharOrigem(s, antes, f)
    expect(f.equipamento).toEqual(antes.equipamento)
  })
  it('ficha que já existia: nada acontece sozinho, e o que ela tem não vem em dobro', () => {
    const f = nova({ especie: 'mortal' })
    f.equipamento = [{ item: 'roupa_reforcada', equipado: true }]
    acompanharOrigem(s, nova(), f)
    expect(eq(f)).toEqual({ roupa_reforcada: 1 })
    acertarItens(s, f)
    expect(eq(f)).toEqual({ roupa_reforcada: 1, terminal_pessoal: 1, faca_ou_canivete: 1, id_biometrico: 1 })
  })
})

describe('dinheiro inicial', () => {
  it('o exemplo do livro: operária com Recursos 1 e 6 no d10 começa com 35.000', () => {
    const f = nova({ posicao: 'operario' })
    expect(dinheiroDoComeco(s, f, 6)).toBe(11000)
    f.tracos_comprados = { recursos: 1 }
    darDinheiro(s, f, 6)
    expect(f.dinheiro).toEqual({ [CR]: 35000 })
    f.tracos_comprados = { recursos: 6 }                    // custo 6 = nível 5
    expect(dinheiroDoComeco(s, f, 10)).toBe(8005000)
  })
  it('refazer só acerta a diferença, e desfazer tira o que deu', () => {
    const f = nova({ posicao: 'operario' })
    f.dinheiro = { [CR]: 100 }
    darDinheiro(s, f, 1)
    expect(f.dinheiro[CR]).toBe(6100)
    f.ficha.posicao = 'elite'
    darDinheiro(s, f, 1)
    expect(f.dinheiro![CR]).toBe(1501100)
    desfazerDinheiro(s, f)
    expect(f.dinheiro![CR]).toBe(100)
    expect(f.inicio?.dinheiro).toBeUndefined()
  })
  it('rola o dado do pacote', () => {
    expect([rolarDado('1d10', () => 0), rolarDado('1d10', () => 0.999), rolarDado('2d6', () => 0.999)]).toEqual([1, 10, 12])
  })
})

describe('kits prontos', () => {
  it('compra com o dinheiro da ficha, soma ao que já tem, e devolve', () => {
    const f = nova(), k = s.kits![0]
    f.equipamento = [{ item: 'terminal_pessoal' }]
    f.dinheiro = { [CR]: 12000 }
    expect(faltaParaKit(s, f, k)).toBe(1000)
    expect(comprarKit(s, f, k)).toBe(false)
    expect(eq(f)).toEqual({ terminal_pessoal: 1 })
    f.dinheiro = { [CR]: 20000 }
    expect(comprarKit(s, f, k)).toBe(true)
    expect(f.dinheiro[CR]).toBe(7000)
    expect(eq(f)).toEqual({ terminal_pessoal: 2, kit_medico: 1 })
    devolverKit(s, f, k)
    expect(f.dinheiro![CR]).toBe(20000)
    expect(eq(f)).toEqual({ terminal_pessoal: 1 })
  })
})

describe('validação, no app e no sarp.py', () => {
  const pacote = (extra: object) => ({ pacote: { id: 'teste-comeco', nome: 'T', versao: '1', tipo: 'cenario', herda: 'cybervamp-2277' }, ...extra }) as unknown as Pacote
  // o sarp.py de verdade, com a pasta de pacotes trocada por uma que tem também o de teste
  const py = (p: Pacote) => {
    const dir = mkdtempSync(join(tmpdir(), 'sarp-'))
    for (const x of [...catalogo.values(), p]) writeFileSync(join(dir, `${x.pacote.id}.yaml`), stringify(x))
    return execFileSync('python3', ['-c', `import sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
import sarp
sarp.PASTA_PACOTES = Path(sys.argv[2])
print("\\n".join(sarp.validar_comeco(sarp.resolver("teste-comeco"))))`, join(RAIZ, 'ferramentas'), dir], { encoding: 'utf8' }).trim()
  }
  it('aceita o formato certo', () => {
    expect(validarComeco(s)).toEqual([])
    expect(validar(s).erros).toEqual([])
    expect(py(pacote(EXTRA))).toBe('')
  })
  it('aponta item, moeda, dado, traço e fórmula errados', () => {
    const ruim = { itens_iniciais: [{ item: 'nada' }], posicoes: [{ id: 'operario', dinheiro: 'muito' }],
      moedas: { unidades: [CR], inicial: { moeda: 'Ouro', dado: 'dez', formula: 'BASE + X', tracos: { recursos: [1, 5] } }, revenda: { padrao: 40, raridades: { Lendário: 0.1 } } },
      itens: [{ id: 'porrete', preco: 'caro' }],
      kits: [{ id: 'k', nome: 'K', preco: -1, itens: [{ quantidade: 2 }] }] }
    const erros = validarComeco(mesclar(resolver('cybervamp-2277', catalogo), ruim) as Sistema)
    expect(erros).toHaveLength(11)
    const saida = py(pacote(ruim))
    for (const e of erros.filter((x) => !x.startsWith('moedas.inicial.formula'))) expect(saida).toContain(e)
    expect(saida).toContain('moedas.inicial.formula')
  })
})

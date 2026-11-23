// Catálogo de pacotes: os que vêm com o app (pasta pacotes/) e os importados.
import { parse } from 'yaml'
import type { Pacote } from './tipos'

const embutidos = import.meta.glob('../../../../pacotes/*.yaml', {
  query: '?raw', import: 'default', eager: true,
}) as Record<string, string>

export function lerPacoteYaml(texto: string): Pacote {
  const p = parse(texto) as Pacote
  if (!p?.pacote?.id || !p.pacote.tipo) throw new Error('O arquivo não tem o cabeçalho "pacote:" com id e tipo.')
  return p
}

export function pacotesEmbutidos(): Pacote[] {
  return Object.values(embutidos).map(lerPacoteYaml)
}

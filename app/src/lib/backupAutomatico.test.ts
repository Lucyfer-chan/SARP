import { describe, expect, it } from 'vitest'
import { backupsParaApagar, precisaDeBackup } from './backupAutomatico.svelte'

const DIA = 24 * 60 * 60 * 1000

describe('backup automático', () => {
  it('pede backup quando já passou o intervalo, e só se houver fichas', () => {
    const agora = Date.UTC(2027, 0, 31)
    expect(precisaDeBackup(0, agora, 7, true)).toBe(true)                       // nunca fez
    expect(precisaDeBackup(agora - 7 * DIA, agora, 7, true)).toBe(true)
    expect(precisaDeBackup(agora - 6.9 * DIA, agora, 7, true)).toBe(false)
    expect(precisaDeBackup(0, agora, 7, false)).toBe(false)
  })
  it('guarda os 4 backups mais novos e não mexe em outros arquivos da pasta', () => {
    const nomes = ['sarp-backup-2027-01-03.yaml', 'sarp-backup-2027-01-24.yaml', 'notas.txt', 'sarp-backup-2026-12-27.yaml',
      'sarp-backup-2027-01-10.yaml', 'sarp-backup-2027-01-17.yaml', 'minha-ficha.yaml']
    expect(backupsParaApagar(nomes)).toEqual(['sarp-backup-2026-12-27.yaml'])
    expect(backupsParaApagar(nomes.slice(0, 3))).toEqual([])
  })
})

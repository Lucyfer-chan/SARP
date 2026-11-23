#!/usr/bin/env node
// =====================================================================
// SARP 2 — redefinir a senha de uma conta direto no banco do servidor.
// Para quando ninguém consegue entrar (ex.: a própria administração
// esqueceu a senha e a conta ainda não tem e-mail).
//
//   npm run senha                    (pergunta a conta e a senha nova)
//   npm run senha -- nome_da_conta   (pergunta só a senha nova)
//
// Pode rodar com o servidor ligado ou desligado.
// =====================================================================
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { gerarHashSenha, validarSenhaNova } from './comum.js'

const AQUI = dirname(fileURLToPath(import.meta.url))

let config = {}
const arqConfig = join(AQUI, 'config.json')
if (existsSync(arqConfig)) {
  try { config = JSON.parse(readFileSync(arqConfig, 'utf8')) } catch { /* usa o padrão */ }
}
const arqDados = process.env.SARP_DADOS ?? config.dados ?? join(AQUI, 'sarp.db')
if (!existsSync(arqDados)) {
  console.error(`Não achei o banco em ${arqDados}.`)
  process.exit(1)
}

const db = new DatabaseSync(arqDados)
const tela = createInterface({ input: process.stdin, output: process.stdout })

const contas = db.prepare('SELECT usuario FROM usuarios ORDER BY id').all().map((l) => l.usuario)
let nome = process.argv[2]
if (!nome) {
  console.log(`Contas: ${contas.join(', ')}`)
  nome = (await tela.question('Conta: ')).trim()
}
const conta = db.prepare('SELECT id, usuario FROM usuarios WHERE usuario = ?').get(nome)
if (!conta) {
  console.error(`A conta "${nome}" não existe. Contas: ${contas.join(', ')}`)
  process.exit(1)
}

const senha = await tela.question(`Senha nova para "${conta.usuario}": `)
tela.close()
try { validarSenhaNova(senha) } catch (e) {
  console.error(e.message)
  process.exit(1)
}

db.prepare('UPDATE usuarios SET senha = ? WHERE id = ?').run(gerarHashSenha(senha), conta.id)
db.close()
console.log(`Pronto: a senha de "${conta.usuario}" foi trocada. Entre no app com a senha nova.`)

// Manutenção diária do SARP na nuvem. Roda no GitHub (workflow "Manutenção da nuvem"), com a
// chave de serviço, que passa por cima das regras. O plano grátis do Firebase não tem funções
// agendadas nem TTL, então é este script que faz o serviço:
//
//  1. Apaga as imagens do chat com mais de 30 dias (cabeçalho e pedaços), menos as que o Mestre
//     fixou. A mensagem fica; no lugar da imagem, o app diz que ela não está mais guardada.
//  2. Conta o que ocupa a nuvem (imagens, fichas, mesas, contas) e grava em config/uso, que a
//     página de Administração mostra.
//
// Uso: node manutencao.mjs            (com GOOGLE_APPLICATION_CREDENTIALS apontando para a chave)
//      FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node manutencao.mjs --projeto demo-sarp   (no emulador)
import { initializeApp, applicationDefault } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'

export const VALIDADE_DIAS = 30
const DIA = 24 * 60 * 60 * 1000
/** O plano grátis guarda 1 GiB. */
export const COTA_BYTES = 1024 ** 3

/** Apaga as imagens vencidas. Devolve quantas apagou e quantos bytes (do arquivo original) saíram. */
export async function apagarImagensVencidas(db, agora = Date.now()) {
  const limite = agora - VALIDADE_DIAS * DIA
  const vencidas = await db.collectionGroup('anexos').where('quando', '<', limite).get()
  let apagadas = 0, bytes = 0
  for (const cab of vencidas.docs) {
    const d = cab.data()
    if (d.fixa === true) continue
    const pedacos = await cab.ref.collection('pedacos').listDocuments()
    const lote = db.batch()
    for (const p of pedacos) lote.delete(p)
    lote.delete(cab.ref)
    await lote.commit()
    apagadas++
    bytes += Number(d.bytes) || 0
  }
  return { apagadas, bytes }
}

/** Conta o que ocupa a nuvem. As imagens do chat são o grosso: em base64 ocupam uns 4/3 do arquivo. */
export async function contarUso(db) {
  const contar = async (q) => (await q.count().get()).data().count
  const anexos = await db.collectionGroup('anexos').select('bytes', 'fixa').get()
  let bytesImagens = 0, fixadas = 0
  for (const a of anexos.docs) {
    bytesImagens += Number(a.get('bytes')) || 0
    if (a.get('fixa') === true) fixadas++
  }
  const [contas, mesas, fichas, mensagens, rolagens, mapas, itensOficina] = await Promise.all([
    contar(db.collection('contas')),
    contar(db.collection('mesas')),
    contar(db.collectionGroup('lista')),
    contar(db.collectionGroup('mensagens')),
    contar(db.collectionGroup('rolagens')),
    contar(db.collectionGroup('mapas')),
    contar(db.collection('oficina')),
  ])
  return {
    imagens: anexos.size, imagensFixadas: fixadas,
    bytesImagens, bytesImagensGuardados: Math.round((bytesImagens * 4) / 3),
    contas, mesas, fichas, mensagens, rolagens, mapas, itensOficina,
    cotaBytes: COTA_BYTES, validadeDias: VALIDADE_DIAS,
  }
}

export async function manutencao(db, agora = Date.now()) {
  const limpeza = await apagarImagensVencidas(db, agora)
  const uso = await contarUso(db)
  const resumo = { ...uso, apagadasHoje: limpeza.apagadas, bytesApagadosHoje: limpeza.bytes, atualizado: agora }
  await db.doc('config/uso').set(resumo)
  return resumo
}

// rodando direto (não importado pelos testes)
if (import.meta.url === `file://${process.argv[1]}`) {
  const i = process.argv.indexOf('--projeto')
  const projectId = i > 0 ? process.argv[i + 1] : 'sarp-openproject'
  const app = process.env.FIRESTORE_EMULATOR_HOST ? initializeApp({ projectId }) : initializeApp({ credential: applicationDefault(), projectId })
  const resumo = await manutencao(getFirestore(app))
  const mb = (b) => (b / 1024 / 1024).toFixed(1)
  console.log(`Imagens apagadas hoje: ${resumo.apagadasHoje} (${mb(resumo.bytesApagadosHoje)} MB).`)
  console.log(`Imagens guardadas: ${resumo.imagens} (${resumo.imagensFixadas} fixadas), uns ${mb(resumo.bytesImagensGuardados)} MB.`)
  console.log(`Contas: ${resumo.contas}. Mesas: ${resumo.mesas}. Fichas: ${resumo.fichas}. Mensagens: ${resumo.mensagens}. Rolagens: ${resumo.rolagens}.`)
}

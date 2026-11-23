// =====================================================================
// Envio de e-mail por SMTP, sem dependências.
// Funciona com o Gmail usando uma "senha de app":
//   host smtp.gmail.com, porta 465 (TLS direto) ou 587 (STARTTLS).
// =====================================================================
import { connect as conectarTcp } from 'node:net'
import { connect as conectarTls } from 'node:tls'

/**
 * Lê respostas do servidor SMTP. Uma resposta pode ter várias linhas
 * ("250-..." continua, "250 ..." termina).
 */
function leitor(socket) {
  let buffer = ''
  const fila = []
  let esperando = null
  const tentar = () => {
    while (true) {
      const linhas = buffer.split('\r\n')
      let fim = -1
      for (let i = 0; i < linhas.length - 1; i++) {
        if (/^\d{3} /.test(linhas[i]) || /^\d{3}$/.test(linhas[i])) { fim = i; break }
      }
      if (fim === -1) return
      const resposta = linhas.slice(0, fim + 1)
      buffer = linhas.slice(fim + 1).join('\r\n')
      const item = { codigo: Number(resposta[fim].slice(0, 3)), texto: resposta.join('\n') }
      if (esperando) { const e = esperando; esperando = null; e.ok(item) } else fila.push(item)
    }
  }
  const aoDado = (d) => { buffer += d.toString('utf8'); tentar() }
  socket.on('data', aoDado)
  return {
    proxima(ms = 20000) {
      if (fila.length) return Promise.resolve(fila.shift())
      return new Promise((ok, falha) => {
        const t = setTimeout(() => { esperando = null; falha(new Error('O servidor de e-mail não respondeu a tempo.')) }, ms)
        esperando = { ok: (x) => { clearTimeout(t); ok(x) } }
        socket.once('error', (e) => { clearTimeout(t); falha(e) })
      })
    },
    soltar() { socket.off('data', aoDado) },
  }
}

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64')
const assuntoMime = (s) => `=?UTF-8?B?${b64(s)}?=`
const enderecoDe = (s) => (/<([^>]+)>/.exec(s)?.[1] ?? s).trim()

/**
 * Envia um e-mail de texto.
 * config: { host, porta, usuario, senha, remetente, starttls?, semTls? }
 *   porta 465 → TLS direto; 587 → STARTTLS. semTls só para testes.
 */
export async function enviarEmail(config, { para, assunto, texto }) {
  const porta = Number(config.porta ?? 465)
  const tlsDireto = !config.semTls && (config.starttls === false || porta === 465)
  let socket = await new Promise((ok, falha) => {
    const s = tlsDireto
      ? conectarTls({ host: config.host, port: porta, servername: config.host }, () => ok(s))
      : conectarTcp({ host: config.host, port: porta }, () => ok(s))
    s.once('error', falha)
    s.setTimeout(30000, () => s.destroy(new Error('Conexão com o servidor de e-mail expirou.')))
  })
  let ler = leitor(socket)
  const enviar = async (linha, esperado) => {
    if (linha !== null) socket.write(linha + '\r\n')
    const r = await ler.proxima()
    const ok = Array.isArray(esperado) ? esperado.includes(r.codigo) : r.codigo === esperado
    if (!ok) throw new Error(`Servidor de e-mail recusou (${r.codigo}): ${r.texto.split('\n').pop()}`)
    return r
  }
  try {
    await enviar(null, 220)
    let ehlo = await enviar('EHLO sarp', 250)
    if (!tlsDireto && !config.semTls) {
      if (!/STARTTLS/i.test(ehlo.texto)) throw new Error('O servidor de e-mail não oferece STARTTLS.')
      await enviar('STARTTLS', 220)
      ler.soltar()
      socket = await new Promise((ok, falha) => {
        const s = conectarTls({ socket, servername: config.host }, () => ok(s))
        s.once('error', falha)
      })
      ler = leitor(socket)
      ehlo = await enviar('EHLO sarp', 250)
    }
    if (config.usuario) await enviar(`AUTH PLAIN ${b64(`\0${config.usuario}\0${config.senha ?? ''}`)}`, 235)
    const de = config.remetente || config.usuario
    await enviar(`MAIL FROM:<${enderecoDe(de)}>`, 250)
    await enviar(`RCPT TO:<${enderecoDe(para)}>`, [250, 251])
    await enviar('DATA', 354)
    const corpo = b64(texto).replace(/.{1,76}/g, '$&\r\n')
    const mensagem = [
      `From: ${de}`,
      `To: ${para}`,
      `Subject: ${assuntoMime(assunto)}`,
      `Date: ${new Date().toUTCString()}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      corpo,
    ].join('\r\n')
    await enviar(mensagem + '\r\n.', 250)
    socket.write('QUIT\r\n')
  } finally {
    socket.end()
  }
}

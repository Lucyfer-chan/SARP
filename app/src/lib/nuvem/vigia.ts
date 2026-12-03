// Vigia: um "listener" do Firestore com a última resposta guardada.
//
// No plano grátis o Firestore cobra cada documento lido. O app pergunta pelas fichas a cada
// 30 s e pela mesa a cada 3 s; se cada pergunta lesse de novo, a cota do dia acabaria numa
// sessão. Com o vigia, o Firestore manda só o que mudou, e a pergunta é respondida da cópia.
import { onSnapshot, type DocumentReference, type DocumentSnapshot, type Query, type QuerySnapshot } from 'firebase/firestore'
import { ErroNuvem, OFFLINE, traduzirErro } from './base'

type Alvo = Query | DocumentReference

export class Vigia<T extends QuerySnapshot | DocumentSnapshot> {
  /** A última resposta (do servidor ou da cópia local). */
  foto: T | null = null
  private doServidor = false   // a última resposta veio do servidor (não só da cópia local)?
  private jaVeioDoServidor = false
  private erro: unknown = null
  private esperando: (() => void)[] = []
  private desligar: () => void
  /** Chamado a cada mudança (para quem monta coisas a partir desta resposta). */
  aoMudar: (() => void) | null = null

  constructor(alvo: Alvo) {
    const ok = (f: T) => {
      this.foto = f
      this.doServidor = !f.metadata.fromCache
      if (this.doServidor) this.jaVeioDoServidor = true
      this.acordar()
      this.aoMudar?.()
    }
    const falha = (e: unknown) => { this.erro = e; this.acordar() }
    this.desligar = alvo.type === 'document'
      ? onSnapshot(alvo, { includeMetadataChanges: true }, ok as (f: DocumentSnapshot) => void, falha)
      : onSnapshot(alvo, { includeMetadataChanges: true }, ok as (f: QuerySnapshot) => void, falha)
  }

  private acordar() { const e = this.esperando; this.esperando = []; for (const f of e) f() }

  /**
   * A resposta atual, confirmada pelo servidor. Sem conexão, dá erro 0 ("sem conexão"), como o
   * servidor antigo fora do ar: assim o app não toma a cópia local, talvez velha, pela verdade.
   */
  async pronto(ms = 12000): Promise<T> {
    const fim = Date.now() + ms
    while (!this.jaVeioDoServidor && !this.erro && Date.now() < fim) {
      await new Promise<void>((ok) => {
        const t = setTimeout(ok, fim - Date.now())
        this.esperando.push(() => { clearTimeout(t); ok() })
      })
    }
    if (this.erro) throw traduzirErro(this.erro)
    if (!this.foto || !this.doServidor) throw new ErroNuvem(0, OFFLINE)
    return this.foto
  }

  /** A última resposta, mesmo que só da cópia local (ou null). */
  get atual(): T | null { return this.erro ? null : this.foto }
  get falhou() { return this.erro !== null }

  parar() { this.desligar(); this.acordar() }
}

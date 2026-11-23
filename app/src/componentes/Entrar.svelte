<script lang="ts">
  // Entrar, criar conta e "esqueci minha senha".
  import { onMount } from 'svelte'
  import { estado } from '../lib/estado.svelte'
  import { chamar } from '../lib/sync'

  let { irPara }: { irPara: (rota: string) => void } = $props()

  type Modo = 'entrar' | 'criar' | 'esqueci' | 'redefinir'
  let modo = $state<Modo>('entrar')
  let servidor = $state(estado.ultimoServidor)
  let usuario = $state('')
  let senha = $state('')
  let email = $state('')
  let convite = $state('')
  let codigo = $state('')
  let lembrar = $state(true)
  let ocupado = $state(false)
  let erro = $state('')
  let aviso = $state('')
  let info = $state<{ cadastro: 'aberto' | 'convite' | 'fechado'; emailDisponivel?: boolean } | null>(null)

  // Se o app foi aberto pelo próprio servidor, o endereço já é este.
  onMount(async () => {
    if (!location.protocol.startsWith('http')) { if (servidor) consultar(); return }
    try {
      const r = await chamar<{ nome: string }>(location.origin, 'GET', '/api/saude')
      if (r.nome === 'SARP' && !servidor) servidor = location.origin
    } catch { /* aberto fora do servidor */ }
    if (servidor) consultar()
  })

  /** Pergunta ao servidor se aceita cadastro e se envia e-mails. */
  async function consultar() {
    if (!servidor.trim()) { info = null; return }
    try { info = await estado.infoServidor(servidor) } catch { info = null }
  }

  async function enviar(e: SubmitEvent) {
    e.preventDefault()
    erro = ''; aviso = ''
    ocupado = true
    try {
      if (modo === 'entrar' || modo === 'criar') {
        await estado.entrar(servidor, usuario, senha, lembrar, modo === 'criar', { email: email.trim() || undefined, convite: convite.trim() || undefined })
        senha = ''
        irPara(modo === 'criar' ? '#/conta' : '#/')
      } else if (modo === 'esqueci') {
        const r = await estado.esqueciSenha(servidor, usuario)
        if (!r.emailDisponivel) { erro = 'Este servidor não envia e-mails. Peça para a administração do servidor redefinir sua senha.'; return }
        modo = 'redefinir'
        aviso = 'Se essa conta tiver um e-mail confirmado, um código de 6 números foi enviado para ele. Confira também a caixa de spam.'
      } else {
        const r = await estado.redefinirSenha(servidor, usuario, codigo, senha)
        usuario = r.usuario
        modo = 'entrar'
        codigo = ''
        aviso = 'Senha redefinida. Entre com a senha nova.'
        senha = ''
      }
    } catch (err) {
      erro = (err as Error).message
    } finally {
      ocupado = false
    }
  }
  const trocar = (m: Modo) => { modo = m; erro = ''; aviso = '' }
  const titulo = $derived({ entrar: 'Entrar', criar: 'Criar conta', esqueci: 'Esqueci minha senha', redefinir: 'Nova senha' }[modo])
  const podeCriar = $derived(info?.cadastro !== 'fechado')
</script>

<header>
  <button class="sutil voltar" onclick={() => irPara('#/')} aria-label="Voltar para as fichas">←</button>
  <h1>{titulo}</h1>
</header>

<form class="painel" onsubmit={enviar}>
  {#if modo === 'entrar' || modo === 'criar'}
    <p class="mudo">
      Com uma conta, suas fichas ficam no servidor da mesa e aparecem em todos os seus aparelhos.
      Sem conta, elas ficam só neste aparelho.
    </p>
  {:else if modo === 'esqueci'}
    <p class="mudo">Digite seu usuário ou o e-mail confirmado da conta. Vamos mandar um código para redefinir a senha.</p>
  {/if}

  <label class="campo"><span>Endereço do servidor</span>
    <input bind:value={servidor} onchange={consultar} required inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false"
           placeholder="192.168.0.10:2277" />
    <span class="pequeno mudo">O endereço que o servidor mostra ao ligar. O <code>http://</code> é opcional.</span>
  </label>

  <label class="campo"><span>{modo === 'esqueci' || modo === 'redefinir' ? 'Usuário ou e-mail' : 'Usuário'}</span>
    <input bind:value={usuario} required autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false"
           readonly={modo === 'redefinir'} />
    {#if modo === 'criar'}<span class="pequeno mudo">Usado para entrar. De 3 a 32 letras, números, ponto, hífen ou sublinhado. O nome que aparece para a mesa você escolhe depois.</span>{/if}
  </label>

  {#if modo === 'redefinir'}
    <label class="campo"><span>Código recebido por e-mail</span>
      <input bind:value={codigo} required inputmode="numeric" autocomplete="one-time-code" maxlength="6" class="codigo" />
    </label>
  {/if}

  {#if modo !== 'esqueci'}
    <label class="campo"><span>{modo === 'redefinir' ? 'Senha nova' : 'Senha'}</span>
      <input type="password" bind:value={senha} required minlength="6"
             autocomplete={modo === 'entrar' ? 'current-password' : 'new-password'} />
    </label>
  {/if}

  {#if modo === 'criar'}
    <label class="campo"><span>E-mail (opcional)</span>
      <input type="email" bind:value={email} autocomplete="email" autocapitalize="off" spellcheck="false" />
      <span class="pequeno mudo">
        {info?.emailDisponivel === false
          ? 'Este servidor não envia e-mails, então o e-mail não serve para recuperar a senha.'
          : 'Serve para recuperar a senha se você esquecer. Vamos mandar um código para confirmar.'}
      </span>
    </label>
    {#if info?.cadastro === 'convite'}
      <label class="campo"><span>Código de convite</span>
        <input bind:value={convite} required maxlength="8" autocapitalize="characters" autocomplete="off" spellcheck="false" class="codigo" />
        <span class="pequeno mudo">Este servidor só aceita contas novas com um código da administração.</span>
      </label>
    {/if}
  {/if}

  {#if modo === 'entrar' || modo === 'criar'}
    <label class="check"><input type="checkbox" bind:checked={lembrar} /> Salvar senha neste aparelho (fica conectada por 90 dias)</label>
  {/if}

  {#if aviso}<p class="ok" aria-live="polite">{aviso}</p>{/if}
  {#if erro}<p class="erro" role="alert">{erro}</p>{/if}

  <button class="primario" type="submit" disabled={ocupado}>
    {ocupado ? 'Aguarde…' : { entrar: 'Entrar', criar: 'Criar conta', esqueci: 'Mandar código', redefinir: 'Salvar senha nova' }[modo]}
  </button>

  <div class="links">
    {#if modo === 'entrar'}
      {#if podeCriar}<button type="button" class="sutil" onclick={() => trocar('criar')}>Não tenho conta: criar uma</button>{/if}
      <button type="button" class="sutil" onclick={() => trocar('esqueci')}>Esqueci minha senha</button>
    {:else}
      <button type="button" class="sutil" onclick={() => trocar('entrar')}>Voltar para entrar</button>
    {/if}
  </div>

  {#if modo === 'criar' && estado.fichas.length}
    <p class="mudo pequeno">As {estado.fichas.length} fichas deste aparelho vão para a conta ao entrar.</p>
  {/if}
</form>

<style>
  header { display: flex; align-items: center; gap: 0.75rem; padding: 1rem 0; }
  .voltar { font-size: 1.3rem; padding: 0.3rem 0.7rem; }
  form { display: grid; gap: 0.9rem; max-width: 30rem; }
  .check { display: flex; gap: 0.5rem; align-items: center; }
  .links { display: flex; flex-wrap: wrap; gap: 0.25rem; justify-content: space-between; }
  .codigo { font-weight: 700; letter-spacing: 0.2em; text-transform: uppercase; }
  .ok { color: var(--g-moderado); font-weight: 700; }
</style>

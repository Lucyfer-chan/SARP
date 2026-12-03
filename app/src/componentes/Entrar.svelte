<script lang="ts">
  // Entrar, criar conta e "esqueci minha senha", no SARP na nuvem.
  import { estado } from '../lib/estado.svelte'
  import { NUVEM } from '../lib/sync'

  let { irPara }: { irPara: (rota: string) => void } = $props()

  type Modo = 'entrar' | 'criar' | 'esqueci'
  let modo = $state<Modo>('entrar')
  let usuario = $state('')
  let senha = $state('')
  let email = $state('')
  let convite = $state('')
  let lembrar = $state(true)
  let ocupado = $state(false)
  let erro = $state('')
  let aviso = $state('')
  let info = $state<{ cadastro: 'aberto' | 'convite' | 'fechado' } | null>(null)

  /** Pergunta à nuvem se o cadastro está aberto, por convite ou fechado. */
  estado.infoServidor(NUVEM).then((r) => (info = r), () => (info = null))

  async function enviar(e: SubmitEvent) {
    e.preventDefault()
    erro = ''; aviso = ''
    ocupado = true
    try {
      if (modo === 'esqueci') {
        await estado.esqueciSenha(NUVEM, email.trim())
        modo = 'entrar'
        aviso = 'Se existir uma conta com esse e-mail, mandamos um link para criar uma senha nova. Confira também a caixa de spam.'
        return
      }
      // para entrar, usa-se o e-mail; para criar, o nome de usuário (e o e-mail vai junto)
      const login = modo === 'entrar' ? email.trim() : usuario
      await estado.entrar(NUVEM, login, senha, lembrar, modo === 'criar', { email: email.trim() || undefined, convite: convite.trim() || undefined })
      senha = ''
      irPara(modo === 'criar' ? '#/conta' : '#/')
    } catch (err) {
      erro = (err as Error).message
    } finally {
      ocupado = false
    }
  }
  const trocar = (m: Modo) => { modo = m; erro = ''; aviso = '' }
  const titulo = $derived({ entrar: 'Entrar', criar: 'Criar conta', esqueci: 'Esqueci minha senha' }[modo])
  const podeCriar = $derived(info?.cadastro !== 'fechado')
</script>

<header>
  <button class="sutil voltar" onclick={() => irPara('#/')} aria-label="Voltar para as fichas">←</button>
  <h1>{titulo}</h1>
</header>

<form class="painel" onsubmit={enviar}>
  {#if estado.avisoNuvem && modo === 'entrar'}
    <p class="novidade">
      O SARP agora fica na nuvem e não precisa mais do servidor no computador de ninguém.
      Entre com o <strong>e-mail</strong> da sua conta e a senha de sempre. Se a sua conta não tinha e-mail,
      peça à administração o endereço provisório dela.
    </p>
  {/if}
  {#if modo === 'esqueci'}
    <p class="mudo">Digite o e-mail da conta. Vamos mandar um link para criar uma senha nova.</p>
  {:else}
    <p class="mudo">
      Com uma conta, suas fichas ficam na nuvem do SARP e aparecem em todos os seus aparelhos.
      Sem conta, elas ficam só neste aparelho.
    </p>
  {/if}

  {#if modo === 'criar'}
    <label class="campo"><span>Usuário</span>
      <input bind:value={usuario} required autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false" />
      <span class="pequeno mudo">É como a mesa encontra você. De 3 a 32 letras, números, ponto, hífen ou sublinhado. O nome que aparece para a mesa você escolhe depois.</span>
    </label>
  {/if}

  <label class="campo"><span>E-mail</span>
    <input type="email" bind:value={email} required autocomplete="email" autocapitalize="off" spellcheck="false" />
    {#if modo === 'criar'}<span class="pequeno mudo">Você entra com ele e recupera a senha por ele. Vamos mandar um link para confirmar.</span>{/if}
  </label>

  {#if modo !== 'esqueci'}
    <label class="campo"><span>Senha</span>
      <input type="password" bind:value={senha} required minlength="6"
             autocomplete={modo === 'entrar' ? 'current-password' : 'new-password'} />
    </label>
  {/if}

  {#if modo === 'criar' && info?.cadastro === 'convite'}
    <label class="campo"><span>Código de convite</span>
      <input bind:value={convite} required maxlength="8" autocapitalize="characters" autocomplete="off" spellcheck="false" class="codigo" />
      <span class="pequeno mudo">O SARP só aceita contas novas com um código da administração.</span>
    </label>
  {/if}

  {#if modo !== 'esqueci'}
    <label class="check"><input type="checkbox" bind:checked={lembrar} /> Continuar conectada neste aparelho</label>
  {/if}

  {#if aviso}<p class="ok" aria-live="polite">{aviso}</p>{/if}
  {#if erro}<p class="erro" role="alert">{erro}</p>{/if}

  <button class="primario" type="submit" disabled={ocupado}>
    {ocupado ? 'Aguarde…' : { entrar: 'Entrar', criar: 'Criar conta', esqueci: 'Mandar link' }[modo]}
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
  .novidade { padding: 0.7rem; border-left: 3px solid var(--acento); background: rgba(47, 93, 140, 0.08); border-radius: var(--raio); }
</style>

<script lang="ts">
  // Minha conta: perfil (foto, nome, cor), e-mail, senha, sincronização,
  // aparelhos conectados, dados da conta e sair.
  import { onMount } from 'svelte'
  import { estado, salvarArquivo, type SessaoAparelho } from '../lib/estado.svelte'
  import { escolherImagem, prepararAvatar } from '../lib/imagem'
  import { NUVEM } from '../lib/sync'
  import Avatar from './Avatar.svelte'

  let { irPara }: { irPara: (rota: string) => void } = $props()

  const CORES = ['#9b2c2c', '#b7791f', '#5f9e5c', '#2c7a7b', '#3b6ea8', '#7b4fa6', '#b83280', '#4a5568']
  const conta = $derived(estado.conta!)
  const perfil = $derived(estado.perfil)
  /** Conta do SARP na nuvem: e-mail confirmado por link, sem lista de aparelhos. */
  const naNuvem = $derived(conta.servidor === NUVEM)

  // cada seção tem seu próprio aviso/erro
  let msgs = $state<Record<string, { ok?: string; erro?: string }>>({})
  let ocupado = $state('')
  async function fazer(secao: string, acao: () => Promise<unknown>, ok?: string) {
    msgs[secao] = {}
    ocupado = secao
    try { await acao(); if (ok) msgs[secao] = { ok } } catch (e) { msgs[secao] = { erro: (e as Error).message } } finally { ocupado = '' }
  }

  onMount(() => {
    fazer('perfil', () => estado.atualizarPerfil())
    if (!naNuvem) carregarSessoes()
  })

  // ---- perfil ----
  let nome = $state('')
  let cor = $state<string | null>(null)
  $effect(() => { if (perfil) { nome = perfil.nome; cor = perfil.cor } })
  const mudouPerfil = $derived(!!perfil && (nome.trim() !== perfil.nome || cor !== perfil.cor))
  async function trocarFoto() {
    const arq = await escolherImagem()
    if (arq) await fazer('foto', async () => estado.enviarAvatar(await prepararAvatar(arq)), 'Foto atualizada.')
  }

  // ---- e-mail ----
  let novoEmail = $state('')
  let senhaEmail = $state('')
  let codigo = $state('')
  let editandoEmail = $state(false)

  // ---- senha ----
  let senhaAtual = $state('')
  let senhaNova = $state('')
  let senhaRepetida = $state('')

  // ---- aparelhos ----
  let sessoes = $state<SessaoAparelho[]>([])
  async function carregarSessoes() { try { sessoes = await estado.sessoes() } catch { /* sem conexão */ } }
  const quando = (t: number | null) => (t ? new Date(t).toLocaleString('pt-BR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—')

  // ---- dados / excluir / sair ----
  let excluindo = $state(false)
  let senhaExcluir = $state('')
  let confirmarSair = $state(false)
  const pendentes = $derived(estado.fichas.filter((f) => f.pendente).length + estado.apagadas.length)
  const hora = (t: number | null) => (t ? new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '')
</script>

<header>
  <button class="sutil voltar" onclick={() => irPara('#/')} aria-label="Voltar para as fichas">←</button>
  <h1>Minha conta</h1>
  {#if perfil?.admin}<a class="admin" href="#/admin">Administração do servidor</a>{/if}
</header>

<div class="secoes">
  <!-- PERFIL -->
  <section class="painel">
    <h2>Perfil</h2>
    <div class="perfil">
      <div class="foto">
        <Avatar usuario={conta.usuario} nome={perfil?.nome ?? conta.usuario} cor={cor} versao={perfil?.avatar ?? null} tamanho={84} />
        <div class="foto-acoes">
          <button onclick={trocarFoto} disabled={ocupado === 'foto'}>{perfil?.avatar ? 'Trocar foto' : 'Pôr foto'}</button>
          {#if perfil?.avatar}<button class="sutil" onclick={() => fazer('foto', () => estado.removerAvatar(), 'Foto removida.')}>Remover</button>{/if}
        </div>
      </div>
      <div class="campos">
        <label class="campo"><span>Nome que aparece para a mesa</span>
          <input bind:value={nome} maxlength="40" placeholder={conta.usuario} />
        </label>
        {#if naNuvem}
          <p class="pequeno mudo">Seu usuário é <strong>{conta.usuario}</strong>, no SARP na nuvem. Você entra com o e-mail.</p>
        {:else}
          <p class="pequeno mudo">Você entra como <strong>{conta.usuario}</strong> em <span>{conta.servidor}</span>.</p>
        {/if}
        <div class="campo"><span>Sua cor (histórico e iniciativa)</span>
          <div class="cores" role="radiogroup" aria-label="Cor">
            {#each CORES as c}
              <button class="cor" class:sel={cor === c} style="--c: {c}" role="radio" aria-checked={cor === c}
                      aria-label="Cor {c}" onclick={() => (cor = c)}></button>
            {/each}
            <label class="cor livre" style="--c: {cor ?? '#ffffff'}" title="Outra cor">
              <input type="color" value={cor ?? '#3b6ea8'} oninput={(e) => (cor = e.currentTarget.value)} aria-label="Outra cor" />
            </label>
            {#if cor}<button class="sutil pequeno" onclick={() => (cor = null)}>Automática</button>{/if}
          </div>
        </div>
        <button class="primario" disabled={!mudouPerfil || ocupado === 'perfil'}
                onclick={() => fazer('perfil', () => estado.salvarPerfil({ nome: nome.trim(), cor }), 'Perfil salvo.')}>Salvar perfil</button>
      </div>
    </div>
    {#each ['foto', 'perfil'] as s}
      {#if msgs[s]?.ok}<p class="ok">{msgs[s].ok}</p>{/if}
      {#if msgs[s]?.erro}<p class="erro">{msgs[s].erro}</p>{/if}
    {/each}
  </section>

  <!-- E-MAIL -->
  <section class="painel">
    <h2>E-mail</h2>
    {#if perfil?.email && !editandoEmail}
      <p><strong>{perfil.email}</strong>
        {#if perfil.emailConfirmado}<span class="selo ok-selo">confirmado</span>{:else}<span class="selo">não confirmado</span>{/if}</p>
      {#if !perfil.emailConfirmado && naNuvem}
        <p class="mudo pequeno">Mandamos um link para esse e-mail. Clique nele e depois volte aqui.</p>
        <div class="linha">
          <button class="primario" disabled={ocupado === 'email'} onclick={() => fazer('email', async () => {
            await estado.confirmarEmail('')
            msgs.email = estado.perfil?.emailConfirmado ? { ok: 'E-mail confirmado.' } : { erro: 'Ainda não aparece como confirmado. Clique no link do e-mail e tente de novo.' }
          })}>Já confirmei</button>
          <button class="sutil" onclick={() => fazer('email', () => estado.reenviarCodigo(), 'Link enviado. Confira também a caixa de spam.')}>Mandar outro link</button>
        </div>
      {:else if !perfil.emailConfirmado && perfil.emailDisponivel}
        <form class="linha" onsubmit={(e) => { e.preventDefault(); fazer('email', async () => { await estado.confirmarEmail(codigo); codigo = '' }, 'E-mail confirmado.') }}>
          <input bind:value={codigo} placeholder="Código de 6 números" inputmode="numeric" maxlength="6" autocomplete="one-time-code" aria-label="Código de confirmação" class="codigo" />
          <button class="primario" disabled={ocupado === 'email'}>Confirmar</button>
          <button type="button" class="sutil" onclick={() => fazer('email', () => estado.reenviarCodigo(), 'Código enviado. Confira também a caixa de spam.')}>Mandar outro código</button>
        </form>
      {/if}
      <button class="sutil" onclick={() => { editandoEmail = true; novoEmail = perfil?.email ?? '' }}>{naNuvem ? 'Trocar e-mail' : 'Trocar ou remover e-mail'}</button>
    {:else}
      <p class="mudo pequeno">
        {naNuvem
          ? 'O e-mail novo só passa a valer depois que você clicar no link que vamos mandar para ele. Até lá, continue entrando com o atual.'
          : perfil?.emailDisponivel
          ? 'Com um e-mail confirmado, você recupera a senha se esquecer.'
          : 'Este servidor não envia e-mails: o e-mail fica guardado, mas não dá para confirmar nem recuperar a senha por ele. A administração do servidor pode redefinir sua senha.'}
      </p>
      <form class="grade-form" onsubmit={(e) => { e.preventDefault(); fazer('email', async () => { await estado.mudarEmail(novoEmail, senhaEmail); senhaEmail = ''; editandoEmail = false },
        naNuvem ? 'Mandamos um link para o e-mail novo. Clique nele para a troca valer.'
        : novoEmail.trim() ? (perfil?.emailDisponivel ? 'E-mail salvo. Mandamos um código para confirmar.' : 'E-mail salvo.') : 'E-mail removido.') }}>
        <label class="campo"><span>{naNuvem ? 'E-mail novo' : 'E-mail (deixe vazio para remover)'}</span><input type="email" bind:value={novoEmail} required={naNuvem} autocomplete="email" /></label>
        <label class="campo"><span>Sua senha atual</span><input type="password" bind:value={senhaEmail} required autocomplete="current-password" /></label>
        <div class="linha">
          <button class="primario" disabled={ocupado === 'email'}>{naNuvem ? 'Trocar e-mail' : 'Salvar e-mail'}</button>
          {#if editandoEmail}<button type="button" class="sutil" onclick={() => (editandoEmail = false)}>Cancelar</button>{/if}
        </div>
      </form>
    {/if}
    {#if msgs.email?.ok}<p class="ok">{msgs.email.ok}</p>{/if}
    {#if msgs.email?.erro}<p class="erro">{msgs.email.erro}</p>{/if}
  </section>

  <!-- SENHA -->
  <section class="painel">
    <h2>Senha</h2>
    <form class="grade-form" onsubmit={(e) => {
      e.preventDefault()
      if (senhaNova !== senhaRepetida) { msgs.senha = { erro: 'As duas senhas novas não são iguais.' }; return }
      fazer('senha', async () => { await estado.mudarSenha(senhaAtual, senhaNova); senhaAtual = senhaNova = senhaRepetida = ''; if (!naNuvem) carregarSessoes() },
        'Senha alterada. Os outros aparelhos vão pedir para entrar de novo.')
    }}>
      <label class="campo"><span>Senha atual</span><input type="password" bind:value={senhaAtual} required autocomplete="current-password" /></label>
      <label class="campo"><span>Senha nova</span><input type="password" bind:value={senhaNova} required minlength="6" autocomplete="new-password" /></label>
      <label class="campo"><span>Repita a senha nova</span><input type="password" bind:value={senhaRepetida} required minlength="6" autocomplete="new-password" /></label>
      <div><button class="primario" disabled={ocupado === 'senha'}>Alterar senha</button></div>
    </form>
    {#if msgs.senha?.ok}<p class="ok">{msgs.senha.ok}</p>{/if}
    {#if msgs.senha?.erro}<p class="erro">{msgs.senha.erro}</p>{/if}
  </section>

  <!-- SINCRONIZAÇÃO -->
  <section class="painel">
    <h2>Sincronização</h2>
    <p class="estado est-{estado.status}">
      {#if estado.status === 'sincronizando'}Sincronizando…
      {:else if estado.status === 'ok'}Tudo sincronizado às {hora(estado.ultimaSync)}.
      {:else}{estado.mensagemSync || 'Ainda não sincronizou.'}{/if}
    </p>
    {#if pendentes > 0}<p class="mudo pequeno">{pendentes} mudança{pendentes > 1 ? 's' : ''} esperando para subir.</p>{/if}
    <div class="linha">
      <button onclick={() => estado.sincronizar()} disabled={estado.status === 'sincronizando'}>Sincronizar agora</button>
      {#if estado.status === 'erro' && estado.mensagemSync.includes('Entre')}
        <button class="primario" onclick={() => estado.sair(true)}>Entrar de novo</button>
      {/if}
    </div>
  </section>

  <!-- APARELHOS (o Firebase não lista os aparelhos: na nuvem, mudar a senha desconecta os outros) -->
  {#if !naNuvem}
  <section class="painel">
    <h2>Aparelhos conectados</h2>
    {#if !sessoes.length}<p class="mudo pequeno">Sem conexão com o servidor agora.</p>{/if}
    <ul class="aparelhos">
      {#each sessoes as s (s.id)}
        <li>
          <div>
            <strong>{s.aparelho}</strong>{#if s.atual}<span class="selo ok-selo">este aparelho</span>{/if}
            <p class="pequeno mudo">Último acesso: {quando(s.ultimoUso)} · conectado desde {quando(s.criada)}</p>
          </div>
          {#if !s.atual}
            <button class="sutil" onclick={() => fazer('aparelhos', async () => { await estado.desconectarSessao(s.id); await carregarSessoes() })}>Desconectar</button>
          {/if}
        </li>
      {/each}
    </ul>
    {#if sessoes.filter((s) => !s.atual).length > 1}
      <button onclick={() => fazer('aparelhos', async () => { await estado.sairDosOutros(); await carregarSessoes() }, 'Os outros aparelhos foram desconectados.')}>Desconectar todos os outros</button>
    {/if}
    {#if msgs.aparelhos?.ok}<p class="ok">{msgs.aparelhos.ok}</p>{/if}
    {#if msgs.aparelhos?.erro}<p class="erro">{msgs.aparelhos.erro}</p>{/if}
  </section>
  {/if}

  <!-- DADOS -->
  <section class="painel">
    <h2>Seus dados</h2>
    <p class="mudo pequeno">Baixa um arquivo com a sua conta, as fichas, as mesas de que participa e as suas rolagens.</p>
    <div class="linha">
      <button onclick={() => fazer('dados', async () => {
        const d = await estado.dadosDaConta()
        const onde = await salvarArquivo(`sarp-dados-${conta.usuario}.json`, JSON.stringify(d, null, 2))
        if (onde) msgs.dados = { ok: onde }
      })}>Baixar meus dados</button>
    </div>
    {#if !excluindo}
      <button class="sutil perigo" onclick={() => (excluindo = true)}>Excluir minha conta</button>
    {:else}
      <form class="excluir" onsubmit={(e) => { e.preventDefault(); fazer('dados', async () => { await estado.excluirConta(senhaExcluir); irPara('#/') }) }}>
        <p><strong>Isto apaga a conta, as fichas no servidor e as mesas em que você é mestre (para todos da mesa).</strong>
          As fichas continuam neste aparelho. Não dá para desfazer.</p>
        <label class="campo"><span>Digite sua senha para confirmar</span><input type="password" bind:value={senhaExcluir} required autocomplete="current-password" /></label>
        <div class="linha">
          <button class="perigo" disabled={ocupado === 'dados'}>Excluir conta para sempre</button>
          <button type="button" class="sutil" onclick={() => { excluindo = false; senhaExcluir = '' }}>Cancelar</button>
        </div>
      </form>
    {/if}
    {#if msgs.dados?.ok}<p class="ok">{msgs.dados.ok}</p>{/if}
    {#if msgs.dados?.erro}<p class="erro">{msgs.dados.erro}</p>{/if}
  </section>

  <!-- SAIR -->
  <section class="sair">
    {#if confirmarSair}
      <p>As fichas deste aparelho continuam salvas no servidor. O que fazer com a cópia daqui?</p>
      <div class="linha">
        <button onclick={() => { estado.sair(true); confirmarSair = false }}>Sair e manter as fichas aqui</button>
        <button class="perigo" onclick={() => { estado.sair(false); confirmarSair = false; irPara('#/') }}>Sair e tirar as fichas deste aparelho</button>
        <button class="sutil" onclick={() => (confirmarSair = false)}>Cancelar</button>
      </div>
      {#if pendentes > 0}
        <p class="erro pequeno">Atenção: {pendentes} mudança{pendentes > 1 ? 's ainda não subiram' : ' ainda não subiu'}. Sincronize antes de tirar as fichas daqui.</p>
      {/if}
    {:else}
      <button onclick={() => (confirmarSair = true)}>Sair da conta</button>
    {/if}
  </section>
</div>

<style>
  header { display: flex; align-items: center; gap: 0.75rem; padding: 1rem 0; flex-wrap: wrap; }
  header h1 { flex: 1; }
  .voltar { font-size: 1.3rem; padding: 0.3rem 0.7rem; }
  .admin { font-weight: 700; }
  .secoes { display: grid; gap: 1rem; max-width: 44rem; }
  section { display: grid; gap: 0.7rem; justify-items: start; }
  section > * { max-width: 100%; }
  .perfil { display: flex; gap: 1.25rem; flex-wrap: wrap; width: 100%; }
  .foto { display: grid; gap: 0.6rem; justify-items: center; }
  .foto-acoes { display: grid; gap: 0.25rem; justify-items: center; }
  .campos { display: grid; gap: 0.7rem; flex: 1 1 16rem; justify-items: start; }
  .campos .campo { width: 100%; }
  .cores { display: flex; flex-wrap: wrap; gap: 0.4rem; align-items: center; }
  .cor { width: 2rem; height: 2rem; min-height: 0; padding: 0; border-radius: 50%; background: var(--c); border: 2px solid #fff; box-shadow: 0 0 0 1px var(--linha); }
  .cor.sel { box-shadow: 0 0 0 3px var(--tinta); }
  .cor.livre { position: relative; overflow: hidden; cursor: pointer; background: conic-gradient(#9b2c2c, #e3b23c, #5f9e5c, #3b6ea8, #7b4fa6, #9b2c2c); }
  .cor.livre input { position: absolute; inset: 0; opacity: 0; cursor: pointer; width: 100%; height: 100%; min-height: 0; }
  .grade-form { display: grid; gap: 0.7rem; width: min(100%, 26rem); }
  .linha { display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center; }
  .linha input { width: 12rem; }
  .codigo { font-weight: 700; letter-spacing: 0.2em; }
  .selo { margin-left: 0.5rem; font-size: 0.8rem; padding: 0.1rem 0.45rem; border-radius: 999px; background: rgba(227, 178, 60, 0.3); }
  .ok-selo { background: rgba(95, 158, 92, 0.2); }
  .aparelhos { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.4rem; width: 100%; }
  .aparelhos li { display: flex; justify-content: space-between; align-items: center; gap: 1rem; padding: 0.5rem 0; border-bottom: 1px solid var(--linha); }
  .excluir { display: grid; gap: 0.7rem; padding: 0.75rem; border: 1px solid var(--perigo); border-radius: var(--raio); width: 100%; }
  .sair { margin-top: 0.5rem; }
  .ok { color: var(--g-moderado); font-weight: 700; }
  .estado { font-weight: 700; }
  .est-ok { color: var(--g-moderado); }
  .est-offline { color: var(--tinta-2); font-weight: 400; }
  .est-erro { color: var(--perigo); }
</style>

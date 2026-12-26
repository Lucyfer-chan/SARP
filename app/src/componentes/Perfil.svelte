<script lang="ts">
  // Perfil de alguém: foto, nome, pronomes, bio, itens em destaque, as mesas em comum e o botão de amizade.
  import { estado, type PerfilPublico } from '../lib/estado.svelte'
  import { aceitarAmizade, amigoPorUsuario, desfazerAmizade, pedirAmizade } from '../lib/amigos.svelte'
  import Avatar from './Avatar.svelte'
  import DestaquesPerfil from './DestaquesPerfil.svelte'

  let { usuario, irPara }: { usuario: string; irPara: (r: string) => void } = $props()

  let perfil = $state<PerfilPublico | null>(null)
  let erro = $state('')
  let aviso = $state('')
  let ocupado = $state(false)

  $effect(() => {
    const u = usuario
    perfil = null; erro = ''; aviso = ''
    if (!estado.conta) return
    estado.perfilDe(u).then((p) => { if (u === usuario) perfil = p }).catch((e) => (erro = (e as Error).message))
  })

  const souEu = $derived(!!estado.conta && estado.conta.usuario.toLowerCase() === usuario.toLowerCase())
  const amizade = $derived(amigoPorUsuario(usuario))
  const mesasEmComum = $derived(estado.mesas.filter((m) => m.membros.some((x) => x.toLowerCase() === usuario.toLowerCase())))

  async function fazer(f: () => Promise<void>, ok: string) {
    ocupado = true; erro = ''; aviso = ''
    try { await f(); aviso = ok } catch (e) { erro = (e as Error).message } finally { ocupado = false }
  }
</script>

<header>
  <button class="sutil voltar" onclick={() => history.length > 1 ? history.back() : irPara('#/')} aria-label="Voltar">←</button>
  <h1>Perfil</h1>
</header>

{#if !estado.conta}
  <div class="painel vazio"><p>Os perfis aparecem para quem tem conta.</p><a class="botao primario" href="#/conta">Entrar ou criar conta</a></div>
{:else if erro && !perfil}
  <p class="erro" role="alert">{erro}</p>
{:else if !perfil}
  <p class="mudo">Carregando…</p>
{:else}
  <section class="painel cartao">
    <Avatar usuario={perfil.usuario} nome={perfil.nome} cor={perfil.cor} versao={perfil.avatar} tamanho={96} />
    <div class="quem">
      <h2>{perfil.nome}</h2>
      <p class="mudo">{perfil.usuario}{#if perfil.pronomes}<span class="pronomes">{` · ${perfil.pronomes}`}</span>{/if}</p>
    </div>
    {#if perfil.bio}<p class="bio">{perfil.bio}</p>{/if}

    <div class="acoes">
      {#if souEu}
        <span class="mudo">Este é você.</span>
        <a class="botao" href="#/conta">Editar o perfil em Minha conta</a>
      {:else if amizade?.estado === 'aceita'}
        <span class="selo">Vocês são amigos</span>
        <a class="botao primario" href="#/amigos/{encodeURIComponent(perfil.usuario)}">Conversar</a>
        <button class="sutil" disabled={ocupado}
                onclick={() => confirm(`Deixar de ser amigo de ${perfil!.usuario}?`) && fazer(() => desfazerAmizade(amizade!.par), 'Vocês não são mais amigos.')}>Deixar de ser amigo</button>
      {:else if amizade && !amizade.enviado}
        <span>{perfil.nome} quer ser seu amigo.</span>
        <button class="primario" disabled={ocupado} onclick={() => fazer(() => aceitarAmizade(amizade!.par), `Agora você e ${perfil!.usuario} são amigos.`)}>Aceitar</button>
        <button class="sutil" disabled={ocupado} onclick={() => fazer(() => desfazerAmizade(amizade!.par), 'Pedido recusado.')}>Recusar</button>
      {:else if amizade}
        <span class="mudo">Pedido de amizade enviado.</span>
        <button class="sutil" disabled={ocupado} onclick={() => fazer(() => desfazerAmizade(amizade!.par), 'Pedido cancelado.')}>Cancelar pedido</button>
      {:else}
        <button class="primario" disabled={ocupado} onclick={() => fazer(() => pedirAmizade(perfil!.usuario), `Pedido enviado para ${perfil!.usuario}.`)}>Adicionar como amigo</button>
      {/if}
    </div>
    {#if erro}<p class="erro pequeno">{erro}</p>{/if}
    {#if aviso}<p class="ok pequeno" aria-live="polite">{aviso}</p>{/if}
  </section>

  {#if perfil.destaques.length}
    <section class="painel">
      <h3>Em destaque</h3>
      <DestaquesPerfil destaques={perfil.destaques} />
    </section>
  {/if}

  {#if !souEu}
    <section class="painel">
      <h3>Mesas em comum</h3>
      {#if mesasEmComum.length}
        <ul class="mesas">
          {#each mesasEmComum as m (m.id)}
            <li><a href="#/mesa/{m.id}">{m.nome}</a> <span class="mudo pequeno">{m.mestre.toLowerCase() === usuario.toLowerCase() ? 'mestre' : 'jogador'}</span></li>
          {/each}
        </ul>
      {:else}
        <p class="mudo pequeno">Nenhuma.</p>
      {/if}
    </section>
  {/if}
{/if}

<style>
  header { display: flex; align-items: center; gap: 0.75rem; padding: 1rem 0; }
  .voltar { font-size: 1.3rem; padding: 0.3rem 0.7rem; }
  .cartao { display: grid; grid-template-columns: auto 1fr; gap: 0.5rem 1.25rem; align-items: center; margin-bottom: 1rem; }
  .quem h2 { margin: 0; }
  .quem p { margin: 0.2rem 0 0; }
  .bio { grid-column: 1 / -1; margin: 0.25rem 0 0; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.5; }
  section.painel + section.painel { margin-top: 1rem; }
  .acoes { grid-column: 1 / -1; display: flex; gap: 0.6rem; align-items: center; flex-wrap: wrap; border-top: 1px solid var(--linha); padding-top: 0.75rem; }
  .cartao > .erro, .cartao > .ok { grid-column: 1 / -1; margin: 0; }
  .selo { font-weight: 700; color: var(--g-moderado); }
  .ok { color: var(--g-moderado); font-weight: 700; }
  .botao { display: inline-flex; align-items: center; padding: 0.45rem 0.9rem; border-radius: var(--raio); border: 1px solid var(--linha);
           text-decoration: none; color: var(--tinta); background: var(--papel); }
  .botao.primario { background: var(--forte); color: var(--sobre-forte); border-color: var(--forte); }
  h3 { margin: 0 0 0.5rem; font-size: 1rem; }
  .mesas { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.3rem; }
  .vazio { display: grid; gap: 0.75rem; justify-items: start; }
</style>

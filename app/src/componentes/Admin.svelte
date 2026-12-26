<script lang="ts">
  // Administração do SARP: uso da nuvem, relatos de problema, denúncias da Oficina, cadastro, convites e contas.
  import { onMount } from 'svelte'
  import { estado, type ConviteCadastro, type UsoNuvem, type UsuarioAdmin } from '../lib/estado.svelte'
  import { copiarTexto } from '../lib/copiar'
  import { relatoEmTexto, relatosAbertos, type Relato } from '../lib/relatos.svelte'
  import type { DenunciaOficina } from '../lib/oficina'

  let { irPara }: { irPara: (rota: string) => void } = $props()

  let usuarios = $state<UsuarioAdmin[]>([])
  let convites = $state<ConviteCadastro[]>([])
  let cadastro = $state<'aberto' | 'convite' | 'fechado'>('aberto')
  let erro = $state('')
  let aviso = $state('')
  let carregou = $state(false)
  let denuncias = $state<DenunciaOficina[]>([])
  let relatos = $state<Relato[]>([])
  let verResolvidos = $state(false)
  const abertos = $derived(relatos.filter((r) => !r.resolvido))
  $effect(() => { if (carregou) relatosAbertos.quantos = abertos.length })
  let uso = $state<UsoNuvem | null>(null)
  const n = (x: number) => x.toLocaleString('pt-BR')
  const mb = (b: number) => (b / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })
  const fracaoCota = $derived(uso ? uso.bytesImagensGuardados / uso.cotaBytes : 0)
  const CONSOLE_USO = 'https://console.firebase.google.com/project/sarp-openproject/firestore/databases/-default-/usage'

  async function carregar() {
    try {
      const [u, c, cfg, d, us, rs] = await Promise.all([estado.admin.usuarios(), estado.admin.convites(), estado.admin.config(),
        estado.oficina.denuncias().catch(() => [] as DenunciaOficina[]), estado.admin.uso().catch(() => null), estado.admin.relatos().catch(() => [] as Relato[])])
      usuarios = u; convites = c; cadastro = cfg.cadastro; denuncias = d; uso = us; relatos = rs
      erro = ''
    } catch (e) { erro = (e as Error).message } finally { carregou = true }
  }
  onMount(carregar)

  async function fazer(acao: () => Promise<unknown>, ok?: string) {
    erro = ''; aviso = ''
    try { await acao(); if (ok) aviso = ok; await carregar() } catch (e) { erro = (e as Error).message }
  }

  // convites
  let diasConvite = $state(7)
  let notaConvite = $state('')
  async function novoConvite() {
    await fazer(async () => {
      const c = await estado.admin.criarConvite(diasConvite, notaConvite)
      notaConvite = ''
      aviso = `Convite criado: ${c.codigo}. Passe o código para a pessoa; ele vale uma vez.`
    })
  }

  // ações por conta
  let aberta = $state<string | null>(null)
  const quando = (t: number | null) => (t ? new Date(t).toLocaleString('pt-BR', { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'nunca')
  const MODOS = [
    ['aberto', 'Aberto', 'Qualquer pessoa cria conta.'],
    ['convite', 'Só com convite', 'Conta nova só com um código gerado aqui.'],
    ['fechado', 'Fechado', 'Ninguém cria conta nova.'],
  ] as const
</script>

<header>
  <button class="sutil voltar" onclick={() => irPara('#/conta')} aria-label="Voltar para Minha conta">←</button>
  <h1>Administração do SARP</h1>
</header>

{#if erro}<p class="erro" role="alert">{erro}</p>{/if}
{#if aviso}<p class="ok" aria-live="polite">{aviso}</p>{/if}

{#if carregou && !erro.includes('administração')}
  <div class="secoes">
    <section class="painel">
      <h2>Uso da nuvem</h2>
      {#if !uso}
        <p class="mudo pequeno">Ainda sem números: eles aparecem depois da primeira manutenção diária (workflow "Manutenção da nuvem", no GitHub).</p>
      {:else}
        <p>Imagens do chat: <strong>{uso.imagens}</strong> ({uso.imagensFixadas} fixadas), uns <strong>{mb(uso.bytesImagensGuardados)} MB</strong>
          de {(uso.cotaBytes / 1024 ** 3).toLocaleString('pt-BR')} GB do plano grátis.</p>
        <meter class="cota" min="0" max="1" low="0.6" high="0.85" optimum="0" value={fracaoCota}
               aria-label="Parte da cota grátis ocupada pelas imagens">{Math.round(fracaoCota * 100)}%</meter>
        <p class="pequeno mudo">As imagens do chat ficam {uso.validadeDias} dias, menos as que o mestre fixa. Na última manutenção saíram
          {uso.apagadasHoje} ({mb(uso.bytesApagadosHoje)} MB).</p>
        <ul class="numeros pequeno">
          <li><strong>{n(uso.contas)}</strong> contas</li>
          <li><strong>{n(uso.fichas)}</strong> fichas</li>
          <li><strong>{n(uso.mesas)}</strong> mesas</li>
          <li><strong>{n(uso.mapas)}</strong> mapas</li>
          <li><strong>{n(uso.mensagens)}</strong> mensagens</li>
          <li><strong>{n(uso.rolagens)}</strong> rolagens</li>
          <li><strong>{n(uso.itensOficina)}</strong> itens na Oficina</li>
        </ul>
        <p class="pequeno mudo">Contado em {quando(uso.atualizado)}. As leituras e gravações do dia (cotas de 50 mil e 20 mil) só aparecem no
          <a href={CONSOLE_USO} target="_blank" rel="noopener">console do Firebase</a>.</p>
      {/if}
    </section>
    <section class="painel">
      <h2>Problemas relatados ({abertos.length})</h2>
      {#if relatos.length > abertos.length}
        <label class="check pequeno"><input type="checkbox" bind:checked={verResolvidos} /> Mostrar os {relatos.length - abertos.length} resolvidos</label>
      {/if}
      {#if !abertos.length && !verResolvidos}
        <p class="mudo pequeno">Nenhum relato esperando.</p>
      {:else}
        <ul class="denuncias">
          {#each verResolvidos ? relatos : abertos as r (r.id)}
            <li>
              <p><strong>{r.usuario}</strong> <span class="mudo pequeno">· {quando(r.quando)} · versão {r.versao}{r.resolvido ? ' · resolvido' : ''}</span></p>
              <blockquote class="relato">{r.texto}</blockquote>
              <p class="pequeno mudo">{r.aparelho} · tela {r.tela}</p>
              {#if r.erros}<details><summary class="pequeno">Erros recentes</summary><pre>{r.erros}</pre></details>{/if}
              <div class="acoes">
                <button onclick={async () => { aviso = (await copiarTexto(relatoEmTexto(r))) ? 'Relato copiado.' : 'Este navegador não deixou copiar.' }}>Copiar</button>
                <button onclick={() => fazer(() => estado.admin.resolverRelato(r.id, !r.resolvido), r.resolvido ? 'Relato reaberto.' : 'Relato resolvido.')}>{r.resolvido ? 'Reabrir' : 'Marcar como resolvido'}</button>
                <button class="sutil" onclick={() => confirm('Apagar este relato?') && fazer(() => estado.admin.apagarRelato(r.id), 'Relato apagado.')}>Apagar</button>
              </div>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
    <section class="painel">
      <h2>Denúncias da Oficina ({denuncias.length})</h2>
      {#if !denuncias.length}
        <p class="mudo pequeno">Nenhuma denúncia aberta.</p>
      {:else}
        <ul class="denuncias">
          {#each denuncias as d (d.id)}
            <li>
              <p><strong>{d.alvo === 'item' ? 'Item' : 'Comentário'}</strong> em
                {#if d.itemId}<a href="#/oficina/item/{d.itemId}">{d.titulo ?? d.itemId}</a>{:else}(apagado){/if}
                <span class="mudo pequeno">· por {d.por} · {quando(d.criada)}</span></p>
              {#if d.comentario}<blockquote>{d.comentario}</blockquote>{/if}
              <p class="pequeno">Motivo: {d.motivo}</p>
              <div class="acoes">
                {#if d.alvo === 'item' && d.itemId}
                  <button onclick={() => fazer(() => estado.oficina.ocultar(d.itemId!, !d.itemOculto, d.motivo), d.itemOculto ? 'Item visível de novo.' : 'Item escondido.')}>
                    {d.itemOculto ? 'Mostrar o item' : 'Esconder o item'}</button>
                {:else if d.itemId}
                  <button onclick={() => fazer(() => estado.oficina.ocultarComentario(d.itemId!, Number(d.alvoId), true), 'Comentário escondido.')}>Esconder o comentário</button>
                {/if}
                <button class="sutil" onclick={() => fazer(() => estado.oficina.resolverDenuncia(d.id), 'Denúncia arquivada.')}>Arquivar sem mudar nada</button>
              </div>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
    <section class="painel">
      <h2>Cadastro de contas</h2>
      <div class="modos" role="radiogroup" aria-label="Cadastro de contas">
        {#each MODOS as [v, rotulo, desc]}
          <label class="modo" class:sel={cadastro === v}>
            <input type="radio" name="cadastro" value={v} checked={cadastro === v}
                   onchange={() => fazer(() => estado.admin.definirCadastro(v), `Cadastro agora: ${rotulo.toLowerCase()}.`)} />
            <span><strong>{rotulo}</strong><span class="pequeno mudo">{desc}</span></span>
          </label>
        {/each}
      </div>
      <p class="pequeno mudo">
        E-mail: pelo Firebase. A confirmação e a senha esquecida vão por link.
      </p>
    </section>

    <section class="painel">
      <h2>Convites de cadastro</h2>
      <form class="linha" onsubmit={(e) => { e.preventDefault(); novoConvite() }}>
        <input bind:value={notaConvite} placeholder="Para quem? (opcional)" maxlength="80" aria-label="Para quem" />
        <label class="dias">vale por
          <select bind:value={diasConvite} aria-label="Validade">
            {#each [1, 3, 7, 30] as d}<option value={d}>{d} dia{d > 1 ? 's' : ''}</option>{/each}
          </select>
        </label>
        <button class="primario">Gerar convite</button>
      </form>
      {#if cadastro !== 'convite'}<p class="pequeno mudo">Os convites só são pedidos com o cadastro em "Só com convite".</p>{/if}
      {#if convites.length}
        <ul class="convites">
          {#each convites as c (c.codigo)}
            {@const vencido = c.expira < Date.now()}
            <li class:usado={c.usado_por || vencido}>
              <strong class="codigo">{c.codigo}</strong>
              <span class="pequeno">{c.nota ?? ''}</span>
              <span class="pequeno mudo">{c.usado_por ? `usado por ${c.usado_por}` : vencido ? 'vencido' : `vale até ${quando(c.expira)}`}</span>
              {#if !c.usado_por && !vencido}
                <button class="sutil pequeno" onclick={async () => { if (await copiarTexto(c.codigo)) aviso = `Código ${c.codigo} copiado.` }}>Copiar</button>
              {/if}
              <button class="sutil pequeno" onclick={() => fazer(() => estado.admin.apagarConvite(c.codigo))}>Apagar</button>
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    <section class="painel">
      <h2>Contas ({usuarios.length})</h2>
      <ul class="contas">
        {#each usuarios as u (u.usuario)}
          <li class:bloqueada={u.bloqueado}>
            <div class="conta-topo">
              <div>
                <strong>{u.nome}</strong> <span class="mudo">({u.usuario})</span>
                {#if u.admin}<span class="selo">admin</span>{/if}
                {#if u.bloqueado}<span class="selo perigo-selo">bloqueada</span>{/if}
                {#if u.eu}<span class="selo">você</span>{/if}
                <p class="pequeno mudo">
                  {u.email ?? 'sem e-mail'} · criada {quando(u.criado)}
                </p>
              </div>
              <button class="sutil" onclick={() => { aberta = aberta === u.usuario ? null : u.usuario }}
                      aria-expanded={aberta === u.usuario}>{aberta === u.usuario ? 'Fechar' : 'Gerenciar'}</button>
            </div>
            {#if aberta === u.usuario}
              <div class="acoes">
                <div class="linha">
                    <button disabled={!u.email} onclick={() => fazer(() => estado.admin.redefinirSenha(u.usuario, ''),
                      `Mandamos para ${u.email} um link para ${u.usuario} criar uma senha nova.`)}>Mandar link de senha nova</button>
                </div>
                {#if !u.eu}
                  <div class="linha">
                    <button onclick={() => fazer(() => estado.admin.bloquear(u.usuario, !u.bloqueado), u.bloqueado ? 'Conta desbloqueada.' : 'Conta bloqueada: ela não usa mais o SARP.')}>
                      {u.bloqueado ? 'Desbloquear' : 'Bloquear'}</button>
                    <button onclick={() => fazer(() => estado.admin.tornarAdmin(u.usuario, !u.admin))}>
                      {u.admin ? 'Tirar administração' : 'Tornar administração'}</button>
                    <span class="pequeno mudo">Para apagar a conta: bloqueie aqui e apague o login no console do Firebase (Authentication).</span>
                  </div>
                {/if}
              </div>
            {/if}
          </li>
        {/each}
      </ul>
    </section>
  </div>
{/if}

<style>
  header { display: flex; align-items: center; gap: 0.75rem; padding: 1rem 0; }
  .voltar { font-size: 1.3rem; padding: 0.3rem 0.7rem; }
  .secoes { display: grid; gap: 1rem; max-width: 52rem; }
  section { display: grid; gap: 0.7rem; }
  .modos { display: grid; grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr)); gap: 0.5rem; }
  .modo { display: flex; gap: 0.6rem; align-items: start; padding: 0.7rem; border: 1px solid var(--linha); border-radius: var(--raio); cursor: pointer; }
  .modo.sel { border-color: var(--tinta); box-shadow: 0 0 0 1px var(--tinta); }
  .modo input { width: 1.1rem; height: 1.1rem; min-height: 0; margin-top: 0.15rem; accent-color: var(--tinta); }
  .modo > span { display: grid; gap: 0.15rem; }
  .linha { display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center; }
  .linha input { width: 14rem; }
  .dias { display: flex; gap: 0.4rem; align-items: center; }
  .dias select { width: auto; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.35rem; }
  .convites li { display: flex; gap: 0.75rem; align-items: center; flex-wrap: wrap; padding: 0.35rem 0; border-bottom: 1px solid var(--linha); }
  .convites li.usado { opacity: 0.55; }
  .convites button { min-height: 1.9rem; padding: 0.1rem 0.5rem; }
  .codigo { letter-spacing: 0.15em; }
  .contas li { border-bottom: 1px solid var(--linha); padding: 0.6rem 0; display: grid; gap: 0.6rem; }
  .contas li.bloqueada strong { text-decoration: line-through; }
  .conta-topo { display: flex; justify-content: space-between; gap: 1rem; align-items: start; }
  .acoes { display: grid; gap: 0.5rem; padding: 0.6rem; background: var(--zebra); border-radius: var(--raio); }
  .selo { margin-left: 0.35rem; font-size: 0.75rem; padding: 0.05rem 0.4rem; border-radius: 999px; background: rgba(59, 110, 168, 0.15); }
  .perigo-selo { background: rgba(155, 44, 44, 0.15); color: var(--perigo); }
  .ok { color: var(--g-moderado); font-weight: 700; margin-bottom: 0.75rem; }
  .erro { margin-bottom: 0.75rem; }
  .denuncias { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.9rem; }
  .denuncias li { border-left: 3px solid var(--perigo); padding-left: 0.7rem; display: grid; gap: 0.3rem; }
  .denuncias p { margin: 0; }
  blockquote { margin: 0; padding: 0.3rem 0.6rem; background: var(--fundo); border-radius: var(--raio); white-space: pre-wrap; }
  .denuncias .acoes { display: flex; gap: 0.4rem; flex-wrap: wrap; }
  .cota { width: 100%; height: 0.9rem; margin: 0.4rem 0; }
  .numeros { list-style: none; padding: 0; margin: 0.6rem 0; display: flex; flex-wrap: wrap; gap: 0.35rem 1rem; }
  .relato { white-space: pre-line; overflow-wrap: anywhere; }
  pre { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 0.82rem; margin: 0.3rem 0; }
</style>

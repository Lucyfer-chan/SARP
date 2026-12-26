<script lang="ts">
  // No cartão da mesa (para o mestre): publicar na vitrine, mudar o anúncio, tirar da vitrine e
  // responder aos pedidos para entrar.
  import { estado, type Mesa, type NovaPublicacao, type PedidoMesa, type Publicacao } from '../lib/estado.svelte'
  import { FREQUENCIA, INGRESSO } from '../lib/vitrine'
  import LinkPerfil from './LinkPerfil.svelte'

  let { mesa }: { mesa: Mesa } = $props()

  let pub = $state<Publicacao | null>(null)
  let pedidos = $state<PedidoMesa[]>([])
  let carregado = $state(false)
  let editando = $state(false)
  let ocupado = $state(false)
  let erro = $state('')
  let aviso = $state('')

  // os sistemas que dá para escolher: os cenários e o Core (não os módulos)
  const sistemas = $derived(estado.sistemas.filter((s) => s.pacote.pacote.tipo !== 'modulo' && !s.erros.length)
    .map((s) => ({ id: s.pacote.pacote.id, nome: s.pacote.pacote.nome })))
  // o sistema mais usado nas fichas desta mesa, para começar o formulário
  const sistemaDasFichas = $derived.by(() => {
    const conta = new Map<string, number>()
    for (const f of estado.fichas) if (f.dados.ficha.mesa === mesa.id) conta.set(f.dados.ficha.sistema, (conta.get(f.dados.ficha.sistema) ?? 0) + 1)
    return [...conta.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
  })

  let form = $state<NovaPublicacao>({ ingresso: 'pedido', sistema: '', sistemaNome: '', descricao: '', inicio: '', frequencia: 'semanal', horario: '' })

  async function carregar() {
    try {
      const [p, ps] = await Promise.all([estado.vitrine.publicacao(mesa.id), estado.vitrine.pedidos(mesa.id)])
      pub = p; pedidos = ps; erro = ''
    } catch (e) { erro = (e as Error).message }
    carregado = true
  }
  $effect(() => { carregar() })

  function abrirForm() {
    form = pub
      ? { ingresso: pub.ingresso, sistema: pub.sistema, sistemaNome: pub.sistemaNome, descricao: pub.descricao, inicio: pub.inicio, frequencia: pub.frequencia, horario: pub.horario }
      : { ...form, sistema: sistemaDasFichas ?? sistemas[0]?.id ?? '' }
    editando = true
  }
  async function fazer(f: () => Promise<unknown>, ok: string) {
    ocupado = true; erro = ''; aviso = ''
    try { await f(); aviso = ok; await carregar() } catch (e) { erro = (e as Error).message } finally { ocupado = false }
  }
  const salvar = () => fazer(async () => {
    const nome = sistemas.find((s) => s.id === form.sistema)?.nome ?? form.sistema
    await estado.vitrine.publicar(mesa.id, { ...form, sistemaNome: nome })
    editando = false
  }, pub ? 'Anúncio atualizado.' : 'Mesa publicada: já aparece em Encontrar mesas.')
  const hoje = new Date().toISOString().slice(0, 10)
</script>

<div class="publicar">
  <div class="linha">
    <h3>Vitrine</h3>
    {#if !carregado}
      <span class="mudo pequeno">…</span>
    {:else if pub}
      <span class="pequeno">Publicada · <strong>{INGRESSO[pub.ingresso].nome}</strong> · {pub.sistemaNome}</span>
      {#if !editando}
        <button class="sutil" onclick={abrirForm}>Editar anúncio</button>
        <button class="sutil" disabled={ocupado} onclick={() => fazer(() => estado.vitrine.despublicar(mesa.id), 'A mesa saiu da vitrine. O código de convite continua valendo.')}>Tirar da vitrine</button>
      {/if}
    {:else}
      <span class="mudo pequeno">Não publicada: só entra quem tem o código.</span>
      {#if !editando}<button onclick={abrirForm}>Publicar na vitrine</button>{/if}
    {/if}
  </div>

  {#if editando}
    <form class="form" onsubmit={(e) => { e.preventDefault(); salvar() }}>
      <fieldset class="ingresso">
        <legend>Como os jogadores entram</legend>
        {#each Object.entries(INGRESSO) as [id, i] (id)}
          <label class="opcao"><input type="radio" name="ingresso-{mesa.id}" value={id} bind:group={form.ingresso} />
            <span><strong>{i.nome}</strong> <span class="mudo pequeno">{i.explica}</span></span></label>
        {/each}
      </fieldset>
      <div class="campos">
        <label class="campo"><span>Sistema</span>
          <select bind:value={form.sistema} required>
            {#each sistemas as s (s.id)}<option value={s.id}>{s.nome}</option>{/each}
          </select></label>
        <label class="campo"><span>Início da campanha</span><input type="date" bind:value={form.inicio} min={pub ? undefined : hoje} /></label>
        <label class="campo"><span>Frequência</span>
          <select bind:value={form.frequencia}>{#each Object.entries(FREQUENCIA) as [id, nome] (id)}<option value={id}>{nome}</option>{/each}</select></label>
        <label class="campo"><span>Dia e horário</span><input bind:value={form.horario} maxlength="60" placeholder="sábados, 20h às 23h" /></label>
      </div>
      <label class="campo"><span>Sobre a mesa</span>
        <textarea bind:value={form.descricao} maxlength="600" rows="3" placeholder="Tom da campanha, o que os personagens fazem, quantos jogadores você procura, se é online…"></textarea>
        <span class="pequeno mudo">{form.descricao.length}/600</span></label>
      <p class="pequeno mudo">O anúncio mostra o nome da mesa e o seu nome. O código de convite não aparece e continua valendo.</p>
      <div class="botoes">
        <button class="primario" disabled={ocupado || !form.sistema}>{pub ? 'Salvar anúncio' : 'Publicar'}</button>
        <button type="button" class="sutil" onclick={() => (editando = false)}>Cancelar</button>
      </div>
    </form>
  {/if}

  {#if pedidos.length}
    <div class="pedidos">
      <h3>Pedidos para entrar ({pedidos.length})</h3>
      <ul>
        {#each pedidos as p (p.uid)}
          <li>
            <div><strong><LinkPerfil usuario={p.usuario} tamanho={22} /></strong> <span class="mudo pequeno">{new Date(p.quando).toLocaleDateString('pt-BR')}</span>
              {#if p.mensagem}<p class="msg">{p.mensagem}</p>{/if}</div>
            <div class="botoes">
              <button class="primario" disabled={ocupado} onclick={() => fazer(() => estado.vitrine.aceitar(mesa.id, p.uid), `${p.usuario} entrou na mesa.`)}>Aceitar</button>
              <button class="sutil" disabled={ocupado} onclick={() => fazer(() => estado.vitrine.recusar(mesa.id, p.uid), `Pedido de ${p.usuario} recusado.`)}>Recusar</button>
            </div>
          </li>
        {/each}
      </ul>
    </div>
  {/if}
  {#if erro}<p class="erro pequeno">{erro}</p>{/if}
  {#if aviso}<p class="ok pequeno" aria-live="polite">{aviso}</p>{/if}
</div>

<style>
  .publicar { display: grid; gap: 0.6rem; padding: 0.6rem 0.8rem; border: 1px solid var(--linha); border-radius: var(--raio); }
  .linha { display: flex; gap: 0.6rem; align-items: center; flex-wrap: wrap; }
  h3 { margin: 0; font-size: 1rem; }
  .form { display: grid; gap: 0.75rem; }
  .ingresso { margin: 0; padding: 0.5rem 0.75rem; border: 1px solid var(--linha); border-radius: var(--raio); display: grid; gap: 0.35rem; }
  .ingresso legend { font-weight: 700; padding: 0 0.3rem; }
  .opcao { display: flex; gap: 0.6rem; align-items: baseline; }
  .opcao input { flex: none; width: auto; min-height: 0; margin: 0; }
  .opcao > span { flex: 1; }
  .form textarea { min-height: 5rem; }
  .campos { display: grid; grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr)); gap: 0.6rem; }
  .botoes { display: flex; gap: 0.5rem; flex-wrap: wrap; }
  .pedidos ul { list-style: none; margin: 0.4rem 0 0; padding: 0; display: grid; gap: 0.5rem; }
  .pedidos li { display: flex; justify-content: space-between; gap: 0.75rem; align-items: start; flex-wrap: wrap;
                padding: 0.5rem 0.6rem; background: var(--zebra); border-radius: var(--raio); }
  .msg { margin: 0.25rem 0 0; white-space: pre-wrap; }
  .ok { color: var(--g-moderado); font-weight: 700; }
</style>

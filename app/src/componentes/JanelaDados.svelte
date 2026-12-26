<script lang="ts">
  // Rolador de dados: um botão fixo no canto de todas as telas abre esta janela. Rola fórmulas
  // (2d6+3, 6d4dl1-1), o d20 por nível na Tabela de Acerto, o local do golpe e os atributos da
  // criação. Dentro de uma mesa, cada rolagem também vai para o chat da mesa (o mestre pode
  // rolar em segredo); numa conversa com um amigo (Amigos), vai para a conversa. A janela não cobre a tela: dá para continuar usando a página por trás.
  import { tick } from 'svelte'
  import { estado } from '../lib/estado.svelte'
  import { amigoPorUsuario, amigos, conversaAberta, enviarMensagem } from '../lib/amigos.svelte'
  import { detalhe, ErroFormula, FORMULA_ATRIBUTO, lerFormula, rolarFormula, rolarTexto, somarDado } from '../lib/dados'
  import { limitarNivel, nomeGrau, rolar, type ModoRolagem } from '../lib/motor/acerto'
  import type { Sistema } from '../lib/motor/tipos'

  let { rota }: { rota: string[] } = $props()

  const FACES = [4, 6, 8, 10, 12, 20, 100]

  interface Registro {
    id: number; quando: number
    titulo: string            // o que foi rolado (fórmula, "d20 na Tabela, nível 45"…)
    valor: string             // o número grande
    grau?: string             // para a cor (graus da Tabela) ou 'local'
    linhas: string[]          // detalhe
    dadosDe?: string[]        // os dados de cada parte, recolhidos (atributos)
    mesa?: string; secreta?: boolean
    /** foi para a conversa com este amigo */
    amigo?: string
  }

  let aberto = $state(false)
  let formula = $state('')
  let erro = $state('')
  let nivel = $state(25)
  let modo = $state<ModoRolagem>('normal')
  let historico = $state<Registro[]>([])
  let paraMesa = $state(true)
  let secreta = $state(false)
  let campoFormula = $state<HTMLInputElement>()
  let botaoAbrir = $state<HTMLButtonElement>()
  let seq = 0

  // ---- contexto: em que mesa e com que sistema ----
  const fichaAberta = $derived(rota[0] === 'ficha' ? estado.fichas.find((f) => f.id === rota[1])?.dados : undefined)
  const mesa = $derived(rota[0] === 'mesa' && rota[1] ? estado.mesas.find((m) => m.id === rota[1]) : undefined)
  /** Minhas fichas nesta mesa (para o nome de quem rola e o sistema). */
  const minhasNaMesa = $derived(mesa ? estado.fichas.filter((f) => f.dados.ficha.mesa === mesa.id).map((f) => f.dados) : [])
  const idSistema = $derived(fichaAberta?.ficha.sistema ?? minhasNaMesa[0]?.ficha.sistema ?? 'sarp-core')
  const sistema = $derived<Sistema | undefined>(estado.sistema(idSistema) ?? estado.sistema('sarp-core'))
  const quem = $derived(
    fichaAberta?.ficha.nome
    || (mesa && !mesa.souMestre && minhasNaMesa.length === 1 ? minhasNaMesa[0].ficha.nome : '')
    || estado.perfil?.nome || estado.conta?.usuario || 'Eu')
  const vaiParaMesa = $derived(!!mesa && !!estado.conta && paraMesa)
  // numa conversa privada (#/amigos/<usuario>), a rolagem vai para a conversa
  const amigo = $derived(!estado.conta ? undefined
    : conversaAberta.par ? amigos.lista.find((a) => a.par === conversaAberta.par)
    : rota[0] === 'amigos' && rota[1] ? amigoPorUsuario(rota[1]) : undefined)
  let paraAmigo = $state(true)
  const vaiParaAmigo = $derived(!!amigo && amigo.estado === 'aceita' && paraAmigo)
  // a conversa pede para abrir a janela (botão Dados dela)
  $effect(() => {
    const abrirDeFora = () => abrir()
    window.addEventListener('sarp:abrir-dados', abrirDeFora)
    return () => window.removeEventListener('sarp:abrir-dados', abrirDeFora)
  })
  $effect(() => { if (!mesa?.souMestre) secreta = false })

  async function abrir() {
    aberto = true
    await tick()
    campoFormula?.focus()
  }
  function fechar() {
    aberto = false
    botaoAbrir?.focus()
  }

  function guardar(r: Omit<Registro, 'id' | 'quando'>) {
    historico = [{ ...r, id: ++seq, quando: Date.now() }, ...historico].slice(0, 30)
  }
  function enviar(r: Parameters<typeof estado.publicarRolagem>[1]) {
    if (vaiParaAmigo && amigo) {
      const { teste, escolhido, personagem, nivel, grau, grauNome, dados, modo, detalhe } = r
      enviarMensagem(amigo.par, { tipo: 'rolagem', rolagem: { teste, escolhido, personagem, nivel, grau, grauNome, dados, modo, detalhe } })
        .catch((e) => (erro = (e as Error).message))
      return { amigo: amigo.nome }
    }
    if (!vaiParaMesa || !mesa) return {}
    estado.publicarRolagem(mesa.id, r, secreta)
    return { mesa: mesa.nome, secreta }
  }

  // ---- fórmulas ----
  function rolarDigitada(e?: Event) {
    e?.preventDefault()
    erro = ''
    let f
    try { f = lerFormula(formula) } catch (x) {
      if (x instanceof ErroFormula) { erro = x.message; return }
      throw x
    }
    const r = rolarFormula(f)
    const det = detalhe(r)
    const env = enviar({ personagem: quem, teste: r.formula, nivel: 0, dados: [], escolhido: r.total,
      grau: 'livre', grauNome: `Total ${r.total}`, modo: 'livre', detalhe: det })
    guardar({ titulo: r.formula, valor: String(r.total), linhas: [det], ...env })
  }
  function dado(faces: number) {
    erro = ''
    formula = somarDado(formula, faces)
    campoFormula?.focus()
  }
  function rolarUm(faces: number) {
    formula = `d${faces}`
    rolarDigitada()
  }

  // ---- d20 na Tabela ----
  function rolarTabela() {
    if (!sistema) return
    const n = limitarNivel(sistema, Number(nivel) || 1)
    nivel = n
    const r = rolar(sistema, n, modo)
    const nome = nomeGrau(sistema, r.grau)
    const titulo = `d20 na Tabela, nível ${n}`
    const linhas = [r.dados.length > 1 ? `${modo === 'vantagem' ? 'Vantagem' : 'Desvantagem'}: rolou ${r.dados.join(' e ')}` : '']
    if (r.grauDoDado) linhas.push(`o dado deu ${nomeGrau(sistema, r.grauDoDado)}; com ${modo} ${modo === 'vantagem' ? 'subiu' : 'desceu'} um grau`)
    const env = enviar({ personagem: quem, teste: 'd20 na Tabela', nivel: n, dados: r.dados, escolhido: r.escolhido,
      grau: r.grau, grauNome: nome, modo })
    guardar({ titulo, valor: String(r.escolhido), grau: r.grau, linhas: [nome, ...linhas].filter(Boolean), ...env })
  }

  // ---- atalhos ----
  const anatomia = $derived(sistema?.anatomias?.[0])
  function rolarLocal() {
    const faces = Number((anatomia?.dado_localizacao ?? 'd6').replace(/^d/, '')) || 6
    const d = rolarTexto(`d${faces}`).total
    const membro = anatomia?.membros.find((m) => m.localizacao.includes(d))?.nome ?? '?'
    const env = enviar({ personagem: quem, teste: 'Local do golpe', nivel: 0, dados: [d], escolhido: d,
      grau: 'local', grauNome: membro, modo: 'local' })
    guardar({ titulo: `Local do golpe (d${faces})`, valor: String(d), grau: 'local', linhas: [membro], ...env })
  }
  function rolarAtributos() {
    const lista = sistema?.atributos?.length ? sistema.atributos.map((a) => a.sigla || a.nome) : ['1º', '2º', '3º', '4º', '5º', '6º']
    const rs = lista.map((nome) => ({ nome, r: rolarTexto(FORMULA_ATRIBUTO) }))
    const soma = rs.reduce((s, x) => s + x.r.total, 0)
    const resumo = rs.map((x) => `${x.nome} ${x.r.total}`).join(' · ')
    const det = rs.map((x) => `${x.nome}: ${detalhe(x.r)} = ${x.r.total}`)
    const env = enviar({ personagem: quem, teste: 'Atributos (6d4, sem o menor, −1)', nivel: 0, dados: [], escolhido: soma,
      grau: 'livre', grauNome: `Soma ${soma}`, modo: 'livre', detalhe: resumo })
    guardar({ titulo: 'Atributos (6d4, sem o menor, −1)', valor: String(soma), linhas: [resumo], dadosDe: det, ...env })
  }

  const hora = (t: number) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
</script>

{#if !aberto}
  <button class="abrir-dados" bind:this={botaoAbrir} onclick={abrir} aria-haspopup="dialog" title="Rolar dados">
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path d="M12 2 21 7v10l-9 5-9-5V7z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" />
      <path d="M12 2v10m0 0 9-5m-9 5-9-5m9 5v10" fill="none" stroke="currentColor" stroke-width="1.2" opacity=".55" />
    </svg>
    <span>Dados</span>
  </button>
{:else}
  <div class="janela" role="dialog" aria-labelledby="dados-titulo" tabindex="-1"
       onkeydown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); fechar() } }}>
    <div class="topo">
      <h2 id="dados-titulo">Rolar dados</h2>
      <button class="sutil" onclick={fechar} aria-label="Fechar o rolador">✕</button>
    </div>

    {#if amigo && amigo.estado === 'aceita'}
      <div class="mesa">
        <label><input type="checkbox" bind:checked={paraAmigo} /> Mandar para a conversa com <strong>{amigo.nome}</strong></label>
      </div>
    {:else if mesa && estado.conta}
      <div class="mesa">
        <label><input type="checkbox" bind:checked={paraMesa} /> Mandar para o chat de <strong>{mesa.nome}</strong></label>
        {#if mesa.souMestre && paraMesa}
          <label title="Só você vê no chat"><input type="checkbox" bind:checked={secreta} /> Secreta</label>
        {/if}
      </div>
    {/if}

    <section aria-labelledby="dados-livres">
      <h3 id="dados-livres">Dados</h3>
      <div class="faces" role="group" aria-label="Acrescentar um dado à fórmula">
        {#each FACES as f (f)}
          <button onclick={() => dado(f)} ondblclick={() => rolarUm(f)} title="Toque para pôr na fórmula; toque duas vezes para rolar só ele">d{f}</button>
        {/each}
      </div>
      <form class="formula" onsubmit={rolarDigitada}>
        <input bind:this={campoFormula} bind:value={formula} oninput={() => (erro = '')} placeholder="2d6+3"
               aria-label="Fórmula" aria-invalid={!!erro} aria-describedby="dados-ajuda" autocomplete="off" spellcheck="false" />
        {#if formula}<button type="button" class="sutil" onclick={() => { formula = ''; erro = ''; campoFormula?.focus() }} aria-label="Limpar a fórmula">✕</button>{/if}
        <button class="primario" disabled={!formula.trim()}>Rolar</button>
      </form>
      {#if erro}<p class="erro pequeno" role="alert">{erro}</p>{/if}
      <p class="pequeno mudo" id="dados-ajuda">Ex.: <code>2d6+3</code>, <code>d%</code>, <code>4d6dl1</code> (tira o menor), <code>2d20kh1</code> (fica com o maior).</p>
    </section>

    <section aria-labelledby="dados-tabela">
      <h3 id="dados-tabela">d20 na Tabela de Acerto</h3>
      <div class="tabela">
        <label>Nível <input type="number" min="1" max="100" bind:value={nivel} /></label>
        <select bind:value={modo} aria-label="Modo">
          <option value="normal">Normal</option>
          <option value="vantagem">Vantagem</option>
          <option value="desvantagem">Desvantagem</option>
        </select>
        <button class="primario" onclick={rolarTabela} disabled={!sistema}>Rolar d20</button>
      </div>
    </section>

    <section aria-labelledby="dados-atalhos">
      <h3 id="dados-atalhos">Atalhos do SARP</h3>
      <div class="atalhos">
        <button onclick={rolarLocal}>Local do golpe</button>
        <button onclick={rolarAtributos} title="6d4, tira o menor, −1, para cada atributo{sistema?.atributos?.length ? ` de ${sistema.pacote.nome}` : ''}">Atributos da criação</button>
      </div>
    </section>

    <section class="historico" aria-labelledby="dados-historico">
      <div class="cabeca">
        <h3 id="dados-historico">Resultados</h3>
        {#if historico.length}<button class="sutil pequeno" onclick={() => (historico = [])}>Limpar</button>{/if}
      </div>
      {#if !historico.length}
        <p class="pequeno mudo">{vaiParaAmigo ? 'As rolagens também aparecem na conversa.' : mesa && estado.conta && paraMesa ? 'As rolagens também aparecem no chat da mesa.' : 'As rolagens aparecem aqui.'}</p>
      {/if}
      <ol aria-live="polite">
        {#each historico as h (h.id)}
          <li>
            <span class="valor g-{h.grau ?? 'livre'}">{h.valor}</span>
            <span class="texto">
              <strong>{h.titulo}</strong>
              {#each h.linhas as l, i (i)}<span class="pequeno" class:mudo={i > 0}>{l}</span>{/each}
              {#if h.dadosDe}<details class="pequeno mudo"><summary>ver os dados</summary>{#each h.dadosDe as l, i (i)}<div>{l}</div>{/each}</details>{/if}
              <span class="pequeno mudo">{hora(h.quando)}{h.mesa ? ` · no chat de ${h.mesa}` : ''}{h.amigo ? ` · na conversa com ${h.amigo}` : ''}{h.secreta ? ' · secreta' : ''}</span>
            </span>
          </li>
        {/each}
      </ol>
    </section>
  </div>
{/if}

<style>
  .abrir-dados {
    position: fixed; z-index: 40;
    right: max(1rem, env(safe-area-inset-right)); bottom: max(1rem, env(safe-area-inset-bottom));
    display: inline-flex; align-items: center; gap: 0.45rem; padding: 0.55rem 0.95rem;
    border-radius: 999px; border: 1px solid var(--forte);
    background: var(--forte); color: var(--sobre-forte); font-weight: 600;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.22);
  }
  .abrir-dados:hover { background: var(--forte-hover); }
  .janela {
    position: fixed; z-index: 41;
    right: max(0.75rem, env(safe-area-inset-right)); bottom: max(0.75rem, env(safe-area-inset-bottom));
    width: min(24rem, calc(100vw - 1.5rem)); max-height: min(44rem, calc(100dvh - 1.5rem)); overflow-y: auto;
    background: var(--papel); color: var(--tinta); border: 1px solid var(--linha); border-radius: var(--raio);
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.28); padding: 0.75rem 0.9rem 0.9rem;
    display: grid; gap: 0.8rem; align-content: start;
  }
  .topo { display: flex; align-items: center; justify-content: space-between; }
  h2 { margin: 0; font-size: 1.1rem; }
  h3 { margin: 0 0 0.4rem; font-size: 0.8rem; color: var(--tinta-2); font-weight: 600; }
  section { display: grid; gap: 0.35rem; }
  section > h3 { margin: 0; }
  .mesa { display: flex; flex-wrap: wrap; gap: 0.35rem 1rem; padding: 0.45rem 0.6rem; border-radius: var(--raio); background: var(--hover-sutil); font-size: 0.9rem; }
  .mesa label { display: inline-flex; align-items: center; gap: 0.35rem; }
  .faces { display: grid; grid-template-columns: repeat(7, 1fr); gap: 0.3rem; }
  .faces button { padding: 0.4rem 0; font-weight: 600; font-variant-numeric: tabular-nums; }
  .formula { display: grid; grid-template-columns: 1fr auto auto; gap: 0.35rem; }
  .formula:not(:has(.sutil)) { grid-template-columns: 1fr auto; }
  .formula input { font-family: ui-monospace, monospace; }
  .tabela { display: flex; gap: 0.4rem; align-items: center; flex-wrap: wrap; }
  .tabela label { display: inline-flex; align-items: center; gap: 0.35rem; }
  .tabela input { width: 4.5rem; }
  .tabela select { width: auto; }
  .atalhos { display: flex; gap: 0.4rem; flex-wrap: wrap; }
  .cabeca { display: flex; align-items: center; justify-content: space-between; }
  .historico ol { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.5rem; }
  .historico li { display: grid; grid-template-columns: 3rem 1fr; gap: 0.6rem; align-items: start; }
  .texto { display: grid; gap: 0.1rem; overflow-wrap: anywhere; }
  .valor {
    min-height: 2.4rem; display: grid; place-items: center; border-radius: var(--raio);
    font-weight: 700; font-size: 1.05rem; font-variant-numeric: tabular-nums; color: #fff; background: var(--tinta-2);
  }
  .valor.g-catastrofica { background: var(--g-catastrofica); }
  .valor.g-falha { background: var(--g-falha); color: var(--tinta); }
  .valor.g-parcial { background: var(--g-parcial); color: #1b2430; }
  .valor.g-moderado { background: var(--g-moderado); }
  .valor.g-sucesso { background: var(--g-sucesso); }
  .valor.g-excepcional { background: var(--g-excepcional); }
  .valor.g-critico { background: var(--g-critico); }
  .valor.g-livre, .valor.g-local { background: var(--forte); color: var(--sobre-forte); }
  code { font-size: 0.85em; }
  details summary { cursor: pointer; width: fit-content; }
  @media (prefers-reduced-motion: no-preference) {
    .janela { animation: subir 140ms ease-out; }
    @keyframes subir { from { transform: translateY(8px); opacity: 0; } to { transform: none; opacity: 1; } }
  }
</style>

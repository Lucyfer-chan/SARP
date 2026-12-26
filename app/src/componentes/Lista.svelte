<script lang="ts">
  import Retrato from './Retrato.svelte'
  import AlternarExibicao from './AlternarExibicao.svelte'
  import { exibicao } from '../lib/exibicao.svelte'
  import { estado, lerArquivo, salvarArquivo } from '../lib/estado.svelte'
  import { adiarLembrete, backup, INTERVALO_DIAS, marcarBackup, mostrarLembrete } from '../lib/backupAutomatico.svelte'
  import { ehNativo } from '../lib/plataforma'
  import { calcularOrigem, resumoOrigem } from '../lib/motor/origem'
  import { acharEspecie } from '../lib/motor/ficha'

  let { irPara }: { irPara: (rota: string) => void } = $props()

  // Fichas de exemplo que vêm com o app (pasta fichas/).
  const exemplos = import.meta.glob('../../../fichas/*.yaml', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

  let escolhendo = $state(false)
  let erro = $state('')

  const jogaveis = $derived(estado.sistemas.filter((s) => s.pacote.pacote.tipo !== 'modulo' && s.sistema && !s.erros.length && (s.sistema.atributos?.length ?? 0) > 0))
  const nomeSistema = (id: string) => estado.sistemas.find((s) => s.pacote.pacote.id === id)?.pacote.pacote.nome ?? id
  const data = (t: number) => new Date(t).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })

  // criar com o guia passo a passo (lembra a escolha neste aparelho)
  let comGuia = $state((() => { try { return localStorage.getItem('sarp-criar-com-guia') !== 'nao' } catch { return true } })())
  $effect(() => { try { localStorage.setItem('sarp-criar-com-guia', comGuia ? 'sim' : 'nao') } catch { /* sem armazenamento */ } })
  function criar(sistemaId: string) {
    const id = estado.criarFicha(sistemaId)
    irPara(`#/ficha/${id}/${comGuia ? 'guia-1' : 'personagem'}`)
  }
  async function importar() {
    erro = ''
    const t = await lerArquivo()
    if (!t) return
    try { irPara(`#/ficha/${estado.importarFicha(t)}/personagem`) } catch (e) { erro = (e as Error).message }
  }
  let avisoBackup = $state('')
  async function fazerBackup() {
    erro = ''; avisoBackup = ''
    const b = estado.exportarTudo()
    try {
      avisoBackup = (await salvarArquivo(b.nome, b.texto)) ?? ''
      if (avisoBackup) marcarBackup()
    } catch (e) { erro = (e as Error).message }
  }
  const lembrar = $derived(mostrarLembrete())
  const dataCurta = (t: number) => new Date(t).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })
  async function restaurar() {
    erro = ''; avisoBackup = ''
    const t = await lerArquivo()
    if (!t) return
    try {
      const r = estado.restaurarBackup(t)
      avisoBackup = `Backup restaurado: ${r.fichas} ficha${r.fichas === 1 ? '' : 's'} e ${r.pacotes} pacote${r.pacotes === 1 ? '' : 's'}.`
    } catch (e) { erro = (e as Error).message }
  }
  function especieDe(f: (typeof estado.fichas)[number]) {
    const s = estado.sistema(f.dados.ficha.sistema)
    if (!s) return undefined
    try { return resumoOrigem(calcularOrigem(s, f.dados)) || acharEspecie(s, f.dados)?.nome } catch { return undefined }
  }
</script>

<header>
  <h1>Fichas</h1>
  <div class="acoes">
    <button onclick={importar}>Importar ficha</button>
    <button class="primario" onclick={() => (escolhendo = !escolhendo)} aria-expanded={escolhendo}>Nova ficha</button>
  </div>
</header>

{#if erro}<p class="erro">{erro}</p>{/if}
{#if avisoBackup}<p class="ok">{avisoBackup}</p>{/if}

{#if escolhendo}
  <section class="painel escolha">
    <h2>Em qual sistema?</h2>
    <label class="guia-check"><input type="checkbox" bind:checked={comGuia} />
      Criar com o guia passo a passo <span class="mudo pequeno">(explica cada parte da ficha, com o trecho do livro de regras)</span></label>
    <div class="sistemas">
      {#each jogaveis as s (s.pacote.pacote.id)}
        <button onclick={() => criar(s.pacote.pacote.id)}>
          <strong>{s.pacote.pacote.nome}</strong>
          <span class="mudo pequeno">{s.pacote.pacote.tipo === 'core' ? 'Regras base, sem cenário' : `Cenário · versão ${s.pacote.pacote.versao ?? '?'}`}</span>
        </button>
      {/each}
    </div>
  </section>
{/if}

{#if lembrar}
  <div class="lembrete" role="status">
    <p>Faz tempo que você não faz backup. <span class="mudo">Sem conta, as fichas só existem neste navegador: se ele for limpo, elas somem.</span></p>
    <div class="acoes">
      <button class="primario" onclick={fazerBackup}>Fazer backup agora</button>
      <button onclick={() => adiarLembrete()}>Agora não</button>
    </div>
  </div>
{/if}

{#if estado.fichas.length}
  <div class="backup">
    <button class="sutil pequeno" onclick={fazerBackup}>Fazer backup de tudo</button>
    <button class="sutil pequeno" onclick={restaurar}>Restaurar backup</button>
  </div>
  {#if ehNativo}
    <p class="pequeno mudo automatico" class:erro={!!backup.erro}>
      {#if backup.erro}{backup.erro}
      {:else if backup.ultimo && backup.pasta}Backup automático a cada {INTERVALO_DIAS} dias, em {backup.pasta}. O último foi em {dataCurta(backup.ultimo)}.
      {:else}Backup automático a cada {INTERVALO_DIAS} dias, em Documentos/SARP/backups.{/if}
    </p>
  {/if}
{/if}

{#if estado.fichas.length === 0}
  <div class="vazio">
    <p>Nenhuma ficha neste aparelho ainda.</p>
    <p class="mudo">Crie uma com <strong>Nova ficha</strong>, ou traga um arquivo .yaml com <strong>Importar ficha</strong>.</p>
    <button class="sutil" onclick={restaurar}>Restaurar um backup</button>
    {#each Object.values(exemplos) as texto}
      {@const nome = /^\s+nome:\s*["']?(.+?)["']?\s*$/m.exec(texto)?.[1] ?? 'exemplo'}
      {@const sistemaEx = /^\s+sistema:\s*(\S+)/m.exec(texto)?.[1]}
      <button onclick={() => irPara(`#/ficha/${estado.importarFicha(texto)}/atributos`)}>
        Abrir a ficha de exemplo: {nome}{sistemaEx ? ` (${estado.sistemas.find((x) => x.pacote.pacote.id === sistemaEx)?.pacote.pacote.nome ?? sistemaEx})` : ''}</button>
    {/each}
  </div>
{:else}
  {@const grade = exibicao.fichas === 'grade'}
  {@const lado = grade ? 88 : 52}
  <div class="ver">
    <span class="mudo pequeno">{estado.fichas.length === 1 ? '1 ficha' : `${estado.fichas.length} fichas`}</span>
    <AlternarExibicao tela="fichas" />
  </div>
  <ul class:grade>
    {#each estado.fichas as f (f.id)}
      <li>
        <a href="#/ficha/{f.id}/personagem">
          {#if f.dados.ficha.retrato}<span class="lugar-retrato" style:width="{lado}px" style:height="{lado}px" aria-hidden="true"></span>
          {:else}<Retrato src={null} nome={f.dados.ficha.nome} tamanho={lado} />{/if}
          <strong>{f.dados.ficha.nome || 'Sem nome'}</strong>
          <span class="mudo">{[nomeSistema(f.dados.ficha.sistema), especieDe(f)].filter(Boolean).join(' · ')}</span>
          <span class="mudo pequeno data">Editada em {data(f.atualizada)}</span>
        </a>
        <!-- o retrato fica fora do link (um botão dentro de um link não vale): toque abre grande -->
        {#if f.dados.ficha.retrato}
          <span class="retrato-sobre"><Retrato src={f.dados.ficha.retrato} nome={f.dados.ficha.nome} tamanho={lado} ampliar={f.dados.ficha.retrato_original ?? true} /></span>
        {/if}
      </li>
    {/each}
  </ul>
{/if}

<style>
  header { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; padding: 1.25rem 0 1rem; }
  .acoes { display: flex; gap: 0.5rem; }
  .escolha { display: grid; gap: 0.75rem; margin-bottom: 1.25rem; }
  .sistemas { display: grid; grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr)); gap: 0.5rem; }
  .sistemas button { display: grid; gap: 0.15rem; text-align: left; padding: 0.75rem 0.9rem; }
  ul { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.5rem; }
  li a {
    display: grid; grid-template-columns: auto 1fr; column-gap: 1rem; row-gap: 0.1rem; align-items: center;
    padding: 0.85rem 1rem; background: var(--papel); border: 1px solid var(--linha);
    border-radius: var(--raio); color: inherit; text-decoration: none;
    border-left: 6px solid var(--tinta);
  }
  li a:hover { border-color: var(--tinta-2); border-left-color: var(--tinta); }
  li a strong { font-size: 1.15rem; }
  /* a data da última edição fica embaixo, discreta, sem ocupar uma coluna só para ela */
  .data { grid-column: 2; font-size: 0.78rem; margin-top: 0.1rem; }
  li a > :global(.retrato), li a > .lugar-retrato { grid-row: 1 / span 3; grid-column: 1; }
  li { position: relative; }
  .lugar-retrato { width: 52px; height: 52px; }
  .retrato-sobre { position: absolute; left: calc(6px + 1rem); top: 50%; transform: translateY(-50%); display: flex; }
  li a > strong, li a > .mudo { grid-column: 2; }
  .ok { color: var(--g-moderado); font-weight: 700; margin-bottom: 0.75rem; }
  .ver { display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; margin: 0.25rem 0 0.6rem; }
  /* grade: cartões compactos, com o retrato em cima */
  ul.grade { grid-template-columns: repeat(auto-fill, minmax(10.5rem, 1fr)); gap: 0.6rem; }
  ul.grade li a { height: 100%; box-sizing: border-box; grid-template-columns: minmax(0, 1fr); justify-items: center; align-content: start;
                  text-align: center; row-gap: 0.2rem; padding: 0.85rem 0.7rem 0.75rem; border-left-width: 1px; border-top: 5px solid var(--tinta); }
  ul.grade li a:hover { border-top-color: var(--tinta); }
  ul.grade li a > :global(.retrato), ul.grade li a > .lugar-retrato { grid-row: auto; margin-bottom: 0.3rem; }
  ul.grade li a > :global(.retrato), ul.grade li a > .lugar-retrato, ul.grade li a > strong, ul.grade li a > .mudo { grid-column: 1; }
  ul.grade li a strong { font-size: 1.02rem; overflow-wrap: anywhere; }
  ul.grade li a > .mudo:not(.data) { font-size: 0.82rem; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  ul.grade .data { margin-top: auto; padding-top: 0.15rem; }
  ul.grade .retrato-sobre { top: calc(5px + 0.85rem); left: 50%; transform: translateX(-50%); }
  .guia-check { display: flex; gap: 0.5rem; align-items: baseline; flex-wrap: wrap; margin: 0.25rem 0 0.75rem; }
  .backup { display: flex; gap: 0.5rem; justify-content: flex-end; margin-top: 0.5rem; }
  .automatico { text-align: right; margin: 0.25rem 0 0; }
  .lembrete {
    display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: center; justify-content: space-between;
    margin: 0.75rem 0; padding: 0.75rem 1rem; border: 1px solid var(--linha); border-left: 4px solid var(--acento);
    border-radius: var(--raio); background: var(--papel);
  }
  .lembrete .acoes { display: flex; gap: 0.5rem; }
  .vazio { padding: 3rem 0; display: grid; gap: 0.5rem; justify-items: start; }
  .vazio button { margin-top: 0.75rem; }
</style>

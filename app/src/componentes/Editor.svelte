<script lang="ts">
  import { untrack } from 'svelte'
  import { copiarTexto } from '../lib/copiar'
  import { resumoOrigem } from '../lib/motor/origem'
  import { ehNativo } from '../lib/plataforma'
  import { estado, salvarArquivo } from '../lib/estado.svelte'
  import { calcular, type Linha } from '../lib/motor/ficha'
  import type { Ficha } from '../lib/motor/tipos'
  import { acompanharOrigem } from '../lib/motor/comeco'
  import { acertarMembros } from '../lib/motor/membros'
  import { voltaDe } from '../lib/volta'
  import { desfazer as desfazerMelhoria, desistirDoCritico, impedeSubir, pedirCritico, registrar as registrarMelhoria } from '../lib/motor/evolucao'
  import AbaCombate from './AbaCombate.svelte'
  import AbaEvolucao from './AbaEvolucao.svelte'
  import AbaItens from './AbaItens.svelte'
  import AbaPersonagem from './AbaPersonagem.svelte'
  import Rolador from './Rolador.svelte'
  import type { AlvoRolagem } from '../lib/motor/acerto'
  import Penalidades from './Penalidades.svelte'
  import TabelaTestes from './TabelaTestes.svelte'
  import TrechoLivro from './TrechoLivro.svelte'
  import Verbete from './Verbete.svelte'
  import { emHtml } from '../lib/novidades.svelte'
  import { PASSOS, passoDaRota, pendencias } from '../lib/guia'

  // Sem "mesa": a ficha deste aparelho. Com "mesa": a ficha de um jogador, aberta pelo Mestre da
  // mesa; as mudanças vão direto para a ficha do jogador (o app dele avisa).
  let { id, aba, irPara, mesa: daMesa }: {
    id: string; aba: string; irPara: (rota: string) => void; mesa?: { id: string; dono: string }
  } = $props()

  const TODAS = [
    ['personagem', 'Personagem'], ['atributos', 'Atributos'], ['pericias', 'Perícias'],
    ['combate', 'Combate'], ['itens', 'Itens'], ['evolucao', 'Evolução'], ['notas', 'Notas'],
  ] as const
  const GRUPOS: Record<string, string> = {
    combate: 'Combate', fisica: 'Físicas', tecnica: 'Técnicas', natureza: 'Natureza',
    social: 'Sociais', saber: 'Saber', magia: 'Magia',
  }

  const salva = $derived(daMesa ? undefined : estado.fichas.find((f) => f.id === id))

  // ---- ficha de um jogador, aberta pelo Mestre ----
  let remota = $state<{ atualizada: number; dados: Ficha } | null>(null)
  let base = $state<Ficha | null>(null)          // a versão em que as mudanças em curso se baseiam
  let rascunho = $state<Ficha | null>(null)      // mudado aqui, ainda não gravado
  let estadoRemoto = $state<'carregando' | 'pronta' | 'sumiu' | 'erro'>('carregando')
  let gravando = $state(false)
  let erroRemoto = $state('')
  let timerGravar: ReturnType<typeof setTimeout> | undefined
  async function buscarRemota() {
    if (!daMesa) return
    try {
      const f = await estado.fichaDaMesa(daMesa.id, daMesa.dono, id)
      if (!f) { estadoRemoto = 'sumiu'; return }
      // sem mudança em curso, a versão da nuvem (mudada pelo jogador, por exemplo) entra
      if (!rascunho && !gravando && (!remota || f.atualizada > remota.atualizada)) {
        remota = { atualizada: f.atualizada, dados: f.dados }
        base = f.dados
      }
      estadoRemoto = 'pronta'
    } catch (e) { erroRemoto = (e as Error).message; if (!remota) estadoRemoto = 'erro' }
  }
  async function gravarRemota() {
    if (!daMesa || !rascunho || gravando) return
    const enviando = rascunho
    gravando = true; erroRemoto = ''
    try {
      const r = await estado.gravarFichaDaMesa(daMesa.id, daMesa.dono, id, $state.snapshot(enviando) as Ficha, $state.snapshot(base ?? enviando) as Ficha)
      remota = { atualizada: r.atualizada, dados: r.dados }
      base = r.dados
      if (rascunho === enviando) rascunho = null       // nada mudou enquanto gravava
    } catch (e) { erroRemoto = `Não gravou: ${(e as Error).message}` }
    gravando = false
    if (rascunho) agendarGravar()
  }
  function agendarGravar() { clearTimeout(timerGravar); timerGravar = setTimeout(gravarRemota, 700) }
  $effect(() => {
    if (!daMesa) return
    untrack(() => buscarRemota())     // sem isto, o efeito voltaria a cada mudança do que ela lê
    const t = setInterval(buscarRemota, 3000)
    return () => { clearInterval(t); clearTimeout(timerGravar); if (rascunho) gravarRemota() }
  })

  const ficha = $derived(daMesa ? (rascunho ?? remota?.dados) : salva?.dados)
  // a ficha aberta a partir da mesa (um NPC, a do próprio jogador) volta para a mesa
  const voltarPara = $derived(daMesa ? `#/mesa/${daMesa.id}` : voltaDe(`#/ficha/${id}`, '#/'))
  const voltaAMesa = $derived(voltarPara.startsWith('#/mesa/'))
  const rotaAba = (k: string) => daMesa ? `#/mesa/${daMesa.id}/ficha/${encodeURIComponent(daMesa.dono)}/${encodeURIComponent(id)}/${k}` : `#/ficha/${id}/${k}`
  const avisoMestre = $derived(daMesa ? null : estado.avisoDoMestre(id))
  const dataHora = (t: number) => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
  const sistema = $derived(ficha ? estado.sistema(ficha.ficha.sistema) : undefined)
  const ABAS = $derived(TODAS.filter(([k]) => k !== 'evolucao' || !!sistema?.evolucao || !!ficha?.evolucao?.length))
  const calc = $derived(ficha && sistema ? calcular(sistema, ficha) : undefined)
  // guia de criação (#/ficha/<id>/guia-<n>): mostra uma aba por passo, com o que fazer e o livro
  const nPasso = $derived(daMesa ? null : passoDaRota(aba))
  const passo = $derived(nPasso ? PASSOS[nPasso - 1] : null)
  const faltaNoPasso = $derived(passo && ficha && sistema && calc ? pendencias(passo.id, sistema, ficha, calc) : [])
  const abaAtual = $derived(passo ? passo.aba : ABAS.some(([k]) => k === aba) ? aba : 'personagem')

  let alvo = $state<AlvoRolagem | null>(null)
  // a regra de um nome (perícia, atributo, traço, condição), aberta numa janela com o livro
  let regra = $state<{ nome: string; descricao?: string } | null>(null)
  const verRegra = (nome: string, descricao?: string) => (regra = { nome, descricao })
  let confirmarApagar = $state(false)

  function mudar(fn: (f: Ficha) => void) {
    if (!ficha) return
    const copia = $state.snapshot(ficha) as Ficha
    fn(copia)
    if (sistema) { acompanharOrigem(sistema, ficha, copia); acertarMembros(sistema, ficha, copia) }
    if (daMesa) { rascunho = copia; agendarGravar() }
    else estado.atualizarFicha(id, copia)
  }
  const substituir = (f: Ficha) => {
    if (daMesa) { rascunho = $state.snapshot(f) as Ficha; agendarGravar() }
    else estado.atualizarFicha(id, $state.snapshot(f) as Ficha)
  }

  /** O campo "Bônus" mostra a soma de todos os bônus; editar ajusta o bônus "ficha". */
  function mudarBonus(alvoId: string, valor: number) {
    mudar((f) => {
      const lista = (f.bonus ??= [])
      const outros = lista.filter((b) => b.alvo === alvoId && b.origem !== 'ficha').reduce((a, b) => a + b.valor, 0)
      f.bonus = lista.filter((b) => !(b.alvo === alvoId && b.origem === 'ficha'))
      if (valor - outros !== 0) f.bonus.push({ alvo: alvoId, valor: valor - outros, origem: 'ficha' })
    })
  }
  const rolarLinha = (l: Linha, tipo: 'pericia' | 'atributo') => (alvo = { nome: l.nome, nivel: l.total, evolui: { tipo, id: l.id } })

  // Ficha numa mesa (e conectada): as rolagens vão para o histórico da mesa.
  const mesaDaFicha = $derived(estado.conta && (daMesa?.id ?? ficha?.ficha.mesa) ? estado.mesas.find((m) => m.id === (daMesa?.id ?? ficha?.ficha.mesa)) : undefined)
  const souMestreDaMesa = $derived(!!mesaDaFicha?.souMestre)
  function publicar(r: { dados: number[]; escolhido: number; grau: string }, info: { modo: string; secreta: boolean; grauNome: string; dano?: string }) {
    if (!mesaDaFicha || !ficha || !alvo) return
    estado.publicarRolagem(mesaDaFicha.id, {
      personagem: ficha.ficha.nome, teste: alvo.nome, nivel: alvo.nivel, dados: r.dados, escolhido: r.escolhido,
      grau: r.grau, grauNome: info.grauNome, modo: info.modo, ...(info.dano ? { dano: info.dano } : {}),
    }, info.secreta)
  }

  const gruposPericias = $derived.by(() => {
    if (!calc || !sistema) return []
    const ordem: string[] = []
    const mapa = new Map<string, Linha[]>()
    for (const p of sistema.pericias) {
      if (!mapa.has(p.grupo)) { mapa.set(p.grupo, []); ordem.push(p.grupo) }
      mapa.get(p.grupo)!.push(calc.pericias.find((l) => l.id === p.id)!)
    }
    return ordem.map((g) => ({ grupo: GRUPOS[g] ?? g, linhas: mapa.get(g)! }))
  })

  // ---- ficha em PDF, para imprimir ----
  let pdfAberto = $state(false)
  let comDescricoes = $state(true)
  let fazendoPdf = $state(false)
  let avisoPdf = $state('')
  async function baixarPdf() {
    if (!ficha || !sistema || !calc) return
    fazendoPdf = true; avisoPdf = ''
    try {
      const [{ gerarFichaPdf }, { emJpeg }, { salvarPdf }] = await Promise.all([import('../lib/fichaPdf'), import('../lib/imagem'), import('../lib/plataforma')])
      const copia = $state.snapshot(ficha) as Ficha
      const retrato = copia.ficha.retrato ? await emJpeg(copia.ficha.retrato) : null
      const dados = await gerarFichaPdf(sistema, copia, calcular(sistema, copia), { retrato, descricoes: comDescricoes,
        jogador: daMesa ? daMesa.dono : estado.perfil?.nome ?? estado.conta?.usuario })
      const nome = (copia.ficha.nome.trim() || 'ficha').replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'ficha'
      avisoPdf = (await salvarPdf(`${nome}.pdf`, dados)) ?? ''
    } catch (e) { avisoPdf = `Não deu para fazer o PDF: ${(e as Error).message}` } finally { fazendoPdf = false }
  }

  // Exportar mostra o YAML com "Baixar" e "Copiar": alguns lugares bloqueiam downloads.
  let exportado = $state<{ nome: string; texto: string } | null>(null)
  let copiado = $state<boolean | null>(null)
  function exportar() {
    exportado = exportado ? null : estado.exportarFicha(id) ?? null
    copiado = null
  }
  let areaExport = $state<HTMLTextAreaElement>()
  let salvo = $state('')
  async function salvar() {
    if (!exportado) return
    try { salvo = (await salvarArquivo(exportado.nome, exportado.texto)) ?? '' } catch (e) { salvo = `Não foi possível salvar: ${(e as Error).message}` }
  }
  async function copiar() {
    if (!exportado) return
    copiado = await copiarTexto(exportado.texto)
    if (!copiado) areaExport?.select()
  }
</script>

{#if !ficha && daMesa}
  <div class="vazio">
    <p>{estadoRemoto === 'carregando' ? 'Abrindo a ficha…' : estadoRemoto === 'sumiu' ? 'Esta ficha não está mais na mesa.' : erroRemoto || 'Não deu para abrir a ficha.'}</p>
    <button onclick={() => irPara(voltarPara)}>Voltar para a mesa</button>
  </div>
{:else if !ficha}
  <div class="vazio">
    <p>Esta ficha não existe mais neste aparelho.</p>
    <button onclick={() => irPara('#/')}>Voltar para as fichas</button>
  </div>
{:else if !sistema || !calc}
  <div class="vazio">
    <p>Esta ficha usa o sistema <strong>{ficha.ficha.sistema}</strong>, que não está instalado.</p>
    <button onclick={() => irPara('#/sistemas')}>Abrir Sistemas</button>
  </div>
{:else}
  <header>
    <button class="sutil voltar" onclick={() => irPara(voltarPara)} aria-label={voltaAMesa ? 'Voltar para a mesa' : 'Voltar para as fichas'}>←</button>
    <div class="titulo">
      <h1>{ficha.ficha.nome || 'Sem nome'}</h1>
      <p class="mudo pequeno">{[sistema.pacote.nome, resumoOrigem(calc.origem)].filter(Boolean).join(' · ')}{ficha.ficha.tiefling ? ' (Tiefling)' : ''}</p>
    </div>
    {#if daMesa}
      <p class="gravacao pequeno" aria-live="polite">{gravando || rascunho ? 'Salvando…' : erroRemoto ? '' : 'Salvo na ficha do jogador'}</p>
    {:else}
    <div class="acoes">
      {#if estado.conta}<a class="botao" href="#/oficina/publicar/ficha:{id}">{ficha.ficha.publicada ? 'Nova versão na Oficina' : 'Publicar'}</a>{/if}
      <button onclick={exportar} aria-expanded={!!exportado}>Exportar</button>
      <button onclick={() => (pdfAberto = !pdfAberto)} aria-expanded={pdfAberto}>PDF</button>
      {#if confirmarApagar}
        <button class="perigo" onclick={() => { estado.apagarFicha(id); irPara(voltarPara) }}>Confirmar: apagar</button>
        <button class="sutil" onclick={() => (confirmarApagar = false)}>Cancelar</button>
      {:else}
        <button class="perigo" onclick={() => (confirmarApagar = true)}>Apagar</button>
      {/if}
    </div>
    {/if}
  </header>

  {#if daMesa}
    <p class="faixa-mestre">
      <span>Ficha de <strong>{daMesa.dono}</strong>, aberta por você, mestre da mesa. As mudanças vão direto para a ficha do jogador, e o app dele avisa.</span>
    </p>
    {#if erroRemoto}<p class="erro aviso" role="alert">{erroRemoto}</p>{/if}
  {:else if avisoMestre}
    <div class="faixa-mestre" role="status">
      <span>O mestre da mesa mudou esta ficha em {dataHora(avisoMestre)}.</span>
      <button class="sutil" onclick={() => estado.verAvisoDoMestre(id)}>Entendi</button>
    </div>
  {/if}

  {#if passo && nPasso}
    <nav class="passos" aria-label="Passos do guia de criação">
      {#each PASSOS as p, i (p.id)}
        <a href={rotaAba(`guia-${i + 1}`)} aria-current={nPasso === i + 1 ? 'step' : undefined}>
          <span class="num" aria-hidden="true">{i + 1}</span> {p.titulo}</a>
      {/each}
    </nav>
    <section class="guia" aria-labelledby="guia-titulo">
      <div class="guia-texto">
        <h2 id="guia-titulo">Passo {nPasso} de {PASSOS.length}: {passo.titulo}</h2>
        {#each passo.explicacao as t}<p>{t}</p>{/each}
        {#if passo.id !== 'pronto' && passo.id !== 'itens'}
          {#if faltaNoPasso.length}
            <ul class="falta-guia">{#each faltaNoPasso as f}<li>{f}</li>{/each}</ul>
          {:else}
            <p class="ok">Este passo está completo.</p>
          {/if}
        {/if}
      </div>
      <TrechoLivro sistemaId={sistema.pacote.id} tipo={sistema.pacote.tipo} noCenario={passo.noCenario} noManuel={passo.noManuel}
                   titulo="No livro de regras" />
    </section>
  {:else}
  <nav aria-label="Seções da ficha">
    {#each ABAS as [k, rotulo]}
      <a href={rotaAba(k)} aria-current={abaAtual === k ? 'page' : undefined}>{rotulo}</a>
    {/each}
    {#if !daMesa}<a class="abrir-guia" href={rotaAba('guia-1')}>Guia de criação</a>{/if}
  </nav>
  {/if}

  {#if pdfAberto}
    <section class="painel pdf">
      <p>A ficha em A4, para imprimir: os limiares do d20 ao lado de cada teste e espaço para anotar dano e gastos.</p>
      <label class="check"><input type="checkbox" bind:checked={comDescricoes} /> Com as descrições dos traços e poderes (mais páginas)</label>
      <button class="primario" disabled={fazendoPdf} onclick={baixarPdf}>{fazendoPdf ? 'Preparando…' : ehNativo ? 'Salvar PDF' : 'Baixar PDF'}</button>
      {#if avisoPdf}<p class="pequeno" role="status">{avisoPdf}</p>{/if}
    </section>
  {/if}

  {#if exportado}
    <section class="painel exportar">
      <div class="exp-topo">
        <p>Arquivo <strong>{exportado.nome}</strong>, no mesmo formato do <code>sarp.py</code>.</p>
        <div class="acoes">
          <button onclick={salvar}>{ehNativo ? 'Salvar arquivo' : 'Baixar'}</button>
          <button class="primario" onclick={copiar}>{copiado ? 'Copiado' : 'Copiar'}</button>
        </div>
      </div>
      {#if salvo}<p class="pequeno">{salvo}</p>{/if}
      {#if copiado === false}<p class="erro pequeno">Este navegador não deixou copiar. O texto ficou selecionado: copie à mão.</p>{/if}
      <textarea readonly aria-label="Ficha em YAML" bind:this={areaExport}>{exportado.texto}</textarea>
    </section>
  {/if}

  {#if estado.avisoGravacao}<p class="erro aviso">{estado.avisoGravacao}</p>{/if}
  {#each calc.erros as e}<p class="erro aviso">{e}</p>{/each}

  <main>
    {#if abaAtual === 'personagem'}
      <AbaPersonagem {sistema} {ficha} {calc} {mudar} rolar={(a) => (alvo = a)} mesaFixa={!!daMesa} {verRegra} />
    {:else if abaAtual === 'atributos'}
      {@const cr = calc.criacao}
      {#if cr.compra}
        <p class="pontos" class:erro={cr.compra.gastos > cr.compra.pontos}>
          Compra: <strong>{cr.compra.gastos}</strong> de {cr.compra.pontos} pontos
          <span class="mudo">· cada atributo parte de {cr.compra.base}{cr.maximoAtributo !== undefined ? `; máximo ${cr.maximoAtributo} na criação` : ''}</span>
        </p>
      {:else if cr.maximoAtributo !== undefined}
        <p class="pontos mudo">Máximo {cr.maximoAtributo} por atributo na criação.</p>
      {/if}
      <p class="dica mudo">O valor é o que você distribuiu; os bônus da origem somam no total. Toque no total para rolar.</p>
      <Penalidades linhas={calc.atributos} />
      <TabelaTestes {sistema} linhas={calc.atributos}
        mudarEntrada={(sig, v) => mudar((f) => { f.atributos[sig] = v })}
        {mudarBonus} rolar={(l) => rolarLinha(l, 'atributo')} {verRegra} />
    {:else if abaAtual === 'pericias'}
      {@const cr = calc.criacao}
      <p class="pontos" class:erro={cr.periciasGastos > cr.pontosPericias}>
        Pontos: <strong>{cr.periciasGastos}</strong> de {cr.pontosPericias}
        <span class="mudo">· cada perícia parte de {calc.pericias[0] ? calc.pericias[0].valor - calc.pericias[0].entrada : 1}{cr.maximoPericia !== undefined ? `; máximo ${cr.maximoPericia} na criação` : ''}</span>
      </p>
      <Penalidades linhas={calc.pericias} />
      {#each cr.avisos.filter((a) => calc!.pericias.some((p) => a.startsWith(p.nome + ':'))) as a}<p class="erro pequeno">{a}</p>{/each}
      {#each gruposPericias as g (g.grupo)}
        <h2 class="grupo">{g.grupo}</h2>
        <TabelaTestes {sistema} linhas={g.linhas}
          mudarEntrada={(pid, v) => mudar((f) => { (f.pericias ??= {})[pid] = v })}
          {mudarBonus} rolar={(l) => rolarLinha(l, 'pericia')} {verRegra} />
      {/each}
    {:else if abaAtual === 'combate'}
      <AbaCombate {sistema} {ficha} {calc} {mudar} {substituir} rolar={(a) => (alvo = a)} {verRegra}
        publicarLocal={mesaDaFicha ? (d, membro) => estado.publicarRolagem(mesaDaFicha.id, {
          personagem: ficha.ficha.nome, teste: 'Local do golpe', nivel: 0, dados: [d], escolhido: d,
          grau: 'local', grauNome: membro, modo: 'local' }) : undefined} />
    {:else if abaAtual === 'itens'}
      <AbaItens {sistema} {ficha} {calc} {mudar} />
    {:else if abaAtual === 'evolucao'}
      <AbaEvolucao {sistema} {ficha} {calc} {mudar} doMestre={!!daMesa} esperaMestre={!!mesaDaFicha && !souMestreDaMesa} />
    {:else if abaAtual === 'pronto'}
      <section class="pronto">
        {#if faltaNoPasso.length}
          <h2>Ainda falta</h2>
          <ul class="falta-guia">{#each faltaNoPasso as f}<li>{@html emHtml(f)}</li>{/each}</ul>
          <p class="mudo">Volte ao passo de cada item pela barra de passos, lá em cima.</p>
        {:else}
          <h2>{ficha.ficha.nome || 'O personagem'} está pronto</h2>
          <p class="mudo">Tudo o que a criação pede está preenchido. Mostre a ficha ao mestre antes da primeira sessão.</p>
        {/if}
      </section>
    {:else}
      <label class="campo"><span>Anotações</span>
        <textarea value={ficha.anotacoes ?? ''} oninput={(e) => mudar((f) => { f.anotacoes = e.currentTarget.value })}></textarea>
      </label>
    {/if}
  </main>

  {#if passo && nPasso}
    <div class="guia-botoes">
      {#if nPasso > 1}<a class="botao" href={rotaAba(`guia-${nPasso - 1}`)}>Voltar</a>{:else}<span></span>{/if}
      {#if nPasso < PASSOS.length}
        <a class="botao primario" href={rotaAba(`guia-${nPasso + 1}`)}>Próximo: {PASSOS[nPasso].titulo}</a>
      {:else}
        <a class="botao primario" href={rotaAba('personagem')}>Terminar o guia e abrir a ficha</a>
      {/if}
    </div>
  {/if}

  {#if regra}
    <Verbete sistemaId={sistema.pacote.id} tipo={sistema.pacote.tipo} nome={regra.nome} descricao={regra.descricao} fechar={() => (regra = null)} />
  {/if}

  <Rolador {sistema} {alvo} fechar={() => (alvo = null)}
    aoRolar={mesaDaFicha ? publicar : undefined} podeSegredo={souMestreDaMesa}
    critico={sistema.evolucao?.critico_natural ? {
      pontos: sistema.evolucao.critico_natural,
      impede: (e) => (sistema && calc ? impedeSubir(sistema, calc, e.tipo, e.id) : undefined),
      // numa mesa, quem confirma o ponto é o Mestre: o jogador pede, e o Mestre toca no botão
      quem: !mesaDaFicha ? 'jogador' : souMestreDaMesa ? 'mestre' : 'pedir',
      pedir: (e) => {
        let feito: string | undefined
        mudar((f) => { feito = pedirCritico(f, e.tipo, e.id) })
        return feito
      },
      desistir: (id) => mudar((f) => desistirDoCritico(f, id)),
      registrar: (e) => {
        let feita: string | undefined
        mudar((f) => { feita = registrarMelhoria(sistema!, f, { tipo: e.tipo, alvo: e.id, valor: sistema!.evolucao!.critico_natural!, meio: 'critico' }).id })
        return feita
      },
      desfazer: (id) => mudar((f) => { desfazerMelhoria(sistema!, f, id) }),
    } : undefined} />
{/if}

<style>
  header { display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; padding: 1rem 0 0.75rem; }
  .titulo { flex: 1 1 12rem; min-width: 0; }
  .titulo h1 { overflow-wrap: anywhere; }
  .voltar { font-size: 1.3rem; padding: 0.3rem 0.7rem; }
  .acoes { display: flex; gap: 0.5rem; flex-wrap: wrap; }
  nav {
    display: flex; gap: 0.25rem; overflow-x: auto; border-bottom: 1px solid var(--linha);
    margin-bottom: 1.25rem; position: sticky; top: 0; background: var(--fundo); z-index: 5;
    scrollbar-width: none;
  }
  nav a {
    padding: 0.7rem 0.85rem; color: var(--tinta-2); text-decoration: none; white-space: nowrap;
    border-bottom: 3px solid transparent; margin-bottom: -1px;
  }
  nav a:hover { color: var(--tinta); }
  nav a[aria-current='page'] { color: var(--tinta); font-weight: 700; border-bottom-color: var(--tinta); }
  .grupo { margin: 1.5rem 0 0.5rem; }
  .grupo:first-child { margin-top: 0; }
  .dica { margin-bottom: 0.75rem; }
  .pontos { margin: 0 0 0.5rem; }
  .aviso { margin-bottom: 0.75rem; }
  .vazio { padding: 3rem 0; display: grid; gap: 1rem; justify-items: start; }
  main { padding-bottom: 4rem; }
  .pdf { display: grid; gap: 0.6rem; justify-items: start; margin-bottom: 1.25rem; }
  .pdf p { margin: 0; }
  .exportar { display: grid; gap: 0.75rem; margin-bottom: 1.25rem; }
  .exp-topo { display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; flex-wrap: wrap; }
  .exportar textarea { font-family: ui-monospace, monospace; font-size: 0.85rem; min-height: 14rem; }
  .gravacao { margin: 0; color: var(--tinta-2); }
  .faixa-mestre { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; flex-wrap: wrap;
                  margin: 0 0 1rem; padding: 0.6rem 0.8rem; border-radius: var(--raio);
                  background: color-mix(in srgb, var(--acento) 14%, var(--papel)); border: 1px solid color-mix(in srgb, var(--acento) 45%, var(--linha)); }
  .botao { border: 1px solid var(--linha); border-radius: var(--raio); padding: 0.45rem 0.85rem; text-decoration: none;
           color: var(--tinta); background: var(--papel); min-height: 2.5rem; display: inline-flex; align-items: center; }
  .abrir-guia { margin-left: auto; }
  .passos { counter-reset: passo; }
  .passos a { display: inline-flex; align-items: center; gap: 0.4rem; }
  .passos .num { display: inline-grid; place-items: center; width: 1.5rem; height: 1.5rem; border-radius: 50%;
                 border: 1px solid var(--linha); font-size: 0.8rem; }
  .passos a[aria-current='step'] { color: var(--tinta); font-weight: 700; border-bottom-color: var(--tinta); }
  .passos a[aria-current='step'] .num { background: var(--forte); color: var(--sobre-forte); border-color: var(--forte); }
  .guia { display: grid; gap: 1rem; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: start; margin-bottom: 1.5rem;
          padding: 1rem; border: 1px solid var(--linha); border-left: 4px solid var(--acento); border-radius: var(--raio); background: var(--papel); }
  @media (max-width: 760px) { .guia { grid-template-columns: 1fr; } }
  .guia-texto { display: grid; gap: 0.5rem; }
  .guia-texto h2 { margin: 0; }
  .falta-guia { margin: 0.25rem 0 0; padding-left: 1.2rem; color: var(--perigo); }
  .pronto { display: grid; gap: 0.6rem; }
  .guia-botoes { display: flex; justify-content: space-between; gap: 0.75rem; flex-wrap: wrap; margin: 0 0 4rem; }
  .botao.primario { background: var(--forte); color: var(--sobre-forte); border-color: var(--forte); }
</style>

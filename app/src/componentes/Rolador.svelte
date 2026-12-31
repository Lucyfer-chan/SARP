<script lang="ts">
  // Painel de rolagem: mostra o d20, o grau e a régua com o resultado marcado.
  import { untrack } from 'svelte'
  import { alcancaGrau, falhou, nomeGrau, rolar, type AlvoRolagem, type ModoRolagem, type Rolagem } from '../lib/motor/acerto'
  import { danoDoAtaque } from '../lib/motor/ataque'
  import type { Sistema } from '../lib/motor/tipos'
  import Regua from './Regua.svelte'

  let { sistema, alvo, fechar, aoRolar, podeSegredo = false, critico }: {
    sistema: Sistema
    alvo: AlvoRolagem | null
    fechar: () => void
    /** Chamado a cada rolagem (ex.: para mandar ao histórico da mesa). */
    aoRolar?: (r: Rolagem, info: { modo: ModoRolagem; secreta: boolean; grauNome: string; dano?: string }) => void
    /** Mostra a opção de rolagem secreta (só para o mestre). */
    podeSegredo?: boolean
    /** Crítico Natural (20 no d20): quantos pontos dá, por que não dá, e como registrar na ficha (devolve o id da melhoria) e desfazer. */
    critico?: { pontos: number; impede: (e: NonNullable<AlvoRolagem['evolui']>) => string | undefined
                registrar: (e: NonNullable<AlvoRolagem['evolui']>) => string | undefined
                desfazer: (id: string) => void
                /** fora de mesa o ponto entra na hora (jogador); numa mesa, o jogador pede e o mestre confirma */
                quem: 'jogador' | 'mestre' | 'pedir'
                pedir: (e: NonNullable<AlvoRolagem['evolui']>) => string | undefined
                desistir: (id: string) => void }
  } = $props()

  let modo = $state<ModoRolagem>('normal')
  let resultado = $state<Rolagem | null>(null)
  let secreta = $state(false)
  let aplicado = $state(false)   // o resultado já foi usado: não rola de novo
  let extra = $state<Rolagem | null>(null)
  // o Crítico Natural desta rolagem: o id da melhoria (ou do pedido ao mestre), para voltar atrás
  let natural = $state<{ id?: string; impede?: string; desfeito?: boolean } | null>(null)

  // ataque com uma arma: o dano que o grau dá, e o que sobra se o alvo esquivar
  const golpe = $derived(alvo?.dano && resultado ? danoDoAtaque(alvo.dano.porGrau, resultado.grau) : null)
  const fmt = (n: number) => n.toLocaleString('pt-BR')
  const tipoDano = $derived(sistema.tipos_dano.find((t) => t.id === alvo?.dano?.tipo)?.nome.toLowerCase())
  const textoDano = $derived(`${fmt(golpe?.dano ?? 0)} de dano${tipoDano ? ` (${tipoDano})` : ''}`)

  function jogar() {
    if (!alvo) return
    extra = null; natural = null
    resultado = rolar(sistema, alvo.nivel, modo)
    if (critico?.pontos && alvo.evolui && resultado.escolhido === 20) {
      if (critico.quem === 'mestre') natural = { impede: critico.impede(alvo.evolui) }
      else registrarNatural()
    }
    aoRolar?.(resultado, { modo, secreta, grauNome: nomeGrau(sistema, resultado.grau), ...(golpe?.dano ? { dano: textoDano } : {}) })
  }
  function registrarNatural() {
    const e = alvo?.evolui
    if (!e || !critico) return
    const impede = critico.impede(e)
    natural = impede ? { impede } : { id: critico.quem === 'pedir' ? critico.pedir(e) : critico.registrar(e) }
  }
  function desfazerNatural() {
    if (natural?.id) critico?.[critico.quem === 'pedir' ? 'desistir' : 'desfazer'](natural.id)
    natural = { desfeito: true }
  }
  function jogarExtra() {
    if (!alvo?.extra) return
    extra = rolar(sistema, alvo.extra.nivel, 'normal')
    aoRolar?.(extra, { modo: 'normal', secreta, grauNome: nomeGrau(sistema, extra.grau) })
  }
  // Rola uma vez cada vez que o alvo muda. untrack: o resto (modo, aoRolar…) não dispara nova rolagem.
  $effect(() => {
    if (alvo) untrack(() => { resultado = null; aplicado = false; modo = alvo.modo ?? 'normal'; jogar() })
  })
</script>

<svelte:window onkeydown={(e) => { if (e.key === 'Escape' && alvo) fechar() }} />

{#if alvo}
  <div class="fundo" onclick={fechar} aria-hidden="true"></div>
  <div class="folha" role="dialog" aria-modal="true" aria-labelledby="rolagem-titulo">
    <div class="topo">
      <h2 id="rolagem-titulo">{alvo.nome} <span class="mudo">· nível {alvo.nivel}</span></h2>
      <button class="sutil" onclick={fechar} aria-label="Fechar">✕</button>
    </div>
    {#if alvo.aviso}<p class="pequeno">{alvo.aviso}</p>{/if}

    {#if resultado}
      <div class="resultado g-{resultado.grau}" aria-live="polite">
        <span class="d20">{resultado.escolhido}</span>
        <span class="grau">{nomeGrau(sistema, resultado.grau)}</span>
        {#if resultado.dados.length > 1}
          <span class="dados">rolou {resultado.dados.join(' e ')}</span>
        {:else if resultado.grauDoDado}
          <span class="dados">o dado deu {nomeGrau(sistema, resultado.grauDoDado)}; com {modo} {modo === 'vantagem' ? 'subiu' : 'desceu'} um grau</span>
        {/if}
      </div>
      {#if golpe && alvo.dano}
        <div class="golpe" role="status">
          {#if golpe.dano}
            <p><strong class="valor">{fmt(golpe.dano)}</strong> de dano{tipoDano ? ` (${tipoDano})` : ''}{alvo.dano.surpresa ? ', já em dobro pela surpresa' : ''}</p>
            {#if alvo.dano.distancia}<p class="pequeno">Se o tiro alcançou a dificuldade do Mestre.</p>{/if}
            {#if alvo.dano.surpresa}<p class="pequeno">O alvo não reage.</p>
            {:else if golpe.esquiva.length}
              <p class="pequeno">{alvo.dano.distancia ? '' : 'Se o alvo aparar sem igualar o grau, o dano é inteiro. '}Se esquivar sem igualar, sobra a diferença:
                {golpe.esquiva.map((e) => `${nomeGrau(sistema, e.grau)}, ${fmt(e.dano)}`).join('; ')}.</p>
            {/if}
          {:else}<p><strong>Errou.</strong> Sem dano.</p>{/if}
        </div>
      {/if}
      <Regua {sistema} nivel={alvo.nivel} destaque={resultado.escolhido} />
      {#if critico && natural && alvo.evolui}
        <div class="natural" role="status">
          {#if natural.impede}
            <p><strong>Crítico Natural!</strong> Mas não sobe: {natural.impede.charAt(0).toLowerCase() + natural.impede.slice(1)}.</p>
          {:else if critico.quem === 'pedir'}
            <p><strong>Crítico Natural!</strong> {natural.id ? `O +${critico.pontos} espera a confirmação do mestre.` : `Você desistiu do +${critico.pontos}.`}</p>
            {#if natural.id}<button class="sutil" onclick={desfazerNatural}>Desistir do +{critico.pontos}</button>
            {:else}<button onclick={registrarNatural}>Pedir o +{critico.pontos}</button>{/if}
          {:else if natural.id}
            <p><strong>Crítico Natural!</strong> {alvo.evolui.tipo === 'pericia' ? 'A perícia' : 'O atributo'} ganhou +{critico.pontos} na ficha.</p>
            <button class="sutil" onclick={desfazerNatural}>Desfazer o +{critico.pontos}</button>
          {:else}
            <p><strong>Crítico Natural!</strong> {natural.desfeito ? `O +${critico.pontos} foi desfeito.` : `Confirme para somar +${critico.pontos} ${alvo.evolui.tipo === 'pericia' ? 'à perícia' : 'ao atributo'}.`}</p>
            <button onclick={registrarNatural}>{natural.desfeito ? 'Pôr' : 'Confirmar'} +{critico.pontos} na ficha</button>
          {/if}
        </div>
      {/if}
      {#if alvo.aplicar}
        {@const grau = resultado.grau}
        <button class="primario" disabled={aplicado} onclick={() => { aplicado = true; alvo.aplicar?.fazer(grau) }}>{aplicado ? 'Aplicado' : alvo.aplicar.rotulo(grau)}</button>
      {/if}
      {#if alvo.seFalhar && falhou(resultado.grau)}
        <p class="erro"><strong>Falhou.</strong> {alvo.seFalhar}</p>
      {/if}
      {#if alvo.minimo}
        {@const deu = alcancaGrau(resultado.grau, alvo.minimo)}
        <p class="minimo" class:ok={deu}>Exige {nomeGrau(sistema, alvo.minimo)}: {deu ? 'conseguiu' : 'não conseguiu'}.</p>
      {/if}
      {#if alvo.extra}
        <div class="extra">
          {#if extra}
            <p class="g-{extra.grau} extra-res"><strong>{extra.escolhido}</strong> · {alvo.extra.nome}: {nomeGrau(sistema, extra.grau)}</p>
            {#if falhou(extra.grau)}<p class="erro"><strong>Falhou.</strong> {alvo.extra.falha}</p>{/if}
          {:else}
            <p>Agora vem o teste de {alvo.extra.nome} (nível {alvo.extra.nivel}). Se falhar: {alvo.extra.falha}</p>
          {/if}
          <button onclick={jogarExtra}>{extra ? 'Rolar o teste extra de novo' : `Rolar ${alvo.extra.nome}`}</button>
        </div>
      {/if}
    {/if}

    <div class="acoes">
      <div class="modo" role="radiogroup" aria-label="Tipo de rolagem">
        {#each [['desvantagem', 'Desvantagem'], ['normal', 'Normal'], ['vantagem', 'Vantagem']] as [v, rotulo]}
          <button role="radio" aria-checked={modo === v} class:ativo={modo === v} disabled={aplicado}
                  onclick={() => { modo = v as ModoRolagem; jogar() }}>{rotulo}</button>
        {/each}
      </div>
      <button class={alvo.aplicar ? '' : 'primario'} disabled={aplicado} onclick={jogar}>Rolar de novo</button>
    </div>
    {#if podeSegredo}
      <label class="segredo"><input type="checkbox" bind:checked={secreta} /> Rolagem secreta (só o mestre vê no histórico)</label>
    {/if}
    {#if aoRolar}<p class="mudo pequeno">{secreta ? 'Vai para o histórico da mesa como secreta.' : 'Aparece no histórico da mesa.'}</p>{/if}
  </div>
{/if}

<style>
  .fundo { position: fixed; inset: 0; background: rgba(27, 36, 48, 0.4); z-index: 20; }
  .folha {
    position: fixed; z-index: 21; left: 50%; bottom: 0; transform: translateX(-50%);
    width: min(560px, 100%);
    background: var(--papel);
    border-radius: 12px 12px 0 0;
    padding: 1rem 1rem calc(1rem + env(safe-area-inset-bottom));
    display: grid; gap: 1rem;
    animation: sobe 160ms ease-out;
  }
  @media (min-width: 700px) {
    .folha { bottom: auto; top: 20vh; border-radius: 12px; }
  }
  @keyframes sobe { from { transform: translate(-50%, 16px); opacity: 0; } }
  .topo { display: flex; justify-content: space-between; align-items: center; gap: 1rem; }
  .resultado {
    display: grid; grid-template-columns: auto 1fr; align-items: center; column-gap: 1rem;
    padding: 1rem; border-radius: var(--raio); color: #fff;
  }
  .d20 { font-size: 3.5rem; font-weight: 700; line-height: 1; grid-row: span 2; min-width: 2ch; text-align: center; }
  .grau { font-size: 1.4rem; font-weight: 700; }
  .dados { font-size: 0.9rem; opacity: 0.85; }
  .extra-res { padding: 0.4rem 0.6rem; border-radius: var(--raio); color: #fff; }
  .g-catastrofica { background: var(--g-catastrofica); }
  .g-falha { background: var(--g-falha); color: var(--tinta); }
  .g-parcial { background: var(--g-parcial); color: var(--tinta); }
  .g-moderado { background: var(--g-moderado); }
  .g-sucesso { background: var(--g-sucesso); }
  .g-excepcional { background: var(--g-excepcional); }
  .g-critico { background: var(--g-critico); }
  .minimo { margin: 0; font-weight: 600; color: var(--g-catastrofica); }
  .minimo.ok { color: var(--g-sucesso); }
  .extra { display: grid; gap: 0.5rem; padding: 0.75rem; border: 1px solid var(--linha); border-radius: var(--raio); }
  .natural { display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; flex-wrap: wrap; padding: 0.6rem 0.75rem;
             border: 1px solid var(--g-critico); border-radius: var(--raio); }
  .natural p, .golpe p { margin: 0; }
  .golpe { display: grid; gap: 0.25rem; }
  .golpe .valor { font-size: 1.6rem; line-height: 1.1; }
  .extra p { margin: 0; }
  .extra button { justify-self: start; }
  .acoes { display: flex; gap: 0.5rem; flex-wrap: wrap; justify-content: space-between; }
  .modo { display: flex; }
  .segredo { display: flex; gap: 0.5rem; align-items: center; }
  .modo button { border-radius: 0; margin-left: -1px; font-size: 0.9rem; padding: 0.4rem 0.6rem; }
  .modo button:first-child { border-radius: var(--raio) 0 0 var(--raio); }
  .modo button:last-child { border-radius: 0 var(--raio) var(--raio) 0; }
  .modo .ativo { background: var(--forte); color: var(--sobre-forte); border-color: var(--forte); position: relative; }
</style>

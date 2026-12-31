<script lang="ts">
  // Um personagem no painel do mestre: saúde, energia, testes e ações de dano/cura/energia.
  import { aplicarDano, type FichaCalc } from '../lib/motor/ficha'
  import { sortearLocal } from '../lib/motor/membros'
  import { resumoOrigem } from '../lib/motor/origem'
  import type { Sistema } from '../lib/motor/tipos'
  import type { DeltaEstado, FichaDaMesa, Pessoa } from '../lib/estado.svelte'
  import type { AlvoRolagem } from '../lib/motor/acerto'
  import Avatar from './Avatar.svelte'
  import Retrato from './Retrato.svelte'

  let { f, s, c, vez = false, npc = false, dono, rolar, mudarEstado, editar, duplicar, mostrado = false, mostrar, tirar }: {
    f: FichaDaMesa; s: Sistema; c: FichaCalc; vez?: boolean; npc?: boolean; dono?: Pessoa
    rolar: (teste: string, nivel: number, extra?: Partial<AlvoRolagem>) => void
    mudarEstado: (delta: DeltaEstado) => Promise<void>
    editar?: () => void
    duplicar?: () => void
    /** tira a ficha da mesa (ela continua com o dono) */
    tirar?: () => void
    /** NPC: os jogadores veem o nome, o retrato e o estado dele? E como mudar isso. */
    mostrado?: boolean
    mostrar?: (sim: boolean) => Promise<void>
  } = $props()

  let membro = $state('')
  let tipo = $state('')   // tipo de dano: com ele, a armadura absorve (até metade do golpe)
  let valor = $state('')
  let energia = $state('')
  let ocupado = $state(false)
  let erro = $state('')
  let localRolado = $state<number | null>(null)

  async function enviar(delta: DeltaEstado) {
    ocupado = true; erro = ''
    try { await mudarEstado(delta) } catch (e) { erro = (e as Error).message } finally { ocupado = false }
  }
  function dano() {
    const v = parseInt(valor, 10)
    if (!(v > 0) || !membro) return
    // calcula o dano comum e o agravado com as regras do sistema; manda só a diferença
    const antes = f.dados.estado ?? {}
    const depois = aplicarDano(s, f.dados, membro, v, tipo || undefined).estado ?? {}
    const delta: DeltaEstado = { dano: {}, agravado: {} }
    delta.dano![membro] = (depois.dano?.[membro] ?? 0) - (antes.dano?.[membro] ?? 0)
    delta.agravado![membro] = (depois.agravado?.[membro] ?? 0) - (antes.agravado?.[membro] ?? 0)
    const desgaste: Record<string, number> = {}
    for (const [k, x] of Object.entries(depois.desgaste ?? {})) if (x - (antes.desgaste?.[k] ?? 0)) desgaste[k] = x - (antes.desgaste?.[k] ?? 0)
    if (Object.keys(desgaste).length) delta.desgaste = desgaste
    enviar(delta).then(() => { valor = ''; localRolado = null })
  }
  function curar() {
    const v = parseInt(valor, 10)
    if (!(v > 0) || !membro) return
    enviar({ dano: { [membro]: -v } }).then(() => (valor = ''))
  }
  function rolarLocal() {
    if (!c.anatomia) return
    const r = sortearLocal(c)
    localRolado = r.dado
    membro = r.membro?.id ?? membro
  }
  const deImplante = $derived(!!c.saude.find((m) => m.id === membro)?.implante)
  const gastar = (v: number) => enviar({ energia_gasta: v }).then(() => (energia = ''))
</script>

<article class="painel" class:vez>
  <div class="cab">
    <div class="quem-e">
      <Retrato src={f.dados.ficha.retrato ?? null} nome={f.dados.ficha.nome} tamanho={44} ampliar={f.dados.ficha.retrato_original ?? true} />
      <div>
      <h2>{#if editar}<button class="abrir-nome" onclick={editar} title="Abrir a ficha">{f.dados.ficha.nome || 'Sem nome'}</button>{:else}{f.dados.ficha.nome || 'Sem nome'}{/if}</h2>
      <p class="mudo pequeno quem">{#if !npc}<Avatar usuario={f.dono} nome={dono?.nome ?? f.dono} cor={dono?.cor ?? null} versao={dono?.avatar ?? null} tamanho={18} />{/if}{npc ? 'NPC' : dono?.nome ?? f.dono}{resumoOrigem(c.origem) ? ` · ${resumoOrigem(c.origem)}` : ''}{vez ? ' · é a vez dele' : ''}</p>
      </div>
    </div>
    <div class="npc-acoes">
      {#if editar}<button class="sutil pequeno" onclick={editar} title={npc ? undefined : 'Abrir a ficha completa: as mudanças vão para a ficha do jogador'}>{npc ? 'Editar' : 'Abrir ficha'}</button>{/if}
      {#if duplicar}<button class="sutil pequeno" onclick={duplicar}>Duplicar</button>{/if}
      {#if tirar}<button class="sutil pequeno" onclick={tirar} aria-label="Tirar {f.dados.ficha.nome} da mesa">Tirar da mesa</button>{/if}
    </div>
  </div>

  {#if npc && mostrar}
    <label class="check pequeno"><input type="checkbox" checked={mostrado} disabled={ocupado}
        onchange={async (e) => {
          const el = e.currentTarget
          ocupado = true; erro = ''
          try { await mostrar(el.checked) } catch (err) { erro = (err as Error).message; el.checked = mostrado } finally { ocupado = false }
        }} /> Mostrar aos jogadores (nome, retrato e estado)</label>
  {/if}

  <div class="saude">
    {#each c.saude as m (m.id)}
      {@const frac = m.base > 0 ? Math.max(0, m.atual) / m.base : 0}
      <button class="membro" class:ruim={m.estado !== 'ok'} class:sel={membro === m.id}
              onclick={() => (membro = membro === m.id ? '' : m.id)} aria-pressed={membro === m.id}>
        <span class="pequeno">{m.nome}</span>
        <span class="pequeno n">{Math.max(0, m.atual)}/{m.base}</span>
        <span class="barra"><span style="width: {frac * 100}%"></span></span>
      </button>
    {/each}
  </div>

  {#if !membro}<p class="pequeno mudo dica">Toque num membro (ou role o {c.anatomia?.dado_localizacao ?? 'd6'}) para aplicar dano ou cura.</p>{/if}
  {#if c.armaduras.length}
    <label class="pequeno tipo">Tipo de dano
      <select bind:value={tipo} aria-label="Tipo de dano do golpe em {f.dados.ficha.nome}">
        <option value="">Direto (sem armadura)</option>
        {#each s.tipos_dano as t (t.id)}<option value={t.id}>{t.nome}</option>{/each}
      </select>
    </label>
  {/if}
  <div class="acao">
    <button class="sutil pequeno" onclick={rolarLocal} title="Rolar o local do golpe">{c.anatomia?.dado_localizacao ?? 'd6'}{localRolado ? ` = ${localRolado}` : ''}</button>
    <input type="number" inputmode="numeric" min="1" placeholder={membro ? 'Valor' : 'Membro?'} bind:value={valor}
           aria-label="Dano ou cura em {f.dados.ficha.nome}" disabled={!membro}
           onkeydown={(e) => { if (e.key === 'Enter') dano() }} />
    <button onclick={dano} disabled={ocupado || !membro}>Dano</button>
    <button onclick={curar} disabled={ocupado || !membro}
      title={deImplante ? 'Implante não sara: devolve Durabilidade à mão, para corrigir' : undefined}>{deImplante ? 'Devolver' : 'Curar'}</button>
  </div>

  <div class="acao">
    <span class="pequeno">Energia <strong>{Math.round(c.energia.restante)}</strong>/{Math.round(c.energia.maxima)}</span>
    <input type="number" inputmode="numeric" min="1" placeholder="Gastar" bind:value={energia} aria-label="Energia a gastar" />
    <button onclick={() => { const v = parseInt(energia, 10); if (v > 0) gastar(v) }} disabled={ocupado}>Gastar</button>
    <button class="sutil" onclick={() => gastar(-c.energia.porTurno)} disabled={ocupado} title="Recupera a energia de um turno">+{Math.round(c.energia.porTurno)}</button>
  </div>
  {#if c.contadores.length}
    <div class="testes" aria-label="Contadores">
      {#each c.contadores as k (k.contador.id)}
        <span class="pequeno contador" title={k.efeito}>{k.contador.nome} <strong>{k.atual}</strong>{k.estado ? ` (${k.estado}${k.efeito ? `: ${k.efeito}` : ''})` : ''}
          <button class="sutil" disabled={ocupado || k.atual <= k.min} aria-label="Diminuir {k.contador.nome}" onclick={() => enviar({ contadores: { [k.contador.id]: -1 } })}>−</button>
          <button class="sutil" disabled={ocupado || k.atual >= k.max} aria-label="Aumentar {k.contador.nome}" onclick={() => enviar({ contadores: { [k.contador.id]: 1 } })}>+</button>
        </span>
      {/each}
    </div>
  {/if}
  {#if c.testes.length}
    <div class="testes" aria-label="Testes do cenário">
      {#each c.testes as t (t.teste.id)}
        <button onclick={() => rolar(t.teste.nome, t.nivel, { seFalhar: t.textoFalha, aviso: t.teste.descricao })} title={t.teste.descricao}>
          {t.teste.nome} <strong>{t.nivel}</strong></button>
      {/each}
    </div>
  {/if}
  {#if erro}<p class="erro pequeno">{erro}</p>{/if}

  <div class="testes" aria-label="Atributos">
    {#each c.atributos as a (a.id)}
      <button onclick={() => rolar(a.nome, a.total)} title="Rolar {a.nome}"><span class="mudo">{a.id}</span> <strong>{a.total}</strong></button>
    {/each}
  </div>
  {#if c.pericias.some((p) => p.total > 1)}
    <div class="testes pericias" aria-label="Perícias treinadas">
      {#each c.pericias.filter((p) => p.total > 1).sort((x, y) => y.total - x.total) as p (p.id)}
        <button onclick={() => rolar(p.nome, p.total)}>{p.nome} <strong>{p.total}</strong></button>
      {/each}
    </div>
  {/if}
  {#if c.armas.length}
    <p class="pequeno mudo">Armas: {c.armas.map((a) => `${a.item.nome} (${a.base})`).join(', ')}</p>
  {/if}
</article>

<style>
  .quem-e { display: flex; gap: 0.6rem; align-items: center; }
  article { display: grid; gap: 0.7rem; align-content: start; }
  article.vez { border-color: var(--g-parcial); box-shadow: 0 0 0 2px var(--g-parcial); }
  .cab { display: grid; gap: 0.3rem; }
  .npc-acoes { display: flex; gap: 0.25rem; flex-wrap: wrap; margin-left: -0.5rem; }
  .abrir-nome { border: 0; background: none; padding: 0; min-height: 0; font: inherit; color: inherit; text-align: left; cursor: pointer; overflow-wrap: anywhere; }
  .abrir-nome:hover { text-decoration: underline; }
  .quem { display: flex; gap: 0.35rem; align-items: center; }
  .npc-acoes button { min-height: 1.9rem; padding: 0.1rem 0.5rem; }
  .saude { display: grid; grid-template-columns: 1fr 1fr; gap: 0.3rem 0.6rem; }
  .membro {
    display: grid; grid-template-columns: 1fr auto; gap: 0.1rem; text-align: left;
    border: 1px solid transparent; background: none; padding: 0.2rem 0.3rem; min-height: 0;
  }
  .membro.sel { border-color: var(--tinta); background: rgba(27, 36, 48, 0.05); }
  .membro .barra { grid-column: 1 / -1; height: 0.35rem; background: var(--g-falha); border-radius: 2px; overflow: hidden; display: block; }
  .membro .barra span { display: block; height: 100%; background: var(--g-moderado); }
  .membro.ruim .barra span { background: var(--perigo); }
  .membro.ruim .pequeno { color: var(--perigo); }
  .n { text-align: right; }
  .acao { display: grid; grid-template-columns: auto 1fr auto auto; gap: 0.3rem; align-items: center; }
  .acao input { min-height: 2.1rem; padding: 0.2rem 0.45rem; }
  .acao button { min-height: 2.1rem; padding: 0.2rem 0.55rem; }
  button:disabled { opacity: 0.45; cursor: not-allowed; }
  .testes { display: flex; flex-wrap: wrap; gap: 0.3rem; }
  .testes button { min-height: 2rem; padding: 0.15rem 0.5rem; font-size: 0.9rem; }
  .pericias button { background: rgba(27, 36, 48, 0.04); }
  .tipo { display: flex; gap: 0.4rem; align-items: center; }
  .contador { display: inline-flex; gap: 0.25rem; align-items: center; }
  .contador button { min-height: 1.8rem; padding: 0 0.45rem; }
</style>

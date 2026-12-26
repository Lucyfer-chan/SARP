<script lang="ts">
  // Minha conta → Sobre você: pronomes, bio e até três itens em destaque (personagens, mapas,
  // sistemas e módulos), que aparecem no perfil. Um item publicado na Oficina vira link para ela.
  import { estado } from '../lib/estado.svelte'
  import {
    contarCaracteres, MAX_BIO, MAX_DESTAQUES, MAX_PRONOMES, NOME_DESTAQUE, PRONOMES, type Destaque, type TipoDestaque,
  } from '../lib/perfil'
  import { miniatura } from '../lib/imagem'
  import DestaquesPerfil from './DestaquesPerfil.svelte'

  const perfil = $derived(estado.perfil)

  // ---- pronomes: um da lista, nenhum ou personalizado ----
  let escolha = $state('')          // '' = não mostrar; 'outro' = personalizado
  let personalizado = $state('')
  let bio = $state('')
  let destaques = $state<Destaque[]>([])
  let carregado = false
  $effect(() => {
    if (!perfil || carregado) return
    carregado = true
    const p = perfil.pronomes ?? ''
    escolha = !p ? '' : (PRONOMES as readonly string[]).includes(p) ? p : 'outro'
    personalizado = escolha === 'outro' ? p : ''
    bio = perfil.bio ?? ''
    destaques = [...(perfil.destaques ?? [])]
  })
  const pronomes = $derived(escolha === 'outro' ? personalizado.replace(/\s+/g, ' ').trim() : escolha)
  const tamanhoBio = $derived(contarCaracteres(bio.trim()))
  const mudou = $derived(!!perfil && (pronomes !== (perfil.pronomes ?? '') || bio.trim() !== (perfil.bio ?? '')
    || JSON.stringify(destaques) !== JSON.stringify(perfil.destaques ?? [])))
  const podeSalvar = $derived(mudou && tamanhoBio <= MAX_BIO && contarCaracteres(pronomes) <= MAX_PRONOMES && !(escolha === 'outro' && !pronomes))

  let msg = $state<{ ok?: string; erro?: string }>({})
  let salvando = $state(false)
  async function salvar() {
    salvando = true; msg = {}
    try {
      await estado.salvarPerfil({ pronomes, bio, destaques })
      bio = estado.perfil?.bio ?? bio
      msg = { ok: 'Perfil salvo.' }
    } catch (e) { msg = { erro: (e as Error).message } } finally { salvando = false }
  }

  // ---- o que dá para pôr em destaque ----
  type Opcao = Destaque
  let escolhendo = $state(false)
  let mapas = $state<Opcao[] | null>(null)
  let mapasErro = $state('')
  let minhasPublicacoes = $state<Map<string, string>>(new Map())   // pacoteId → item da Oficina

  // a miniatura do retrato de cada ficha (96×96), feita uma vez por retrato
  let miniaturas = $state<Record<string, string | null>>({})
  const feitas = new Map<string, string>()
  $effect(() => {
    for (const f of estado.fichas) {
      const r = f.dados.ficha.retrato
      if (!r) { if (miniaturas[f.id] !== null) miniaturas[f.id] = null; continue }
      if (feitas.get(f.id) === r) continue
      feitas.set(f.id, r)
      miniatura(r).then((m) => { miniaturas[f.id] = m })
    }
  })

  const nomeSistema = (id: string) => estado.sistemas.find((s) => s.pacote.pacote.id === id)?.pacote.pacote.nome ?? id
  const personagens = $derived<Opcao[]>(estado.fichas
    .filter((f) => f.dados.ficha.nome?.trim())
    .map((f) => ({ tipo: 'personagem' as const, titulo: f.dados.ficha.nome.trim(), detalhe: nomeSistema(f.dados.ficha.sistema),
                   origem: `ficha:${f.id}`, oficina: f.dados.ficha.publicada ?? null,
                   imagem: f.id in miniaturas ? miniaturas[f.id] : undefined }))
    .sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR')))
  const pacotes = $derived<Opcao[]>(estado.sistemas.map((s) => ({
    tipo: (s.pacote.pacote.tipo === 'modulo' ? 'modulo' : 'sistema') as TipoDestaque,
    titulo: s.pacote.pacote.nome, detalhe: s.importado ? 'Criação própria' : s.oficina ? 'Da Oficina' : s.mesa ? 'Da mesa' : 'Vem com o app',
    origem: `pacote:${s.pacote.pacote.id}`, oficina: minhasPublicacoes.get(s.pacote.pacote.id) ?? s.oficina ?? null,
  })))
  const grupos = $derived<{ nome: string; itens: Opcao[] | null; erro?: string; vazio: string }[]>([
    { nome: 'Personagens', itens: personagens, vazio: 'Nenhuma ficha com nome ainda.' },
    { nome: 'Mapas', itens: mapas, erro: mapasErro && `Não deu para ler Meus mapas: ${mapasErro}`, vazio: 'Nenhum mapa em Meus mapas.' },
    { nome: 'Sistemas', itens: pacotes.filter((p) => p.tipo === 'sistema'), vazio: 'Nenhum.' },
    { nome: 'Módulos', itens: pacotes.filter((p) => p.tipo === 'modulo'), vazio: 'Nenhum módulo instalado.' },
  ])

  // Busca os mapas de "Meus mapas" e as publicações próprias (para os links da Oficina).
  let buscou = false
  async function buscarFontes() {
    if (buscou) return
    buscou = true
    estado.oficina.listar({ meus: 1, q: '' })
      .then((r) => { minhasPublicacoes = new Map(r.itens.filter((i) => i.pacoteId).map((i) => [i.pacoteId!, i.id])) })
      .catch(() => {})
    try {
      const n = await import('../lib/nuvem/mapa')
      const lugar = await n.lugarPessoal()
      await new Promise<void>((pronto, falhou) => {
        const parar = n.ouvirMapas(lugar, (lista) => {
          mapas = lista.map((m) => ({ tipo: 'mapa' as const, titulo: m.nome, detalhe: `${m.grade.colunas} × ${m.grade.linhas} casas`,
                                      origem: `mapa:${m.id}`, oficina: m.oficina ?? null }))
          setTimeout(() => parar()); pronto()
        }, (m) => { setTimeout(() => parar()); falhou(new Error(m)) })
      })
    } catch (e) { mapas = []; mapasErro = (e as Error).message }
  }
  $effect(() => { if (perfil) void buscarFontes() })

  // Quando as fontes chegam, os destaques acompanham: o link de itens publicados depois de escolhidos
  // e o retrato atual do personagem.
  $effect(() => {
    const todas = [...personagens, ...pacotes, ...(mapas ?? [])]
    const nova = destaques.map((d) => {
      const f = todas.find((o) => o.origem === d.origem)
      if (!f) return d
      let n = d
      if (f.oficina && f.oficina !== d.oficina) n = { ...n, oficina: f.oficina }
      if (f.imagem !== undefined && f.imagem !== (d.imagem ?? null)) n = { ...n, imagem: f.imagem }
      return n
    })
    if (nova.some((d, i) => d !== destaques[i])) destaques = nova
  })

  const escolhido = (o: Opcao) => destaques.some((d) => d.origem === o.origem)
  function adicionar(o: Opcao) {
    if (escolhido(o) || destaques.length >= MAX_DESTAQUES) return
    destaques = [...destaques, { ...o, imagem: o.imagem ?? null }]
    if (destaques.length >= MAX_DESTAQUES) escolhendo = false
  }
  const tirar = (i: number) => (destaques = destaques.filter((_, j) => j !== i))
  function mover(i: number, d: -1 | 1) {
    const l = [...destaques]; [l[i], l[i + d]] = [l[i + d], l[i]]; destaques = l
  }
</script>

<section class="painel">
  <h2>Sobre você</h2>
  <p class="mudo pequeno">Aparece no seu perfil, para quem joga com você. <a href="#/perfil/{encodeURIComponent(estado.conta?.usuario ?? '')}">Ver meu perfil</a></p>

  <div class="campo">
    <label for="pronomes">Pronomes</label>
    <div class="linha">
      <select id="pronomes" bind:value={escolha}>
        <option value="">Não mostrar</option>
        {#each PRONOMES as p}<option value={p}>{p}</option>{/each}
        <option value="outro">Personalizado…</option>
      </select>
      {#if escolha === 'outro'}
        <input bind:value={personalizado} maxlength={MAX_PRONOMES * 2} placeholder="ex.: ile/dile" aria-label="Pronomes personalizados" />
      {/if}
    </div>
    {#if escolha === 'outro' && contarCaracteres(pronomes) > MAX_PRONOMES}<p class="erro pequeno">Até {MAX_PRONOMES} caracteres.</p>{/if}
  </div>

  <div class="campo">
    <label for="bio">Bio</label>
    <textarea id="bio" bind:value={bio} rows="4" placeholder="Conte um pouco: que jogos você curte, quando joga, o que procura numa mesa…"></textarea>
    <span class="contador pequeno" class:passou={tamanhoBio > MAX_BIO} aria-live="polite">{tamanhoBio}/{MAX_BIO}</span>
  </div>

  <div class="campo">
    <span class="rotulo">Em destaque <span class="mudo pequeno">(até {MAX_DESTAQUES})</span></span>
    {#if destaques.length}
      <ol class="escolhidos">
        {#each destaques as d, i (d.origem)}
          <li>
            <span class="tipo pequeno">{NOME_DESTAQUE[d.tipo]}</span>
            <span class="nome"><strong>{d.titulo}</strong>
              {#if d.oficina}<span class="selo pequeno">na Oficina</span>{:else}<span class="mudo pequeno">sem link (não publicado)</span>{/if}</span>
            <span class="botoes">
              <button class="sutil" disabled={i === 0} onclick={() => mover(i, -1)} aria-label="Subir {d.titulo}">↑</button>
              <button class="sutil" disabled={i === destaques.length - 1} onclick={() => mover(i, 1)} aria-label="Descer {d.titulo}">↓</button>
              <button class="sutil" onclick={() => tirar(i)} aria-label="Tirar {d.titulo} dos destaques">Tirar</button>
            </span>
          </li>
        {/each}
      </ol>
    {:else}
      <p class="mudo pequeno">Mostre seus personagens, mapas, sistemas e módulos favoritos. Os publicados na Oficina viram link.</p>
    {/if}
    {#if destaques.length < MAX_DESTAQUES}
      <button onclick={() => (escolhendo = !escolhendo)} aria-expanded={escolhendo}>{escolhendo ? 'Fechar a lista' : 'Adicionar destaque'}</button>
    {/if}
    {#if escolhendo}
      <div class="escolher">
        {#each grupos as g (g.nome)}
          <div class="grupo">
            <h3>{g.nome}</h3>
            {#if g.itens === null}
              <p class="mudo pequeno">Carregando…</p>
            {:else if !g.itens.length}
              <p class="mudo pequeno">{g.erro || g.vazio}</p>
            {:else}
              <ul>
                {#each g.itens as o (o.origem)}
                  <li>
                    <button class="opcao" disabled={escolhido(o)} onclick={() => adicionar(o)}>
                      <span><strong>{o.titulo}</strong> {#if o.detalhe}<span class="mudo pequeno">{o.detalhe}</span>{/if}</span>
                      <span class="pequeno">{escolhido(o) ? 'escolhido' : o.oficina ? 'na Oficina' : ''}</span>
                    </button>
                  </li>
                {/each}
              </ul>
            {/if}
          </div>
        {/each}
      </div>
    {/if}
  </div>

  {#if destaques.length}
    <div class="previa"><span class="mudo pequeno">Como aparece no perfil:</span><DestaquesPerfil {destaques} /></div>
  {/if}

  <button class="primario" disabled={!podeSalvar || salvando} onclick={salvar}>Salvar</button>
  {#if msg.ok}<p class="ok">{msg.ok}</p>{/if}
  {#if msg.erro}<p class="erro">{msg.erro}</p>{/if}
</section>

<style>
  h2 { margin-top: 0; }
  .campo { display: grid; gap: 0.35rem; margin: 0.9rem 0; position: relative; }
  .campo > label, .rotulo { font-weight: 600; font-size: 0.92rem; }
  .linha { display: flex; gap: 0.5rem; flex-wrap: wrap; }
  .linha select { width: auto; min-width: 12rem; }
  .linha input { flex: 1; min-width: 10rem; }
  textarea { resize: vertical; min-height: 5.5rem; font: inherit; line-height: 1.45; }
  .contador { justify-self: end; color: var(--tinta-2); }
  .contador.passou { color: var(--perigo); font-weight: 700; }
  .escolhidos { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.35rem; }
  .escolhidos li { display: grid; grid-template-columns: 6rem 1fr auto; gap: 0.5rem; align-items: center; padding: 0.4rem 0.6rem;
                   border: 1px solid var(--linha); border-radius: var(--raio); }
  .tipo { color: var(--tinta-2); }
  .nome { display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: baseline; min-width: 0; }
  .selo { color: var(--g-moderado); font-weight: 700; }
  .botoes { display: flex; gap: 0.15rem; }
  .botoes button { padding: 0.2rem 0.5rem; }
  .escolher { display: grid; grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr)); gap: 0.75rem; padding: 0.75rem;
              border: 1px solid var(--linha); border-radius: var(--raio); background: var(--zebra); }
  .grupo h3 { margin: 0 0 0.35rem; font-size: 0.88rem; color: var(--tinta-2); }
  .grupo ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.2rem; max-height: 14rem; overflow-y: auto; }
  .opcao { width: 100%; display: flex; justify-content: space-between; gap: 0.5rem; text-align: left; padding: 0.35rem 0.5rem; background: var(--papel); }
  .opcao span:last-child { color: var(--acento); white-space: nowrap; }
  .previa { display: grid; gap: 0.4rem; margin: 0.5rem 0 1rem; }
  .ok { color: var(--g-moderado); font-weight: 700; }
  @media (max-width: 520px) {
    .escolhidos li { grid-template-columns: 1fr auto; }
    .tipo { grid-column: 1 / -1; }
  }
</style>

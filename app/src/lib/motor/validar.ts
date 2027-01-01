// Validação de um sistema. Mesmas checagens do ferramentas/sarp.py.
import { GRAUS_LIMIAR } from './acerto'
import { validarComeco } from './comeco'
import { avaliar } from './formula'
import { PAPEIS_PADRAO, siglaDoPapel, variaveisDeFormula } from './ficha'
import { modelosNpc } from './npc'
import { opcoesDe, pontosDeAtributo } from './origem'
import type { RegraDescanso, Concessao, Item, RegraNivelPoder, Sistema } from './tipos'

export function validar(s: Sistema): { erros: string[]; avisos: string[] } {
  const erros: string[] = []
  const avisos: string[] = []
  const siglas = new Set(s.atributos.map((a) => a.sigla))

  for (const [papel, sigla] of Object.entries(s.papeis ?? {}))
    if (!siglas.has(sigla)) erros.push(`Papel ${papel}: atributo '${sigla}' não existe`)
  if (s.atributos.length) for (const papel of ['agilidade', 'vida', 'forca'])
    if (!siglas.has(siglaDoPapel(s, papel))) erros.push(`Falta o atributo do papel '${papel}' (declare em papeis)`)

  let esperado = s.teste.nivel_minimo
  for (const f of s.tabela_acerto.faixas) {
    if (f.de !== esperado) erros.push(`Tabela: esperava faixa começando em ${esperado}, achei ${f.de}`)
    const lim = [f.catastrofica_ate, ...GRAUS_LIMIAR.map((g) => f[g])]
    if (lim.some((v, i) => i > 0 && v <= lim[i - 1]))
      erros.push(`Tabela: limiares fora de ordem nos níveis ${f.de}-${f.ate}: ${lim.join(', ')}`)
    esperado = f.ate + 1
  }
  if (esperado - 1 !== s.teste.nivel_maximo)
    erros.push(`Tabela termina em ${esperado - 1}, não em ${s.teste.nivel_maximo}`)

  const teste = variaveisDeFormula(s, Object.fromEntries([...siglas].map((x) => [x, 10])))
  // Core sozinho: ainda sem atributos, os papéis valem 10
  if (!siglas.size) for (const papel of Object.keys(PAPEIS_PADRAO)) teste[papel.toUpperCase()] = 10
  teste.FADIGA = 0   // o app calcula a partir do equipamento
  teste.PESO = 0
  for (const c of s.contadores ?? []) teste[c.id.toUpperCase()] = 0   // valor atual do contador
  for (const d of s.derivados ?? []) {
    try { avaliar(d.formula, teste) } catch (e) { erros.push(`Derivado ${d.id}: ${(e as Error).message}`) }
  }

  // Descanso: no sistema, em cada espécie e subespécie; e o modificador dos traços
  const contadoresIds = new Set((s.contadores ?? []).map((c) => c.id))
  const conferirDescanso = (nome: string, r?: RegraDescanso) => {
    if (!r) return
    if (!['por_hora', 'completo', 'recarga'].includes(r.modo)) erros.push(`${nome}: descanso.modo precisa ser por_hora, completo ou recarga`)
    if (r.modo === 'por_hora') {
      if (!r.formula) erros.push(`${nome}: descanso por_hora precisa de formula (ex.: VIDA)`)
      else try { avaliar(r.formula, teste) } catch (e) { erros.push(`${nome}: descanso.formula: ${(e as Error).message}`) }
    }
    for (const [c, v] of Object.entries(r.contadores ?? {})) {
      if (!contadoresIds.has(c)) erros.push(`${nome}: descanso.contadores cita '${c}', que não é um contador`)
      if (typeof v !== 'number' && v !== 'max') erros.push(`${nome}: descanso.contadores.${c} precisa ser um número ou max`)
      if (v === 'max' && s.contadores?.find((x) => x.id === c)?.max === undefined) erros.push(`${nome}: descanso.contadores.${c}: max, mas o contador não tem máximo`)
    }
    if (r.agravado !== undefined) {
      if (r.modo !== 'completo') erros.push(`${nome}: descanso.agravado só vale no modo completo`)
      if (typeof r.agravado === 'string') try { avaliar(r.agravado, teste) } catch (e) { erros.push(`${nome}: descanso.agravado: ${(e as Error).message}`) }
    }
    if (r.horas !== undefined && !(typeof r.horas === 'number' && r.horas > 0)) erros.push(`${nome}: descanso.horas precisa ser um número maior que 0`)
  }
  conferirDescanso('Sistema', s.descanso)
  for (const esp of s.especies ?? []) {
    conferirDescanso(`Espécie ${esp.id}`, esp.descanso)
    for (const sub of esp.subespecies ?? []) conferirDescanso(`Espécie ${sub.id}`, sub.descanso)
  }
  for (const t of s.tracos ?? []) {
    if (!t.descanso) continue
    const m = t.descanso.multiplicador
    if (m !== undefined && !(typeof m === 'number' && m >= 0))
      erros.push(`Traço ${t.id}: descanso.multiplicador precisa ser um número de 0 para cima`)
    if (m === undefined && !t.descanso.contadores)
      erros.push(`Traço ${t.id}: descanso precisa de multiplicador ou de contadores`)
    for (const [c, v] of Object.entries(t.descanso.contadores ?? {})) {
      if (!contadoresIds.has(c)) erros.push(`Traço ${t.id}: descanso.contadores cita '${c}', que não é um contador`)
      if (typeof v !== 'number') erros.push(`Traço ${t.id}: descanso.contadores.${c} precisa ser um número`)
    }
  }

  // Implantes: o contador preso existe, o custo é um número, e o contador vem com as origens
  const ri = s.implantes
  if (ri) {
    if (ri.contador && !contadoresIds.has(ri.contador)) erros.push(`implantes.contador cita '${ri.contador}', que não é um contador`)
    if (ri.custo !== undefined && !(typeof ri.custo === 'number' && ri.custo >= 0)) erros.push('implantes.custo precisa ser um número de 0 para cima')
    if (ri.contador && !ri.de?.length) erros.push("implantes: com contador, diga em 'de' as origens em que ele fica preso")
  }
  for (const t of s.tracos ?? []) {
    for (const [k, v] of Object.entries(t.implantes ?? {})) {
      if (k !== 'custo' && k !== 'ancorados') erros.push(`Traço ${t.id}: implantes.${k} não existe (use custo ou ancorados)`)
      else if (!(typeof v === 'number' && v >= 0)) erros.push(`Traço ${t.id}: implantes.${k} precisa ser um número de 0 para cima`)
    }
  }

  for (const an of s.anatomias ?? []) {
    const n = parseInt(an.dado_localizacao.replace(/^d/, ''), 10)
    const faces = an.membros.flatMap((m) => m.localizacao).sort((a, b) => a - b)
    if (faces.join(',') !== Array.from({ length: n }, (_, i) => i + 1).join(','))
      erros.push(`Anatomia ${an.id}: faces ${faces.join(',')} não cobrem 1..${n}`)
  }

  // Espécies (espécie + subespécie) e culturas (cultura + opção) somam os pontos certos
  const pericias = new Set(s.pericias.map((p) => p.id))
  const tracos = new Set((s.tracos ?? []).map((t) => t.id))
  const linguas = new Set((s.linguas ?? []).map((l) => l.id))
  const profs = new Set((s.proficiencias ?? []).map((p) => p.id))
  const caminhosIds = new Set((s.regras_poderes?.caminhos ?? []).map((c) => c.id))
  const poderesIds = new Set((s.poderes ?? []).map((p) => p.id))
  const conferir = (nome: string, c: Concessao) => {
    for (const k of c.proficiencias ?? []) if (!profs.has(k)) erros.push(`${nome}: proficiência '${k}' não existe`)
    for (const k of Object.keys(c.bonus ?? {})) if (!siglas.has(k)) erros.push(`${nome}: atributo '${k}' não existe`)
    for (const k of Object.keys(c.pericias ?? {})) if (!pericias.has(k)) erros.push(`${nome}: perícia '${k}' não existe`)
    for (const k of c.tracos ?? []) if (!tracos.has(k)) erros.push(`${nome}: traço '${k}' não existe`)
    for (const k of c.linguas ?? []) if (!linguas.has(k)) erros.push(`${nome}: língua '${k}' não existe`)
    for (const k of c.pontos_pericia?.pericias ?? []) if (!pericias.has(k)) erros.push(`${nome}: perícia '${k}' dos pontos não existe`)
    for (const [cam, ps] of Object.entries(c.poderes_caminho ?? {})) {
      if (!caminhosIds.has(cam)) erros.push(`${nome}: poderes_caminho cita o caminho '${cam}', que não existe`)
      for (const p of ps) if (p !== '*' && !poderesIds.has(p)) erros.push(`${nome}: poderes_caminho cita o poder '${p}', que não existe`)
    }
    if (c.pontos_tracos !== undefined && typeof c.pontos_tracos !== 'number') erros.push(`${nome}: pontos_tracos precisa ser um número`)
    for (const [id, n] of Object.entries(c.tracos_minimos ?? {})) {
      const t = s.tracos?.find((x) => x.id === id)
      if (!t) { erros.push(`${nome}: tracos_minimos cita o traço '${id}', que não existe`); continue }
      if (t.custo === undefined && !t.custos_por_nivel?.length) erros.push(`${nome}: o traço '${id}' de tracos_minimos não é comprável`)
      else if (t.custos_por_nivel?.length && n > t.custos_por_nivel.length) erros.push(`${nome}: tracos_minimos pede ${t.nome} ${n}, mas ele só vai até ${t.custos_por_nivel.length}`)
    }
    const cult = (c as { cultura?: string }).cultura
    if (cult && !(s.culturas ?? []).some((x) => x.id === cult)) erros.push(`${nome}: cultura de origem '${cult}' não existe`)
    for (const e of c.escolhas ?? []) {
      const ops = opcoesDe(s, e)
      const valido = e.tipo === 'atributo' ? siglas : e.tipo === 'pericia' ? pericias : e.tipo === 'lingua' ? linguas : e.tipo === 'traco' ? tracos : e.tipo === 'proficiencia' ? profs : null
      for (const o of ops) {
        if (valido && !valido.has(o)) erros.push(`${nome}, escolha ${e.id}: '${o}' não existe`)
        if (e.tipo === 'beneficio') {
          const [t, id] = o.split(':')
          if (!(t === 'traco' ? tracos : t === 'pericia' ? pericias : new Set()).has(id)) erros.push(`${nome}, escolha ${e.id}: '${o}' não existe`)
        }
      }
      for (const t of e.substitui ?? []) if (!tracos.has(t)) erros.push(`${nome}, escolha ${e.id}: substitui o traço '${t}', que não existe`)
      if ((e.quantidade ?? 1) > ops.length && ops.length) erros.push(`${nome}, escolha ${e.id}: pede ${e.quantidade} de ${ops.length} opções`)
    }
  }
  const padrao = s.criacao.pontos_especie
  for (const esp of s.especies ?? []) {
    const alvo = esp.pontos_especie ?? padrao
    conferir(`Espécie ${esp.id}`, esp)
    const base = pontosDeAtributo(esp)
    for (const sub of esp.subespecies ?? []) conferir(`Espécie ${sub.id}`, sub)
    for (const v of esp.variantes ?? []) conferir(`Variante ${esp.id}/${v.id}`, v)
    for (const sub of esp.subespecies?.length ? esp.subespecies : [null]) {
      const soma = base + (sub ? pontosDeAtributo(sub) : 0)
      if (alvo !== undefined && soma !== alvo) erros.push(`Espécie ${sub?.id ?? esp.id}: bônus soma ${soma}, esperado ${alvo}`)
    }
  }
  const pc = s.criacao.pontos_cultura
  for (const c of s.culturas ?? []) {
    conferir(`Cultura ${c.id}`, c)
    for (const o of c.opcoes ?? []) {
      conferir(`Cultura ${c.id}/${o.id}`, o)
      if (o.secreta !== undefined && typeof o.secreta !== 'boolean') erros.push(`Cultura ${c.id}/${o.id}: secreta precisa ser true ou false`)
    }
    if (pc === undefined) continue
    const base = pontosDeAtributo(c)
    const comBonus = (c.opcoes ?? []).filter((o) => pontosDeAtributo(o) > 0)
    for (const o of comBonus.length ? comBonus : [null]) {
      const soma = base + (o ? pontosDeAtributo(o) : 0)
      if (soma !== pc) erros.push(`Cultura ${c.id}${o ? '/' + o.id : ''}: bônus soma ${soma}, esperado ${pc}`)
    }
  }
  for (const p of s.posicoes ?? []) conferir(`Posição ${p.id}`, p)
  for (const t of s.tracos ?? []) {
    conferir(`Traço ${t.id}`, t)
    if (t.a_definir) avisos.push(`Traço ${t.id}: efeito a definir`)
    for (const k of Object.keys(t.condicional ?? {})) if (!pericias.has(k)) erros.push(`Traço ${t.id}: perícia '${k}' do bônus condicional não existe`)
  }

  const rc = s.cores_escamas
  if (rc) {
    if (!pericias.has(rc.pericia)) erros.push(`Cores: perícia '${rc.pericia}' não existe`)
    for (const e of rc.especies ?? []) if (!(s.especies ?? []).some((x) => x.id === e)) erros.push(`Cores: espécie '${e}' não existe`)
    for (const t of Object.keys(rc.reducao ?? {})) if (!tracos.has(t)) erros.push(`Cores: traço '${t}' não existe`)
    const graus = new Set(s.graus.map((g) => g.id))
    for (const [n, g] of Object.entries(rc.testes ?? {})) {
      if (!rc.niveis.includes(n)) erros.push(`Cores: nível '${n}' não existe`)
      if (!graus.has(g)) erros.push(`Cores: grau '${g}' não existe`)
    }
    const vistos = new Set<string>()
    for (const x of rc.fontes ?? []) {
      if (vistos.has(x.id)) erros.push(`Cores: fonte '${x.id}' repetida`)
      vistos.add(x.id)
      if (!rc.niveis.includes(x.toxicidade)) erros.push(`Cores: fonte ${x.id}, toxicidade '${x.toxicidade}' não existe`)
    }
  }

  const contadores = new Set((s.contadores ?? []).map((c) => c.id))
  for (const c of s.contadores ?? []) for (const campo of ['min', 'max', 'inicial'] as const) {
    const v = c[campo]
    if (typeof v === 'string') try { avaliar(v, teste) } catch (e) { erros.push(`Contador ${c.id}, ${campo}: ${(e as Error).message}`) }
  }
  // regras gerais dos poderes: caminhos, níveis (Energia, grau mínimo, teste extra) e teto
  const rp = s.regras_poderes
  const caminhos = new Set((rp?.caminhos ?? []).map((c) => c.id))
  for (const c of rp?.caminhos ?? []) {
    if (!pericias.has(c.pericia)) erros.push(`Caminho ${c.id}: perícia '${c.pericia}' não existe`)
    for (const t of c.exige_traco ?? []) if (!tracos.has(t)) erros.push(`Caminho ${c.id}: exige o traço '${t}', que não existe`)
  }
  const testePoder: Record<string, number> = { ...teste }
  for (const p of pericias) testePoder[p] = 10
  const conferirTexto = (onde: string, txt: string) => {
    for (const m of txt.matchAll(/\{([^{}]+)\}/g))
      try { avaliar(m[1], testePoder) } catch (e) { erros.push(`${onde}: ${(e as Error).message}`) }
  }
  const conferirNivel = (onde: string, n: RegraNivelPoder) => {
    if (n.grau_minimo && !s.graus.some((g) => g.id === n.grau_minimo)) erros.push(`${onde}: grau mínimo '${n.grau_minimo}' não existe`)
    if (n.teste_extra) {
      if (!pericias.has(n.teste_extra.pericia)) erros.push(`${onde}: perícia do teste extra '${n.teste_extra.pericia}' não existe`)
      conferirTexto(`${onde}, teste extra`, n.teste_extra.falha ?? '')
    }
  }
  ;(rp?.niveis ?? []).forEach((n, i) => conferirNivel(`Regras dos poderes, nível ${i + 1}`, n))
  if (typeof rp?.nivel_maximo === 'string')
    try { avaliar(rp.nivel_maximo, testePoder) } catch (e) { erros.push(`Nível máximo dos poderes: ${(e as Error).message}`) }
  for (const pd of s.poderes ?? []) {
    if (pd.pericia && !pericias.has(pd.pericia)) erros.push(`Poder ${pd.id}: perícia '${pd.pericia}' não existe`)
    for (const c of pd.caminhos ?? []) if (!caminhos.has(c)) erros.push(`Poder ${pd.id}: caminho '${c}' não existe em regras_poderes.caminhos`)
    for (const n of pd.niveis ?? []) conferirNivel(`Poder ${pd.id}, nível ${n.nivel}`, n)
    if (!pd.niveis?.length) erros.push(`Poder ${pd.id}: sem níveis`)
    for (const n of pd.niveis ?? []) for (const k of Object.keys(n.contadores ?? {}))
      if (!contadores.has(k)) erros.push(`Poder ${pd.id}, nível ${n.nivel}: contador '${k}' não existe`)
  }

  // Origens citadas por contadores, poderes e testes (espécie ou subespécie)
  const origensIds = new Set((s.especies ?? []).flatMap((e) => [e.id, ...(e.subespecies ?? []).map((x) => x.id)]))
  const conferirOrigens = (onde: string, lista?: string[]) => {
    for (const o of lista ?? []) if (!origensIds.has(o)) erros.push(`${onde}: origem '${o}' não existe (espécie ou subespécie)`)
  }
  conferirOrigens('Regras dos poderes', s.regras_poderes?.origens)
  for (const pd of s.poderes ?? []) conferirOrigens(`Poder ${pd.id}`, pd.origens)
  for (const c of s.contadores ?? []) {
    conferirOrigens(`Contador ${c.id}`, c.de)
    for (const [k, v] of Object.entries(c.estados ?? {})) {
      if (Number.isNaN(Number(k))) erros.push(`Contador ${c.id}: estado '${k}' não é um número`)
      if (typeof v !== 'string' && !v?.nome) erros.push(`Contador ${c.id}, estado ${k}: falta o nome`)
    }
  }
  // Testes do pacote: fórmulas enxergam atributos, contadores, derivados e perícias
  const testeTestes: Record<string, number> = { ...testePoder }
  for (const d of s.derivados ?? []) testeTestes[d.id] = 10
  const vistosTestes = new Set<string>()
  for (const t of s.testes ?? []) {
    if (vistosTestes.has(t.id)) erros.push(`Teste ${t.id}: repetido`)
    vistosTestes.add(t.id)
    conferirOrigens(`Teste ${t.id}`, t.de)
    for (const [campo, f] of [['nivel', t.nivel], ['falha_se', t.falha_se]] as const)
      if (typeof f === 'string') try { avaliar(f, testeTestes) } catch (e) { erros.push(`Teste ${t.id}, ${campo}: ${(e as Error).message}`) }
    for (const m of (t.texto_falha ?? '').matchAll(/\{([^{}]+)\}/g))
      try { avaliar(m[1], testeTestes) } catch (e) { erros.push(`Teste ${t.id}, texto_falha: ${(e as Error).message}`) }
  }
  if (s.desarmado) {
    if (typeof s.desarmado.mod_dano !== 'number') erros.push('desarmado.mod_dano precisa ser um número')
    if (s.desarmado.tipo_dano && !s.tipos_dano.some((t) => t.id === s.desarmado!.tipo_dano)) erros.push(`desarmado.tipo_dano: '${s.desarmado.tipo_dano}' não existe`)
  }
  erros.push(...validarComeco(s))
  // Evolução: Crítico Natural, treino e custos em XP
  const ev = s.evolucao
  if (ev) {
    if (ev.critico_natural !== undefined && !(typeof ev.critico_natural === 'number' && ev.critico_natural >= 0)) erros.push('evolucao.critico_natural precisa ser um número de 0 para cima')
    if (ev.treino && !(typeof ev.treino.dias === 'number' && ev.treino.dias > 0)) erros.push('evolucao.treino.dias precisa ser um número maior que 0')
    if (ev.treino && siglas.size && !siglas.has(siglaDoPapel(s, ev.treino.papel))) erros.push(`evolucao.treino: falta o atributo do papel '${ev.treino.papel}'`)
    const { contador, grupos, nao_compra, ...custos } = ev.xp ?? { contador: '' }
    if (ev.xp && !contadores.has(contador)) erros.push(`evolucao.xp.contador cita '${contador}', que não é um contador`)
    const CUSTOS = ['pericia', 'atributo', 'poder_novo', 'poder_novo_fora', 'poder', 'poder_fora', 'traco', 'tirar_traco']
    for (const [k, v] of [...Object.entries(custos), ...Object.entries(grupos ?? {}).map(([g, v]) => [`grupos.${g}`, v] as const)]) {
      if (!k.startsWith('grupos.') && !CUSTOS.includes(k)) { erros.push(`evolucao.xp.${k} não existe (use ${CUSTOS.join(', ')}, grupos ou nao_compra)`); continue }
      if (typeof v !== 'number') try { avaliar(String(v), { NOVO: 1, CUSTO: 1 }) } catch (e) { erros.push(`evolucao.xp.${k}: ${(e as Error).message}`) }
    }
    for (const g of Object.keys(grupos ?? {})) if (!(s.regras_tracos?.grupos ?? []).some((x) => x.id === g)) erros.push(`evolucao.xp.grupos: o grupo de traços '${g}' não existe`)
    for (const t of nao_compra ?? []) if (!tracos.has(t)) erros.push(`evolucao.xp.nao_compra: o traço '${t}' não existe`)
  }
  const ta = s.criacao.pericias.teto_atributo
  if (ta !== undefined && !(typeof ta === 'number' && ta > 0)) erros.push('criacao.pericias.teto_atributo precisa ser um número maior que 0')
  // Gerações: valores únicos, padrão que existe, grupos de traços que existem
  const gers = s.geracoes
  const valoresGer = new Set<number>()
  for (const g of gers?.niveis ?? []) {
    if (valoresGer.has(g.valor)) erros.push(`Geração ${g.valor}: repetida`)
    valoresGer.add(g.valor)
    for (const id of Object.keys(g.grupos ?? {}))
      if (!(s.regras_tracos?.grupos ?? []).some((x) => x.id === id)) erros.push(`Geração ${g.valor}: o grupo de traços '${id}' não existe`)
  }
  if (gers && gers.padrao !== undefined && !valoresGer.has(gers.padrao)) erros.push(`Gerações: a padrão (${gers.padrao}) não está na lista`)
  for (const e of s.especies ?? []) for (const x of [e, ...(e.subespecies ?? [])])
    for (const v of x.geracoes ?? []) if (!valoresGer.has(v)) erros.push(`${x.nome}: a geração ${v} não existe`)
  // Custos por nível: crescentes; traços citados por tracos_minimos
  for (const t of s.tracos ?? []) {
    const c = t.custos_por_nivel
    if (c && c.some((v, i) => i > 0 && v <= c[i - 1])) erros.push(`Traço ${t.id}: custos_por_nivel precisa crescer a cada nível`)
  }
  // Grupos de traços com total próprio
  const categorias = new Set((s.tracos ?? []).map((t) => t.categoria).filter(Boolean))
  const catEmGrupo = new Map<string, string>()
  for (const g of s.regras_tracos?.grupos ?? []) {
    for (const c of g.categorias ?? []) {
      if (!categorias.has(c)) avisos.push(`Grupo de traços ${g.id}: nenhum traço tem a categoria '${c}'`)
      if (catEmGrupo.has(c)) erros.push(`Grupo de traços ${g.id}: a categoria '${c}' já está no grupo ${catEmGrupo.get(c)}`)
      catEmGrupo.set(c, g.id)
    }
    if (typeof g.pontos !== 'number') erros.push(`Grupo de traços ${g.id}: falta 'pontos'`)
  }

  const tiposDano = new Set(s.tipos_dano.map((t) => t.id))
  const membros = new Set((s.anatomias ?? []).flatMap((a) => a.membros.map((m) => m.id)))
  for (const it of s.itens ?? []) {
    const permitidos = new Set([...s.esquema_itens.comum, 'id', 'tipo', ...(s.esquema_itens[it.tipo ?? ''] ?? []),
      ...(it.tipo === (s.implantes?.tipo ?? 'implante') ? ['traz_membros', 'troca_membro', 'reducao'] : [])])
    const extras = Object.keys(it).filter((k) => !permitidos.has(k))
    if (extras.length) avisos.push(`Item ${it.id}: campos fora do esquema ${extras.sort().join(', ')}`)
    if (it.tipo_dano && !tiposDano.has(it.tipo_dano)) erros.push(`Item ${it.id}: tipo de dano '${it.tipo_dano}' não existe`)
    for (const t of Object.keys(it.resistencia ?? {}))
      if (!tiposDano.has(t)) erros.push(`Item ${it.id}: resistência a '${t}' não existe`)
    for (const m of it.membros ?? []) if (!membros.has(m)) erros.push(`Item ${it.id}: membro '${m}' não existe`)
    erros.push(...validarMembros(it, membros))
    for (const [t, v] of Object.entries(it.reducao ?? {})) {
      if (!s.tipos_dano.some((x) => x.id === t)) erros.push(`Item ${it.id}: reducao cita '${t}', que não é um tipo de dano`)
      if (!(typeof v === 'number' && v > 0)) erros.push(`Item ${it.id}: reducao.${t} precisa ser um número maior que 0`)
    }
    if (it.classe && !s.armadura?.classes?.[it.classe]) erros.push(`Item ${it.id}: classe de armadura '${it.classe}' não existe`)
    if (it.proficiencia && !profs.has(it.proficiencia)) erros.push(`Item ${it.id}: proficiência '${it.proficiencia}' não existe`)
  }
  // o que acontece com os membros em cada origem, e as condições
  const conds = new Set((s.condicoes ?? []).map((c) => c.id))
  const origens = new Set((s.especies ?? []).flatMap((e) => [e.id, ...(e.subespecies ?? []).map((x) => x.id)]))
  for (const c of s.condicoes ?? []) if (c.como && !conds.has(c.como)) erros.push(`Condição ${c.id}: como '${c.como}' não existe`)
  for (const r of s.membros_por_origem ?? []) {
    if (!r.de?.length) erros.push('membros_por_origem precisa de "de" (as origens)')
    for (const o of r.de ?? []) if (!origens.has(o)) erros.push(`membros_por_origem: origem '${o}' não existe`)
    for (const [m, x] of Object.entries(r.membros ?? {})) {
      if (!membros.has(m)) erros.push(`membros_por_origem: membro '${m}' não existe`)
      for (const c of [x.ao_zerar, x.ao_destruir]) if (c && !conds.has(c)) erros.push(`membros_por_origem: condição '${c}' não existe`)
    }
  }
  const bp = s.regras_poderes?.bonus_pericia
  if (bp !== undefined && bp !== 'soma' && bp !== 'maior') erros.push('regras_poderes.bonus_pericia precisa ser soma ou maior')
  const tco = s.criacao.pericias.teto_conta_origem
  if (tco !== undefined && typeof tco !== 'boolean') erros.push('criacao.pericias.teto_conta_origem precisa ser true ou false')
  // o conserto dos membros de implante
  const mc = s.membros_implante?.conserto
  if (mc) {
    if (!pericias.has(mc.pericia)) erros.push(`membros_implante.conserto: perícia '${mc.pericia}' não existe`)
    if (mc.item && !(s.itens ?? []).some((i) => i.id === mc.item)) erros.push(`membros_implante.conserto: item '${mc.item}' não existe`)
    for (const [o, ms] of Object.entries(Array.isArray(mc.corpo) ? Object.fromEntries(mc.corpo.map((o) => [o, 'todos' as const])) : mc.corpo ?? {})) {
      if (!origens.has(o)) erros.push(`membros_implante.conserto.corpo: origem '${o}' não existe`)
      if (ms !== 'todos') for (const m of ms) if (!membros.has(m)) erros.push(`membros_implante.conserto.corpo: membro '${m}' não existe`)
    }
    const graus = s.graus.map((g) => g.id)
    for (const [g, v] of Object.entries(mc.graus ?? {})) {
      if (!graus.includes(g) && g !== 'falha' && g !== 'catastrofica') erros.push(`membros_implante.conserto: grau '${g}' não existe`)
      if (!(typeof v === 'number' && v >= -1 && v <= 1)) erros.push(`membros_implante.conserto: ${g} precisa ser um número de -1 a 1`)
    }
    for (const g of ['parcial', 'moderado', 'sucesso', 'excepcional', 'critico'])
      if (mc.graus?.[g] === undefined) avisos.push(`membros_implante.conserto: falta o grau '${g}' (vale o de baixo)`)
  }
  for (const p of s.proficiencias_iniciais ?? []) if (!profs.has(p)) erros.push(`Proficiência inicial '${p}' não existe`)

  const itens = new Set((s.itens ?? []).map((i) => i.id))
  for (const mo of modelosNpc(s)) {
    for (const x of mo.atributos ?? []) if (!siglas.has(x)) avisos.push(`Modelo de NPC ${mo.id}: atributo '${x}' não existe`)
    for (const x of mo.pericias ?? []) if (!pericias.has(x)) avisos.push(`Modelo de NPC ${mo.id}: perícia '${x}' não existe`)
    for (const x of mo.itens ?? []) if (!itens.has(x)) avisos.push(`Modelo de NPC ${mo.id}: item '${x}' não existe`)
  }
  // Assets: NPCs prontos do cenário (as referências da ficha precisam existir no sistema)
  const vistosNpc = new Set<string>()
  const ids = (l?: { id: string }[]) => new Set((l ?? []).map((x) => x.id))
  const especies = ids(s.especies), culturas = ids(s.culturas), posicoes = ids(s.posicoes)
  const subespecies = new Set((s.especies ?? []).flatMap((e) => (e.subespecies ?? []).map((x) => x.id)))
  const poderes = ids(s.poderes), idsTracos = ids(s.tracos)
  for (const n of s.assets?.npcs ?? []) {
    const onde = `NPC do cenário ${n.id ?? '(sem id)'}`
    if (!n.id) { erros.push('NPC do cenário sem id'); continue }
    if (vistosNpc.has(n.id)) erros.push(`${onde}: id repetido`)
    vistosNpc.add(n.id)
    const f = n.ficha
    if (!f?.ficha?.nome) { erros.push(`${onde}: a ficha precisa de 'ficha: {nome: …}'`); continue }
    if (f.ficha.sistema) avisos.push(`${onde}: 'sistema' na ficha é ignorado (vale o da mesa)`)
    const cab = f.ficha
    if (cab.especie && !especies.has(cab.especie)) erros.push(`${onde}: espécie '${cab.especie}' não existe`)
    if (cab.subespecie && !subespecies.has(cab.subespecie)) erros.push(`${onde}: subespécie '${cab.subespecie}' não existe`)
    if (cab.cultura && !culturas.has(cab.cultura)) erros.push(`${onde}: cultura '${cab.cultura}' não existe`)
    if (cab.posicao && !posicoes.has(cab.posicao)) erros.push(`${onde}: posição '${cab.posicao}' não existe`)
    for (const x of Object.keys(f.atributos ?? {})) if (!siglas.has(x)) erros.push(`${onde}: atributo '${x}' não existe`)
    for (const x of Object.keys(f.pericias ?? {})) if (!pericias.has(x)) erros.push(`${onde}: perícia '${x}' não existe`)
    for (const x of Object.keys(f.poderes ?? {})) if (!poderes.has(x)) erros.push(`${onde}: poder '${x}' não existe`)
    for (const x of Object.keys(f.tracos_comprados ?? {})) if (!idsTracos.has(x)) erros.push(`${onde}: traço '${x}' não existe`)
    for (const x of f.proficiencias ?? []) if (!profs.has(x)) erros.push(`${onde}: proficiência '${x}' não existe`)
    const proprios = ids(f.itens_proprios)
    for (const eq of f.equipamento ?? [])
      if (!itens.has(eq.item) && !proprios.has(eq.item)) erros.push(`${onde}: item '${eq.item}' não existe`)
  }
  // Chave sem valor dentro de { … } quase sempre é uma vírgula num texto sem aspas
  const procurar = (x: unknown, onde: string) => {
    if (Array.isArray(x)) x.forEach((y) => procurar(y, onde))
    else if (x && typeof x === 'object') {
      const o = x as Record<string, unknown>
      const aqui = typeof o.id === 'string' ? `${onde}/${o.id}` : onde
      for (const [k, v] of Object.entries(o)) {
        if (v === null) avisos.push(`${aqui}: "${k.slice(0, 40)}" ficou sem valor (texto com vírgula sem aspas?)`)
        else procurar(v, aqui)
      }
    }
  }
  procurar(s, s.pacote.id)
  return { erros, avisos }
}

/** Os membros que um implante traz ou troca. */
function validarMembros(it: Item, membros: Set<string>): string[] {
  const erros: string[] = []
  const vistos = new Set<string>()
  const positivo = (v: unknown) => typeof v === 'number' && v > 0
  for (const m of it.traz_membros ?? []) {
    if (!/^[A-Za-z0-9_-]{1,60}$/.test(m.id ?? '') || !m.nome) { erros.push(`Item ${it.id}: traz_membros precisa de id e nome`); continue }
    if (membros.has(m.id) || vistos.has(m.id)) erros.push(`Item ${it.id}: o membro '${m.id}' de traz_membros já existe`)
    vistos.add(m.id)
    if (!positivo(m.durabilidade)) erros.push(`Item ${it.id}: ${m.id} precisa de durabilidade maior que 0`)
    if (!membros.has(m.junto)) erros.push(`Item ${it.id}: ${m.id} está junto de '${m.junto}', que não é um membro`)
  }
  const t = it.troca_membro
  if (t) {
    if (!positivo(t.durabilidade)) erros.push(`Item ${it.id}: troca_membro precisa de durabilidade maior que 0`)
    if (!t.membros?.length) erros.push(`Item ${it.id}: troca_membro precisa de membros`)
    for (const m of t.membros ?? []) if (!membros.has(m)) erros.push(`Item ${it.id}: troca_membro cita '${m}', que não é um membro`)
    if (t.escolher !== undefined && !(Number.isInteger(t.escolher) && t.escolher >= 1 && t.escolher <= (t.membros?.length ?? 0)))
      erros.push(`Item ${it.id}: troca_membro.escolher precisa ser de 1 a ${t.membros?.length ?? 0}`)
  }
  return erros
}

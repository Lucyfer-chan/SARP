<script lang="ts">
  // Sem nada na tela: no app do Mestre, com a mesa ou o mapa aberto, mantém em dia o resumo que os
  // jogadores veem dos personagens (lib/resumos.ts). Só grava o que mudou.
  import { onMount } from 'svelte'
  import { estado } from '../lib/estado.svelte'
  import { calcular } from '../lib/motor/ficha'
  import { resumoOrigem } from '../lib/motor/origem'
  import { assinatura, chaveResumo, diferencas, modoDe, resumir, type Resumo } from '../lib/resumos'

  let { id }: { id: string } = $props()

  onMount(() => {
    const nuvem = import('../lib/nuvem/resumos')
    let naNuvem: Resumo[] | null = null        // null: ainda não chegou
    let parar = () => {}
    let vivo = true
    let ocupado = false
    // o último que este aparelho gravou de cada um: dois aparelhos do Mestre não ficam desfazendo um ao outro
    const gravei = new Map<string, string>()
    nuvem.then((n) => { if (vivo) parar = n.ouvirResumos(id, (l) => { naNuvem = l; conferir() }, () => {}) })

    async function conferir() {
      const mesa = estado.mesas.find((m) => m.id === id)
      if (!vivo || ocupado || !naNuvem || !mesa?.souMestre) return
      ocupado = true
      try {
        const modo = modoDe(mesa)
        const { fichas } = await estado.fichasDaMesa(id)
        const quero = fichas.map((f) => {
          const npc = f.dono === mesa.mestre
          const s = estado.sistema(f.dados.ficha.sistema)
          const c = s ? calcular(s, f.dados) : null
          return { id: chaveResumo(f), npc, resumo: c && resumir(f, c, npc, modo, resumoOrigem(c.origem, true)) }
        })
        const { gravar, apagar } = diferencas(naNuvem, quero, modo)
        const n = await nuvem
        for (const r of gravar) {
          const a = assinatura(r)
          if (gravei.get(r.id) === a && naNuvem.some((x) => x.id === r.id)) continue
          await n.gravarResumo(id, r)
          gravei.set(r.id, a)
        }
        for (const x of apagar) { await n.apagarResumo(id, x); gravei.delete(x) }
      } catch { /* sem conexão: tenta de novo no próximo ciclo */ } finally { ocupado = false }
    }
    const timer = setInterval(conferir, 3000)
    return () => { vivo = false; clearInterval(timer); parar() }
  })
</script>

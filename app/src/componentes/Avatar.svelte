<script lang="ts">
  // Foto da pessoa, ou as iniciais sobre a cor dela.
  // A imagem vem do servidor da mesa pelo mesmo caminho das outras chamadas,
  // para funcionar também nos apps instalados.
  import { estado } from '../lib/estado.svelte'
  import { buscar } from '../lib/plataforma'
  import { normalizarServidor, NUVEM } from '../lib/sync'

  let { usuario, nome = usuario, cor = null, versao = null, tamanho = 28 }: {
    usuario: string; nome?: string; cor?: string | null; versao?: number | null; tamanho?: number
  } = $props()

  const cache = Avatar_cache
  let src = $state<string | null>(null)

  $effect(() => {
    const servidor = estado.conta?.servidor
    src = null
    if (!servidor || !versao) return
    if (servidor === NUVEM) {
      // na nuvem a foto fica no Firestore, em base64
      const chave = `nuvem:${usuario}:${versao}`
      let p = cache.get(chave)
      if (!p) {
        p = import('../lib/nuvem').then((n) => { n.esquecerAvatar(usuario); return n.avatarDe(usuario) }).catch(() => null)
        cache.set(chave, p)
      }
      p.then((s) => (src = s))
      return
    }
    const url = `${normalizarServidor(servidor)}/api/avatares/${encodeURIComponent(usuario)}?v=${versao}`
    const pronto = cache.get(url)
    if (pronto) { pronto.then((s) => (src = s)); return }
    const p = buscar(url).then(async (r) => (r.ok ? URL.createObjectURL(await r.blob()) : null)).catch(() => null)
    cache.set(url, p)
    p.then((s) => (src = s))
  })

  const iniciais = $derived(nome.trim().split(/\s+/).slice(0, 2).map((x) => x[0]?.toUpperCase() ?? '').join('') || '?')
  // cor padrão estável a partir do nome de usuário
  const PADRAO = ['#9b2c2c', '#b7791f', '#5f9e5c', '#3b6ea8', '#7b4fa6', '#2c7a7b', '#b83280', '#4a5568']
  const corFinal = $derived(cor ?? PADRAO[[...usuario].reduce((a, c) => a + c.charCodeAt(0), 0) % PADRAO.length])
</script>

<script lang="ts" module>
  const Avatar_cache = new Map<string, Promise<string | null>>()
</script>

<span class="avatar" style="--t: {tamanho}px; --cor: {corFinal}" title={nome} aria-hidden="true">
  {#if src}<img {src} alt="" />{:else}<span class="ini">{iniciais}</span>{/if}
</span>

<style>
  .avatar {
    width: var(--t); height: var(--t); flex: none; border-radius: 50%; overflow: hidden;
    display: inline-grid; place-items: center; background: var(--cor); color: #fff;
    box-shadow: 0 0 0 2px var(--cor);
  }
  img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .ini { font-weight: 700; font-size: calc(var(--t) * 0.4); line-height: 1; letter-spacing: 0.02em; }
</style>

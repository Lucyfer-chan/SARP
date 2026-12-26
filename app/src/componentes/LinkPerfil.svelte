<script lang="ts">
  // Foto e nome de alguém, com link para a página de perfil (de onde dá para adicionar como amigo).
  import { estado } from '../lib/estado.svelte'
  import Avatar from './Avatar.svelte'

  let { usuario, nome, cor = null, versao, tamanho = 22, foto = true, texto = true, rotulo }: {
    usuario: string
    nome?: string
    cor?: string | null
    /** versão da foto; sem ela, a foto e a cor vêm do perfil público da pessoa */
    versao?: number | null
    tamanho?: number
    /** mostra a foto */
    foto?: boolean
    /** mostra o nome */
    texto?: boolean
    /** o que escrever no lugar do nome (ex.: "Bia (bia)") */
    rotulo?: string
  } = $props()

  // Quem chama sem a versão da foto (vitrine, pedidos): busca o perfil uma vez e guarda por 5 minutos.
  let doPerfil = $state<{ cor: string | null; avatar: number | null } | null>(null)
  $effect(() => {
    doPerfil = null
    if (versao !== undefined || !foto || !usuario || !estado.conta) return
    const u = usuario
    perfilResumido(u).then((p) => { if (u === usuario) doPerfil = p })
  })
  const corFinal = $derived(doPerfil?.cor ?? cor)
  const versaoFinal = $derived(versao !== undefined ? versao : (doPerfil?.avatar ?? null))
</script>

<script lang="ts" module>
  const resumos = new Map<string, { quando: number; p: Promise<{ cor: string | null; avatar: number | null } | null> }>()
  function perfilResumido(usuario: string) {
    const chave = usuario.toLowerCase()
    const c = resumos.get(chave)
    if (c && Date.now() - c.quando < 300_000) return c.p
    const p = estado.perfilDe(usuario).then((r) => ({ cor: r.cor, avatar: r.avatar }), () => null)
    resumos.set(chave, { quando: Date.now(), p })
    return p
  }
</script>

<a class="link-perfil" href="#/perfil/{encodeURIComponent(usuario)}" title="Ver o perfil de {nome || usuario}"
   aria-label={texto ? undefined : `Perfil de ${nome || usuario}`}>
  {#if foto}<Avatar {usuario} nome={nome || usuario} cor={corFinal} versao={versaoFinal} {tamanho} />{/if}
  {#if texto}<span class="nome">{rotulo ?? nome ?? usuario}</span>{/if}
</a>

<style>
  .link-perfil { display: inline-flex; align-items: center; gap: 0.4rem; color: inherit; text-decoration: none; border-radius: 999px; }
  .link-perfil:hover .nome { text-decoration: underline; text-underline-offset: 0.15em; }
  .link-perfil:focus-visible { outline: 2px solid var(--acento); outline-offset: 2px; }
</style>

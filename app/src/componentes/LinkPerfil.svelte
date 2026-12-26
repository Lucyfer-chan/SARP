<script lang="ts">
  // Foto e nome de alguém, com link para a página de perfil (de onde dá para adicionar como amigo).
  import Avatar from './Avatar.svelte'

  let { usuario, nome, cor = null, versao = null, tamanho = 22, foto = true, texto = true, rotulo }: {
    usuario: string
    nome?: string
    cor?: string | null
    versao?: number | null
    tamanho?: number
    /** mostra a foto */
    foto?: boolean
    /** mostra o nome */
    texto?: boolean
    /** o que escrever no lugar do nome (ex.: "Bia (bia)") */
    rotulo?: string
  } = $props()
</script>

<a class="link-perfil" href="#/perfil/{encodeURIComponent(usuario)}" title="Ver o perfil de {nome || usuario}"
   aria-label={texto ? undefined : `Perfil de ${nome || usuario}`}>
  {#if foto}<Avatar {usuario} nome={nome || usuario} {cor} {versao} {tamanho} />{/if}
  {#if texto}<span class="nome">{rotulo ?? nome ?? usuario}</span>{/if}
</a>

<style>
  .link-perfil { display: inline-flex; align-items: center; gap: 0.4rem; color: inherit; text-decoration: none; border-radius: 999px; }
  .link-perfil:hover .nome { text-decoration: underline; text-underline-offset: 0.15em; }
  .link-perfil:focus-visible { outline: 2px solid var(--acento); outline-offset: 2px; }
</style>

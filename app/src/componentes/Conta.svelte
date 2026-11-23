<script lang="ts">
  // #/conta: quem não está conectado vê "Entrar"; quem está vê "Minha conta".
  import { estado } from '../lib/estado.svelte'
  import Entrar from './Entrar.svelte'
  import MinhaConta from './MinhaConta.svelte'

  let { irPara }: { irPara: (rota: string) => void } = $props()
</script>

{#if estado.conta}
  <MinhaConta {irPara} />
{:else}
  <Entrar {irPara} />
{/if}

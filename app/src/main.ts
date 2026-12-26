import { aplicarTema } from './lib/tema.svelte'
import { mount } from 'svelte'
import './app.css'
import App from './App.svelte'
import { plataforma } from './lib/plataforma'
import { vigiarErros } from './lib/relatos.svelte'
import { vigiarAtualizacoes } from './lib/atualizacao.svelte'

aplicarTema()
vigiarErros()
const app = mount(App, { target: document.getElementById('app')! })

// Funcionar sem internet: registra o service worker quando o navegador permite.
// (nos apps instalados não precisa: o app já vem dentro do instalador)
if (plataforma === 'web' && 'serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('./sw.js')
    .then(vigiarAtualizacoes)
    .catch(() => { /* sem offline neste endereço */ })
}

export default app

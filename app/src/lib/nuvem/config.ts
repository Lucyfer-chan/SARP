// Configuração do SARP na nuvem (Firebase). Não é segredo: vai dentro do app.
// A segurança vem das regras do Firestore (firebase/firestore.rules).
export const firebaseConfig = {
  apiKey: 'AIzaSyBn_896d1ze--eznlkRhXdWTXnYAMJxAQY',
  authDomain: 'sarp-openproject.firebaseapp.com',
  projectId: 'sarp-openproject',
  storageBucket: 'sarp-openproject.firebasestorage.app',
  messagingSenderId: '2247545774',
  appId: '1:2247545774:web:e6d1285a11046308ca2e3f',
}

/** "Endereço" de servidor que a conta guarda quando é da nuvem. */
export const NUVEM = 'nuvem:firebase'

/** A tela de entrar começa na nuvem? (VITE_NUVEM=firebase na compilação) */
export const nuvemPadrao = import.meta.env.VITE_NUVEM === 'firebase'

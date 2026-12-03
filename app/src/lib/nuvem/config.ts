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

/** "Endereço" que a conta guarda: o SARP fica na nuvem. */
export const NUVEM = 'nuvem:firebase'

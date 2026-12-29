import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

// No programa do Linux (WebKit, em tauri://localhost), getAuth e os logins por janela esperam para
// sempre uma página do Google: o login ficava em "Aguarde…". Ver ligarAuth, em base.ts.
it('o login não usa getAuth nem o resolvedor de janelas do Firebase', () => {
  const s = readFileSync(join(__dirname, 'base.ts'), 'utf8')
  expect(s).toContain('initializeAuth(')
  expect(s.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '')).not.toMatch(/getAuth|popupRedirectResolver|browserPopupRedirectResolver/)
})

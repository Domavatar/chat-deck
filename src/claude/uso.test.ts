import { expect, it } from 'vitest'
import { interpretarUso } from './uso'

const agora = new Date(2026, 11, 29, 10, 0)
const TEXTO = `You are currently using your subscription to power your Claude Code usage

Current session: 24% used · 2h 34m of 5h · resets Dec 29, 1:20pm (America/Bahia)
Current week (all models): 5% used · day 3 of 7 · resets Jan 2, 2027, 8pm (America/Bahia)
Current week (Fable): 80% used · resets Jan 2, 2027, 8pm (America/Bahia)`

it('lê a sessão e a semana, com a hora em que renovam', () => {
  expect(interpretarUso(TEXTO, agora)).toEqual({
    sessao: { porcento: 24, renovaEm: new Date(2026, 11, 29, 13, 20).getTime() },
    semana: { porcento: 5, renovaEm: new Date(2027, 0, 2, 20).getTime() },
    lidoEm: agora.getTime(),
  })
})

it('texto em outro formato não vira número inventado', () => {
  expect(interpretarUso('Usage is not available', agora)).toBeNull()
  expect(interpretarUso(TEXTO.replaceAll(/resets [^(]+/g, 'resets soon '), agora)?.sessao).toEqual({ porcento: 24, renovaEm: null })
})

import { expect, it } from 'vitest'
import type { Card } from './contratos'
import { quemAcordar } from './regras'

it('quem acorda na subida: nunca o pausado, e o que dorme só por um motivo', () => {
  const doBanco = (id: string, resto: Partial<Card>) => ({ id, ordem: 0, pausado: false, sempreAcordado: false, dormindo: true, ...resto }) as Card
  const cards = [
    doBanco('aberto', { dormindo: false }),
    doBanco('dorme', {}),
    doBanco('sempre', { sempreAcordado: true }),
    doBanco('mensagem', {}),
    doBanco('pausado', { pausado: true, sempreAcordado: true }),
  ]
  const esperando = new Map([['mensagem', 1], ['pausado', 1]])
  expect(quemAcordar(cards, esperando).map(({ id }) => id)).toEqual(['aberto', 'sempre', 'mensagem'])
})

import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { juntarSaida, type SaidaJunta } from './saida'

let enviados: string[]
let saida: SaidaJunta
beforeEach(() => {
  vi.useFakeTimers()
  enviados = []
  saida = juntarSaida((dados) => enviados.push(dados))
})
afterEach(() => vi.useRealTimers())

it('o primeiro pedaço vai na hora, e os seguintes juntos e em ordem a cada 16 ms', () => {
  for (const dados of ['a', 'b', 'c']) saida.receber(dados)
  expect(enviados).toEqual(['a'])
  vi.advanceTimersByTime(16)
  expect(enviados).toEqual(['a', 'bc'])
  saida.receber('d')
  expect(enviados).toEqual(['a', 'bc'])
  vi.advanceTimersByTime(32)
  expect(enviados).toEqual(['a', 'bc', 'd'])
  expect(vi.getTimerCount()).toBe(0)
  saida.receber('e')
  expect(enviados.at(-1)).toBe('e')
})

it('soltar entrega o que esperava, e descartar não', () => {
  for (const dados of ['a', 'b']) saida.receber(dados)
  saida.soltar()
  expect(enviados).toEqual(['a', 'b'])
  for (const dados of ['c', 'd']) saida.receber(dados)
  saida.descartar()
  vi.runAllTimers()
  expect(enviados).toEqual(['a', 'b', 'c'])
})

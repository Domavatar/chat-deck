import { expect, it } from 'vitest'
import type { Atividade, CardNaTela } from './contratos'
import { chamadosPrimeiro, ehAntigo, maisRecente, ultimaAbertura } from './regras'

const card = (id: string, atividade: Atividade, abertoEm: number | null = null) => ({ id, atividade, abertoEm }) as CardNaTela

it('antigo é quem dorme ou está pausado', () => {
  const atividades: Atividade[] = ['iniciando', 'trabalhando', 'precisa_de_voce', 'parado', 'interrompido', 'dormindo', 'pausado', 'falhou']
  expect(atividades.filter((atividade) => ehAntigo({ atividade }))).toEqual(['dormindo', 'pausado'])
})

it('quem precisa da pessoa sobe, e o resto não sai do lugar', () => {
  const cards = [card('a', 'parado'), card('b', 'precisa_de_voce'), card('c', 'trabalhando'), card('d', 'precisa_de_voce')]
  expect(chamadosPrimeiro(cards).map(({ id }) => id)).toEqual(['b', 'd', 'a', 'c'])
})

it('ordena pela última abertura, com quem não tem data no fim', () => {
  const cards = [card('sem', 'dormindo'), card('velho', 'dormindo', 1), card('novo', 'dormindo', 9)]
  expect(cards.toSorted(maisRecente).map(({ id }) => id)).toEqual(['novo', 'velho', 'sem'])
  expect([ultimaAbertura(cards), ultimaAbertura(cards.slice(0, 1)), ultimaAbertura([])]).toEqual([9, null, null])
})

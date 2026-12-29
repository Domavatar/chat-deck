import { expect, it } from 'vitest'
import type { CardNaTela } from '../nucleo/contratos'
import { nomeDaPasta } from '../nucleo/regras'
import { agrupar, andamento, nomeComAndamento, precisam, quandoRenova, quemAbrir, textoDoErro, textoEsperando } from './textos'

const card = (nome: string, pasta: string, ordem: number, atividade: CardNaTela['atividade'] = 'parado') =>
  ({ nome, pasta, ordem, atividade }) as CardNaTela

it('agrupa pelo nome da última pasta, na ordem dos cards', () => {
  const grupos = agrupar([card('c', 'C:\\a\\site', 2), card('a', 'C:\\x\\app\\', 0), card('b', 'D:/y/site', 1)])
  expect(grupos.map(([projeto, cards]) => [projeto, cards.map((c) => c.nome)])).toEqual([
    ['app', ['a']],
    ['site', ['b', 'c']],
  ])
  expect(nomeDaPasta('C:\\')).toBe('C:')
})

it('conta quem precisa de você e as mensagens esperando', () => {
  expect(precisam(andamento([card('a', 'x', 0)]).chamam)).toBe('')
  expect(precisam(andamento([card('a', 'x', 0, 'precisa_de_voce'), card('b', 'x', 1, 'precisa_de_voce')]).chamam)).toBe('2 need you')
  expect(textoEsperando(1)).toBe('1 message waiting')
})

it('tira o embrulho do Electron do erro', () => {
  expect(textoDoErro(new Error("Error invoking remote method 'ligar': Error: card não existe"))).toBe('card não existe')
})

it('a aba abre quem chama, depois quem roda, depois quem dorme, e nunca o pausado', () => {
  const cards = [card('p', 'x', 0, 'pausado'), card('d', 'x', 1, 'dormindo'), card('r', 'x', 2), card('c', 'x', 3, 'precisa_de_voce')]
  expect([4, 3, 2, 1].map((n) => quemAbrir(cards.slice(0, n))?.nome)).toEqual(['c', 'r', 'd', undefined])
})

it('diz a hora em que o uso renova, e o dia quando não é hoje', () => {
  const agora = new Date(2026, 11, 29, 10)
  expect(quandoRenova(new Date(2026, 11, 29, 13, 20).getTime(), agora)).toBe('resets at 13:20')
  expect(quandoRenova(new Date(2027, 0, 2, 20).getTime(), agora)).toBe('resets Sat at 20:00')
  expect(quandoRenova(null, agora)).toBe('')
})

it('a aba conta quem roda e quem terminou, e abre primeiro quem terminou', () => {
  const cards = [card('r', 'x', 0, 'trabalhando'), { ...card('t', 'x', 1), terminou: true }, { ...card('u', 'x', 2), terminou: true }]
  expect(andamento(cards)).toEqual({ chamam: 0, rodando: 1, terminaram: 2 })
  expect(nomeComAndamento('loja', andamento(cards))).toBe('loja, 1 working, 2 finished')
  expect(andamento([card('p', 'x', 0)])).toEqual({ chamam: 0, rodando: 0, terminaram: 0 })
  expect(quemAbrir(cards)?.nome).toBe('t')
})

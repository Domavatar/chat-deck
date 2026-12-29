import { expect, it } from 'vitest'
import type { CardNaTela } from '../nucleo/contratos'
import { andamento, detalheDoAntigo, estadoDe, nomeComAndamento, quandoAbriu, quandoRenova, quemAbrir, siglas } from './textos'

const agora = new Date(2027, 0, 1, 10)
const em = (...partes: [number, number, number, number?, number?]) => new Date(...partes).getTime()

it('diz quando o chat foi aberto', () => {
  expect(quandoAbriu(em(2027, 0, 1, 9, 5), agora)).toBe('today, 09:05')
  expect(quandoAbriu(em(2026, 11, 31, 23, 59), agora)).toBe('yesterday')
  expect(quandoAbriu(em(2026, 11, 22), agora)).toBe('Dec 22, 2026')
  expect(quandoAbriu(em(2026, 11, 2), new Date(2026, 11, 29))).toBe('Dec 2')
  expect(quandoAbriu(null, agora)).toBe('')
})

it('o antigo diz se está pausado ou se terminou sem a pessoa ver', () => {
  const card = (resto: Partial<CardNaTela>) => ({ atividade: 'dormindo', abertoEm: em(2026, 11, 31), ...resto }) as CardNaTela
  expect(detalheDoAntigo(card({ atividade: 'pausado' }), agora)).toBe('Paused, yesterday')
  expect(detalheDoAntigo(card({ terminou: true }), agora)).toBe('Finished, yesterday')
  expect(detalheDoAntigo(card({ atividade: 'pausado', abertoEm: null }), agora)).toBe('Paused')
})

it('Finished é o parado que terminou sem a pessoa ver; quem falhou continua Failed', () => {
  const card = (atividade: string) => ({ atividade, terminou: true }) as CardNaTela
  expect([estadoDe(card('parado')), estadoDe(card('falhou'))]).toEqual(['terminou', 'falhou'])
  expect(andamento([card('parado'), card('falhou')]).terminaram).toBe(1)
})

it('o nome do projeto conta o andamento para quem não vê as bolas', () => {
  expect(nomeComAndamento('loja', { chamam: 2, rodando: 1, terminaram: 0 })).toBe('loja, 2 need you, 1 working')
})

it('faz siglas curtas e numera as repetidas', () => {
  expect(siglas(['coffee-shop', 'Código_Solto', 'claude-site', 'horta', 'x', '...'])).toEqual(['CS', 'CS2', 'CS3', 'HO', 'X', '..'])
})

it('diz quando o uso renova', () => {
  expect(quandoRenova(em(2027, 0, 1, 17), agora)).toBe('resets at 17:00')
  expect(quandoRenova(em(2027, 0, 7, 9), agora)).toBe('resets Thu at 09:00')
})

it('o projeto não acorda quem dorme se houver alguém acordado, nem quando o que dorme terminou sem a pessoa ver', () => {
  const card = (id: string, atividade: string, terminou = false) => ({ id, atividade, terminou, ordem: Number(id) }) as CardNaTela
  const dorme = card('0', 'dormindo', true)
  expect(quemAbrir([dorme, card('1', 'parado'), card('2', 'trabalhando')])?.id).toBe('2')
  expect(quemAbrir([dorme, card('1', 'iniciando')])?.id).toBe('1')
  expect(quemAbrir([dorme, card('1', 'pausado')])?.id).toBe('0')
})

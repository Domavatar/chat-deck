// @vitest-environment jsdom
import { act, render, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { CardNaTela, EstadoDaTela } from '../nucleo/contratos'
import { botoes, card, centralDeMentira, clicar, faixa, LIGADAS } from './mentira'
import { App } from './App'
import { PEDIDO_DE_PREPARO } from './ajudas'

afterEach(() => void vi.useRealTimers())

const SO_PREPARO = { ...LIGADAS, dicas: false }
const SO_DICAS = { ...LIGADAS, preparar: false }

async function abre(cards: CardNaTela[], resto: Partial<EstadoDaTela>, projeto?: string) {
  const tudo = centralDeMentira(cards, resto)
  render(<App central={tudo.central} />)
  await waitFor(() => expect(document.getElementById('novo-chat')).not.toBeNull())
  if (projeto) await clicar(projeto)
  return tudo
}
const diz = (texto: string) => waitFor(() => expect(faixa()?.textContent).toContain(texto))

it('o preparo só aparece com um projeto escolhido, e Not now vale para aquele projeto', async () => {
  const { central, agora } = await abre([card('1', 'api'), card('2', 'fotos', 'album')], { ajudas: SO_PREPARO })
  expect(faixa()).toBeNull()
  expect(central.conferirPreparo).not.toHaveBeenCalled()
  await clicar('loja')
  await diz('Not prepared yet')
  await clicar('Not now')
  expect(faixa()).toBeNull()
  expect(agora().abas).toEqual({ loja: { semPreparo: true } })
  expect(document.activeElement?.id).toBe('abrir-1')
  await clicar('album')
  await diz('Not prepared yet')
})

it('diz qual arquivo já existe, e com os dois não aparece', async () => {
  const { central } = centralDeMentira([card('1', 'api'), card('2', 'fotos', 'album')], { ajudas: SO_PREPARO })
  central.conferirPreparo.mockResolvedValueOnce({ regras: false, estado: true }).mockResolvedValueOnce({ regras: true, estado: true })
  render(<App central={central} />)
  await clicar('loja')
  await diz('Already has STATE.md')
  await clicar('album')
  await waitFor(() => expect(central.conferirPreparo).toHaveBeenCalledTimes(2))
  expect(faixa()).toBeNull()
  expect(botoes()).toContain('Prepare this project')
})

it('prepara num chat que pede permissão, acompanha o chat e confere de novo só quando ele para', async () => {
  const { central, muda, agora } = await abre([card('1', 'api')], { ajudas: SO_PREPARO }, 'loja')
  await diz('Not prepared yet')
  const [doMenu, daFaixa] = [...document.querySelectorAll('button')].filter((b) => b.textContent === 'Prepare this project')
  expect(doMenu!.closest('.menu')).not.toBeNull()
  await act(async () => daFaixa!.click())
  expect(central.criarCard).toHaveBeenCalledWith({ nome: 'Preparation', pasta: 'C:\\projetos\\loja', modelo: null, modoPermissao: 'default', sessaoId: null, primeiroPedido: PEDIDO_DE_PREPARO })
  const com = (resto: Partial<CardNaTela>) => muda({ cards: [card('1', 'api'), card('9', 'Preparation', 'loja', resto)] })
  await com({ atividade: 'trabalhando' })
  await diz('Preparing...')
  await com({ atividade: 'precisa_de_voce' })
  await com({ atividade: 'trabalhando' })
  expect(central.conferirPreparo).toHaveBeenCalledTimes(1)
  await com({ atividade: 'parado' })
  expect(central.conferirPreparo).toHaveBeenCalledTimes(2)
  await diz('Preparing...')
  await com({ atividade: 'dormindo' })
  await diz('Not prepared yet')
  await com({ atividade: 'trabalhando' })
  central.conferirPreparo.mockResolvedValue({ regras: true, estado: true })
  await com({ atividade: 'parado' })
  await diz('Prepared')
  await clicar('Got it')
  expect(agora().abas).toEqual({ loja: { semPreparo: true } })
})

it('pelo menu, abre o chat de preparo que já existe em vez de criar outro', async () => {
  const { central } = await abre([card('1', 'api'), card('9', 'Preparation', 'loja', { atividade: 'dormindo' })], { ajudas: SO_PREPARO, abas: { loja: { semPreparo: true } } })
  await clicar('Prepare this project')
  expect(central.criarCard).not.toHaveBeenCalled()
  expect(central.acordar).toHaveBeenCalledWith('9')
  await diz('Not prepared yet')
})

it('desligadas, não conferem nada, não põem item no menu nem faixa', async () => {
  const { central } = await abre([card('1', 'api', 'loja', { atividade: 'precisa_de_voce' })], {}, 'loja, 1 needs you')
  expect(central.conferirPreparo).not.toHaveBeenCalled()
  expect(faixa()).toBeNull()
  expect(botoes()).not.toContain('Prepare this project')
})

it('a dica passa na frente do preparo, que volta depois do Got it', async () => {
  const { muda, agora } = await abre([card('1', 'api')], { ajudas: LIGADAS }, 'loja')
  await diz('Not prepared yet')
  await muda({ cards: [card('1', 'api', 'loja', { atividade: 'precisa_de_voce' })] })
  await diz('When a chat says “Needs you”')
  expect(document.querySelectorAll('[aria-label="Guidance"]')).toHaveLength(1)
  await clicar('Got it')
  expect(agora().dicasVistas).toEqual(['precisa'])
  expect(document.activeElement?.id).toBe('abrir-1')
  await diz('Not prepared yet')
})

it.each<[string, Partial<CardNaTela>, Partial<CardNaTela>, string]>([
  ['dormiu', {}, { atividade: 'dormindo' }, 'api is asleep to save memory.'],
  ['ligar', { atividade: 'pausado' }, { atividade: 'iniciando' }, 'tela and api can work together.'],
  ['longa', { atividade: 'trabalhando' }, { conversaLonga: true }, 'This conversation is long.'],
  ['terminou', { atividade: 'trabalhando' }, { terminou: true }, 'api finished while you were away.'],
])('a dica %s aparece no momento dela', async (nome, antes, depois, texto) => {
  const outro = card('2', 'tela')
  const { muda } = await abre([card('1', 'api', 'loja', antes), outro], { ajudas: SO_DICAS })
  if (nome === 'longa') await clicar('api')
  expect(faixa()).toBeNull()
  await muda({ cards: [card('1', 'api', 'loja', depois), outro] })
  await diz(texto)
})

it('o segundo momento espera a próxima vez, e a dica vista não volta', async () => {
  const dois = (um: CardNaTela['atividade'], outro: CardNaTela['atividade']) => ({
    cards: [card('1', 'chat 1', 'loja', { atividade: um, ligadoA: ['2'] }), card('2', 'chat 2', 'loja', { atividade: outro, ligadoA: ['1'] })],
  })
  const { muda } = await abre(dois('parado', 'parado').cards, { ajudas: SO_DICAS })
  await muda(dois('precisa_de_voce', 'dormindo'))
  await diz('Needs you')
  await clicar('Got it')
  expect(faixa()).toBeNull()
  await muda(dois('parado', 'parado'))
  await muda(dois('precisa_de_voce', 'parado'))
  expect(faixa()).toBeNull()
  await muda(dois('parado', 'dormindo'))
  await diz('chat 2 is asleep')
})

it('ao abrir a janela, quem já dormia não vira dica; quem já chama, sim', async () => {
  const dorme = card('1', 'api', 'loja', { atividade: 'dormindo' })
  await abre([dorme, card('2', 'tela')], { ajudas: SO_DICAS })
  expect(faixa()).toBeNull()
  document.body.innerHTML = ''
  await abre([dorme, card('2', 'tela', 'loja', { atividade: 'precisa_de_voce' })], { ajudas: SO_DICAS })
  await diz('Needs you')
})

it('a dica do Esc espera dois minutos de trabalho seguido na tela', async () => {
  const trabalha = card('1', 'api', 'loja', { atividade: 'trabalhando' })
  await abre([trabalha], { ajudas: SO_DICAS })
  vi.useFakeTimers()
  await act(async () => document.getElementById('abrir-1')!.click())
  await act(async () => vi.advanceTimersByTime(119_000))
  expect(faixa()).toBeNull()
  await act(async () => vi.advanceTimersByTime(1_000))
  expect(faixa()!.textContent).toContain('press Esc')
})

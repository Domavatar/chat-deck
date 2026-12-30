// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { render } from '@testing-library/react'
import { expect, it } from 'vitest'
import { CORES } from '../nucleo/contratos'
import { botoes, card, centralDeMentira, clicar, DESLIGADAS, dialogo, LIGADAS, marcar } from './mentira'
import { App } from './App'

const cor = () => document.documentElement.dataset.cor

it('a cor escolhida em Settings vale na hora e fica guardada para o primeiro desenho', async () => {
  const { central } = centralDeMentira([card('1', 'api')])
  render(<App central={central} />)
  await clicar('Settings')
  expect(cor()).toBe('blue')
  const roxo = await marcar('Purple')
  expect(central.configurar).toHaveBeenCalledWith({ cor: 'purple' })
  expect(cor()).toBe('purple')
  expect(roxo.checked).toBe(true)
  expect(localStorage.getItem('cor')).toBe('purple')
})

it('cada paleta define as mesmas variáveis, e nenhuma mexe nas cores de estado nem no terminal', () => {
  const css = readFileSync('src/janela/estilo.css', 'utf8')
  const variaveis = (nome: string) => [...css.match(new RegExp(`\\[data-cor='${nome}'\\] \\{([^}]*)\\}`))![1]!.matchAll(/--[\w-]+/g)].map(String)
  const daAzul = variaveis('blue')
  for (const nome of CORES) expect(variaveis(nome)).toEqual(daAzul)
  for (const fixa of ['--terminal', '--trabalhando', '--ok', '--chamado', '--erro']) expect(daAzul).not.toContain(fixa)
})

const interruptor = (nome: string) => document.querySelector<HTMLInputElement>(`[role="switch"][aria-label="${nome}"]`)!

it('cada ajuda se desliga sozinha, sem mexer nas outras', async () => {
  const { central } = centralDeMentira([card('1', 'api')], { ajudas: LIGADAS })
  render(<App central={central} />)
  await clicar('Settings')
  await marcar('Starting points')
  expect(central.configurar).toHaveBeenLastCalledWith({ ajudas: { ...LIGADAS, comecos: false } })
  expect(interruptor('Starting points').checked).toBe(false)
  expect(interruptor('Good habits').checked).toBe(true)
})

it('sem o campo ajudas, todas aparecem desligadas; um botão liga e desliga todas', async () => {
  const { central } = centralDeMentira([card('1', 'api')])
  render(<App central={central} />)
  await clicar('Settings')
  expect([...document.querySelectorAll<HTMLInputElement>('[role="switch"]')].map(({ checked }) => checked)).toEqual([false, false, false, false, false])
  expect(botoes(dialogo()!)).not.toContain('Show tips again')
  await clicar('Turn all on')
  expect(central.configurar).toHaveBeenLastCalledWith({ ajudas: LIGADAS })
  await clicar('Turn all off')
  expect(central.configurar).toHaveBeenLastCalledWith({ ajudas: DESLIGADAS })
})

it('Show tips again esquece as dicas vistas', async () => {
  const { central } = centralDeMentira([card('1', 'api')], { ajudas: LIGADAS, dicasVistas: ['precisa', 'parar'] })
  render(<App central={central} />)
  await clicar('Settings')
  await clicar('Show tips again')
  expect(central.configurar).toHaveBeenLastCalledWith({ dicasVistas: [] })
})

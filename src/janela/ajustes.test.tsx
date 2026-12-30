// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { render } from '@testing-library/react'
import { expect, it } from 'vitest'
import { CORES } from '../nucleo/contratos'
import { card, centralDeMentira, clicar, marcar } from './mentira'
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

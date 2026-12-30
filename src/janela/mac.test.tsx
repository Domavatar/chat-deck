// @vitest-environment jsdom
import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { botoes, card, centralDeMentira, clicar } from './mentira'
import { Terminal as Xterm } from '@xterm/xterm'
import { App } from './App'

// Antes dos imports: o sistema é lido uma vez, quando a janela carrega.
vi.hoisted(() => Object.defineProperty(navigator, 'platform', { value: 'MacIntel', configurable: true }))

const cards = [card('1', 'api'), card('2', 'site'), card('3', 'notas', 'jardim')]

async function abrir() {
  const { central } = centralDeMentira(cards)
  render(<App central={central} />)
  await waitFor(() => expect(doChat('1')).toBeTruthy())
  return central
}
const terminais = () => [...document.querySelectorAll('section.terminal')].map((t) => t.getAttribute('aria-label'))
const doChat = (id: string) => document.getElementById(`abrir-${id}`)!
const clique = (id: string, teclas = {}) => act(async () => void fireEvent.click(doChat(id), teclas))
const encolhida = () => document.querySelector('nav.projetos')!.classList.contains('encolhida')
const tecla = (alvo: Element, teclas: object) => act(async () => void fireEvent.keyDown(alvo, teclas))

it('Cmd+clique abre ao lado, e Ctrl+clique não', async () => {
  await abrir()
  await clique('1')
  await clique('2', { metaKey: true })
  expect(terminais()).toEqual(['api terminal', 'site terminal'])
  await clique('1', { ctrlKey: true })
  await clique('3', { ctrlKey: true })
  expect(terminais()).not.toContain('api terminal')
})

it('Cmd+B encolhe os projetos também a partir do terminal, e Ctrl+B fica para o Claude', async () => {
  await abrir()
  await clique('1')
  await tecla(document.body, { key: 'b', ctrlKey: true })
  await tecla(document.querySelector('.tela')!, { key: 'b', ctrlKey: true })
  expect(encolhida()).toBe(false)
  await tecla(document.querySelector('.tela')!, { key: 'b', metaKey: true })
  expect(encolhida()).toBe(true)
  expect(botoes()).toContain('Show project names (⌘B)')
})

it('Cmd+Shift+seta muda a ordem dos projetos, e Ctrl+Shift+seta não', async () => {
  const central = await abrir()
  const projeto = [...document.querySelectorAll('.lista-de-projetos button')].find((b) => b.textContent?.includes('jardim'))!
  await tecla(projeto, { key: 'ArrowUp', ctrlKey: true, shiftKey: true })
  expect(central.configurar).not.toHaveBeenCalled()
  await tecla(projeto, { key: 'ArrowUp', metaKey: true, shiftKey: true })
  expect(central.configurar).toHaveBeenCalled()
})

it('nenhum texto da tela cita Ctrl ou Windows', async () => {
  await abrir()
  expect(document.body.textContent).toContain('⌘-click opens it beside')
  await clicar('Settings')
  expect(document.body.textContent).toContain('Start at login')
  expect(document.body.innerHTML).toContain('⇧⌘↑ and ⇧⌘↓')
  expect(document.body.innerHTML).not.toMatch(/Ctrl|Windows/)
})

it('no terminal, Ctrl+C e Ctrl+V vão para o Claude mesmo com texto selecionado, e Cmd+C e Cmd+V passam', async () => {
  const instalar = vi.spyOn(Xterm.prototype, 'attachCustomKeyEventHandler')
  await abrir()
  await clique('1')
  const passa = instalar.mock.calls[0]![0]
  for (const modo of [{ ctrlKey: true }, { metaKey: true }])
    for (const key of ['c', 'v', 'b']) {
      const evento = new KeyboardEvent('keydown', { key, cancelable: true, ...modo })
      expect(passa(evento)).toBe(true)
      expect(evento.defaultPrevented).toBe(false)
    }
})

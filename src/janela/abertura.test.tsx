// @vitest-environment jsdom
import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { SituacaoDoClaude } from '../nucleo/contratos'
import { centralDeMentira, clicar, dialogo, LIGADAS } from './mentira'
import { App } from './App'

const passos = () => [...document.querySelectorAll('.abertura li')].map((li) => `${li.querySelector('strong')!.textContent}: ${li.lastElementChild!.textContent}`)
const voltar = () => act(async () => void window.dispatchEvent(new Event('focus')))

async function abre(situacao: SituacaoDoClaude, ajudas = LIGADAS) {
  const tudo = centralDeMentira([], { ajudas })
  tudo.central.conferirClaude.mockResolvedValue(situacao)
  render(<App central={tudo.central} />)
  await waitFor(() => expect(document.body.textContent).not.toMatch(/Loading|Checking/))
  return tudo
}

it('sem o Claude, manda instalar, e confere de novo no botão e na volta à janela', async () => {
  const { central } = await abre({ instalado: false, conectado: null })
  expect(passos()).toEqual(['Install Claude Code: To do', 'Connect your Claude account: Next', 'Choose your first folder: Next'])
  const abrir = vi.spyOn(window, 'open').mockReturnValue(null)
  await clicar('Open install page')
  expect(abrir.mock.calls[0]![0]).toMatch(/^https:\/\/code\.claude\.com\//)
  await clicar('Check again')
  expect(central.conferirClaude).toHaveBeenCalledTimes(2)
  central.conferirClaude.mockResolvedValue({ instalado: true, conectado: false })
  await voltar()
  expect(passos().slice(0, 2)).toEqual(['Claude Code is installed: Done', 'Connect your Claude account: To do'])
  central.conferirClaude.mockResolvedValue({ instalado: true, conectado: true })
  await clicar('Sign in')
  expect(central.entrarNaConta).toHaveBeenCalledTimes(1)
  expect(passos()[1]).toBe('Your account is connected: Done')
  const vezes = central.conferirClaude.mock.calls.length
  await voltar()
  expect(central.conferirClaude).toHaveBeenCalledTimes(vezes)
})

it('quando não dá para conferir, diz isso e ainda deixa pular', async () => {
  const { central, agora } = await abre({ instalado: true, conectado: null })
  expect(passos()[1]).toBe('Your Claude account: Couldn’t check')
  central.conferirClaude.mockRejectedValue(new Error('x'))
  await clicar('Check again')
  expect(passos()[0]).toBe('Claude Code: Couldn’t check')
  await clicar('Skip setup')
  expect(agora().ajudas).toEqual({ ...LIGADAS, abertura: false })
  expect(document.body.textContent).toContain('No chats yet')
})

it('com tudo pronto, escolhe a pasta, cria o primeiro chat nela e não volta', async () => {
  const { central, agora } = await abre({ instalado: true, conectado: true })
  expect(passos()).toHaveLength(3)
  central.escolherPasta.mockResolvedValue('C:\\projetos\\horta')
  await clicar('Choose folder')
  expect(passos()[2]).toBe('First folder: horta: Done')
  await clicar('Create first chat')
  fireEvent.change(dialogo()!.querySelector('input')!, { target: { value: 'Rega' } })
  await act(async () => void fireEvent.submit(dialogo()!.querySelector('form')!))
  expect(central.criarCard).toHaveBeenCalledWith(expect.objectContaining({ nome: 'Rega', pasta: 'C:\\projetos\\horta' }))
  expect(agora().ajudas!.abertura).toBe(false)
})

it('oferece trazer as conversas que já existem', async () => {
  const { central } = centralDeMentira([], { ajudas: LIGADAS })
  central.listarConversas.mockResolvedValue({ conversas: [{ sessaoId: 'a', titulo: 'x', semTitulo: false, pasta: 'C:\\p\\x', ultimaAtividade: 1, aberta: false }], semPasta: 0 })
  render(<App central={central} />)
  await waitFor(() => expect(passos()[2]).toBe('Bring chats you already have: Optional'))
  await clicar('Choose chats')
  expect(dialogo()!.getAttribute('aria-label')).toBe('Import chats')
})

it('desligada, mostra a primeira tela simples, com a importação', async () => {
  const { central } = await abre({ instalado: false, conectado: null }, { ...LIGADAS, abertura: false })
  expect(document.body.textContent).toContain('No chats yet')
  expect(central.conferirClaude).not.toHaveBeenCalled()
  await clicar('Import chats')
  await waitFor(() => expect(dialogo()!.textContent).toContain('No conversations to import.'))
})

// @vitest-environment jsdom
import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { expect, it } from 'vitest'
import type { ConversaAchada } from '../nucleo/contratos'
import { botoes, card, centralDeMentira, clicar, dialogo, marcar } from './mentira'
import { App } from './App'

const conversa = (sessaoId: string, titulo: string, projeto: string, dia: number, resto: Partial<ConversaAchada> = {}): ConversaAchada => ({
  sessaoId,
  titulo,
  semTitulo: false,
  pasta: `C:\\projetos\\${projeto}`,
  ultimaAtividade: new Date(2020, 0, dia).getTime(),
  aberta: false,
  ...resto,
})
const VARIAS = [
  conversa('a', 'Vender fotos', 'loja', 2),
  conversa('b', 'why twice?', 'loja', 9, { semTitulo: true }),
  conversa('c', 'Imposto', 'loja', 1, { aberta: true }),
  conversa('d', 'Por ano', 'fotos', 5),
]

async function abre(conversas = VARIAS, semPasta = 0) {
  const { central } = centralDeMentira([card('1', 'api')])
  central.listarConversas.mockResolvedValue({ conversas, semPasta })
  render(<App central={central} />)
  await clicar('Settings')
  await clicar('Import chats...')
  await waitFor(() => expect(dialogo()!.textContent).not.toContain('Looking'))
  return central
}
const caixa = (nome: string) => [...document.querySelectorAll<HTMLInputElement>('.conversas input')].find((i) => i.getAttribute('aria-label') === nome)!
const caixas = () => [...document.querySelectorAll('.conversas input')].map((i) => i.getAttribute('aria-label'))
const buscar = (value: string) => fireEvent.change(dialogo()!.querySelector('[type="search"]')!, { target: { value } })

it('lista por projeto, da mais recente para a mais antiga, sem nada marcado', async () => {
  await abre(VARIAS, 4)
  expect(caixas()).toEqual(['All of loja', '“why twice?”', 'Vender fotos', 'Imposto', 'All of fotos', 'Por ano'])
  expect(caixa('Imposto').disabled).toBe(true)
  expect(dialogo()!.textContent).toContain('Open in another program.')
  expect(dialogo()!.textContent).toContain('4 were left out: their folders weren’t found.')
  expect(dialogo()!.textContent).toContain('None selected')
  expect((document.activeElement as HTMLInputElement).type).toBe('search')
})

it('a caixa do projeto marca todas dele, menos a aberta em outro programa, e mostra a marca parcial', async () => {
  await abre()
  await marcar('Vender fotos')
  expect(caixa('All of loja').indeterminate).toBe(true)
  expect(dialogo()!.textContent).toContain('1 of 3')
  await marcar('All of loja')
  expect(caixa('All of loja')).toMatchObject({ checked: true, indeterminate: false })
  expect(caixa('Imposto').checked).toBe(false)
  await marcar('All of loja')
  expect(dialogo()!.textContent).toContain('None selected')
})

it('na busca, Select all pega só o que foi achado, e o marcado antes continua valendo', async () => {
  const central = await abre()
  await marcar('“why twice?”')
  buscar('FOTOS')
  expect(caixas()).toEqual(['All of fotos', 'Por ano', 'All of loja', 'Vender fotos'])
  expect(dialogo()!.textContent).toContain('2 found')
  await marcar('Select all found')
  await clicar('Import 3 chats')
  expect(central.importarConversas.mock.calls.flat(2).sort()).toEqual(['a', 'b', 'd'])
})

it('importa em partes, mostra o andamento e diz quantas ficaram de fora', async () => {
  const central = await abre(Array.from({ length: 24 }, (_, i) => conversa(`s${i}`, `c${i}`, 'loja', i + 1)))
  let soltar = () => {}
  central.importarConversas.mockImplementation(async (ids) => {
    if (central.importarConversas.mock.calls.length === 2) await new Promise<void>((resolve) => (soltar = resolve))
    return { vieram: ids.length === 4 ? 3 : ids.length, ficaram: 0 }
  })
  await marcar('Select all')
  await clicar('Import 24 chats')
  expect(dialogo()!.textContent).toContain('Importing 10 of 24...')
  await act(async () => soltar())
  expect(dialogo()!.textContent).toContain('23 chats imported')
  expect(dialogo()!.textContent).toContain('1 stayed out')
  expect(document.activeElement!.textContent).toBe('Done')
  await clicar('Done')
  expect(dialogo()).toBeNull()
})

it('se a importação falha no meio, mostra o erro e procura de novo', async () => {
  const central = await abre()
  central.importarConversas.mockRejectedValue(new Error('banco travado'))
  await marcar('Por ano')
  await clicar('Import 1 chat')
  expect(dialogo()!.querySelector('[role="alert"]')!.textContent).toContain('banco travado')
  expect(central.listarConversas).toHaveBeenCalledTimes(2)
  expect(botoes(dialogo()!)).toContain('Import 1 chat')
})

it('sem conversas, diz isso', async () => {
  await abre([])
  expect(dialogo()!.textContent).toContain('No conversations to import.')
})

// @vitest-environment jsdom
import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { expect, it } from 'vitest'
import { card, centralDeMentira, clicar, dialogo, LIGADAS, marcar } from './mentira'
import { App } from './App'
import { COMECOS, EQUIPE, montarPedido } from './ajudas'

const campos = () => [...dialogo()!.querySelectorAll<HTMLInputElement>('input:not([type]), textarea')]
const escrever = (posicao: number, texto: string) => fireEvent.change(campos()[posicao]!, { target: { value: texto } })
const seguir = () => act(async () => void fireEvent.submit(dialogo()!.querySelector('form')!))
const titulo = () => dialogo()!.getAttribute('aria-label')

async function abre(ajudas = LIGADAS, cards = [card('1', 'api')]) {
  const { central } = centralDeMentira(cards, { ajudas })
  render(<App central={central} />)
  await clicar('New chat')
  await waitFor(() => expect(titulo()).toBe('New chat'))
  return central
}

it('nome e Enter criam um chat em branco, sem pedido nem permissão', async () => {
  const central = await abre()
  expect(document.activeElement).toBe(campos()[0])
  escrever(0, 'Preços')
  await seguir()
  expect(central.criarCard).toHaveBeenCalledWith({ nome: 'Preços', pasta: 'C:\\projetos\\loja', modelo: null, modoPermissao: 'auto', sessaoId: null })
})

it('com a ajuda desligada, o diálogo pede só o nome', async () => {
  await abre({ ...LIGADAS, comecos: false })
  expect(dialogo()!.querySelector('[type="radio"]')).toBeNull()
})

it('um começo pergunta, mostra o pedido e manda o que a pessoa deixou escrito', async () => {
  const central = await abre()
  escrever(0, 'Horários')
  await marcar('Build somethingmake something new')
  await seguir()
  expect(titulo()).toBe('Build something')
  expect(document.activeElement).toBe(campos()[0])
  expect(campos().map(({ required, maxLength }) => [required, maxLength])).toEqual([
    [true, 200],
    [false, 200],
    [false, 200],
  ])
  escrever(0, 'A page with our opening hours')
  await seguir()
  expect(titulo()).toBe('Check your request')
  expect(campos()[0]!.value).toMatch(/^I want to build: A page with our opening hours\.\n\nLook at the project first\./)
  escrever(0, 'Only this')
  await seguir()
  expect(central.criarCard).toHaveBeenCalledWith(expect.objectContaining({ nome: 'Horários', primeiroPedido: 'Only this' }))
  expect(central.criarCard.mock.calls[0]![0]).not.toHaveProperty('podeCriarChats')
})

it('Back guarda as respostas, e o texto editado só é refeito se uma resposta mudar', async () => {
  await abre()
  escrever(0, 'Horários')
  await marcar('Fix a problemsomething is not working')
  await seguir()
  escrever(0, 'It is slow')
  await seguir()
  escrever(0, 'Edited')
  await clicar('Back')
  expect(campos()[0]!.value).toBe('It is slow')
  await seguir()
  expect(campos()[0]!.value).toBe('Edited')
  await clicar('Back')
  escrever(1, 'Every morning')
  await seguir()
  expect(campos()[0]!.value).toContain('It happens: Every morning.')
  await clicar('Back')
  await clicar('Back')
  expect(campos()[0]!.value).toBe('Horários')
})

it('em Plan with a team a permissão começa desligada, mesmo que outro chat a tenha, e vai no chat novo', async () => {
  const central = await abre(LIGADAS, [card('1', 'api', 'loja', { podeCriarChats: true })])
  escrever(0, 'Loja 2')
  await marcar('Plan with a teamseveral chats share the work')
  await seguir()
  const permissao = dialogo()!.querySelector<HTMLInputElement>('[type="checkbox"]')!
  expect(permissao.checked).toBe(false)
  escrever(0, 'Open our second store')
  await act(async () => void fireEvent.click(permissao))
  await seguir()
  expect(campos()[0]!.value).toContain('open one chat for each part')
  await seguir()
  expect(central.criarCard).toHaveBeenCalledWith(expect.objectContaining({ podeCriarChats: true }))
})

it('a resposta vazia tira a linha, e o ponto final não se repete', () => {
  expect(montarPedido(COMECOS[0]!, ['A shop.', '  ', 'It sells'], false).split('\n')).toEqual([
    'I want to build: A shop.',
    'It’s done when: It sells.',
    '',
    'Look at the project first. Then show me a short plan in simple words and wait for my OK. Test it before you say it’s done, and tell me how to see it.',
  ])
  expect(montarPedido(EQUIPE, ['Open?'], false)).toContain('write the first message for each chat so I can open them myself.')
})

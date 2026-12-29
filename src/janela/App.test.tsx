// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import type { CardNaTela, Central, EstadoDaTela } from '../nucleo/contratos'
import { App } from './App'

const escritas: string[] = []

vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    cols = 80
    rows = 24
    loadAddon() {}
    open() {}
    focus() {}
    dispose() {}
    attachCustomKeyEventHandler() {}
    onResize() {}
    onData() {}
    write(dados: string, depois?: () => void) {
      escritas.push(dados)
      depois?.()
    }
  },
}))
vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    fit() {}
  },
}))

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  })
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  escritas.length = 0
})

function card(id: string, nome: string, ligadoA: string[] = []): CardNaTela {
  return {
    id,
    nome,
    pasta: 'C:\\projetos\\loja',
    modelo: null,
    modoPermissao: 'default',
    pausado: false,
    sempreAcordado: false,
    ordem: 0,
    sessaoId: null,
    transcricao: null,
    emTurno: false,
    atividade: 'parado',
    ultimaFrase: '',
    ligadoA,
    mensagensEsperando: 0,
  }
}

function centralDeMentira(cards: CardNaTela[]) {
  const estado: EstadoDaTela = { cards, iniciaComWindows: false, minutosParaDormir: 30 }
  const ouvintes = new Set<(id: string, dados: string) => void>()
  const central = {
    estado: vi.fn(async () => estado),
    aoMudar: vi.fn(() => () => {}),
    criarCard: vi.fn(async () => 'novo'),
    mudarCard: vi.fn(async () => {}),
    apagarCard: vi.fn(async () => {}),
    ligar: vi.fn(async () => {}),
    desligar: vi.fn(async () => {}),
    acordar: vi.fn(async () => {}),
    dormir: vi.fn(async () => {}),
    abrirTerminal: vi.fn(async () => 'historico'),
    fecharTerminal: vi.fn(async () => {}),
    escrever: vi.fn(),
    redimensionar: vi.fn(),
    aoReceberSaida: vi.fn((ouvinte: (id: string, dados: string) => void) => {
      ouvintes.add(ouvinte)
      return () => void ouvintes.delete(ouvinte)
    }),
    escolherPasta: vi.fn(async () => 'C:\\projetos\\loja'),
    configurar: vi.fn(async () => {}),
    importarDoNodeterm: vi.fn(async () => 0),
  } satisfies Central
  return { central, emitir: (id: string, dados: string) => ouvintes.forEach((o) => o(id, dados)) }
}

const clicar = async (nome: string | RegExp) => {
  const botao = await screen.findByRole('button', { name: nome })
  await act(async () => void fireEvent.click(botao))
}

it('liga pelo botão', async () => {
  const { central } = centralDeMentira([card('1', 'api'), card('2', 'tela')])
  render(<App central={central} />)
  await screen.findByRole('button', { name: 'api' })
  await act(async () => void fireEvent.click(screen.getAllByRole('button', { name: 'Ligar a...' })[0]!))
  await act(async () => void fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /tela/ })))
  expect(central.ligar).toHaveBeenCalledWith('1', '2')
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('liga arrastando um card sobre outro', async () => {
  const { central } = centralDeMentira([card('1', 'api'), card('2', 'tela')])
  render(<App central={central} />)
  const dados = new Map<string, string>()
  const dataTransfer = { setData: (t: string, v: string) => dados.set(t, v), getData: (t: string) => dados.get(t) ?? '', types: ['application/x-card'] }
  fireEvent.dragStart((await screen.findByRole('button', { name: 'api' })).closest('li')!, { dataTransfer })
  await act(async () => void fireEvent.drop(screen.getByRole('button', { name: 'tela' }).closest('li')!, { dataTransfer }))
  expect(central.ligar).toHaveBeenCalledWith('1', '2')
})

it('desliga pelo x do ligado', async () => {
  const { central } = centralDeMentira([card('1', 'api', ['2']), card('2', 'tela', ['1'])])
  render(<App central={central} />)
  await clicar('Desligar api de tela')
  expect(central.desligar).toHaveBeenCalledWith('1', '2')
})

it('cria um chat e abre o terminal dele', async () => {
  const { central } = centralDeMentira([])
  render(<App central={central} />)
  await screen.findByText('Nenhum chat ainda')
  await clicar('Novo chat')
  fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'loja' } })
  await clicar('Escolher pasta')
  await clicar('Criar')
  expect(central.criarCard).toHaveBeenCalledWith({ nome: 'loja', pasta: 'C:\\projetos\\loja', modelo: null, modoPermissao: 'default', sessaoId: null })
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('mostra o erro de uma chamada', async () => {
  const { central } = centralDeMentira([card('1', 'api', ['2']), card('2', 'tela', ['1'])])
  central.desligar.mockRejectedValue(new Error('banco travado'))
  render(<App central={central} />)
  await clicar('Desligar api de tela')
  expect(screen.getByRole('alert').textContent).toContain('banco travado')
})

it('desmontar o terminal o fecha', async () => {
  const { central } = centralDeMentira([card('1', 'api')])
  render(<App central={central} />)
  await clicar('api')
  expect(central.abrirTerminal).toHaveBeenCalledWith('1', 80, 24)
  await clicar('Fechar o terminal de api')
  expect(central.fecharTerminal).toHaveBeenCalledWith('1')
})

it('não perde nem duplica a saída que chega durante o abrirTerminal', async () => {
  const { central, emitir } = centralDeMentira([card('1', 'api')])
  let responder!: (historico: string) => void
  central.abrirTerminal.mockReturnValue(new Promise((r) => (responder = r)))
  render(<App central={central} />)
  await clicar('api')
  emitir('1', 'b')
  emitir('outro', 'x')
  expect(escritas).toEqual([])
  await act(async () => responder('a'))
  emitir('1', 'c')
  expect(escritas).toEqual(['a', 'b', 'c'])
})

it('clicar acorda o card que dorme, e só ele', async () => {
  const { central } = centralDeMentira([{ ...card('1', 'api'), atividade: 'dormindo' }, card('2', 'tela')])
  render(<App central={central} />)
  await clicar('tela')
  expect(central.acordar).not.toHaveBeenCalled()
  await clicar('api')
  expect(central.acordar).toHaveBeenCalledExactlyOnceWith('1')
  expect(central.abrirTerminal).toHaveBeenCalledWith('1', 80, 24)
})

const deDoisProjetos = () => [card('1', 'api'), { ...card('2', 'site'), pasta: 'C:\\projetos\\blog' }]
const temCard = (nome: string) => document.querySelector(`#abrir-${nome}`) !== null

it('com um projeto só não há abas', async () => {
  render(<App central={centralDeMentira([card('1', 'api'), card('2', 'tela')]).central} />)
  await screen.findByRole('button', { name: 'api' })
  expect(screen.queryByRole('group', { name: 'Projetos' })).toBeNull()
})

it('a aba mostra só o projeto dela, lembra os terminais e sobrevive à janela', async () => {
  const { central } = centralDeMentira(deDoisProjetos())
  const { unmount } = render(<App central={central} />)
  await clicar('loja')
  expect([temCard('1'), temCard('2')]).toEqual([true, false])
  await clicar('api')
  await clicar('blog')
  expect([temCard('1'), temCard('2')]).toEqual([false, true])
  expect(screen.queryByRole('region', { name: 'Terminal de api' })).toBeNull()
  await clicar('loja')
  expect(screen.getByRole('region', { name: 'Terminal de api' })).toBeTruthy()
  unmount()
  render(<App central={central} />)
  await screen.findByRole('button', { name: 'api' })
  expect(temCard('2')).toBe(false)
})

it.each(['dormindo', 'pausado'] as const)('voltar a uma aba não abre o chat %s', async (atividade) => {
  const cards = deDoisProjetos()
  const { central } = centralDeMentira(cards)
  render(<App central={central} />)
  await clicar('loja')
  await clicar('api')
  await clicar('blog')
  central.abrirTerminal.mockClear()
  const avisar = (central.aoMudar.mock.calls as unknown as [(e: EstadoDaTela) => void][])[0]![0]
  act(() => avisar({ cards: [{ ...cards[0]!, atividade }, cards[1]!], iniciaComWindows: false, minutosParaDormir: 30 }))
  await clicar('loja')
  expect(central.abrirTerminal).not.toHaveBeenCalled()
})

it('a aba avisa quem precisa de você, e o chat novo nasce na pasta dela', async () => {
  const [api, site] = deDoisProjetos()
  const { central } = centralDeMentira([api!, { ...site!, atividade: 'precisa_de_voce' }])
  render(<App central={central} />)
  await clicar('blog, 1 chat precisa de você')
  await clicar('Novo chat')
  expect(screen.getByDisplayValue('C:\\projetos\\blog')).toBeTruthy()
})

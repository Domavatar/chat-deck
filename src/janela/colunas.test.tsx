// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import type { CardNaTela, Central, EstadoDaTela } from '../nucleo/contratos'
import { App } from './App'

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
    write(_dados: string, depois?: () => void) {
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
})

const card = (id: string, nome: string, projeto: string, resto: Partial<CardNaTela> = {}): CardNaTela => ({
  id,
  nome,
  pasta: `C:\\projetos\\${projeto}`,
  modelo: null,
  modoPermissao: 'auto',
  pausado: false,
  sempreAcordado: false,
  ordem: Number(id),
  sessaoId: null,
  transcricao: null,
  emTurno: false,
  atividade: 'parado',
  ultimaFrase: '',
  ligadoA: [],
  mensagensEsperando: 0,
  ...resto,
})

/** Como o principal: guarda a configuração e avisa a janela. */
function centralDeMentira(cards: CardNaTela[], resto: Partial<EstadoDaTela> = {}) {
  let estado: EstadoDaTela = { cards, iniciaComWindows: false, minutosParaDormir: 30, ...resto }
  let avisar: (e: EstadoDaTela) => void = () => {}
  const central = {
    estado: vi.fn(async () => estado),
    aoMudar: vi.fn((ouvinte: typeof avisar) => {
      avisar = ouvinte
      return () => {}
    }),
    criarCard: vi.fn(async () => 'novo'),
    mudarCard: vi.fn(async () => {}),
    apagarCard: vi.fn<Central['apagarCard']>(async () => {}),
    ligar: vi.fn(async () => {}),
    desligar: vi.fn(async () => {}),
    acordar: vi.fn(async () => {}),
    dormir: vi.fn(async () => {}),
    abrirTerminal: vi.fn(async () => ''),
    fecharTerminal: vi.fn(async () => {}),
    escrever: vi.fn(),
    redimensionar: vi.fn(),
    aoReceberSaida: vi.fn(() => () => {}),
    escolherPasta: vi.fn(async (): Promise<string | null> => null),
    configurar: vi.fn(async (config: Partial<EstadoDaTela>) => muda(config)),
    importarDoNodeterm: vi.fn(async () => 0),
  } satisfies Central
  const muda = (parte: Partial<EstadoDaTela>) => avisar((estado = { ...estado, ...parte }))
  return { central, muda: (parte: Partial<EstadoDaTela>) => act(() => muda(parte)), agora: () => estado }
}

/** Sem `getByRole`: ele leva segundos por busca nesta tela e não alcança o menu, que o jsdom não abre. */
const botao = (nome: string | RegExp, onde: HTMLElement = document.body) =>
  waitFor(() => {
    const achados = [...onde.querySelectorAll('button')].filter((b) => {
      const dele = b.getAttribute('aria-label') ?? b.textContent
      return typeof nome === 'string' ? dele === nome : nome.test(dele)
    })
    if (!achados[0]) throw new Error(`Não há botão "${nome}".`)
    return achados[0]
  })
const clicar = async (nome: string | RegExp, onde?: HTMLElement) => {
  const alvo = await botao(nome, onde)
  await act(async () => void fireEvent.click(alvo))
}
const lista = () => [...document.querySelectorAll('.lista-de-chats .cabeca .nome')].map((nome) => nome.textContent)
const projetos = () => [...document.querySelectorAll('.lista-de-projetos .nome')].map((nome) => nome.textContent)
const antigos = () => [...document.querySelectorAll('.antigos .reabrir')].map((linha) => linha.getAttribute('aria-label'))

const variados = () => [
  card('1', 'api', 'loja', { atividade: 'trabalhando' }),
  card('2', 'site', 'blog'),
  card('3', 'cupons', 'loja', { atividade: 'precisa_de_voce', ultimaFrase: 'Posso apagar?' }),
  card('4', 'textos', 'loja', { terminou: true }),
]

it('em All quem precisa da pessoa fica no topo, e cada chat diz o projeto; no projeto a ordem é a dele', async () => {
  render(<App central={centralDeMentira(variados()).central} />)
  await botao('api')
  expect(lista()).toEqual(['cupons', 'api', 'textos', 'site'])
  const linha = (await botao('site')).closest('li')!
  expect(linha.textContent).toContain('blog')
  await clicar('loja, 1 needs you, 1 working, 1 finished')
  expect(lista()).toEqual(['api', 'cupons', 'textos'])
  expect((await botao('api')).closest('li')!.textContent).not.toContain('loja')
})

it('o estado do chat não some quando ele está ligado ao que tem o foco', async () => {
  const cards = variados()
  cards[0]!.ligadoA = ['3']
  cards[2]!.ligadoA = ['1']
  render(<App central={centralDeMentira(cards).central} />)
  await clicar('api')
  const linha = (await botao('cupons')).closest('li')!
  expect(linha.dataset['estado']).toBe('precisa_de_voce')
  expect(linha.textContent).toContain('Needs you')
  expect(linha.textContent).toContain('Linked to this')
})

it('Ctrl+B encolhe os projetos para siglas, a escolha fica, e no terminal a tecla é do Claude', async () => {
  const cards = [card('1', 'a', 'coffee-shop'), card('2', 'b', 'claro site'), card('3', 'c', 'horta')]
  const { unmount } = render(<App central={centralDeMentira(cards).central} />)
  await clicar('a')
  expect(projetos()).toEqual(['All', 'coffee-shop', 'claro site', 'horta'])
  fireEvent.keyDown(document.querySelector('.tela')!, { key: 'b', ctrlKey: true })
  expect(projetos()).toContain('horta')
  fireEvent.keyDown(document.body, { key: 'b', ctrlKey: true })
  expect(projetos()).toEqual(['All', 'CS', 'CS2', 'HO'])
  unmount()
  render(<App central={centralDeMentira(cards).central} />)
  await clicar('Show project names (Ctrl+B)')
  expect(projetos()).toContain('horta')
})

it('o chat que dorme ou está pausado vai para Old chats, abre de novo e volta sozinho ao acordar', async () => {
  const cards = [
    card('1', 'api', 'loja'),
    card('2', 'sem data', 'loja', { atividade: 'pausado', pausado: true }),
    card('3', 'velho', 'loja', { atividade: 'dormindo', abertoEm: 1000 }),
    card('4', 'novo', 'loja', { atividade: 'dormindo', abertoEm: 2000 }),
  ]
  const { central, muda } = centralDeMentira(cards)
  render(<App central={central} />)
  await botao('api')
  expect(lista()).toEqual(['api'])
  expect(antigos()).toEqual([])
  await clicar(/^Old chats 3/)
  expect(antigos()).toEqual(['novo', 'velho', 'sem data'])
  await clicar('novo')
  expect(central.acordar).toHaveBeenCalledExactlyOnceWith('4')
  expect(central.abrirTerminal).toHaveBeenCalledWith('4', 80, 24)
  muda({ cards: [...cards.slice(0, 3), { ...cards[3]!, atividade: 'iniciando' }] })
  expect(lista()).toEqual(['api', 'novo'])
  expect(antigos()).toEqual(['velho', 'sem data'])
})

it('fechar o projeto o leva para Old projects e tira de All os chats e terminais dele; abrir devolve', async () => {
  const cards = [card('1', 'api', 'loja'), card('2', 'site', 'blog', { atividade: 'dormindo', abertoEm: 5 }), card('3', 'post', 'blog')]
  const { central, agora } = centralDeMentira(cards)
  render(<App central={central} />)
  await clicar('post')
  await clicar('Close project', (await botao('More options for blog')).parentElement!)
  expect(agora().abas).toEqual({ blog: { fechada: true } })
  expect([projetos(), lista()]).toEqual([['All', 'loja'], ['api']])
  expect(screen.queryByRole('region', { name: 'Old chats' })).toBeNull()
  expect(screen.queryByRole('region', { name: 'post terminal' })).toBeNull()
  await clicar(/^Old projects 1/)
  await clicar('blog')
  expect(agora().abas).toEqual({ blog: { fechada: false } })
  expect((await botao('blog')).getAttribute('aria-pressed')).toBe('true')
})

it('Ctrl+Shift+seta muda a ordem dos projetos, sem mover All nem passar das pontas', async () => {
  const { central } = centralDeMentira([card('1', 'a', 'loja'), card('2', 'b', 'blog'), card('3', 'c', 'horta')])
  render(<App central={central} />)
  const tecla = async (nome: string, key: string) => {
    const alvo = await botao(nome)
    await act(async () => void fireEvent.keyDown(alvo, { key, ctrlKey: true, shiftKey: true }))
  }
  await tecla('horta', 'ArrowUp')
  expect(projetos()).toEqual(['All', 'loja', 'horta', 'blog'])
  await tecla('loja', 'ArrowUp')
  await tecla('All', 'ArrowDown')
  expect(projetos()).toEqual(['All', 'loja', 'horta', 'blog'])
  expect(lista()).toEqual(['a', 'c', 'b'])
})

it('arrastar liga chats de projetos diferentes', async () => {
  const { central } = centralDeMentira(variados())
  render(<App central={central} />)
  const dados = new Map<string, string>()
  const dataTransfer = { setData: (t: string, v: string) => dados.set(t, v), getData: (t: string) => dados.get(t) ?? '', types: ['application/x-card'] }
  fireEvent.dragStart((await botao('api')).closest('li')!, { dataTransfer })
  const alvo = (await botao('site')).closest('li')!
  await act(async () => void fireEvent.drop(alvo, { dataTransfer }))
  expect(central.ligar).toHaveBeenCalledExactlyOnceWith('1', '2')
})

it('o cabeçalho do terminal mostra os ligados e desliga', async () => {
  const cards = [card('1', 'api', 'loja', { ligadoA: ['2'] }), card('2', 'tela', 'loja', { ligadoA: ['1'] })]
  const { central } = centralDeMentira(cards)
  render(<App central={central} />)
  await clicar('api')
  await clicar('Unlink from tela', screen.getByRole('list', { name: 'Linked to api' }))
  expect(central.desligar).toHaveBeenCalledExactlyOnceWith('1', '2')
})

it('o menu muda permissão, modo e modelo, e recusa modelo inválido', async () => {
  const { central } = centralDeMentira([card('1', 'api', 'loja', { modelo: 'opus' })])
  render(<App central={central} />)
  await botao('api')
  await act(async () => void fireEvent.click(screen.getByLabelText('Can create, link and close chats')))
  await act(async () => void fireEvent.change(screen.getByLabelText('Permission mode'), { target: { value: 'plan' } }))
  const modelo = screen.getByLabelText<HTMLInputElement>('Model')
  const escreve = (value: string) => act(async () => {
    fireEvent.change(modelo, { target: { value } })
    fireEvent.blur(modelo)
  })
  await escreve('opus')
  await escreve('haiku --perigoso')
  expect(screen.getByRole('alert').textContent).toContain('not valid')
  expect(modelo.value).toBe('opus')
  await escreve('')
  expect(central.mudarCard.mock.calls).toEqual([['1', { podeCriarChats: true }], ['1', { modoPermissao: 'plan' }], ['1', { modelo: null }]])
})

it('o primeiro uso oferece criar um projeto ou importar', async () => {
  const { central } = centralDeMentira([])
  render(<App central={central} />)
  await screen.findByText('No chats yet')
  await clicar('Import from nodeterm')
  expect(screen.getByText('No new chats to import.')).toBeTruthy()
})

it('nenhuma animação é sem fim, e não há mais modo claro', () => {
  const estilo = readFileSync('src/janela/estilo.css', 'utf8')
  expect(estilo).not.toContain('infinite')
  expect(estilo).not.toContain('prefers-color-scheme')
})

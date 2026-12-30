// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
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
    listarConversas: vi.fn(async () => ({ conversas: [], semPasta: 0 })),
    importarConversas: vi.fn(async () => ({ vieram: 0, ficaram: 0 })),
    conferirPreparo: vi.fn(async () => ({ regras: false, estado: false })),
    conferirClaude: vi.fn(async () => ({ instalado: true, conectado: true })),
    entrarNaConta: vi.fn(async () => {}),
  } satisfies Central
  return { central, emitir: (id: string, dados: string) => ouvintes.forEach((o) => o(id, dados)) }
}

const clicar = async (nome: string | RegExp) => {
  const botao = await screen.findByRole('button', { name: nome })
  await act(async () => void fireEvent.click(botao))
}

/** O jsdom não abre o popover, por isso `hidden`; a busca fica presa ao menu daquele botão. */
const menuDe = async (nome: string) => {
  const botao = await screen.findByLabelText(`More options for ${nome}`, { selector: 'button' })
  return within(document.getElementById(botao.getAttribute('popovertarget')!)!)
}
const clicarNoMenu = async (nome: string, item: string) => {
  const botao = (await menuDe(nome)).getByRole('button', { name: item, hidden: true })
  await act(async () => void fireEvent.click(botao))
}

it('liga pelo botão', async () => {
  const { central } = centralDeMentira([card('1', 'api'), card('2', 'tela')])
  render(<App central={central} />)
  await screen.findByRole('button', { name: 'api' })
  await clicarNoMenu('api', 'Link to...')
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
  await clicar('api')
  await clicar('Unlink from tela')
  expect(central.desligar).toHaveBeenCalledWith('1', '2')
})

it('cria um chat e abre o terminal dele', async () => {
  const { central } = centralDeMentira([])
  render(<App central={central} />)
  await screen.findByText('No chats yet')
  await act(async () => void fireEvent.click(within(screen.getByRole('main')).getByRole('button', { name: 'New project' })))
  fireEvent.change(screen.getByLabelText('First chat name'), { target: { value: 'loja' } })
  await clicar('Choose folder')
  await clicar('Create')
  expect(central.criarCard).toHaveBeenCalledWith({ nome: 'loja', pasta: 'C:\\projetos\\loja', modelo: null, modoPermissao: 'auto', sessaoId: null })
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('mostra o erro de uma chamada', async () => {
  const { central } = centralDeMentira([card('1', 'api', ['2']), card('2', 'tela', ['1'])])
  central.desligar.mockRejectedValue(new Error('banco travado'))
  render(<App central={central} />)
  await clicar('api')
  await clicar('Unlink from tela')
  expect(screen.getByRole('alert').textContent).toContain('banco travado')
})

it('desmontar o terminal o fecha', async () => {
  const { central } = centralDeMentira([card('1', 'api')])
  render(<App central={central} />)
  await clicar('api')
  expect(central.abrirTerminal).toHaveBeenCalledWith('1', 80, 24)
  await clicar('Close the api terminal')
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
  await clicar('Old chats 1')
  await clicar('api')
  expect(central.acordar).toHaveBeenCalledExactlyOnceWith('1')
  expect(central.abrirTerminal).toHaveBeenCalledWith('1', 80, 24)
})

const deDoisProjetos = () => [card('1', 'api'), { ...card('2', 'site'), pasta: 'C:\\projetos\\blog' }]
const temCard = (nome: string) => document.querySelector(`#abrir-${nome}`) !== null

it('a aba mostra só o projeto dela, lembra os terminais e sobrevive à janela', async () => {
  const { central } = centralDeMentira(deDoisProjetos())
  const { unmount } = render(<App central={central} />)
  await clicar('loja')
  expect([temCard('1'), temCard('2')]).toEqual([true, false])
  await clicar('api')
  await clicar('blog')
  expect([temCard('1'), temCard('2')]).toEqual([false, true])
  expect(screen.queryByRole('region', { name: 'api terminal' })).toBeNull()
  await clicar('loja')
  expect(screen.getByRole('region', { name: 'api terminal' })).toBeTruthy()
  unmount()
  render(<App central={central} />)
  await screen.findByRole('button', { name: 'api' })
  expect(temCard('2')).toBe(false)
})

it.each([
  ['dormindo', 1],
  ['pausado', 0],
] as const)('voltar a uma aba com o chat %s abre %i terminal', async (atividade, abre) => {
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
  expect(central.abrirTerminal).toHaveBeenCalledTimes(abre)
})

it('a aba avisa quem precisa de você, e o chat novo nasce na pasta dela', async () => {
  const [api, site] = deDoisProjetos()
  const { central } = centralDeMentira([api!, { ...site!, atividade: 'precisa_de_voce' }])
  render(<App central={central} />)
  await clicar('blog, 1 needs you')
  expect(screen.getByRole('button', { name: 'blog, 1 needs you' }).querySelector('.marca')?.textContent).toBe('1')
  await clicar('New chat')
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'capa' } })
  await clicar('Create')
  expect(central.criarCard).toHaveBeenCalledExactlyOnceWith({ nome: 'capa', pasta: 'C:\\projetos\\blog', modelo: null, modoPermissao: 'auto', sessaoId: null })
})

/** Como o principal: guarda a configuração e avisa a janela. */
function centralQueGuarda(cards: CardNaTela[]) {
  const { central } = centralDeMentira(cards)
  let estado: EstadoDaTela = { cards, iniciaComWindows: false, minutosParaDormir: 30 }
  let avisar: (e: EstadoDaTela) => void = () => {}
  return {
    ...central,
    estado: async () => estado,
    aoMudar: (ouvinte: typeof avisar) => {
      avisar = ouvinte
      return () => {}
    },
    configurar: async (config: Partial<EstadoDaTela>) => avisar((estado = { ...estado, ...config })),
  } satisfies Central
}
const abas = () => within(document.querySelector<HTMLElement>('.lista-de-projetos')!)

it('fechar o projeto o guarda em Old projects, de onde ele pode voltar', async () => {
  render(<App central={centralQueGuarda(deDoisProjetos())} />)
  await clicar('loja')
  await clicarNoMenu('loja', 'Close project')
  expect(abas().queryByRole('button', { name: 'loja' })).toBeNull()
  expect([temCard('1'), temCard('2')]).toEqual([false, true])
  await clicar('Old projects 1')
  await clicar('loja')
  expect(abas().getByRole('button', { name: 'loja' })).toBeTruthy()
  expect(temCard('1')).toBe(true)
})

it('renomeia a aba, e o nome continua depois de fechar e abrir', async () => {
  render(<App central={centralQueGuarda(deDoisProjetos())} />)
  await clicar('loja')
  await clicarNoMenu('loja', 'Rename')
  fireEvent.change(screen.getByLabelText('New name'), { target: { value: 'Site da loja' } })
  await act(async () => void fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Rename' })))
  expect(abas().getByRole('button', { name: 'Site da loja' }).getAttribute('aria-pressed')).toBe('true')
  await clicarNoMenu('Site da loja', 'Close project')
  await clicar('Old projects 1')
  await clicar('Site da loja')
  expect(abas().getByRole('button', { name: 'Site da loja' })).toBeTruthy()
})

it('troca o modo de permissão pelo card', async () => {
  const { central } = centralDeMentira([card('1', 'api')])
  render(<App central={central} />)
  const modo = (await menuDe('api')).getByLabelText('Permission mode')
  await act(async () => void fireEvent.change(modo, { target: { value: 'plan' } }))
  expect(central.mudarCard).toHaveBeenCalledWith('1', { modoPermissao: 'plan' })
})

it('abrir a aba já abre um chat dela', async () => {
  const { central } = centralDeMentira(deDoisProjetos())
  render(<App central={central} />)
  await clicar('blog')
  expect(screen.getByRole('region', { name: 'site terminal' })).toBeTruthy()
  expect(central.abrirTerminal).toHaveBeenCalledExactlyOnceWith('2', 80, 24)
})

it('a pessoa dá a permissão de criar chats pelo card', async () => {
  const { central } = centralDeMentira([card('1', 'api')])
  render(<App central={central} />)
  const permissao = (await menuDe('api')).getByRole('checkbox', { name: 'Can create, link and close chats', hidden: true })
  await act(async () => void fireEvent.click(permissao))
  expect(central.mudarCard).toHaveBeenCalledWith('1', { podeCriarChats: true })
})

it('ligar só oferece os chats da mesma pasta', async () => {
  const da = (id: string, nome: string, pasta: string) => ({ ...card(id, nome), pasta })
  const { central } = centralDeMentira([da('1', 'api', 'C:\\a\\loja'), da('2', 'tela', 'c:/A/loja/'), da('3', 'outra', 'C:\\b\\loja')])
  render(<App central={central} />)
  await screen.findByRole('button', { name: 'api' })
  await clicarNoMenu('api', 'Link to...')
  const opcoes = within(within(screen.getByRole('dialog')).getByRole('list')).getAllByRole('button')
  expect(opcoes.map((b) => b.textContent)).toEqual(['tela'])
})

it('mostra o uso do Claude quando há leitura, e nada quando não há', async () => {
  const { central } = centralDeMentira([card('1', 'api')])
  render(<App central={central} />)
  await screen.findByRole('button', { name: 'api' })
  expect(screen.queryByRole('region', { name: 'Claude usage' })).toBeNull()
  const avisar = (central.aoMudar.mock.calls as unknown as [(e: EstadoDaTela) => void][])[0]![0]
  const uso = { sessao: { porcento: 24, renovaEm: null }, semana: { porcento: 5, renovaEm: null }, lidoEm: 0 }
  act(() => avisar({ cards: [card('1', 'api')], uso, iniciaComWindows: false, minutosParaDormir: 30 }))
  expect(screen.getByRole('region', { name: 'Claude usage' }).textContent).toContain('24%')
  expect(screen.getByRole<HTMLMeterElement>('meter', { name: 'Week' }).value).toBe(5)
})

it('fechar a aba não acorda um chat pausado que estava aberto em Todos', async () => {
  const cards = deDoisProjetos()
  const { central } = centralDeMentira(cards)
  render(<App central={central} />)
  await clicar('api')
  await clicar('loja')
  const avisar = (central.aoMudar.mock.calls as unknown as [(e: EstadoDaTela) => void][])[0]![0]
  act(() => avisar({ cards: [{ ...cards[0]!, atividade: 'pausado', pausado: true }, cards[1]!], iniciaComWindows: false, minutosParaDormir: 30 }))
  central.abrirTerminal.mockClear()
  await clicarNoMenu('loja', 'Close project')
  expect(central.abrirTerminal).not.toHaveBeenCalled()
})

it('a aba mostra que há chat rodando e que há chat terminado', async () => {
  const [api, site] = deDoisProjetos()
  const { central } = centralDeMentira([{ ...api!, atividade: 'trabalhando' }, { ...site!, terminou: true }])
  render(<App central={central} />)
  expect((await screen.findByRole('button', { name: 'loja, 1 working' })).querySelector('.rodando')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'blog, 1 finished' }).querySelector('.terminou')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'All' }).querySelector('.bola')).toBeNull()
})

it('a bola pisca de novo quando o chat volta a trabalhar, e nenhuma animação é sem fim', async () => {
  const [api, site] = deDoisProjetos()
  const { central } = centralDeMentira([{ ...api!, atividade: 'trabalhando' }, site!])
  const { container } = render(<App central={central} />)
  await screen.findByRole('button', { name: 'loja, 1 working' })
  const avisar = (central.aoMudar.mock.calls as unknown as [(e: EstadoDaTela) => void][])[0]![0]
  const muda = (atividade: CardNaTela['atividade'], ultimaFrase = '') =>
    act(() => avisar({ cards: [{ ...api!, atividade, ultimaFrase }, site!], iniciaComWindows: false, minutosParaDormir: 30 }))
  const bola = () => container.querySelector('.bola.rodando')
  const primeira = bola()
  muda('trabalhando', 'andou')
  expect(bola()).toBe(primeira)
  muda('parado')
  expect(bola()).toBeNull()
  muda('trabalhando')
  // Só um elemento novo recomeça a animação do CSS.
  expect(bola()).toBeTruthy()
  expect(bola()).not.toBe(primeira)
  const animacoes = readFileSync('src/janela/estilo.css', 'utf8').match(/animation:.*/g)
  expect(animacoes).toContain('animation: piscar 1.2s ease-in-out 3;')
  expect(animacoes!.join()).not.toContain('infinite')
})

it('avisa da versão nova e só atualiza depois de confirmar', async () => {
  const cards = [{ ...card('1', 'api'), atividade: 'trabalhando' as const }]
  const { central } = centralDeMentira(cards)
  const atualizar = vi.fn(async () => {})
  render(<App central={{ ...central, atualizar }} />)
  await screen.findByRole('button', { name: 'api' })
  const avisar = (central.aoMudar.mock.calls as unknown as [(e: EstadoDaTela) => void][])[0]![0]
  act(() => avisar({ cards, atualizacao: '0.3.0', iniciaComWindows: false, minutosParaDormir: 30 }))
  await clicar('Update to version 0.3.0')
  expect(screen.getByRole('dialog').textContent).toContain('1 chat is working and will be interrupted.')
  expect(atualizar).not.toHaveBeenCalled()
  await clicar('Update now')
  expect(atualizar).toHaveBeenCalledOnce()
})

it('o cabeçalho do terminal mostra todos os ligados', async () => {
  const outros = ['2', '3', '4', '5']
  const cards = [card('muitos', 'central', outros), ...outros.map((id) => card(id, `chat ${id}`, ['muitos']))]
  render(<App central={centralDeMentira(cards).central} />)
  await clicar('central')
  expect(within(screen.getByRole('list', { name: 'Linked to central' })).getAllByRole('listitem')).toHaveLength(4)
})

it('o + pede a pasta: projeto novo abre o diálogo, e o que já existe só abre a aba', async () => {
  const { central } = centralDeMentira(deDoisProjetos())
  central.escolherPasta.mockResolvedValueOnce('C:\\projetos\\novo')
  render(<App central={central} />)
  await screen.findByRole('button', { name: 'api' })
  await clicar('New project')
  expect(within(screen.getByRole('dialog', { name: 'New project' })).getByDisplayValue('C:\\projetos\\novo')).toBeTruthy()
  await clicar('Cancel')
  central.escolherPasta.mockResolvedValueOnce('c:/projetos/blog/')
  await clicar('New project')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('button', { name: 'blog' }).getAttribute('aria-pressed')).toBe('true')
  localStorage.clear()
})

const tresProjetos = () => [
  { ...card('1', 'api'), pasta: 'C:\\projetos\\loja', ordem: 0 },
  { ...card('2', 'site'), pasta: 'C:\\projetos\\blog', ordem: 1 },
  { ...card('3', 'app'), pasta: 'C:\\projetos\\horta', ordem: 2 },
  { ...card('4', 'caixa'), pasta: 'C:\\projetos\\loja', ordem: 3 },
]
const nomesDasAbas = () => [...document.querySelectorAll('.lista-de-projetos .nome')].map((botao) => botao.textContent)

it('arrastar a aba ou usar Ctrl+Shift+seta muda a ordem, também em Todos, sem perder o nome', async () => {
  const central = centralQueGuarda(tresProjetos())
  await central.configurar({ abas: { horta: { nome: 'Horta da vó' } } })
  render(<App central={central} />)
  await screen.findByRole('button', { name: 'loja' })
  expect(nomesDasAbas()).toEqual(['All', 'loja', 'blog', 'Horta da vó'])
  const aba = (nome: string) => abas().getByRole('button', { name: nome }).closest('.projeto')!
  const dados = new Map<string, string>()
  const dataTransfer = { setData: (t: string, v: string) => dados.set(t, v), getData: (t: string) => dados.get(t) ?? '', get types() { return [...dados.keys()] } }
  const arrastar = async (de: string, para: string) => {
    fireEvent.dragStart(aba(de), { dataTransfer })
    fireEvent.dragOver(aba(para), { dataTransfer })
    await act(async () => void fireEvent.drop(aba(para), { dataTransfer }))
  }
  await arrastar('Horta da vó', 'loja')
  expect(nomesDasAbas()).toEqual(['All', 'Horta da vó', 'loja', 'blog'])
  await arrastar('Horta da vó', 'blog')
  expect(nomesDasAbas()).toEqual(['All', 'loja', 'blog', 'Horta da vó'])
  await arrastar('loja', 'All')
  expect(nomesDasAbas()).toEqual(['All', 'loja', 'blog', 'Horta da vó'])
  const tecla = (nome: string, key: string) => act(async () => void fireEvent.keyDown(abas().getByRole('button', { name: nome }), { key, ctrlKey: true, shiftKey: true }))
  await tecla('blog', 'ArrowUp')
  await tecla('blog', 'ArrowUp')
  expect(nomesDasAbas()).toEqual(['All', 'blog', 'loja', 'Horta da vó'])
  // Em All, cada chat traz o nome do projeto: site, api, caixa e app.
  expect([...document.querySelectorAll('.lista-de-chats .pequeno .frase')].map((projeto) => projeto.textContent)).toEqual(['blog', 'loja', 'loja', 'Horta da vó'])
})

it('apaga um projeto inteiro em Todos, e a conversa só quando a pessoa marca', async () => {
  const cards = tresProjetos()
  const { central } = centralDeMentira([{ ...cards[0]!, atividade: 'trabalhando' }, ...cards.slice(1)])
  const configurar = vi.fn(async () => {})
  const abasGravadas = { loja: { nome: 'Site', posicao: 1 }, blog: { posicao: 0 } }
  render(<App central={{ ...central, configurar, estado: async () => ({ ...(await central.estado()), abas: abasGravadas }) }} />)
  await clicarNoMenu('Site', 'Delete project')
  const dialogo = within(screen.getByRole('dialog'))
  expect(dialogo.getByText('1 chat is working and will be interrupted.')).toBeTruthy()
  central.apagarCard.mockRejectedValueOnce(new Error('aberta em outro programa'))
  await act(async () => void fireEvent.click(dialogo.getByRole('button', { name: 'Delete' })))
  expect(central.apagarCard.mock.calls).toEqual([['1', false], ['4', false]])
  expect(dialogo.getByText('aberta em outro programa')).toBeTruthy()
  expect(configurar).not.toHaveBeenCalled()
  fireEvent.click(dialogo.getByRole('checkbox'))
  await act(async () => void fireEvent.click(dialogo.getByRole('button', { name: 'Delete permanently' })))
  expect(central.apagarCard.mock.calls.slice(2)).toEqual([['1', true], ['4', true]])
  expect(configurar).toHaveBeenCalledExactlyOnceWith({ abas: { blog: { posicao: 0 } } })
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('o topo da lista de chats mostra o nome do projeto aberto', async () => {
  const central = centralQueGuarda(tresProjetos())
  await central.configurar({ abas: { horta: { nome: 'Horta da vó' } } })
  render(<App central={central} />)
  const topo = () => screen.getByRole('region', { name: 'Chats' }).querySelector('h2')!.textContent
  await clicar('Horta da vó')
  expect(topo()).toBe('Horta da vó')
  await clicar('All')
  expect(topo()).toBe('All')
})

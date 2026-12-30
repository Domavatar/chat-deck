import { act, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, vi } from 'vitest'
import type { CardNaTela, Central, ConversasAchadas, EstadoDaTela, NovoCard, SituacaoDoClaude } from '../nucleo/contratos'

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
  HTMLDialogElement.prototype.close = function () {
    this.open = false
    this.dispatchEvent(new Event('close'))
  }
})
afterEach(() => {
  cleanup()
  localStorage.clear()
})

export const LIGADAS = { preparar: true, habitos: true, comecos: true, abertura: true, dicas: true }
export const DESLIGADAS = { preparar: false, habitos: false, comecos: false, abertura: false, dicas: false }

export const card = (id: string, nome: string, projeto = 'loja', resto: Partial<CardNaTela> = {}): CardNaTela => ({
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
export function centralDeMentira(cards: CardNaTela[], resto: Partial<EstadoDaTela> = {}) {
  let estado: EstadoDaTela = { cards, iniciaComWindows: false, minutosParaDormir: 30, ...resto }
  let avisar: (e: EstadoDaTela) => void = () => {}
  const muda = (parte: Partial<EstadoDaTela>) => avisar((estado = { ...estado, ...parte }))
  const central = {
    estado: vi.fn(async () => estado),
    aoMudar: vi.fn((ouvinte: typeof avisar) => {
      avisar = ouvinte
      return () => {}
    }),
    criarCard: vi.fn<(novo: NovoCard) => Promise<string>>(async () => 'novo'),
    mudarCard: vi.fn(async () => {}),
    apagarCard: vi.fn(async () => {}),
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
    listarConversas: vi.fn(async (): Promise<ConversasAchadas> => ({ conversas: [], semPasta: 0 })),
    importarConversas: vi.fn(async (ids: string[]) => ({ vieram: ids.length, ficaram: 0 })),
    conferirPreparo: vi.fn(async () => ({ regras: false, estado: false })),
    conferirClaude: vi.fn(async (): Promise<SituacaoDoClaude> => ({ instalado: true, conectado: true })),
    entrarNaConta: vi.fn(async () => {}),
  } satisfies Central
  return { central, muda: (parte: Partial<EstadoDaTela>) => act(async () => muda(parte)), agora: () => estado }
}

const nomeDe = (elemento: Element) => elemento.getAttribute('aria-label') ?? elemento.textContent!

/** Sem `getByRole`: ele leva segundos por busca nesta tela e não alcança o menu, que o jsdom não abre. */
export const botoes = (onde: ParentNode = document) => [...onde.querySelectorAll('button')].map(nomeDe)

export async function clicar(nome: string) {
  const alvo = await waitFor(() => {
    const achado = [...document.querySelectorAll('button')].find((b) => nomeDe(b) === nome)
    if (!achado) throw new Error(`Não há botão "${nome}" em: ${botoes().join(' | ')}`)
    return achado
  })
  await act(async () => void fireEvent.click(alvo))
}

export async function marcar(rotulo: string) {
  const campo = await waitFor(() => {
    const achado = [...document.querySelectorAll<HTMLInputElement>('input')].find((i) => (i.getAttribute('aria-label') ?? i.closest('label')?.textContent) === rotulo)
    if (!achado) throw new Error(`Não há caixa "${rotulo}".`)
    return achado
  })
  await act(async () => void fireEvent.click(campo))
  return campo
}

export const dialogo = () => document.querySelector('dialog')
export const faixa = () => document.querySelector('[aria-label="Guidance"]')

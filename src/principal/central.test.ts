import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { OpcoesDoTerminal } from '../claude/terminal'
import { abrirBanco, type Banco } from '../dados/banco'
import { novoCardSchema } from '../nucleo/contratos'
import { CentralDeChats } from './central'

const abertos: (OpcoesDoTerminal & { emitir(dados: string): void; historico: string; sair(codigo: number): void })[] = []
const leituras: { caminho: string; achar(frase: string): void }[] = []

vi.mock('../claude/terminal', () => ({
  abrirTerminal(opcoes: OpcoesDoTerminal) {
    const saida = new Set<(dados: string) => void>()
    const fim = new Set<(codigo: number) => void>()
    const aberto = {
      ...opcoes,
      historico: '',
      emitir(dados: string) {
        aberto.historico += dados
        for (const ouvinte of saida) ouvinte(dados)
      },
      sair: (codigo: number) => fim.forEach((ouvinte) => ouvinte(codigo)),
    }
    abertos.push(aberto)
    return {
      pid: 0,
      escrever() {},
      redimensionar() {},
      historico: () => aberto.historico,
      aoReceber: (ouvinte: (dados: string) => void) => (saida.add(ouvinte), () => void saida.delete(ouvinte)),
      aoEncerrar: (ouvinte: (codigo: number) => void) => (fim.add(ouvinte), () => void fim.delete(ouvinte)),
      colar: async () => {},
      temRascunho: () => false,
      encerrar: async () => {},
    }
  },
}))
vi.mock('../claude/transcricao', async (original) => ({
  ...(await original<object>()),
  ultimaFrase: (caminho: string) => new Promise<string>((achar) => leituras.push({ caminho, achar })),
}))

const emOutroPrograma = new Set<string>()
vi.mock('../claude/importacao', async (original) => ({
  ...(await original<object>()),
  abertaEmOutroClaude: async (_pasta: string, sessaoId: string) => emOutroPrograma.has(sessaoId),
}))

const SESSAO = '2b0b4c0e-6f0a-4b51-9d55-0f6f3c2f6a1'
let pasta: string
let banco: Banco
let central: CentralDeChats
const saidas: string[] = []

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'central-principal-'))
  banco = abrirBanco(join(pasta, 'central.db'))
  central = new CentralDeChats({
    banco,
    executavel: 'nenhum.exe',
    ambiente: {},
    pastaDeArquivos: pasta,
    pastaDoClaude: join(pasta, 'claude'),
    pastaAppData: pasta,
    aoMudar() {},
    aoReceberSaida: (_id, dados) => void saidas.push(dados),
    avisar() {},
  })
})
afterEach(async () => {
  await central.encerrar()
  banco.fechar()
  rmSync(pasta, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  for (const lista of [abertos, leituras, saidas]) lista.length = 0
})

function criar(numero: number, pausado = false): string {
  const { id } = banco.criarCard(novoCardSchema.parse({ nome: `chat ${numero}`, pasta }))
  banco.registrarSessao(id, SESSAO + numero, `conversa ${numero}`)
  banco.mudarCard(id, { pausado })
  return id
}

/** O aviso que o Claude daquele terminal mandaria. */
async function avisa(numero: number, hook_event_name: string, resto: object = {}): Promise<void> {
  const { hooks } = JSON.parse(readFileSync(join(pasta, 'configuracao.json'), 'utf8'))
  const token = abertos.at(-1)!.ambiente['CENTRAL_TOKEN']
  const resposta = await fetch(hooks.Stop[0].hooks[0].url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ hook_event_name, session_id: SESSAO + numero, ...resto }),
  })
  expect(resposta.status).toBe(200)
}

const frases = () => central.estado().cards.map((card) => card.ultimaFrase)

it('os chats abrem sem esperar as frases, que chegam depois sem cobrir uma mais nova', async () => {
  criar(1)
  criar(2, true)
  const subida = central.iniciar()
  await vi.waitFor(() => expect(abertos).toHaveLength(1))
  expect(leituras.map((leitura) => leitura.caminho)).toEqual(['conversa 1'])
  await avisa(1, 'SessionStart')
  await avisa(1, 'Stop', { last_assistant_message: 'resposta nova' })
  await subida
  leituras[0]!.achar('frase velha')
  await vi.waitFor(() => expect(leituras).toHaveLength(2))
  leituras[1]!.achar('frase guardada')
  await vi.waitFor(() => expect(frases()).toEqual(['resposta nova', 'frase guardada']))
})

it('fechar o app ou apagar o card durante a leitura das frases não quebra nada', async () => {
  const apagado = criar(1, true)
  criar(2, true)
  criar(3, true)
  await central.iniciar()
  await central.apagarCard(apagado)
  leituras[0]!.achar('de um card apagado')
  await vi.waitFor(() => expect(leituras).toHaveLength(2))
  await central.encerrar()
  const lerCard = vi.spyOn(banco, 'obterCard')
  leituras[1]!.achar('tarde demais')
  await new Promise((pronto) => setTimeout(pronto, 20))
  expect(leituras).toHaveLength(2)
  expect(lerCard).not.toHaveBeenCalled()
})

it('a janela recebe cada pedaço uma vez, em ordem, ao abrir, fechar, reabrir e quando o Claude sai', async () => {
  const id = criar(1, true)
  await central.iniciar()
  expect(await central.abrirTerminal(id, 80, 24)).toBe('')
  const claude = abertos[0]!
  for (const dados of ['a', 'b', 'c']) claude.emitir(dados)
  expect(saidas).toEqual(['a'])
  await vi.waitFor(() => expect(saidas).toEqual(['a', 'bc']))
  await new Promise((pronto) => setTimeout(pronto, 60))

  for (const dados of ['d', 'e']) claude.emitir(dados)
  central.fecharTerminal(id)
  claude.emitir('f')
  expect(await central.abrirTerminal(id, 80, 24)).toBe('abcdef')
  await new Promise((pronto) => setTimeout(pronto, 60))
  expect(saidas).toEqual(['a', 'bc', 'd'])

  for (const dados of ['g', 'h', 'adeus']) claude.emitir(dados)
  claude.sair(0)
  expect(saidas.join('')).toBe('abcdghadeus')
  await new Promise((pronto) => setTimeout(pronto, 60))
  expect(saidas.join('')).toBe('abcdghadeus')
})

it('apagar em definitivo leva as conversas do card, também as de antes de um /clear, e só elas', async () => {
  const projeto = join(pasta, 'claude', 'projects', 'C--loja')
  mkdirSync(join(projeto, 'memory'), { recursive: true })
  const arquivo = (numero: number) => join(projeto, `${SESSAO}${numero}.jsonl`)
  for (const numero of [1, 2, 3, 4]) writeFileSync(arquivo(numero), 'x')
  mkdirSync(join(projeto, `${SESSAO}1`, 'subagents'), { recursive: true })
  const [primeiro, outro, soCard] = [criar(1, true), criar(2, true), criar(3, true)]
  banco.registrarSessao(primeiro!, `${SESSAO}4`, 'C:\\fora\\do\\claude.jsonl')
  await central.iniciar()

  emOutroPrograma.add(`${SESSAO}4`)
  await expect(central.apagarCard(primeiro!, true)).rejects.toThrow('is open in another program')
  expect(banco.obterCard(primeiro!)).not.toBeNull()
  expect(existsSync(arquivo(1))).toBe(true)
  emOutroPrograma.clear()

  await central.apagarCard(primeiro!, true)
  await central.apagarCard(soCard!)
  expect(banco.listarCards().map((card) => card.id)).toEqual([outro])
  expect([1, 2, 3, 4].map((numero) => existsSync(arquivo(numero)))).toEqual([false, true, true, false])
  expect(existsSync(join(projeto, `${SESSAO}1`))).toBe(false)
  expect(existsSync(join(projeto, 'memory'))).toBe(true)
})

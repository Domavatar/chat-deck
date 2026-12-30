import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { OpcoesDoTerminal } from '../claude/terminal'
import { abrirBanco, type Banco } from '../dados/banco'
import { novoCardSchema } from '../nucleo/contratos'
import { BONS_HABITOS } from '../nucleo/habitos'
import { CentralDeChats } from './central'
import { criarPedidos } from './pedidos'

const abertos: OpcoesDoTerminal[] = []
let falhaAoAbrir = false
vi.mock('../claude/terminal', () => ({
  abrirTerminal(opcoes: OpcoesDoTerminal) {
    if (falhaAoAbrir) throw new Error('não abriu')
    abertos.push(opcoes)
    return {
      pid: 0,
      escrever() {},
      redimensionar() {},
      historico: () => '',
      aoReceber: () => () => {},
      aoEncerrar: () => () => {},
      colar: async () => {},
      temRascunho: () => false,
      encerrar: async () => {},
    }
  },
}))
const emOutroPrograma = new Set<string>()
vi.mock('../claude/importacao', async (original) => ({
  ...(await original<object>()),
  abertasEmOutroClaude: async () => emOutroPrograma,
  abertaEmOutroClaude: async (_pasta: string, sessaoId: string) => emOutroPrograma.has(sessaoId),
}))

let pasta: string
let banco: Banco
let central: CentralDeChats
let executavel: () => string
let pedir: (nome: string, ...dados: unknown[]) => Promise<unknown>

beforeEach(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'central-ajudas-'))
  banco = abrirBanco(join(pasta, 'central.db'))
  executavel = () => 'nenhum.exe'
  falhaAoAbrir = false
  central = new CentralDeChats({
    banco,
    get executavel() {
      return executavel()
    },
    prefixo: [join(pasta, 'claude.mjs')],
    ambiente: {},
    pastaDeArquivos: pasta,
    pastaDoClaude: join(pasta, 'claude'),
    aoMudar() {},
    aoReceberSaida() {},
    avisar() {},
  })
  await central.iniciar()
  const responder = criarPedidos(central, async () => null, () => {}, async () => {})
  pedir = (nome, ...dados) => responder(nome, dados)
})
afterEach(async () => {
  await central.encerrar()
  banco.fechar()
  rmSync(pasta, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  abertos.length = 0
  emOutroPrograma.clear()
})

const PEDIDO = 'I want to build: a shop.'
const novo = (extra = {}) => novoCardSchema.parse({ nome: 'api', pasta, ...extra })
const id = (n: number) => `0b0f7d0e-1111-4111-8111-${String(n).padStart(12, '0')}`
const conversa = (sessaoId: string) => join(pasta, 'claude', 'projects', 'C--loja', `${sessaoId}.jsonl`)

function gravarConversa(sessaoId: string, ...linhas: object[]) {
  mkdirSync(join(conversa(sessaoId), '..'), { recursive: true })
  const primeira = { type: 'user', cwd: pasta, timestamp: '2026-12-01T10:00:00.000Z', message: { content: 'arrume o botão' } }
  writeFileSync(conversa(sessaoId), [primeira, ...linhas].map((linha) => JSON.stringify(linha) + '\n').join(''))
}

/** O aviso que o Claude do último terminal aberto mandaria. */
async function avisa(cardId: string, hook_event_name: string, resto: object = {}) {
  const { hooks } = JSON.parse(readFileSync(join(pasta, 'configuracao.json'), 'utf8'))
  const resposta = await fetch(hooks.Stop[0].hooks[0].url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${abertos.at(-1)!.ambiente['CENTRAL_TOKEN']}` },
    body: JSON.stringify({ hook_event_name, session_id: banco.obterCard(cardId)!.sessaoId, ...resto }),
  })
  expect(resposta.status).toBe(200)
}

async function reabre(cardId: string) {
  await central.dormir(cardId)
  await central.acordar(cardId)
  return abertos.at(-1)!.argumentos
}

it('o primeiro pedido vai até o Claude avisar que o recebeu, e nunca mais', async () => {
  falhaAoAbrir = true
  const card = await central.criarCard(novo({ primeiroPedido: PEDIDO }))
  await vi.waitFor(() => expect(central.estado().cards[0]?.atividade).toBe('falhou'))
  falhaAoAbrir = false
  await central.acordar(card)
  expect(abertos[0]!.argumentos.at(-1)).toBe(PEDIDO)
  // O Claude fechou antes de receber, como quando ele pergunta se a pasta é confiável.
  expect((await reabre(card)).at(-1)).toBe(PEDIDO)
  await avisa(card, 'UserPromptSubmit', { prompt: PEDIDO })
  expect(await reabre(card)).not.toContain(PEDIDO)
})

it('ao retomar uma conversa o primeiro pedido não vai, mesmo com o aviso perdido', async () => {
  const card = await central.criarCard(novo({ primeiroPedido: PEDIDO }))
  await vi.waitFor(() => expect(abertos).toHaveLength(1))
  gravarConversa(banco.obterCard(card)!.sessaoId!)
  const argumentos = await reabre(card)
  expect(argumentos).toContain('--resume')
  expect(argumentos).not.toContain(PEDIDO)
  expect(banco.primeiroPedido(card)).toBeUndefined()
})

it('os bons hábitos vão a cada abertura, só enquanto ligados', async () => {
  const texto = `--append-system-prompt=${BONS_HABITOS.join('\n')}`
  const card = await central.criarCard(novo())
  await vi.waitFor(() => expect(abertos).toHaveLength(1))
  expect(abertos[0]!.argumentos).toEqual(expect.arrayContaining([texto, '--system-prompt-snapshot=off']))
  gravarConversa(banco.obterCard(card)!.sessaoId!)
  expect(await reabre(card)).toContain(texto)
  central.configurar({ ajudas: { ...banco.lerConfig().ajudas, habitos: false } })
  expect((await reabre(card)).join()).not.toContain('system-prompt')
})

it('sem o Claude o app segue, avisa no card, e o acha depois de instalado', async () => {
  executavel = () => {
    throw new Error('não achou')
  }
  expect(await pedir('conferirClaude')).toEqual({ instalado: false, conectado: null })
  const card = await central.criarCard(novo({ primeiroPedido: PEDIDO }))
  await vi.waitFor(() => expect(central.estado().cards[0]?.atividade).toBe('falhou'))
  writeFileSync(join(pasta, 'claude.mjs'), `console.log(JSON.stringify({ loggedIn: true, email: 'x@example.com' }))`)
  executavel = () => process.execPath
  expect(await pedir('conferirClaude')).toEqual({ instalado: true, conectado: true })
  await central.acordar(card)
  expect(abertos[0]!.argumentos.at(-1)).toBe(PEDIDO)
}, 30_000)

it('entrar na conta: a falha vira aviso, e pedir de novo encerra a espera anterior', async () => {
  executavel = () => process.execPath
  const script = join(pasta, 'claude.mjs')
  writeFileSync(script, 'process.exit(1)')
  await expect(pedir('entrarNaConta')).rejects.toThrow('Sign-in didn’t finish')
  writeFileSync(script, `import { writeFileSync } from 'node:fs'\nwriteFileSync('abriu', '')\nsetInterval(() => {}, 1000)`)
  const presa = pedir('entrarNaConta')
  await vi.waitFor(() => expect(existsSync(join(pasta, 'abriu'))).toBe(true), 20_000)
  writeFileSync(script, '')
  await pedir('entrarNaConta')
  await presa
}, 30_000)

it('importa só o que achou no disco, pausado, com a data da última atividade', async () => {
  const [livre, aberta, deCard, inventada] = [id(1), id(2), id(3), id(4)]
  for (const sessaoId of [livre, aberta, deCard]) gravarConversa(sessaoId)
  const dono = banco.criarCard(novo({ nome: 'dono' }))
  // A conversa de antes de um /clear também é do card.
  banco.registrarSessao(dono.id, deCard, null)
  banco.registrarSessao(dono.id, id(5), null)
  emOutroPrograma.add(aberta)

  const { conversas } = (await pedir('listarConversas')) as { conversas: object[] }
  expect(conversas).toHaveLength(2)
  expect(conversas[0]).toEqual({ sessaoId: livre, titulo: 'arrume o botão', semTitulo: true, pasta, ultimaAtividade: Date.parse('2026-12-01T10:00:00.000Z'), aberta: false })

  await expect(pedir('importarConversas', ['../../fora'])).rejects.toThrow('Invalid data.')
  expect(await pedir('importarConversas', [livre, livre, aberta, deCard, inventada])).toEqual({ vieram: 1, ficaram: 3 })
  expect(banco.listarCards().find((card) => card.sessaoId === livre)).toMatchObject({
    nome: 'arrume o botão',
    pasta,
    pausado: true,
    abertoEm: Date.parse('2026-12-01T10:00:00.000Z'),
    transcricao: conversa(livre),
  })
  expect(central.estado().cards.at(-1)?.atividade).toBe('pausado')
  expect(abertos).toHaveLength(0)
})

it('duas importações juntas não repetem a conversa', async () => {
  gravarConversa(id(1))
  const vezes = (await Promise.all([pedir('importarConversas', [id(1)]), pedir('importarConversas', [id(1)])])) as { vieram: number }[]
  expect(vezes.map(({ vieram }) => vieram).sort()).toEqual([0, 1])
  expect(banco.listarCards()).toHaveLength(1)
})

it('confere os arquivos de preparo na pasta do card', async () => {
  const projeto = join(pasta, 'projeto')
  mkdirSync(join(projeto, 'STATE.md'), { recursive: true })
  writeFileSync(join(projeto, 'CLAUDE.md'), '')
  const { id: card } = banco.criarCard(novo({ pasta: projeto }))
  expect(await pedir('conferirPreparo', card)).toEqual({ regras: true, estado: false })
  await expect(pedir('conferirPreparo', projeto)).rejects.toThrow('Invalid data.')
  await expect(pedir('conferirPreparo', id(9))).rejects.toThrow('This chat no longer exists.')
})

it('avisa a conversa longa ao fim da resposta, e deixa de avisar depois do /clear', async () => {
  const card = await central.criarCard(novo())
  await vi.waitFor(() => expect(abertos).toHaveLength(1))
  const { sessaoId } = banco.obterCard(card)!
  const usa = (input_tokens: number) => gravarConversa(sessaoId!, { type: 'assistant', message: { content: [], usage: { input_tokens } } })
  const longa = () => central.estado().cards[0]!.conversaLonga
  usa(149_999)
  await avisa(card, 'SessionStart', { transcript_path: conversa(sessaoId!) })
  await avisa(card, 'Stop')
  await new Promise((pronto) => setTimeout(pronto, 100))
  expect(longa()).toBe(false)
  usa(150_000)
  await avisa(card, 'Stop')
  await vi.waitFor(() => expect(longa()).toBe(true))
  await avisa(card, 'SessionStart', { source: 'clear', session_id: id(7), transcript_path: conversa(id(7)) })
  await vi.waitFor(() => expect(longa()).toBe(false))
})

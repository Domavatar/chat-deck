import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { acharConversas } from './conversas'

const lidos: string[] = []
vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>()
  return { ...fs, open: (caminho: string, modo: string) => (lidos.push(caminho), fs.open(caminho, modo)) }
})
const abertas = new Set<string>()
vi.mock('./importacao', () => ({ abertasEmOutroClaude: async () => abertas }))

let raiz: string
let loja: string
beforeEach(() => {
  raiz = mkdtempSync(join(tmpdir(), 'central-conversas-'))
  loja = join(raiz, 'loja')
  mkdirSync(loja)
})
afterEach(() => {
  abertas.clear()
  rmSync(raiz, { recursive: true, force: true })
})

const id = (n: number) => `0b0f7d0e-1111-4111-8111-${String(n).padStart(12, '0')}`
const pedido = (texto: string, extra = {}) => ({ type: 'user', cwd: loja, timestamp: '2026-12-01T10:00:00.000Z', message: { content: texto }, ...extra })
const resposta = (timestamp: string) => ({ type: 'assistant', timestamp, message: { content: [{ type: 'text', text: 'ok' }] } })

function gravar(nome: string, linhas: (object | string)[], projeto = 'C--loja') {
  const caminho = join(raiz, 'projects', projeto, nome)
  mkdirSync(join(caminho, '..'), { recursive: true })
  writeFileSync(caminho, linhas.map((linha) => (typeof linha === 'string' ? linha : JSON.stringify(linha))).join('\n') + '\n')
  return caminho
}
const achar = async (interessa: (sessaoId: string) => boolean = () => true) => {
  const { conversas, semPasta } = await acharConversas(raiz, interessa)
  return { semPasta, conversas: conversas.map(({ conversa }) => conversa).sort((a, b) => a.sessaoId.localeCompare(b.sessaoId)) }
}

it('o título da pessoa vence o do Claude, que vence o começo do primeiro pedido', async () => {
  gravar(`${id(1)}.jsonl`, [
    pedido('oi'),
    { type: 'custom-title', customTitle: 'Velho' },
    { type: 'custom-title', customTitle: 'Da pessoa' },
    { type: 'ai-title', aiTitle: 'Do Claude' },
    resposta('2026-12-02T10:00:00.000Z'),
  ])
  gravar(`${id(2)}.jsonl`, [pedido('oi'), { type: 'ai-title', aiTitle: 'Do\u0007 Claude\n2' }, { type: 'custom-title' }])
  gravar(`${id(3)}.jsonl`, [
    '{ quebrada',
    pedido('aviso', { isMeta: true }),
    pedido('<command-name>/model</command-name>'),
    pedido(`Arrume\n\n o botão ${'x'.repeat(200)}`),
    pedido('outro'),
  ])
  const { conversas } = await achar()
  expect(conversas[0]).toEqual({ sessaoId: id(1), titulo: 'Da pessoa', semTitulo: false, pasta: loja, ultimaAtividade: Date.parse('2026-12-02T10:00:00.000Z'), aberta: false })
  expect(conversas[1]).toMatchObject({ titulo: 'Do Claude 2', semTitulo: false })
  expect(conversas[2]).toMatchObject({ titulo: `Arrume o botão ${'x'.repeat(65)}`, semTitulo: true })
})

it('fora: sem mensagem, de outro nome, já no app; pasta que não existe só entra na conta', async () => {
  gravar(`${id(1)}.jsonl`, [{ type: 'custom-title', customTitle: 'Vazia' }])
  gravar('agent-1.jsonl', [pedido('subagente')])
  gravar(`${id(2)}.jsonl`, [pedido('já é de um card')])
  gravar(`${id(3)}.jsonl`, [pedido('sumiu', { cwd: join(raiz, 'nada') })])
  gravar(`${id(4)}.jsonl`, [pedido('sem pasta', { cwd: undefined })])
  gravar(`${id(5)}.jsonl`, [pedido('relativa', { cwd: '.' })])
  gravar(`${id(6)}.jsonl`, [pedido('fica')])
  const { conversas, semPasta } = await achar((sessaoId) => sessaoId !== id(2))
  expect(conversas.map((conversa) => conversa.sessaoId)).toEqual([id(6)])
  expect(semPasta).toBe(3)
  expect(await acharConversas(join(raiz, 'sem claude'), () => true)).toEqual({ conversas: [], semPasta: 0 })
})

it('de um arquivo grande lê só as pontas', async () => {
  const vazias = Array.from({ length: 10 }, () => ({ type: 'system', enchimento: 'x'.repeat(50_000) }))
  gravar(`${id(1)}.jsonl`, [pedido('Do começo'), ...vazias, { type: 'custom-title', customTitle: 'Do meio' }, ...vazias, resposta('2026-12-03T10:00:00.000Z')])
  expect((await achar()).conversas).toEqual([
    { sessaoId: id(1), titulo: 'Do começo', semTitulo: true, pasta: loja, ultimaAtividade: Date.parse('2026-12-03T10:00:00.000Z'), aberta: false },
  ])
})

it('a mesma conversa em dois projetos aparece uma vez, a mais recente; sem data, vale a do arquivo', async () => {
  gravar(`${id(1)}.jsonl`, [pedido('velha')], 'a')
  gravar(`${id(1)}.jsonl`, [pedido('nova', { timestamp: '2026-12-05T10:00:00.000Z' })], 'b')
  gravar(`${id(1)}.jsonl`, [pedido('mais velha', { timestamp: '2026-11-05T10:00:00.000Z' })], 'c')
  utimesSync(gravar(`${id(2)}.jsonl`, [pedido('sem data', { timestamp: undefined })]), 1000, 1000)
  const { conversas } = await achar()
  expect(conversas.map(({ titulo, ultimaAtividade }) => [titulo, ultimaAtividade])).toEqual([
    ['nova', Date.parse('2026-12-05T10:00:00.000Z')],
    ['sem data', 1_000_000],
  ])
})

it('com ids escolhidos, abre só os arquivos deles', async () => {
  for (const n of [1, 2, 3]) gravar(`${id(n)}.jsonl`, [pedido('oi')])
  lidos.length = 0
  expect((await achar((sessaoId) => sessaoId === id(2))).conversas).toHaveLength(1)
  expect(lidos).toEqual([join(raiz, 'projects', 'C--loja', `${id(2)}.jsonl`)])
})

it('marca a que está aberta em outro Claude', async () => {
  gravar(`${id(1)}.jsonl`, [pedido('aberta')])
  gravar(`${id(2)}.jsonl`, [pedido('fechada')])
  abertas.add(id(1))
  expect((await achar()).conversas.map((conversa) => conversa.aberta)).toEqual([true, false])
})

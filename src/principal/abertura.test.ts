import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { OpcoesDoTerminal } from '../claude/terminal'
import { abrirBanco, type Banco } from '../dados/banco'
import { novoCardSchema, type Card } from '../nucleo/contratos'
import { CentralDeChats } from './central'

const abertos: OpcoesDoTerminal[] = []
vi.mock('../claude/terminal', () => ({
  abrirTerminal(opcoes: OpcoesDoTerminal) {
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

let pasta: string
let banco: Banco
let central: CentralDeChats
const avisar = vi.fn<(card: Card) => void>()

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'central-abertura-'))
  banco = abrirBanco(join(pasta, 'central.db'))
  central = new CentralDeChats({
    banco,
    executavel: 'nenhum.exe',
    ambiente: {},
    pastaDeArquivos: pasta,
    pastaDoClaude: join(pasta, 'claude'),
    pastaAppData: pasta,
    aoMudar() {},
    aoReceberSaida() {},
    avisar,
  })
})
afterEach(async () => {
  await central.encerrar()
  banco.fechar()
  rmSync(pasta, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  abertos.length = 0
  avisar.mockClear()
})

it('só a pessoa abrir o terminal conta como abertura; acordar não', async () => {
  await central.iniciar()
  const { id } = banco.criarCard(novoCardSchema.parse({ nome: 'api', pasta }))
  await central.acordar(id)
  expect(abertos).toHaveLength(1)
  expect(banco.obterCard(id)?.abertoEm).toBeNull()
  await central.abrirTerminal(id, 80, 24)
  expect(central.estado().cards[0]?.abertoEm).toBeGreaterThan(Date.now() - 60_000)
})

it('o projeto fechado reabre quando um chat dele chama a pessoa, e guarda nome e posição', async () => {
  await central.iniciar()
  const { id } = banco.criarCard(novoCardSchema.parse({ nome: 'api', pasta }))
  const projeto = basename(pasta)
  banco.gravarConfig({ abas: { [projeto]: { nome: 'Site', posicao: 1, fechada: true }, outro: { fechada: true } } })
  await central.acordar(id)
  const { hooks } = JSON.parse(readFileSync(join(pasta, 'configuracao.json'), 'utf8'))
  const avisa = (hook_event_name: string) =>
    fetch(hooks.Stop[0].hooks[0].url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${abertos[0]!.ambiente['CENTRAL_TOKEN']}` },
      body: JSON.stringify({ hook_event_name, session_id: banco.obterCard(id)!.sessaoId }),
    })
  await avisa('SessionStart')
  expect(banco.lerConfig().abas?.[projeto]?.fechada).toBe(true)
  await avisa('PermissionRequest')
  expect(avisar).toHaveBeenCalledOnce()
  expect(banco.lerConfig().abas).toEqual({ [projeto]: { nome: 'Site', posicao: 1, fechada: false }, outro: { fechada: true } })
})

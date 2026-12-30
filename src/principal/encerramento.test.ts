import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { abrirBanco, type Banco } from '../dados/banco'
import { CentralDeChats } from './central'
import { criarEncerramento } from './encerramento'

const fins = new Set<(codigo: number) => void>()
let encerra: () => Promise<void>
vi.mock('../claude/terminal', () => ({
  abrirTerminal: () => ({
    aoReceber: () => () => undefined,
    aoEncerrar: (ouvinte: (codigo: number) => void) => (fins.add(ouvinte), () => void fins.delete(ouvinte)),
    encerrar: () => encerra(),
  }),
}))

let pasta: string
let banco: Banco
let id: string
let fechou: ReturnType<typeof vi.spyOn>
const sair = vi.fn()
const evento = { preventDefault: vi.fn() }
let encerramento: ReturnType<typeof criarEncerramento>

beforeEach(async () => {
  encerra = async () => {}
  pasta = mkdtempSync(join(tmpdir(), 'central-encerramento-'))
  banco = abrirBanco(join(pasta, 'central.db'))
  const central = new CentralDeChats({
    banco,
    executavel: 'nenhum.exe',
    ambiente: {},
    pastaDeArquivos: pasta,
    pastaDoClaude: join(pasta, 'claude'),
    aoMudar() {},
    aoReceberSaida() {},
    avisar() {},
  })
  await central.iniciar()
  id = await central.criarCard({ nome: 'Alfa', pasta, modelo: null, modoPermissao: 'default', sessaoId: null })
  await central.acordar(id)
  banco.marcarTurno(id, true)
  fechou = vi.spyOn(banco, 'fechar')
  encerramento = criarEncerramento(central, banco, sair)
})
afterEach(() => {
  vi.useRealTimers()
  fins.clear()
  vi.clearAllMocks()
  rmSync(pasta, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

it('sair pelo app espera os chats e só então fecha o banco', async () => {
  let encerrou!: () => void
  encerra = () => new Promise((pronto) => (encerrou = pronto))
  encerramento.antesDeSair(evento)
  expect(evento.preventDefault).toHaveBeenCalledOnce()
  expect(fechou).not.toHaveBeenCalled()
  encerrou()
  await vi.waitFor(() => expect(sair).toHaveBeenCalledOnce())
  encerramento.antesDeSair(evento)
  expect(evento.preventDefault).toHaveBeenCalledOnce()
  expect(fechou).toHaveBeenCalledOnce()
})

it('com o sistema desligando, sai na hora, e a queda dos Claudes não chega ao banco fechado', () => {
  const quedas = [...fins]
  expect(quedas).toHaveLength(1)
  encerramento.sistemaVaiDesligar()
  expect(fechou).not.toHaveBeenCalled()
  encerramento.antesDeSair(evento)
  expect(evento.preventDefault).not.toHaveBeenCalled()
  expect(fechou).toHaveBeenCalledOnce()
  expect(fins.size).toBe(0)

  const depois = abrirBanco(join(pasta, 'central.db'))
  expect(depois.obterCard(id)).toMatchObject({ emTurno: true, dormindo: false })
  depois.fechar()
})

it('o desligamento no meio de uma saída não espera, nem fecha o banco duas vezes', async () => {
  let encerrou!: () => void
  encerra = () => new Promise((pronto) => (encerrou = pronto))
  encerramento.antesDeSair(evento)
  encerramento.sistemaVaiDesligar()
  encerramento.antesDeSair(evento)
  expect(evento.preventDefault).toHaveBeenCalledOnce()
  encerrou()
  await new Promise((pronto) => setTimeout(pronto, 100))
  expect(fechou).toHaveBeenCalledOnce()
  expect(sair).not.toHaveBeenCalled()
})

it('desligamento cancelado: mais tarde, sair volta a esperar os chats', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  encerramento.sistemaVaiDesligar()
  vi.setSystemTime(Date.now() + 3 * 60_000)
  encerramento.antesDeSair(evento)
  expect(evento.preventDefault).toHaveBeenCalledOnce()
  await vi.waitFor(() => expect(sair).toHaveBeenCalledOnce())
})

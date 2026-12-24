import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { novoCardSchema } from '../nucleo/contratos'
import { abrirBanco, type Banco } from './banco'

let dir: string
let banco: Banco

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'central-'))
  banco = abrirBanco(join(dir, 'central.db'))
})

afterEach(() => {
  banco.fechar()
  rmSync(dir, { recursive: true, force: true })
})

const card = (nome: string) => banco.criarCard(novoCardSchema.parse({ nome, pasta: 'C:\\x' }))

function reabrir() {
  banco.fechar()
  banco = abrirBanco(join(dir, 'central.db'))
}

function par() {
  const a = card('a')
  const b = card('b')
  banco.ligar(b.id, a.id)
  return [a.id, b.id] as const
}

it('conserva card, ligação e mensagem ao reabrir', () => {
  const [a, b] = par()
  const enviada = banco.guardarMensagem(a, b, 'oi')
  reabrir()
  expect(banco.listarCards().map((c) => [c.nome, c.ordem])).toEqual([['a', 0], ['b', 1]])
  expect(banco.ligacoes()).toEqual([{ a: [a, b].sort()[0], b: [a, b].sort()[1] }])
  expect(banco.proximaMensagem(b)).toMatchObject({ id: enviada.id, texto: 'oi' })
})

it('não entrega a mesma mensagem duas vezes e devolve a que caiu no meio', () => {
  const [a, b] = par()
  const enviada = banco.guardarMensagem(a, b, 'oi')
  banco.guardarMensagem(a, b, 'depois')
  expect(banco.proximaMensagem(b)?.id).toBe(enviada.id)
  expect(banco.proximaMensagem(b)).toBeNull()
  reabrir()
  banco.recuperar()
  expect(banco.proximaMensagem(b)).toMatchObject({ id: enviada.id, tentativas: 2 })
  banco.confirmarMensagem(enviada.id)
  expect(banco.mensagensEsperando()).toEqual(new Map([[b, 1]]))
})

it('desiste da mensagem na quinta tentativa', () => {
  const [a, b] = par()
  const enviada = banco.guardarMensagem(a, b, 'oi')
  for (let i = 0; i < 5; i++) {
    expect(banco.proximaMensagem(b)?.id).toBe(enviada.id)
    banco.devolverMensagem(enviada.id)
  }
  expect(banco.proximaMensagem(b)).toBeNull()
  expect(banco.mensagensEsperando().size).toBe(0)
})

it('conserva as ligações e a transcrição conhecida quando o /clear troca a sessão', () => {
  const [a, b] = par()
  banco.registrarSessao(a, 's1', 'C:\\s1.jsonl')
  banco.registrarSessao(a, 's2', null)
  expect(banco.obterCard(a)).toMatchObject({ sessaoId: 's2', transcricao: null })
  banco.registrarSessao(a, 's1', null)
  expect(banco.obterCard(a)).toMatchObject({ sessaoId: 's1', transcricao: 'C:\\s1.jsonl' })
  expect(banco.ligadosDe(a)).toEqual([b])
})

it('recusa ligar o card a ele mesmo e apaga em cascata', () => {
  const [a, b] = par()
  banco.ligar(a, b)
  expect(banco.ligacoes()).toHaveLength(1)
  expect(() => banco.ligar(a, a)).toThrow()
  banco.guardarMensagem(a, b, 'oi')
  banco.apagarCard(a)
  expect(banco.ligadosDe(b)).toEqual([])
  expect(banco.proximaMensagem(b)).toBeNull()
})

it('muda card e config, e a cópia abre com o mesmo conteúdo', () => {
  const { id } = card('a')
  banco.mudarCard(id, { pausado: true, modelo: 'haiku' })
  banco.marcarTurno(id, true)
  expect(banco.lerConfig()).toEqual({ iniciaComWindows: true, minutosParaDormir: 30 })
  banco.gravarConfig({ minutosParaDormir: 10 })
  banco.copiarPara(join(dir, 'copia.db'))
  const copia = abrirBanco(join(dir, 'copia.db'))
  expect(copia.obterCard(id)).toMatchObject({ pausado: true, sempreAcordado: false, emTurno: true, modelo: 'haiku' })
  expect(copia.lerConfig()).toEqual({ iniciaComWindows: true, minutosParaDormir: 10 })
  copia.fechar()
})

it('desligar cancela o que esperava entre os dois, e só entre eles', () => {
  const [a, b] = par()
  const c = card('c')
  banco.guardarMensagem(a, b, 'x')
  banco.guardarMensagem(b, a, 'y')
  banco.guardarMensagem(c.id, b, 'z')
  banco.desligar(b, a)
  expect([...banco.mensagensEsperando()]).toEqual([[b, 1]])
  expect(banco.proximaMensagem(b)?.texto).toBe('z')
})

it('a confirmação só vale para o destino, e a falha pode ser tentada de novo', () => {
  const [a, b] = par()
  const { id } = banco.guardarMensagem(a, b, 'x')
  banco.confirmarMensagem(id, a)
  expect(banco.mensagensEsperando().get(b)).toBe(1)
  const falhou = Array.from({ length: 5 }, () => (banco.proximaMensagem(b), banco.devolverMensagem(id)))
  expect(falhou).toEqual([false, false, false, false, true])
  expect(banco.proximaMensagem(b)).toBeNull()
  banco.tentarFalhasDeNovo(b)
  expect(banco.proximaMensagem(b)?.id).toBe(id)
  expect(banco.mensagensEmEntrega().map((m) => m.id)).toEqual([id])
  banco.confirmarMensagem(id, b)
  expect(banco.mensagensEsperando().size).toBe(0)
})

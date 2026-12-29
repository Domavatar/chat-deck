import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { novoCardSchema } from '../nucleo/contratos'
import { abrirBanco } from './banco'

let pasta: string
let caminho: string

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'central-abertura-'))
  caminho = join(pasta, 'central.db')
})
afterEach(() => {
  vi.useRealTimers()
  rmSync(pasta, { recursive: true, force: true })
})

/** Um banco como o da versão 0.5.0 do app, com tudo o que a pessoa pode ter nele. */
function bancoDaVersao3() {
  const banco = abrirBanco(caminho)
  const [a, b] = ['api', 'tela'].map((nome) => banco.criarCard(novoCardSchema.parse({ nome, pasta: 'C:\\loja' })).id) as [string, string]
  banco.mudarCard(a, { pausado: true, podeCriarChats: true, modelo: 'haiku' })
  banco.registrarSessao(a, 's1', 'C:\\s1.jsonl')
  banco.ligar(a, b)
  banco.guardarMensagem(a, b, 'oi')
  banco.gravarConfig({ abas: { loja: { nome: 'Site', fechada: true, posicao: 2 } } })
  banco.fechar()
  const antigo = new DatabaseSync(caminho)
  antigo.exec('ALTER TABLE cards DROP COLUMN aberto_em; ALTER TABLE cards DROP COLUMN dormindo; PRAGMA user_version = 3')
  const cards = antigo.prepare('SELECT * FROM cards ORDER BY ordem').all()
  antigo.close()
  return { a, b, cards }
}

it('quem vem da versão 3 ganha as colunas, sem ninguém dormindo, e não perde nada', () => {
  const { a, b, cards } = bancoDaVersao3()
  const banco = abrirBanco(caminho)
  expect(banco.listarCards().map((card) => card.abertoEm)).toEqual([null, null])
  expect(banco.obterCard(a)).toMatchObject({ nome: 'api', pausado: true, podeCriarChats: true, modelo: 'haiku', sessaoId: 's1', transcricao: 'C:\\s1.jsonl' })
  expect(banco.ligadosDe(a)).toEqual([b])
  expect(banco.mensagensEsperando()).toEqual(new Map([[b, 1]]))
  expect(banco.lerConfig().abas).toEqual({ loja: { nome: 'Site', fechada: true, posicao: 2 } })
  banco.fechar()

  const migrado = new DatabaseSync(caminho)
  expect(migrado.prepare('SELECT * FROM cards ORDER BY ordem').all()).toEqual(cards.map((card) => ({ ...card, aberto_em: null, dormindo: 0 })))
  migrado.close()
  const copia = new DatabaseSync(`${caminho}.v3.bak`)
  expect(copia.prepare('SELECT * FROM cards ORDER BY ordem').all()).toEqual(cards)
  copia.close()
})

it('a última abertura fica gravada', () => {
  vi.useFakeTimers({ now: 1000 })
  const banco = abrirBanco(caminho)
  const { id, abertoEm } = banco.criarCard(novoCardSchema.parse({ nome: 'api', pasta: 'C:\\loja' }))
  expect(abertoEm).toBeNull()
  banco.marcarAberto(id)
  vi.setSystemTime(2000)
  banco.marcarAberto(id)
  banco.fechar()
  const reaberto = abrirBanco(caminho)
  expect(reaberto.obterCard(id)?.abertoEm).toBe(2000)
  reaberto.fechar()
})

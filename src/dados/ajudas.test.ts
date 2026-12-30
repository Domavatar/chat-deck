import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { novoCardSchema } from '../nucleo/contratos'
import { abrirBanco } from './banco'

let pasta: string
let caminho: string
beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'central-ajudas-'))
  caminho = join(pasta, 'central.db')
})
afterEach(() => rmSync(pasta, { recursive: true, force: true }))

const todas = (liga: boolean) => ({ preparar: liga, habitos: liga, comecos: liga, abertura: liga, dicas: liga })
const novo = (extra = {}) => novoCardSchema.parse({ nome: 'api', pasta: 'C:\\loja', ...extra })

function voltaParaVersao4() {
  const antigo = new DatabaseSync(caminho)
  antigo.exec('PRAGMA user_version = 4')
  antigo.close()
}

it('banco novo começa com as ajudas ligadas, na cor azul, e continua assim depois do primeiro chat', () => {
  const banco = abrirBanco(caminho)
  expect(banco.lerConfig()).toMatchObject({ ajudas: todas(true), dicasVistas: [], cor: 'blue' })
  banco.criarCard(novo())
  banco.fechar()
  const reaberto = abrirBanco(caminho)
  expect(reaberto.lerConfig().ajudas).toEqual(todas(true))
  reaberto.fechar()
})

it.each([
  ['com chats, ficam desligadas', true, false],
  ['sem chat nenhum, ficam ligadas', false, true],
])('quem vem da versão 4 %s', (_caso, comChat, ligadas) => {
  const antes = abrirBanco(caminho)
  if (comChat) antes.criarCard(novo())
  antes.fechar()
  voltaParaVersao4()
  const banco = abrirBanco(caminho)
  expect(banco.lerConfig().ajudas).toEqual(todas(ligadas))
  const escolha = { ajudas: { ...todas(false), habitos: true }, cor: 'lime', dicasVistas: ['longa'] } as const
  banco.gravarConfig({ ...escolha, dicasVistas: [...escolha.dicasVistas] })
  expect(banco.lerConfig()).toMatchObject(escolha)
  banco.fechar()
})

it('o primeiro pedido e a permissão de criar chats ficam no disco com o card', () => {
  const banco = abrirBanco(caminho)
  const { id, podeCriarChats } = banco.criarCard(novo({ primeiroPedido: 'I want to build: a "shop".', podeCriarChats: true }))
  expect(podeCriarChats).toBe(true)
  banco.fechar()
  const reaberto = abrirBanco(caminho)
  expect(reaberto.primeiroPedido(id)).toBe('I want to build: a "shop".')
  reaberto.esquecerPrimeiroPedido(id)
  expect(reaberto.primeiroPedido(id)).toBeUndefined()
  reaberto.fechar()
})

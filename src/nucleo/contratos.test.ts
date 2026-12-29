import { expect, it } from 'vitest'
import { mudancaDeCardSchema, novoCardSchema } from './contratos'

it('recusa modelo que viraria outro argumento do claude', () => {
  expect(novoCardSchema.safeParse({ nome: 'a', pasta: 'C:\\x', modelo: 'haiku --dangerously-skip-permissions' }).success).toBe(false)
})

it('não deixa a janela trocar a sessão nem ligar o modo sem permissões', () => {
  expect(mudancaDeCardSchema.safeParse({ sessaoId: null }).success).toBe(false)
  expect(mudancaDeCardSchema.safeParse({ modoPermissao: 'bypassPermissions' }).success).toBe(false)
})

it('nome com caractere de controle não passa', () => {
  for (const nome of ['x\0', 'a\nb', '\x1b[31m']) expect(novoCardSchema.safeParse({ nome, pasta: 'C:\\x' }).success).toBe(false)
  expect(novoCardSchema.safeParse({ nome: 'Revisão 2', pasta: 'C:\\x' }).success).toBe(true)
})

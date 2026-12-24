import { expect, it } from 'vitest'
import { mudancaDeCardSchema, novoCardSchema } from './contratos'

it('recusa modelo que viraria outro argumento do claude', () => {
  expect(novoCardSchema.safeParse({ nome: 'a', pasta: 'C:\\x', modelo: 'haiku --dangerously-skip-permissions' }).success).toBe(false)
})

it('não deixa a janela trocar a sessão nem ligar o modo sem permissões', () => {
  expect(mudancaDeCardSchema.safeParse({ sessaoId: null }).success).toBe(false)
  expect(mudancaDeCardSchema.safeParse({ modoPermissao: 'bypassPermissions' }).success).toBe(false)
})

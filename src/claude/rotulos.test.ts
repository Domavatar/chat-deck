import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

it('o guia e a recusa citam a permissão com o nome que o menu mostra', () => {
  const canal = readFileSync('src/claude/canal.ts', 'utf8')
  const citados = [...canal.matchAll(/"([^"]+)"[^"\n]*no menu (\w+)/g)].map(([, permissao, menu]) => [permissao, menu])
  expect(citados).toEqual([
    ['Can create, link and close chats', 'More'],
    ['Can create, link and close chats', 'More'],
  ])
  const menu = readFileSync('src/janela/Menu.tsx', 'utf8')
  expect(menu).toContain('Can create, link and close chats')
  expect(menu).toContain('texto="More"')
})

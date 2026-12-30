import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { consumoDaConversa } from './transcricao'

let pasta: string
beforeEach(() => void (pasta = mkdtempSync(join(tmpdir(), 'central-consumo-'))))
afterEach(() => rmSync(pasta, { recursive: true, force: true }))

const resposta = (usage: object, extra = {}) => ({ type: 'assistant', message: { content: [], usage }, ...extra })
const consumo = (...linhas: (object | string)[]) => {
  const caminho = join(pasta, 'conversa.jsonl')
  writeFileSync(caminho, linhas.map((linha) => (typeof linha === 'string' ? linha : JSON.stringify(linha))).join('\n') + '\n')
  return consumoDaConversa(caminho)
}

it('soma a entrada nova e a do cache da última resposta, sem contar subagente nem aviso zerado', async () => {
  expect(
    await consumo(
      resposta({ input_tokens: 1 }),
      resposta({ input_tokens: 10, cache_read_input_tokens: 200, cache_creation_input_tokens: 3000, output_tokens: 9 }),
      resposta({ input_tokens: 7 }, { isSidechain: true }),
      resposta({ input_tokens: 0 }),
      '{"usage" quebrada',
    ),
  ).toBe(3210)
})

it('volta a zero ao compactar, e acha a resposta antes de um fim comprido', async () => {
  const compactou = { type: 'system', subtype: 'compact_boundary' }
  expect(await consumo(resposta({ input_tokens: 9 }), compactou)).toBe(0)
  expect(await consumo(compactou, resposta({ input_tokens: 9 }), { type: 'user', texto: 'x'.repeat(400_000) })).toBe(9)
  expect(await consumoDaConversa(join(pasta, 'nada.jsonl'))).toBe(0)
})

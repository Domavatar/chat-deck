import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { abertaEmOutroClaude, sessaoOciosa, sessoesAbertas } from './importacao'
import { NO_MAC } from './sistema'

let raiz: string
beforeEach(() => void (raiz = mkdtempSync(join(tmpdir(), 'central-importacao-'))))
afterEach(() => rmSync(raiz, { recursive: true, force: true }))

const id = (n: number) => `0b0f7d0e-1111-4111-8111-${String(n).padStart(12, '0')}`

function gravar(conteudo: unknown, ...partes: string[]) {
  const caminho = join(raiz, ...partes)
  mkdirSync(join(caminho, '..'), { recursive: true })
  writeFileSync(caminho, typeof conteudo === 'string' ? conteudo : JSON.stringify(conteudo))
}

it('devolve só as sessões de processo vivo', async () => {
  const morto = spawnSync(process.execPath, ['-e', '']).pid
  gravar({ pid: process.pid, sessionId: id(1) }, 'sessions', 'viva.json')
  gravar({ pid: morto, sessionId: id(2) }, 'sessions', 'morta.json')
  gravar({ pid: 0, sessionId: id(3) }, 'sessions', 'zero.json')
  gravar({ pid: process.pid, sessionId: id(4) }, 'sessions', 'chave.key')
  gravar('{ quebrado', 'sessions', 'ruim.json')
  expect(await sessoesAbertas(raiz)).toEqual(new Set([id(1)]))
  expect(await sessoesAbertas(join(raiz, 'nada'))).toEqual(new Set())
})

it.skipIf(NO_MAC)('pid reaproveitado por outro programa não conta como conversa aberta', async () => {
  gravar({ pid: process.pid, sessionId: id(1) }, 'sessions', 'viva.json')
  expect(await abertaEmOutroClaude(raiz, id(1))).toBe(false)
  expect(await abertaEmOutroClaude(raiz, id(1), 'node.exe')).toBe(true)
  expect(await abertaEmOutroClaude(raiz, id(2), 'node.exe')).toBe(false)
}, 30_000)

it('diz se a sessão está ociosa, e na dúvida diz que não', async () => {
  gravar({ pid: 41, sessionId: id(1), status: 'idle' }, 'sessions', '41.json')
  gravar({ pid: 42, sessionId: id(2), status: 'busy' }, 'sessions', '42.json')
  expect(await Promise.all([41, 42, 43].map((pid) => sessaoOciosa(raiz, pid)))).toEqual([true, false, false])
})

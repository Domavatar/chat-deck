import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { abertasEmOutroClaude } from './importacao'
import { NO_MAC } from './sistema'

it.skipIf(NO_MAC)('uma consulta diz quais das conversas pedidas estão abertas', async () => {
  const raiz = mkdtempSync(join(tmpdir(), 'central-abertas-'))
  const id = (n: number) => `0b0f7d0e-1111-4111-8111-${String(n).padStart(12, '0')}`
  try {
    mkdirSync(join(raiz, 'sessions'))
    for (const n of [1, 2]) writeFileSync(join(raiz, 'sessions', `${n}.json`), JSON.stringify({ pid: process.pid, sessionId: id(n) }))
    expect(await abertasEmOutroClaude(raiz, (sessaoId) => sessaoId !== id(2), 'node.exe')).toEqual(new Set([id(1)]))
    expect(await abertasEmOutroClaude(raiz, () => true)).toEqual(new Set())
  } finally {
    rmSync(raiz, { recursive: true, force: true })
  }
}, 30_000)

import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { contaConectada, entrar, type Programa } from './conta'

let pasta: string
beforeEach(() => void (pasta = mkdtempSync(join(tmpdir(), 'central-conta-'))))
afterEach(() => rmSync(pasta, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))

/** Um executável de mentira: `args` traz o que veio depois do prefixo. Roda fora da pasta do teste, que o Windows não apaga enquanto alguém está nela. */
function claude(codigo: string): Programa {
  const arquivo = join(pasta, 'claude.mjs')
  writeFileSync(arquivo, `import { writeFileSync } from 'node:fs'\nconst args = process.argv.slice(2).join(' ')\n${codigo}`)
  return { executavel: process.execPath, prefixo: [arquivo], pasta: tmpdir(), ambiente: {} }
}

it('diz se há conta, também quando o Claude sai com erro por não haver', async () => {
  const responde = (loggedIn: boolean, codigo: number) =>
    claude(`if (args === 'auth status --json') console.log(JSON.stringify({ loggedIn: ${loggedIn}, email: 'x@example.com' }))\nprocess.exitCode = ${codigo}`)
  expect(await contaConectada(responde(true, 0))).toBe(true)
  expect(await contaConectada(responde(false, 1))).toBe(false)
}, 30_000)

it('o Claude de mentira do E2E responde como o de verdade', async () => {
  expect(await contaConectada({ ...claude(''), prefixo: [resolve('e2e/claude-de-mentira.mjs')] })).toBe(true)
}, 30_000)

it('sem resposta que se entenda, não inventa', async () => {
  expect(await contaConectada(claude(`console.log('Unknown command')`))).toBeNull()
  expect(await contaConectada({ ...claude(''), executavel: join(pasta, 'nao-existe.exe') })).toBeNull()
}, 30_000)

it('entrar espera o Claude terminar, e a desistência o encerra', async () => {
  const { signal } = new AbortController()
  expect(await entrar(claude(`if (args !== 'auth login') process.exit(1)`), signal)).toBe(true)
  expect(await entrar(claude('process.exit(1)'), signal)).toBe(false)
  const desiste = new AbortController()
  const presa = entrar(claude(`writeFileSync(${JSON.stringify(join(pasta, 'abriu'))}, '')\nsetInterval(() => {}, 1000)`), desiste.signal)
  await vi.waitFor(() => expect(existsSync(join(pasta, 'abriu'))).toBe(true), 20_000)
  desiste.abort()
  expect(await presa).toBe(false)
}, 30_000)

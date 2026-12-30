import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { acharClaude } from './comando'
import { abertaEmOutroClaude } from './importacao'
import { NO_MAC, pathDoShell } from './sistema'
import { abrirTerminal, type Terminal } from './terminal'

const ID = '0b0f7d0e-1111-4111-8111-000000000001'
const ambiente = Object.fromEntries(Object.entries(process.env).filter((par): par is [string, string] => par[1] !== undefined && par[0] !== 'TERM'))
const abertos: Terminal[] = []
let raiz: string

beforeEach(() => void (raiz = realpathSync(mkdtempSync(join(tmpdir(), 'central-mac-')))))
afterEach(async () => {
  await Promise.all(abertos.splice(0).map((terminal) => terminal.encerrar()))
  rmSync(raiz, { recursive: true, force: true })
})

function programa(nome: string, texto: string): string {
  const caminho = join(raiz, nome)
  mkdirSync(join(caminho, '..'), { recursive: true })
  writeFileSync(caminho, texto)
  chmodSync(caminho, 0o755)
  return caminho
}
function abrir(executavel: string, argumentos: string[]): Terminal {
  const terminal = abrirTerminal({ executavel, argumentos, pasta: raiz, ambiente, colunas: 120, linhas: 30 })
  abertos.push(terminal)
  return terminal
}
function vivo(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
const ate = (condicao: () => void) => vi.waitFor(condicao, { timeout: 10_000, interval: 50 })

describe.runIf(NO_MAC)('no Mac', { timeout: 30_000 }, () => {
  it('acha o claude da pasta da pessoa, que é um atalho, antes do que está no PATH', () => {
    const noPath = programa('bin/claude', '')
    const env = { HOME: join(raiz, 'casa'), PATH: `.:${join(raiz, 'bin')}` }
    expect(acharClaude(env)).toBe(noPath)
    const versao = programa('versoes/2.1.358', '')
    mkdirSync(join(raiz, 'casa/.local/bin'), { recursive: true })
    symlinkSync(versao, join(raiz, 'casa/.local/bin/claude'))
    expect(acharClaude(env)).toBe(join(raiz, 'casa/.local/bin/claude'))
    expect(() => acharClaude({ HOME: raiz, PATH: '/nada' })).toThrow('Couldn’t find claude')
  })

  it('a sessão conta como aberta só se o processo for o mesmo que a gravou', async () => {
    mkdirSync(join(raiz, 'sessions'))
    const grava = (startedAt: number) => writeFileSync(join(raiz, 'sessions', '1.json'), JSON.stringify({ pid: process.pid, sessionId: ID, startedAt }))
    grava(Date.now())
    expect(await abertaEmOutroClaude(raiz, ID)).toBe(true)
    grava(Date.now() - 24 * 60 * 60_000)
    expect(await abertaEmOutroClaude(raiz, ID)).toBe(false)
  })

  it('lê o PATH do zsh de verdade, e o de um shell que escreve lixo ou não termina', async () => {
    expect(await pathDoShell('/bin/zsh')).toContain('/usr/bin')
    expect(await pathDoShell(programa('falante', '#!/bin/sh\necho oi\nPATH=/minha:$PATH\nexport PATH\neval "$2"\necho tchau\n'))).toMatch(/^\/minha:/)
    expect(await pathDoShell(programa('preso', '#!/bin/sh\neval "$2"\nsleep 20\n'), 500)).toContain('/usr/bin')
    expect(await pathDoShell(programa('mudo', '#!/bin/sh\nsleep 20\n'), 500)).toBeNull()
    expect(await pathDoShell(join(raiz, 'nao-existe'))).toBeNull()
  })

  it('encerrar vários juntos leva os filhos, também os que trocaram de grupo', async () => {
    writeFileSync(
      join(raiz, 'arvore.cjs'),
      `const n = Number(process.argv[2])
      console.log('PID=' + process.pid + ';')
      if (n) require('child_process').spawn(process.execPath, [__filename, String(n - 1)], { stdio: ['ignore', 'inherit', 'inherit'], detached: n === 1 })
      setInterval(() => {}, 1000)`,
    )
    const terminais = [1, 2].map(() => abrir(process.execPath, ['arvore.cjs', '2']))
    let pids: number[] = []
    await ate(() => {
      pids = terminais.flatMap((terminal) => [...terminal.historico().matchAll(/PID=(\d+);/g)].map((achado) => Number(achado[1])))
      expect(pids).toHaveLength(6)
    })
    await Promise.all(terminais.map((terminal) => terminal.encerrar()))
    await ate(() => expect(pids.filter(vivo)).toEqual([]))
  })

  it('o terminal tem cor, muda de tamanho e diz com que código o programa saiu', async () => {
    const terminal = abrir('/bin/sh', ['-c', 'echo "$TERM $COLORTERM"; read x; stty size; exit 7'])
    const saiu = new Promise<number>((resolve) => terminal.aoEncerrar(resolve))
    await ate(() => expect(terminal.historico()).toContain('xterm-256color truecolor'))
    await new Promise((pronto) => setTimeout(pronto, 100))
    terminal.redimensionar(90, 20)
    terminal.escrever('\r')
    expect(await saiu).toBe(7)
    expect(terminal.historico()).toContain('20 90')
  })
})

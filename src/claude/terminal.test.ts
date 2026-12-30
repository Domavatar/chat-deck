import { execFile, execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { NO_MAC } from './sistema'
import { abrirTerminal, type Terminal } from './terminal'

// O node:child_process de verdade, só contando as chamadas.
vi.mock('node:child_process', async (original) => {
  const real = await original<typeof import('node:child_process')>()
  return { ...real, execFile: vi.fn(real.execFile) }
})

const ambiente = Object.fromEntries(Object.entries(process.env).filter((par): par is [string, string] => par[1] !== undefined))
vi.setConfig({ testTimeout: 20_000 })

const abertos: Terminal[] = []
let pasta: string

const ECO = `
process.stdin.setRawMode(true)
process.stdin.on('data', (d) => process.stdout.write('<' + d.toString('hex') + '>'))
process.stdout.write('PRONTO')
`
const ARVORE = `
const n = Number(process.argv[2])
console.log('PID=' + process.pid + ';')
if (n) require('child_process').spawn(process.execPath, [__filename, String(n - 1)], { stdio: 'inherit' })
setInterval(() => {}, 1000)
`

function abrir(argumentos: string[], executavel = process.execPath): Terminal {
  const terminal = abrirTerminal({ executavel, argumentos, pasta, ambiente, colunas: 120, linhas: 30 })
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
const saiu = (terminal: Terminal) => new Promise<number>((resolve) => terminal.aoEncerrar(resolve))

beforeAll(() => {
  pasta = mkdtempSync(join(tmpdir(), 'central-terminal-'))
  writeFileSync(join(pasta, 'eco.cjs'), ECO)
  writeFileSync(join(pasta, 'arvore.cjs'), ARVORE)
  writeFileSync(join(pasta, 'argumentos.cjs'), 'console.log("ARGS=" + Buffer.from(JSON.stringify(process.argv.slice(2))).toString("hex") + ";")')
})
afterEach(async () => {
  await Promise.all(abertos.splice(0).map((terminal) => terminal.encerrar()))
})
afterAll(() => rmSync(pasta, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))

describe('processo', () => {
  it.skipIf(NO_MAC)('não deixa conhost nem worker vivos, saindo sozinho ou encerrado', async () => {
    const conhosts = () =>
      Number(
        execFileSync('powershell.exe', [
          '-NoProfile',
          '-Command',
          `@(Get-CimInstance Win32_Process -Filter "ParentProcessId=${process.pid} AND Name='conhost.exe'").Count`,
        ]).toString(),
      )
    const portas = () => process.getActiveResourcesInfo().filter((recurso) => recurso === 'MessagePort').length
    const portasAntes = portas()
    const encerrado = abrir([], 'cmd.exe')
    const sozinho = abrir([], 'cmd.exe')
    await ate(() => {
      expect(encerrado.historico()).toContain('>')
      expect(sozinho.historico()).toContain('>')
    })
    expect(portas()).toBe(portasAntes + 2)
    const codigo = saiu(sozinho)
    sozinho.escrever('exit 7\r')
    expect(await codigo).toBe(7)
    await encerrado.encerrar()
    await ate(() => expect(portas()).toBe(portasAntes))
    // O powershell da consulta também tem um conhost, mas ele é filho do powershell.
    expect(conhosts()).toBe(0)
  }, 60_000)

  it('encerrar mata a árvore inteira e pode ser chamado de novo', async () => {
    const terminal = abrir(['arvore.cjs', '2'])
    let pids: number[] = []
    await ate(() => {
      pids = [...terminal.historico().matchAll(/PID=(\d+);/g)].map((achado) => Number(achado[1]))
      expect(pids).toHaveLength(3)
    })
    expect(pids).toContain(terminal.pid)
    await Promise.all([terminal.encerrar(), terminal.encerrar()])
    expect(pids.filter(vivo)).toEqual([])
    await terminal.encerrar()
  })

  it.skipIf(NO_MAC)('encerrar vários juntos usa um taskkill só, mesmo com um que já sumiu', async () => {
    const terminais = [abrir(['eco.cjs']), abrir(['arvore.cjs', '1']), abrir(['arvore.cjs', '1'])]
    let pids: number[] = []
    await ate(() => {
      expect(terminais[0]!.historico()).toContain('PRONTO')
      pids = terminais.flatMap((terminal) => [...terminal.historico().matchAll(/PID=(\d+);/g)].map((achado) => Number(achado[1])))
      expect(pids).toHaveLength(4)
    })
    vi.mocked(execFile).mockClear()
    // Sem ceder a vez, o node-pty ainda não sabe que este saiu, e o pid dele vai primeiro na lista.
    execFileSync('C:\\Windows\\System32\\taskkill.exe', ['/PID', String(terminais[0]!.pid), '/T', '/F'])
    await Promise.all(terminais.map((terminal) => terminal.encerrar()))
    expect(pids.filter(vivo)).toEqual([])
    expect(vi.mocked(execFile).mock.calls.map(([, argumentos]) => argumentos)).toEqual([
      [...terminais.flatMap((terminal) => ['/PID', String(terminal.pid)]), '/T', '/F'],
    ])
  }, 60_000)

  it.skipIf(NO_MAC)('ignora tamanho inválido e qualquer uso depois de encerrado', async () => {
    const terminal = abrir(['eco.cjs'])
    for (const invalido of [0, -1, 1.5, NaN, Infinity, 40_000]) terminal.redimensionar(invalido, 30)
    await ate(() => expect(terminal.historico()).toContain('PRONTO'))
    terminal.redimensionar(NaN, 10)
    terminal.redimensionar(90, 20)
    // O próprio ConPTY anuncia o tamanho novo.
    await ate(() => expect(terminal.historico()).toContain('\x1b[8;20;90t'))
    await terminal.encerrar()
    terminal.redimensionar(80, 24)
    terminal.escrever('oi')
    expect(terminal.temRascunho()).toBe(false)
    await expect(terminal.colar('oi')).rejects.toThrow('encerrado')
  })

  it('avisa com clareza quando a pasta não existe', () => {
    expect(() =>
      abrirTerminal({ executavel: 'cmd.exe', argumentos: [], pasta: join(pasta, 'nada'), ambiente, colunas: 80, linhas: 24 }),
    ).toThrow('A pasta não existe')
  })

  it('entrega cada argumento inteiro, com aspas, barras e quebras de linha', async () => {
    const argumentos = ['" --opcao-injetada "', 'a "b" c', 'C:\\com espaço\\', '', 'linha 1\nlinha 2', '\\"', 'simples']
    const terminal = abrir(['argumentos.cjs', ...argumentos])
    await saiu(terminal)
    // eslint-disable-next-line no-control-regex
    const hex = /ARGS=([0-9a-f]+);/.exec(terminal.historico().replace(/\x1b\[[0-?]*[@-~]|\s/g, ''))?.[1] ?? ''
    expect(JSON.parse(Buffer.from(hex, 'hex').toString())).toEqual(argumentos)
  })
})

describe('saída', () => {
  it('o histórico respeita o teto e começa em uma linha inteira', async () => {
    const terminal = abrir(['-e', "process.stdout.write(Array.from({ length: 6000 }, (_, i) => 'linha-' + String(i).padStart(6, '0') + '-' + 'é'.repeat(90) + '-fim\\n').join(''))"])
    let recebido = 0
    const parar = terminal.aoReceber((dados) => (recebido += Buffer.byteLength(dados)))
    await saiu(terminal)
    parar()
    const historico = terminal.historico()
    expect(recebido).toBeGreaterThan(512 * 1024)
    expect(Buffer.byteLength(historico)).toBeLessThanOrEqual(512 * 1024)
    expect(Buffer.byteLength(historico)).toBeGreaterThan(500 * 1024)
    expect(historico).toMatch(/^linha-\d{6}-é+-fim/)
    expect(historico).toContain('linha-005999-')
  })

  it('quem deixa de ouvir não recebe mais', async () => {
    const terminal = abrir(['eco.cjs'])
    const ouvinte = vi.fn()
    const parar = terminal.aoReceber(ouvinte)
    await ate(() => expect(terminal.historico()).toContain('PRONTO'))
    parar()
    const chamadas = ouvinte.mock.calls.length
    expect(chamadas).toBeGreaterThan(0)
    terminal.escrever('z')
    await ate(() => expect(terminal.historico()).toContain('<7a>'))
    expect(ouvinte).toHaveBeenCalledTimes(chamadas)
  })
})

describe('entrada', () => {
  it('cola o texto, espera e só então manda o Enter; um ESC no texto não fecha a colagem', async () => {
    const terminal = abrir(['eco.cjs'])
    await ate(() => expect(terminal.historico()).toContain('PRONTO'))
    const inicio = Date.now()
    await terminal.colar('olá\x1b[201~\x03 mundo')
    expect(Date.now() - inicio).toBeGreaterThanOrEqual(390)
    expect(terminal.temRascunho()).toBe(false)
    let blocos: string[] = []
    await ate(() => {
      // eslint-disable-next-line no-control-regex
      const limpo = terminal.historico().replace(/\x1b\[[0-?]*[@-~]|\s/g, '')
      blocos = [...limpo.matchAll(/<([0-9a-f]+)>/g)].map((achado) => achado[1] ?? '')
      expect(blocos.at(-1)).toBe('0d')
    })
    expect(Buffer.from(blocos.slice(0, -1).join(''), 'hex').toString()).toBe('\x1b[200~olá[201~ mundo\x1b[201~')
  })

  it('sabe quando a pessoa deixou texto sem enviar', () => {
    const terminal = abrir([], 'cmd.exe')
    const depoisDe = (dados: string) => {
      terminal.escrever(dados)
      return terminal.temRascunho()
    }
    expect(terminal.temRascunho()).toBe(false)
    for (const sequencia of ['\x1b[A', '\x1bOB', '\x1b[<35;10;5M', '\x1b[M !!', '\x1b[I', '\x1b[O', '\x1b]11;rgb:00/00/00\x07', '\x7f']) {
      expect(depoisDe(sequencia), JSON.stringify(sequencia)).toBe(false)
    }
    for (const limpa of ['\r', '\x03', '\x1b']) {
      expect(depoisDe('oi')).toBe(true)
      expect(depoisDe('\x1b[D')).toBe(true)
      expect(depoisDe(limpa), JSON.stringify(limpa)).toBe(false)
    }
    expect(depoisDe('\x1b[200~linha 1\rlinha 2\r\x1b[201~')).toBe(true)
    expect(depoisDe('\r')).toBe(false)
    void terminal.colar('do app')
    expect(terminal.temRascunho()).toBe(false)
  })
})

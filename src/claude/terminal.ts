import { execFile } from 'node:child_process'
import type { Socket } from 'node:net'
import { statSync } from 'node:fs'
import { setTimeout as esperar } from 'node:timers/promises'
import type { Worker } from 'node:worker_threads'
import { spawn } from 'node-pty'
import { arvoreNoMac, NO_MAC } from './sistema'

const TETO_DO_HISTORICO = 512 * 1024
const ESPERA_DA_COLAGEM = 400
// Com a CPU cheia, o taskkill leva 2 s sozinho e bem mais na disputa.
const LIMITE_PARA_ENCERRAR = 9_000
const TASKKILL = 'C:\\Windows\\System32\\taskkill.exe'

export interface OpcoesDoTerminal {
  executavel: string
  argumentos: string[]
  pasta: string
  ambiente: Record<string, string>
  colunas: number
  linhas: number
}

export interface Terminal {
  readonly pid: number
  escrever(dados: string): void
  redimensionar(colunas: number, linhas: number): void
  historico(): string
  aoReceber(ouvinte: (dados: string) => void): () => void
  aoEncerrar(ouvinte: (codigo: number) => void): () => void
  colar(texto: string): Promise<void>
  temRascunho(): boolean
  encerrar(): Promise<void>
}

/**
 * Partes internas do node-pty 1.1. Quando o processo sai, ele não fecha o ConPTY nem a thread que lê a
 * saída: ficam um conhost.exe e um worker por terminal. O kill() dele fecharia, mas usa AttachConsole,
 * que falha no Electron, e mata por pid uma lista que pode já ser de outros processos.
 */
interface AgenteDoPty {
  exitCode: number | undefined
  inSocket: Socket
  _pty: number
  _ptyNative: { kill(id: number, usaDll: boolean): void }
  _conoutSocketWorker: { _worker: Worker; dispose(): void }
}

/** O node-pty não cita o argumento que já começa e termina com aspas, e o texto dele viraria opções. */
function citar(argumento: string): string {
  if (argumento !== '' && !/[\s"]/.test(argumento)) return argumento
  return `"${argumento.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`
}

function cortarHistorico(saida: string): string {
  const bytes = Buffer.from(saida)
  if (bytes.length <= TETO_DO_HISTORICO) return saida
  const fim = bytes.subarray(-TETO_DO_HISTORICO)
  const quebra = fim.indexOf('\n')
  // Uma tela redesenhada só com movimentos de cursor não tem quebra de linha: vale o próximo comando.
  return fim.subarray(quebra >= 0 ? quebra + 1 : Math.max(0, fim.indexOf('\x1b'))).toString()
}

// eslint-disable-next-line no-control-regex
const COLAGEM = /\x1b\[200~([\s\S]*?)\x1b\[201~/g
/** Mouse antigo, CSI (setas, mouse, foco), respostas OSC/DCS, SS3 e Alt+tecla. */
const SEQUENCIA =
  // eslint-disable-next-line no-control-regex
  /\x1b\[M[\s\S]{3}|\x1b\[[0-?]*[ -/]*[@-~]|\x1b[\]P_^X][\s\S]*?(?:\x07|\x1b\\)|\x1bO[\s\S]|\x1b[^\x1b]/g

function rascunhoDepoisDe(dados: string, antes: boolean): boolean {
  let rascunho = antes
  const teclas = dados.replace(COLAGEM, (_, texto: string) => (texto ? 'x' : '')).replace(SEQUENCIA, '')
  for (const tecla of teclas) {
    if (tecla === '\r' || tecla === '\x03' || tecla === '\x1b') rascunho = false
    else if (tecla >= ' ' && tecla !== '\x7f') rascunho = true
  }
  return rascunho
}

let lote: { raizes: number[]; mortos: Promise<void> } | undefined

/** Vários taskkill juntos disputam a CPU entre si: quem encerra no mesmo instante, como ao fechar o app, divide um só. Um pid que já sumiu não impede os outros. */
function matarArvore(pid: number): Promise<void> {
  if (lote) {
    lote.raizes.push(pid)
    return lote.mortos
  }
  const raizes = [pid]
  const mortos = Promise.resolve().then(async () => {
    lote = undefined
    if (NO_MAC) {
      const pids = await arvoreNoMac(raizes).catch(() => raizes)
      for (const cada of pids) sinalizar(cada, 'SIGKILL')
      // Os filhos podem sair um pouco depois do processo principal.
      for (const limite = Date.now() + LIMITE_PARA_ENCERRAR; pids.some((cada) => sinalizar(cada, 0)) && Date.now() < limite; ) await esperar(10)
      return
    }
    const pids = raizes.flatMap((cada) => ['/PID', String(cada)])
    execFile(TASKKILL, [...pids, '/T', '/F'], { windowsHide: true }, () => {})
  })
  lote = { raizes, mortos }
  return mortos
}

/** Falso se o processo já saiu. O sinal 0 só pergunta. */
function sinalizar(pid: number, sinal: 'SIGKILL' | 0): boolean {
  try {
    return process.kill(pid, sinal)
  } catch {
    return false
  }
}

const tamanhoValido = (n: number) => Number.isInteger(n) && n > 0 && n <= 32767

export function abrirTerminal({ executavel, argumentos, pasta, ambiente, colunas, linhas }: OpcoesDoTerminal): Terminal {
  // Conferida antes: se o processo não nasce, o node-pty deixa o ConPTY que já criou.
  if (!statSync(pasta, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`A pasta não existe: ${pasta}`)

  const tamanho = { cwd: pasta, cols: colunas, rows: linhas }
  const pty = NO_MAC
    ? // Aberto pelo Finder, o app não tem TERM, e o Claude sairia quase sem cor.
      spawn(executavel, argumentos, { ...tamanho, name: 'xterm-256color', env: { ...ambiente, COLORTERM: 'truecolor' } })
    : spawn(executavel, argumentos.map(citar).join(' '), { ...tamanho, env: ambiente })
  // No Mac não há ConPTY: o node-pty fecha o que abriu.
  const agente = NO_MAC ? null : (pty as unknown as { _agent: AgenteDoPty })._agent
  const aoReceber = new Set<(dados: string) => void>()
  const aoEncerrar = new Set<(codigo: number) => void>()
  let saida = ''
  let rascunho = false
  let pronto = false
  let encerrado = false
  let solto = false
  let tamanhoPendente: [number, number] | undefined
  let encerrando: Promise<void> | undefined

  // Sem ouvinte, escrever em um terminal que acabou de cair derrubaria o app.
  agente?.inSocket.on('error', () => {})
  // O mesmo para a thread que lê a saída: ela falha com EPIPE se ainda havia texto na hora de fechar.
  agente?._conoutSocketWorker._worker.on('error', () => {})

  pty.onData((dados) => {
    saida += dados
    if (saida.length > 2 * TETO_DO_HISTORICO) saida = cortarHistorico(saida)
    for (const ouvinte of aoReceber) ouvinte(dados)
    if (!pronto) {
      setImmediate(() => {
        pronto = true
        if (tamanhoPendente) redimensionar(...tamanhoPendente)
      })
    }
  })

  pty.onExit(({ exitCode, signal }) => {
    encerrado = true
    soltarConPty()
    for (const ouvinte of aoEncerrar) ouvinte(exitCode || (signal ? 128 + signal : 0))
  })

  function soltarConPty() {
    if (solto) return
    solto = true
    if (!agente) return
    agente._ptyNative.kill(agente._pty, false)
    agente._conoutSocketWorker.dispose()
    agente.inSocket.destroy()
  }

  function redimensionar(novasColunas: number, novasLinhas: number) {
    if (encerrado || solto || !tamanhoValido(novasColunas) || !tamanhoValido(novasLinhas)) return
    // Antes da primeira saída o node-pty adia a chamada e o erro dela escaparia deste try.
    if (!pronto) {
      tamanhoPendente = [novasColunas, novasLinhas]
      return
    }
    try {
      pty.resize(novasColunas, novasLinhas)
    } catch {
      // O processo saiu e o aviso de saída ainda não chegou.
    }
  }

  function enviar(dados: string) {
    if (!encerrado && !solto) pty.write(dados)
  }

  async function encerrar() {
    if (encerrado) return
    const saiu = new Promise<void>((resolve) => aoEncerrar.add(() => resolve()))
    // Com o código de saída já conhecido, o pid pode ser de outro processo.
    const mortos = agente?.exitCode === undefined ? matarArvore(pty.pid) : undefined
    await Promise.race([Promise.all([saiu, mortos]), esperar(LIMITE_PARA_ENCERRAR, undefined, { ref: false })])
    soltarConPty()
  }

  return {
    pid: pty.pid,
    escrever(dados) {
      if (encerrado || solto) return
      rascunho = rascunhoDepoisDe(dados, rascunho)
      enviar(dados)
    },
    redimensionar,
    historico: () => cortarHistorico(saida),
    aoReceber(ouvinte) {
      aoReceber.add(ouvinte)
      return () => void aoReceber.delete(ouvinte)
    },
    aoEncerrar(ouvinte) {
      aoEncerrar.add(ouvinte)
      return () => void aoEncerrar.delete(ouvinte)
    },
    async colar(texto) {
      // Um ESC no texto fecharia a colagem, e o resto chegaria como tecla digitada.
      // eslint-disable-next-line no-control-regex
      enviar(`\x1b[200~${texto.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, '')}\x1b[201~`)
      await esperar(ESPERA_DA_COLAGEM)
      if (encerrado || solto) throw new Error('O terminal foi encerrado antes de a mensagem ser enviada.')
      enviar('\r')
      rascunho = false
    },
    temRascunho: () => rascunho,
    encerrar: () => (encerrando ??= encerrar()),
  }
}

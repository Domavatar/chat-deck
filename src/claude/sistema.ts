import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const executar = promisify(execFile)

export const NO_MAC = process.platform === 'darwin'

/** O processo e os que nasceram dele, também os que trocaram de grupo. */
export async function arvoreNoMac(raizes: number[]): Promise<number[]> {
  const { stdout } = await executar('/bin/ps', ['-axo', 'pid=,ppid='])
  const processos = stdout.trim().split('\n').map((linha) => linha.trim().split(/\s+/).map(Number) as [number, number])
  const arvore = new Set(raizes)
  for (let antes = 0; antes < arvore.size; ) {
    antes = arvore.size
    for (const [pid, pai] of processos) if (arvore.has(pai)) arvore.add(pid)
  }
  return [...arvore]
}

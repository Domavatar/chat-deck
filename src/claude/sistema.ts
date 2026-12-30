import { execFile } from 'node:child_process'

export const NO_MAC = process.platform === 'darwin'

/** O processo e os que nasceram dele, também os que trocaram de grupo. */
export async function arvoreNoMac(raizes: number[]): Promise<number[]> {
  const lista = await new Promise<string>((resolve, reject) => {
    execFile('/bin/ps', ['-axo', 'pid=,ppid='], (erro, saida) => (erro ? reject(erro) : resolve(saida)))
  })
  const processos = lista.trim().split('\n').map((linha) => linha.trim().split(/\s+/).map(Number) as [number, number])
  const arvore = new Set(raizes)
  for (let antes = 0; antes < arvore.size; ) {
    antes = arvore.size
    for (const [pid, pai] of processos) if (arvore.has(pai)) arvore.add(pid)
  }
  return [...arvore]
}

import { execFile } from 'node:child_process'
import { homedir, userInfo } from 'node:os'

export const NO_MAC = process.platform === 'darwin'

const PRAZO_DO_SHELL_MS = 5_000
const MARCA = '__CENTRAL_PATH__'

/** `argumentos` pede ao `ps` as colunas. Em inglês, para a data vir sempre no mesmo formato. */
function ps(...argumentos: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('/bin/ps', argumentos, { env: { LC_ALL: 'C' } }, (erro, saida) => (erro ? reject(erro) : resolve(saida)))
  })
}

/** Os processos de `raizes` e os que nasceram deles, também os que trocaram de grupo. `lista` traz um pid e o pai dele por linha. */
export function descendentes(lista: string, raizes: number[]): number[] {
  const processos = lista.trim().split('\n').map((linha) => linha.trim().split(/\s+/).map(Number) as [number, number])
  const arvore = new Set(raizes)
  for (let antes = 0; antes < arvore.size; ) {
    antes = arvore.size
    for (const [pid, pai] of processos) if (arvore.has(pai)) arvore.add(pid)
  }
  return [...arvore]
}

export const arvoreNoMac = async (raizes: number[]) => descendentes(await ps('-axo', 'pid=,ppid='), raizes)

/** Uma linha por processo, como `  812 Wed Dec 30 17:17:05 2026`. */
export function lerInicios(lista: string): Map<number, number> {
  return new Map([...lista.matchAll(/^\s*(\d+)\s+(\S.*?)\s*$/gm)].map(([, pid, data]) => [Number(pid), Date.parse(data!)]))
}

export const iniciosNoMac = async () => lerInicios(await ps('-axo', 'pid=,lstart='))

/** O `.zshrc` pode escrever antes e depois. */
export const entreMarcas = (saida: string) => new RegExp(`${MARCA}\\n(/.*)\\n${MARCA}`).exec(saida)?.[1] ?? null

/** Sem repetir nem aceitar pasta relativa; na frente fica a ordem da pessoa. */
export function juntarPath(doShell: string | null, herdado: string | undefined, casa: string): string {
  const pastas = [...(doShell ?? '').split(':'), ...(herdado ?? '').split(':'), `${casa}/.local/bin`, '/opt/homebrew/bin', '/usr/local/bin']
  return [...new Set(pastas.filter((pasta) => pasta.startsWith('/')))].join(':')
}

export async function pathDoShell(shell: string, prazo = PRAZO_DO_SHELL_MS): Promise<string | null> {
  const saida = await new Promise<string>((resolve) => {
    const comando = `echo ${MARCA}; /usr/bin/printenv PATH; echo ${MARCA}`
    // Mesmo com erro: um programa que o .zshrc deixe rodando segura a saída até o prazo, com o PATH já escrito.
    const filho = execFile(shell, ['-ilc', comando], { timeout: prazo, killSignal: 'SIGKILL' }, (_erro, escrito) => resolve(escrito))
    filho.stdin?.end()
  })
  return entreMarcas(saida)
}

/** Aberto pelo Finder, o app recebe só as pastas do sistema, sem o Homebrew nem o node da pessoa. */
export async function completarPath(env: NodeJS.ProcessEnv): Promise<void> {
  env.PATH = juntarPath(null, env.PATH, homedir())
  env.PATH = juntarPath(await pathDoShell(userInfo().shell || '/bin/zsh'), env.PATH, homedir())
}

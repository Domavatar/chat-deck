import { execFile } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { z } from 'zod'
import { idSchema } from '../nucleo/contratos'
import { iniciosNoMac, NO_MAC } from './sistema'

const TASKLIST = 'C:\\Windows\\System32\\tasklist.exe'
const executar = promisify(execFile)

const sessaoSchema = z.object({ pid: z.number().int().positive(), sessionId: idSchema, status: z.string().optional(), startedAt: z.number().optional().catch(undefined) })
type Sessao = z.infer<typeof sessaoSchema>
/** O `ps` arredonda para o segundo, e o relógio pode ter sido acertado. */
const FOLGA_DO_INICIO_MS = 5_000

async function lerJson(caminho: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(caminho, 'utf8'))
  } catch {
    return null
  }
}

function processoVivo(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (erro) {
    return (erro as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** `busy`, `idle` ou `waiting` (pergunta na tela), medidos no Claude 2.1.358. Não é documentado e pode faltar. */
export async function statusDaSessao(pastaDoClaude: string, pid: number): Promise<string | undefined> {
  return sessaoSchema.safeParse(await lerJson(join(pastaDoClaude, 'sessions', `${pid}.json`))).data?.status
}

/** O Claude não avisa quando a pessoa interrompe com Esc; o arquivo da sessão dele diz se ainda trabalha. */
export async function sessaoOciosa(pastaDoClaude: string, pid: number): Promise<boolean> {
  return (await statusDaSessao(pastaDoClaude, pid)) === 'idle'
}

async function sessoesVivas(pastaDoClaude: string) {
  const pasta = join(pastaDoClaude, 'sessions')
  const nomes = await readdir(pasta).catch(() => [])
  const lidas = await Promise.all(nomes.filter((nome) => nome.endsWith('.json')).map((nome) => lerJson(join(pasta, nome))))
  return lidas.flatMap((lida) => {
    const sessao = sessaoSchema.safeParse(lida).data
    return sessao && processoVivo(sessao.pid) ? [sessao] : []
  })
}

export async function sessoesAbertas(pastaDoClaude: string): Promise<Set<string>> {
  return new Set((await sessoesVivas(pastaDoClaude)).map((sessao) => sessao.sessionId))
}

/**
 * No Mac o nome do processo muda conforme a instalação: `claude`, o número da versão ou `node`. O horário não depende disso:
 * o Claude grava a sessão logo depois de nascer, e quem herdou o pid nasceu depois dela.
 */
export function mantemAsDaEpoca(inicios: ReadonlyMap<number, number>, sessoes: Sessao[]): Set<string> {
  const mesma = ({ pid, startedAt }: Sessao) => inicios.has(pid) && (startedAt === undefined || inicios.get(pid)! <= startedAt + FOLGA_DO_INICIO_MS)
  return new Set(sessoes.filter(mesma).map(({ sessionId }) => sessionId))
}

/**
 * Depois de uma queda de energia o arquivo da sessão fica, e o Windows pode dar o mesmo pid a outro programa:
 * por isso o nome do processo também conta. A consulta leva meio segundo: é uma só para todas as sessões.
 */
async function mantemAsDo(executavel: string, sessoes: Sessao[]): Promise<Set<string>> {
  if (!sessoes.length) return new Set()
  if (NO_MAC) return mantemAsDaEpoca(await iniciosNoMac(), sessoes)
  const { stdout } = await executar(TASKLIST, ['/FI', `IMAGENAME eq ${executavel}`, '/FO', 'CSV', '/NH'], { windowsHide: true })
  const pids = new Set([...stdout.matchAll(/^"[^"]*","(\d+)"/gm)].map(([, pid]) => Number(pid)))
  return new Set(sessoes.filter(({ pid }) => pids.has(pid)).map(({ sessionId }) => sessionId))
}

export async function abertasEmOutroClaude(pastaDoClaude: string, interessa: (sessaoId: string) => boolean, executavel = 'claude.exe'): Promise<Set<string>> {
  return mantemAsDo(executavel, (await sessoesVivas(pastaDoClaude)).filter(({ sessionId }) => interessa(sessionId)))
}

export async function abertaEmOutroClaude(pastaDoClaude: string, sessaoId: string, executavel = 'claude.exe'): Promise<boolean> {
  return (await abertasEmOutroClaude(pastaDoClaude, (outra) => outra === sessaoId, executavel)).has(sessaoId)
}

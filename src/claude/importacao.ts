import { execFile } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { z } from 'zod'
import { idSchema, novoCardSchema, type NovoCard } from '../nucleo/contratos'

const TETO_DO_NOME = 80
const TASKLIST = 'C:\\Windows\\System32\\tasklist.exe'
const executar = promisify(execFile)

const projetoSchema = z.object({ nodes: z.array(z.unknown()) })
const workspaceSchema = z.object({ entries: z.array(z.unknown()) })
const entradaSchema = z.object({ cwd: z.string().optional(), project: projetoSchema.optional() })
const chatSchema = z.object({
  kind: z.literal('terminal'),
  agentId: z.literal('claude'),
  agentSessionId: idSchema,
  title: z.string(),
  cwd: z.string().optional(),
})
const sessaoSchema = z.object({ pid: z.number().int().positive(), sessionId: idSchema, status: z.string().optional() })

async function lerJson(caminho: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(caminho, 'utf8'))
  } catch {
    return null
  }
}

/** Chat sem pasta no nó nem na entrada fica de fora: não há onde abrir o Claude. */
export async function lerChatsDoNodeterm(pastaAppData: string): Promise<NovoCard[]> {
  const workspace = workspaceSchema.safeParse(await lerJson(join(pastaAppData, 'node-terminal', 'workspace.json')))
  const cards = new Map<string, NovoCard>()
  for (const bruta of workspace.data?.entries ?? []) {
    const entrada = entradaSchema.safeParse(bruta).data
    if (!entrada) continue
    const embutido = entrada.project ?? (entrada.cwd && (await lerJson(join(entrada.cwd, '.nodeterm', 'project.json'))))
    for (const no of projetoSchema.safeParse(embutido).data?.nodes ?? []) {
      const chat = chatSchema.safeParse(no).data
      if (!chat) continue
      // Dentro da pasta do projeto o nodeterm grava o caminho relativo, quase sempre '.'.
      const pasta = entrada.cwd ? resolve(entrada.cwd, chat.cwd ?? '') : chat.cwd
      if (!pasta || !isAbsolute(pasta)) continue
      const card = novoCardSchema.safeParse({
        nome: chat.title.trim().slice(0, TETO_DO_NOME),
        pasta,
        sessaoId: chat.agentSessionId,
      }).data
      // A mesma conversa em dois cards abriria dois Claudes no mesmo arquivo.
      if (card && !cards.has(chat.agentSessionId)) cards.set(chat.agentSessionId, card)
    }
  }
  return [...cards.values()]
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
 * Depois de uma queda de energia o arquivo da sessão fica, e o Windows pode dar o mesmo pid a outro programa:
 * por isso o nome do processo também conta.
 */
export async function abertaEmOutroClaude(pastaDoClaude: string, sessaoId: string, executavel = 'claude.exe'): Promise<boolean> {
  for (const { pid, sessionId } of await sessoesVivas(pastaDoClaude)) {
    if (sessionId !== sessaoId) continue
    const { stdout } = await executar(TASKLIST, ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { windowsHide: true })
    if (stdout.toLowerCase().startsWith(`"${executavel}"`)) return true
  }
  return false
}

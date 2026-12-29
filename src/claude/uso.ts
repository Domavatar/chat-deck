import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { z } from 'zod'
import type { Uso } from '../nucleo/contratos'

const executar = promisify(execFile)
const PRAZO_MS = 60_000
const respostaSchema = z.object({ is_error: z.literal(false), result: z.string().max(100_000) })

/** O Claude escreve `Dec 29, 1:20pm` na hora local, e só põe o ano quando não é o atual. */
function quando(texto: string, agora: Date): number | null {
  const lido = /^([A-Z][a-z]{2} \d{1,2})(?:, (\d{4}))?, (\d{1,2})(?::(\d{2}))?(am|pm)/.exec(texto)
  if (!lido) return null
  const [, dia, ano = agora.getFullYear(), hora, minuto = '00', metade] = lido
  const data = Date.parse(`${dia}, ${ano} ${hora}:${minuto} ${metade}`)
  return Number.isNaN(data) ? null : data
}

export function interpretarUso(texto: string, agora: Date): Uso | null {
  const janela = (nome: string) => {
    const linha = texto.split('\n').find((l) => l.startsWith(`${nome}: `))
    const porcento = /: (\d{1,3})% used/.exec(linha ?? '')?.[1]
    return porcento ? { porcento: Number(porcento), renovaEm: quando(linha!.split(' resets ')[1] ?? '', agora) } : null
  }
  const sessao = janela('Current session')
  const semana = janela('Current week (all models)')
  return sessao && semana ? { sessao, semana, lidoEm: agora.getTime() } : null
}

/**
 * `/usage` responde sem chamar o modelo nem gastar tokens. A documentação não promete o formato do texto:
 * se mudar, o medidor some e o resto do app segue.
 */
export async function lerUso(o: { executavel: string; prefixo: string[]; pasta: string; ambiente: Record<string, string>; sinal: AbortSignal }): Promise<Uso | null> {
  // Sem as configurações da pessoa, os hooks e servidores dela não sobem a cada consulta.
  const argumentos = ['-p', '/usage', '--output-format=json', '--no-session-persistence', '--setting-sources=local', '--strict-mcp-config']
  const pedido = executar(o.executavel, [...o.prefixo, ...argumentos], { cwd: o.pasta, env: o.ambiente, windowsHide: true, timeout: PRAZO_MS, signal: o.sinal })
  pedido.child.stdin?.end()
  const { stdout } = await pedido
  const resposta = respostaSchema.safeParse(JSON.parse(stdout))
  return resposta.success ? interpretarUso(resposta.data.result, new Date()) : null
}

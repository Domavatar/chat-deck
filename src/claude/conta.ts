import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { z } from 'zod'

const executar = promisify(execFile)
const PRAZO_DA_CONSULTA_MS = 30_000
const PRAZO_DA_ENTRADA_MS = 10 * 60_000
// A resposta traz também e-mail e organização: só isto sai daqui.
const situacaoSchema = z.object({ loggedIn: z.boolean() })

export interface Programa {
  executavel: string
  prefixo: string[]
  pasta: string
  ambiente: Record<string, string>
}

/** `null`: não deu para conferir. */
export async function contaConectada({ executavel, prefixo, pasta, ambiente }: Programa): Promise<boolean | null> {
  try {
    const pedido = executar(executavel, [...prefixo, 'auth', 'status', '--json'], { cwd: pasta, env: ambiente, windowsHide: true, timeout: PRAZO_DA_CONSULTA_MS })
    pedido.child.stdin?.end()
    // Sem conta, o Claude responde e sai com código 1.
    const { stdout } = await pedido.catch((erro: { stdout: string }) => erro)
    return situacaoSchema.parse(JSON.parse(stdout)).loggedIn
  } catch {
    return null
  }
}

/** O próprio Claude abre o navegador e espera a pessoa. O que ele escreve é descartado: pode ter o endereço de entrada. */
export async function entrar({ executavel, prefixo, pasta, ambiente }: Programa, sinal: AbortSignal): Promise<boolean> {
  return executar(executavel, [...prefixo, 'auth', 'login'], { cwd: pasta, env: ambiente, windowsHide: true, timeout: PRAZO_DA_ENTRADA_MS, signal: sinal }).then(
    () => true,
    () => false,
  )
}

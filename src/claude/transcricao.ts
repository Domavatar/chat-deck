import { open, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { z } from 'zod'
import { idSchema } from '../nucleo/contratos'

const TETO_DE_LEITURA = 4 * 1024 * 1024
const TETO_DA_CONVERSA = 60_000
const TETO_DA_FRASE = 140
// O kit da pessoa fecha as respostas com esta linha; no card ela esconderia o que o Claude disse.
const LINHA_DO_KIT = /^\W*Próximo:\W*\/handoff/u

const linhaSchema = z.object({
  type: z.enum(['user', 'assistant']),
  isMeta: z.boolean().optional(),
  isSidechain: z.boolean().optional(),
  isCompactSummary: z.boolean().optional(),
  message: z.object({
    content: z.union([
      z.string(),
      z.array(z.object({ type: z.string(), text: z.string().optional(), name: z.string().optional() })),
    ]),
  }),
})

interface Fala {
  autor: 'user' | 'assistant'
  /** Só o texto, sem o nome das ferramentas. */
  texto: string
  partes: string[]
}

async function lerFim(caminho: string): Promise<string> {
  let arquivo
  try {
    arquivo = await open(caminho, 'r')
  } catch (erro) {
    // O Claude só cria o arquivo na primeira mensagem.
    if ((erro as NodeJS.ErrnoException).code === 'ENOENT') return ''
    throw erro
  }
  try {
    const { size } = await arquivo.stat()
    const inicio = Math.max(0, size - TETO_DE_LEITURA)
    const { buffer, bytesRead } = await arquivo.read({ buffer: Buffer.alloc(size - inicio), position: inicio })
    const texto = buffer.toString('utf8', 0, bytesRead)
    return inicio > 0 ? texto.slice(texto.indexOf('\n') + 1) : texto
  } finally {
    await arquivo.close()
  }
}

function interpretar(linha: string): Fala | null {
  let bruta: unknown
  try {
    bruta = JSON.parse(linha)
  } catch {
    return null
  }
  const lida = linhaSchema.safeParse(bruta).data
  if (!lida || lida.isMeta || lida.isSidechain || lida.isCompactSummary) return null
  const { content } = lida.message
  const blocos = typeof content === 'string' ? [{ type: 'text', text: content, name: undefined }] : content
  const textos: string[] = []
  const partes: string[] = []
  for (const bloco of blocos) {
    const texto = bloco.type === 'text' ? bloco.text?.trim() : undefined
    if (texto) {
      textos.push(texto)
      partes.push(texto)
    } else if (bloco.type === 'tool_use' && bloco.name) partes.push(`[ferramenta: ${bloco.name}]`)
  }
  return partes.length ? { autor: lida.type, texto: textos.join('\n'), partes } : null
}

async function lerFalas(caminho: string): Promise<Fala[]> {
  const falas: Fala[] = []
  for (const linha of (await lerFim(caminho)).split('\n')) {
    const fala = interpretar(linha)
    if (!fala) continue
    const anterior = falas.at(-1)
    // O Claude grava cada bloco em uma linha; a resposta inteira conta como uma mensagem.
    if (anterior && fala.autor === 'assistant' && anterior.autor === 'assistant') {
      anterior.partes.push(...fala.partes)
      anterior.texto = fala.texto || anterior.texto
    } else falas.push(fala)
  }
  return falas
}

/** As últimas `quantas` mensagens. Passando do teto, o que sai é o começo. */
export async function lerConversa(caminho: string, quantas: number): Promise<string> {
  if (!(quantas > 0)) return ''
  return (await lerFalas(caminho))
    .slice(-quantas)
    .map(({ autor, partes }) => `${autor === 'user' ? 'Pessoa' : 'Claude'}:\n${partes.join('\n')}`)
    .join('\n\n')
    .slice(-TETO_DA_CONVERSA)
}

/** A última linha com palavras que o Claude escreveu, para o card. */
export async function ultimaFrase(caminho: string): Promise<string> {
  return fraseDe((await lerFalas(caminho)).findLast((fala) => fala.autor === 'assistant' && fala.texto)?.texto ?? '')
}

export function fraseDe(texto: string): string {
  const frase = texto.split('\n').findLast((linha) => /[\p{L}\p{N}]/u.test(linha) && !LINHA_DO_KIT.test(linha))?.trim() ?? ''
  if (frase.length <= TETO_DA_FRASE) return frase
  // Sem a metade de um emoji cortado ao meio.
  return `${frase.slice(0, TETO_DA_FRASE - 1).replace(/[\ud800-\udbff]$/, '')}…`
}

/** A pasta em que a conversa começou. O nome da pasta do arquivo não serve: nele `a b` e `a-b` ficam iguais. */
export async function pastaDaConversa(caminho: string): Promise<string | null> {
  const arquivo = await open(caminho, 'r')
  try {
    for await (const linha of createInterface({ input: arquivo.createReadStream({ autoClose: false }) })) {
      try {
        const lida = z.object({ cwd: z.string() }).safeParse(JSON.parse(linha))
        if (lida.success) return lida.data.cwd
      } catch {
        // Linha cortada por uma queda.
      }
    }
    return null
  } finally {
    await arquivo.close()
  }
}

export async function acharTranscricao(sessaoId: string, pastaDoClaude: string): Promise<string | null> {
  if (!idSchema.safeParse(sessaoId).success) return null
  const projetos = join(pastaDoClaude, 'projects')
  for (const projeto of await readdir(projetos).catch(() => [])) {
    const caminho = join(projetos, projeto, `${sessaoId}.jsonl`)
    if ((await stat(caminho).catch(() => null))?.isFile()) return caminho
  }
  return null
}

import { open, readdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { z } from 'zod'
import { idSchema } from '../nucleo/contratos'

// O fim quase sempre basta, e há conversa de mais de 100 MB: a leitura só cresce quando falta.
const PRIMEIRA_LEITURA = 256 * 1024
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

const tokens = z.number().nonnegative().default(0)
const consumoSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('system'), subtype: z.literal('compact_boundary') }),
  z.object({
    type: z.literal('assistant'),
    isSidechain: z.boolean().optional(),
    message: z.object({ usage: z.object({ input_tokens: tokens, cache_read_input_tokens: tokens, cache_creation_input_tokens: tokens }) }),
  }),
])

interface Fala {
  autor: 'user' | 'assistant'
  /** Só o texto, sem o nome das ferramentas. */
  texto: string
  partes: string[]
}

/** As linhas inteiras do fim do arquivo. `tudo`: não há nada antes delas. */
async function lerFim(caminho: string, teto: number): Promise<{ texto: string; tudo: boolean }> {
  let arquivo
  try {
    arquivo = await open(caminho, 'r')
  } catch (erro) {
    // O Claude só cria o arquivo na primeira mensagem.
    if ((erro as NodeJS.ErrnoException).code === 'ENOENT') return { texto: '', tudo: true }
    throw erro
  }
  try {
    const { size } = await arquivo.stat()
    const inicio = Math.max(0, size - teto)
    const { buffer, bytesRead } = await arquivo.read({ buffer: Buffer.alloc(size - inicio), position: inicio })
    const texto = buffer.toString('utf8', 0, bytesRead)
    return inicio > 0 ? { texto: texto.slice(texto.indexOf('\n') + 1), tudo: false } : { texto, tudo: true }
  } finally {
    await arquivo.close()
  }
}

export function interpretar(linha: string): Fala | null {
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

function interpretarFalas(texto: string): Fala[] {
  const falas: Fala[] = []
  for (const linha of texto.split('\n')) {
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

async function lerDoFim<T>(caminho: string, interpreta: (texto: string) => T, basta: (lido: T) => boolean): Promise<T> {
  for (let teto = PRIMEIRA_LEITURA; ; teto *= 4) {
    const { texto, tudo } = await lerFim(caminho, teto)
    const lido = interpreta(texto)
    if (tudo || teto >= TETO_DE_LEITURA || basta(lido)) return lido
  }
}

const lerFalas = (caminho: string, basta: (falas: Fala[]) => boolean) => lerDoFim(caminho, interpretarFalas, basta)

function interpretarConsumo(texto: string): number | null {
  for (const linha of texto.split('\n').reverse()) {
    // Uma linha pode ter megabytes: só as que interessam são interpretadas.
    if (!linha.includes('"usage"') && !linha.includes('"compact_boundary"')) continue
    try {
      const lida = consumoSchema.safeParse(JSON.parse(linha)).data
      if (lida?.type === 'system') return 0
      if (!lida || lida.isSidechain) continue
      const { input_tokens, cache_read_input_tokens, cache_creation_input_tokens } = lida.message.usage
      const total = input_tokens + cache_read_input_tokens + cache_creation_input_tokens
      // O aviso de erro que o próprio Claude Code escreve vem com tudo zerado.
      if (total > 0) return total
    } catch {
      // Linha cortada por uma queda.
    }
  }
  return null
}

/** Quantos tokens a conversa ocupava na última resposta; zero logo depois de compactar. */
export async function consumoDaConversa(caminho: string): Promise<number> {
  return (await lerDoFim(caminho, interpretarConsumo, (consumo) => consumo !== null)) ?? 0
}

export async function temConversa(caminho: string): Promise<boolean> {
  return (await lerFalas(caminho, (falas) => falas.length > 0)).length > 0
}

/** As últimas `quantas` mensagens. Passando do teto, o que sai é o começo. */
export async function lerConversa(caminho: string, quantas: number): Promise<string> {
  if (!(quantas > 0)) return ''
  // Uma a mais prova que a primeira das pedidas não veio cortada.
  return (await lerFalas(caminho, (falas) => falas.length > quantas))
    .slice(-quantas)
    .map(({ autor, partes }) => `${autor === 'user' ? 'Pessoa' : 'Claude'}:\n${partes.join('\n')}`)
    .join('\n\n')
    .slice(-TETO_DA_CONVERSA)
}

/** A última linha com palavras que o Claude escreveu, para o card. */
export async function ultimaFrase(caminho: string): Promise<string> {
  const doClaude = (fala: Fala) => fala.autor === 'assistant' && fala.texto !== ''
  return fraseDe((await lerFalas(caminho, (falas) => falas.some(doClaude))).findLast(doClaude)?.texto ?? '')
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

const ehArquivo = async (caminho: string) => (await stat(caminho).catch(() => null))?.isFile() ?? false

/** O arquivo da conversa e a pasta ao lado, com o que os subagentes e as ferramentas guardaram. O caminho sai do id, e nunca do que um hook informou. */
export async function apagarConversa(sessaoId: string, pastaDoClaude: string): Promise<void> {
  if (!idSchema.safeParse(sessaoId).success) return
  const projetos = join(pastaDoClaude, 'projects')
  for (const projeto of await readdir(projetos).catch(() => [])) {
    await rm(join(projetos, projeto, `${sessaoId}.jsonl`), { force: true })
    await rm(join(projetos, projeto, sessaoId), { recursive: true, force: true })
  }
}

/** `gravado` é onde a conversa estava da última vez, e evita procurar em todos os projetos. */
export async function acharTranscricao(sessaoId: string, pastaDoClaude: string, gravado: string | null = null): Promise<string | null> {
  if (!idSchema.safeParse(sessaoId).success) return null
  if (gravado && (await ehArquivo(gravado))) return gravado
  const projetos = join(pastaDoClaude, 'projects')
  for (const projeto of await readdir(projetos).catch(() => [])) {
    const caminho = join(projetos, projeto, `${sessaoId}.jsonl`)
    if (await ehArquivo(caminho)) return caminho
  }
  return null
}

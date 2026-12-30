import { open, readdir, stat } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { z } from 'zod'
import { idSchema, novoCardSchema, type ConversaAchada } from '../nucleo/contratos'
import { paraNome } from '../nucleo/regras'
import { abertasEmOutroClaude } from './importacao'
import { interpretar } from './transcricao'

/** De cada ponta do arquivo: há conversa de mais de 100 MB. */
const PONTA = 256 * 1024

const linhaSchema = z.object({
  type: z.string().optional().catch(undefined),
  cwd: z.string().optional().catch(undefined),
  timestamp: z.string().optional().catch(undefined),
  customTitle: z.string().optional().catch(undefined),
  aiTitle: z.string().optional().catch(undefined),
})

/** As linhas inteiras do começo e do fim, sem repetir as do meio de um arquivo pequeno. */
async function lerPontas(caminho: string): Promise<{ linhas: string[]; mudouEm: number }> {
  const arquivo = await open(caminho, 'r')
  try {
    const { size, mtimeMs } = await arquivo.stat()
    const ler = async (inicio: number, tamanho: number) => {
      const { buffer, bytesRead } = await arquivo.read({ buffer: Buffer.alloc(tamanho), position: inicio })
      return buffer.toString('utf8', 0, bytesRead).split('\n')
    }
    if (size <= 2 * PONTA) return { linhas: await ler(0, size), mudouEm: mtimeMs }
    const [comeco, fim] = await Promise.all([ler(0, PONTA), ler(size - PONTA, PONTA)])
    return { linhas: [...comeco.slice(0, -1), ...fim.slice(1)], mudouEm: mtimeMs }
  } finally {
    await arquivo.close()
  }
}

/** `null`: a conversa não tem mensagem. */
async function resumir(caminho: string) {
  const { linhas, mudouEm } = await lerPontas(caminho)
  let pasta: string | undefined
  let titulo = ''
  let tituloDoClaude = ''
  let pedido = ''
  let temMensagem = false
  let ultimaAtividade: number | undefined
  for (const linha of linhas) {
    let bruta: unknown
    try {
      bruta = JSON.parse(linha)
    } catch {
      continue
    }
    const lida = linhaSchema.safeParse(bruta).data
    if (!lida) continue
    pasta ??= lida.cwd
    if (lida.type === 'custom-title') titulo = paraNome(lida.customTitle ?? '') || titulo
    if (lida.type === 'ai-title') tituloDoClaude = paraNome(lida.aiTitle ?? '') || tituloDoClaude
    const quando = Date.parse(lida.timestamp ?? '')
    if (quando > 0) ultimaAtividade = quando
    if (temMensagem && pedido) continue
    const fala = interpretar(linha)
    if (!fala) continue
    temMensagem = true
    // Um comando como /model fica gravado entre marcas, e não é o que a pessoa pediu.
    if (fala.autor === 'user' && !/^<[a-z-]+>/.test(fala.texto)) pedido = paraNome(fala.texto)
  }
  if (!temMensagem) return null
  const gravado = titulo || tituloDoClaude
  return { titulo: gravado || pedido || 'Untitled', semTitulo: !gravado, pasta, ultimaAtividade: ultimaAtividade ?? Math.round(mudouEm) }
}

export interface ConversaNoDisco {
  conversa: ConversaAchada
  caminho: string
}

/** Uma de cada vez, para o app seguir respondendo. `interessa` é perguntado antes de abrir o arquivo: a importação lê só as conversas pedidas. */
export async function acharConversas(pastaDoClaude: string, interessa: (sessaoId: string) => boolean): Promise<{ conversas: ConversaNoDisco[]; semPasta: number }> {
  const projetos = join(pastaDoClaude, 'projects')
  const abertas = await abertasEmOutroClaude(pastaDoClaude, interessa)
  const achadas = new Map<string, ConversaNoDisco>()
  let semPasta = 0
  for (const projeto of await readdir(projetos).catch(() => [])) {
    for (const nome of await readdir(join(projetos, projeto)).catch(() => [])) {
      const sessaoId = nome.slice(0, -'.jsonl'.length)
      if (!nome.endsWith('.jsonl') || !idSchema.safeParse(sessaoId).success || !interessa(sessaoId)) continue
      const caminho = join(projetos, projeto, nome)
      const lida = await resumir(caminho).catch(() => null)
      if (!lida) continue
      const { pasta = '', titulo, semTitulo, ultimaAtividade } = lida
      const existe = isAbsolute(pasta) && (await stat(pasta).catch(() => null))?.isDirectory()
      if (!existe || !novoCardSchema.safeParse({ nome: titulo, pasta, sessaoId }).success) {
        semPasta++
        continue
      }
      if ((achadas.get(sessaoId)?.conversa.ultimaAtividade ?? 0) > ultimaAtividade) continue
      achadas.set(sessaoId, { conversa: { sessaoId, titulo, semTitulo, pasta, ultimaAtividade, aberta: abertas.has(sessaoId) }, caminho })
    }
  }
  return { conversas: [...achadas.values()], semPasta }
}

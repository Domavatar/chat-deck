import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { acharTranscricao, fraseDe, lerConversa, temConversa, ultimaFrase } from './transcricao'

let pasta: string
let arquivo: string
beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'central-transcricao-'))
  arquivo = join(pasta, 'conversa.jsonl')
})
afterEach(() => rmSync(pasta, { recursive: true, force: true }))

const linha = (type: string, content: unknown, extra = {}) =>
  JSON.stringify({ type, isSidechain: false, message: { role: type, content }, ...extra }) + '\n'
const texto = (text: string) => [{ type: 'text', text }]

it('lê as últimas mensagens com texto e nome das ferramentas, sem o resultado delas', async () => {
  writeFileSync(
    arquivo,
    [
      linha('user', 'pedido antigo'),
      linha('assistant', texto('resposta antiga')),
      linha('last-prompt', 'não é mensagem'),
      linha('user', 'lembrete interno', { isMeta: true }),
      linha('user', 'resumo da compactação', { isCompactSummary: true }),
      linha('user', texto('liste os arquivos')),
      linha('assistant', [{ type: 'thinking', thinking: 'pensamento' }]),
      linha('assistant', texto('Vou olhar.')),
      linha('assistant', [{ type: 'tool_use', name: 'Bash', input: { command: 'segredo' } }]),
      linha('user', [{ type: 'tool_result', content: 'saída enorme' }]),
      linha('assistant', texto('do subagente'), { isSidechain: true }),
      '{"type":"assistant","message":{"content":[{"type":"te\n',
      linha('assistant', texto('São dois arquivos.\n\nQuer que eu abra?\n```')),
      '{"type":"user","message":{"con',
    ].join(''),
  )
  expect(await lerConversa(arquivo, 2)).toBe(
    'Pessoa:\nliste os arquivos\n\nClaude:\nVou olhar.\n[ferramenta: Bash]\nSão dois arquivos.\n\nQuer que eu abra?\n```',
  )
  expect(await lerConversa(arquivo, 10)).toMatch(/^Pessoa:\npedido antigo/)
  expect(await lerConversa(arquivo, 0)).toBe('')
  expect(await ultimaFrase(arquivo)).toBe('Quer que eu abra?')
})

it('lê só o fim do arquivo e respeita o teto da conversa', async () => {
  writeFileSync(arquivo, linha('user', 'no começo do arquivo'))
  appendFileSync(arquivo, linha('user', [{ type: 'tool_result', content: 'é'.repeat(3 * 1024 * 1024) }]))
  appendFileSync(arquivo, linha('assistant', texto('a'.repeat(70_000) + ' fim')))
  const conversa = await lerConversa(arquivo, 50)
  expect(conversa).toHaveLength(60_000)
  expect(conversa).toMatch(/ fim$/)
  const frase = await ultimaFrase(arquivo)
  expect(frase).toHaveLength(140)
  expect(frase).toMatch(/…$/)
  writeFileSync(arquivo, linha('user', 'perdida') + linha('user', 'x'.repeat(5 * 1024 * 1024)) + linha('user', 'recente'))
  expect(await lerConversa(arquivo, 50)).toBe('Pessoa:\nrecente')
})

it('conversa que ainda não existe é vazia', async () => {
  expect(await lerConversa(arquivo, 5)).toBe('')
  expect(await ultimaFrase(arquivo)).toBe('')
  writeFileSync(arquivo, linha('user', 'só a pessoa falou'))
  expect(await ultimaFrase(arquivo)).toBe('')
})

it('acha a transcrição pelo id e recusa id que viraria caminho', async () => {
  const id = '0b0f7d0e-1111-4111-8111-111111111111'
  mkdirSync(join(pasta, 'projects', 'vazio'), { recursive: true })
  mkdirSync(join(pasta, 'projects', 'C--projeto'))
  expect(await acharTranscricao(id, pasta)).toBeNull()
  const caminho = join(pasta, 'projects', 'C--projeto', `${id}.jsonl`)
  writeFileSync(caminho, '')
  writeFileSync(join(pasta, 'projects', 'fora.jsonl'), '')
  expect(await acharTranscricao(id, pasta)).toBe(caminho)
  expect(await acharTranscricao('..\\fora', pasta)).toBeNull()
  expect(await acharTranscricao(id, join(pasta, 'nada'))).toBeNull()
})

const ferramenta = (letras: number) => linha('user', [{ type: 'tool_result', content: 'é'.repeat(letras) }])
// Um byte a mais por vez: o corte cai no meio do 'é' em algum deles.
it.each([
  [0, 10, ''],
  [0, 10, 'x'],
  [200_000, 100_000, ''],
  [200_000, 100_000, 'x'],
  [900_000, 700_000, ''],
  [900_000, 700_000, 'x'],
])('a leitura cresce até achar o que falta, sem cortar linha nem letra: %i antes, %i depois, folga "%s"', async (antes, depois, folga) => {
  writeFileSync(arquivo, linha('user', 'pergunta ção') + linha('assistant', texto('começo é')) + ferramenta(antes) + linha('assistant', texto('fim é')) + ferramenta(depois) + folga)
  expect(await lerConversa(arquivo, 1)).toBe('Claude:\ncomeço é\nfim é')
  expect(await lerConversa(arquivo, 2)).toBe('Pessoa:\npergunta ção\n\nClaude:\ncomeço é\nfim é')
  expect(await ultimaFrase(arquivo)).toBe('fim é')
  expect(await temConversa(arquivo)).toBe(true)
})

it('conversa só com aviso interno conta como vazia', async () => {
  writeFileSync(arquivo, linha('user', 'aviso', { isMeta: true }))
  expect(await temConversa(arquivo)).toBe(false)
})

it('usa o caminho gravado, e procura nos projetos quando o arquivo saiu de lá', async () => {
  const id = '0b0f7d0e-1111-4111-8111-111111111111'
  mkdirSync(join(pasta, 'projects', 'novo'), { recursive: true })
  const achada = join(pasta, 'projects', 'novo', `${id}.jsonl`)
  writeFileSync(achada, '')
  writeFileSync(arquivo, '')
  expect(await acharTranscricao(id, pasta, arquivo)).toBe(arquivo)
  rmSync(arquivo)
  expect(await acharTranscricao(id, pasta, arquivo)).toBe(achada)
})

it('a linha de fechamento do kit não vira a frase do card', () => {
  expect(fraseDe('O código é 7421.\n\nPróximo: /handoff → /clear → /gerente')).toBe('O código é 7421.')
  expect(fraseDe('Feito.\n**Próximo: `/handoff` → `/clear`**')).toBe('Feito.')
  expect(fraseDe('Próximo: abrir o PR')).toBe('Próximo: abrir o PR')
})

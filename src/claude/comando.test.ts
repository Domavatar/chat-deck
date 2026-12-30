import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { Card } from '../nucleo/contratos'
import { acharClaude, ambienteDoClaude, argumentosDoClaude } from './comando'
import { NO_MAC } from './sistema'

const card: Card = {
  id: '0b0f7d0e-1111-4111-8111-111111111111',
  nome: 'Meu chat',
  pasta: 'C:\\projeto',
  modelo: null,
  modoPermissao: 'default',
  pausado: false,
  sempreAcordado: false,
  ordem: 0,
  sessaoId: null,
  transcricao: null,
  emTurno: false,
}
const pedido = {
  card,
  sessaoId: '0b0f7d0e-2222-4222-8222-222222222222',
  retomar: false,
  arquivoDeConfiguracao: 'C:\\dados do app\\config.json',
  arquivoMcp: 'C:\\dados do app\\mcp.json',
}

let raiz: string
beforeEach(() => void (raiz = mkdtempSync(join(tmpdir(), 'central-comando-'))))
afterEach(() => rmSync(raiz, { recursive: true, force: true }))

function criar(...partes: string[]): string {
  const caminho = join(raiz, ...partes)
  mkdirSync(join(caminho, '..'), { recursive: true })
  writeFileSync(caminho, '')
  return caminho
}

it.skipIf(NO_MAC)('prefere o claude.exe da pasta da pessoa e depois procura no PATH, sem aceitar .cmd', () => {
  const env = { USERPROFILE: join(raiz, 'pessoa'), PATH: `.;${join(raiz, 'npm')};"${join(raiz, 'bin')}"` }
  criar('npm', 'claude.cmd')
  expect(() => acharClaude(env)).toThrow('Couldn’t find claude.exe')
  const noPath = criar('bin', 'claude.exe')
  expect(acharClaude(env)).toBe(noPath)
  const daPessoa = criar('pessoa', '.local', 'bin', 'claude.exe')
  expect(acharClaude(env)).toBe(daPessoa)
})

it('monta a conversa nova e a retomada', () => {
  const nova = argumentosDoClaude(pedido)
  expect(nova).toEqual([
    '--session-id',
    pedido.sessaoId,
    '--name=Meu chat',
    '--permission-mode=default',
    '--settings=C:\\dados do app\\config.json',
    '--mcp-config=C:\\dados do app\\mcp.json',
    '--allowedTools=mcp__central__listar,mcp__central__ler,mcp__central__enviar',
  ])
  const retomada = argumentosDoClaude({ ...pedido, retomar: true, card: { ...card, modelo: 'haiku' }, mensagem: 'oi, tudo bem?' })
  expect(retomada.slice(0, 2)).toEqual(['--resume', pedido.sessaoId])
  expect(retomada).toContain('--model=haiku')
  expect(retomada.at(-1)).toBe('oi, tudo bem?')
})

it("nome e mensagem com '-' no começo não viram opção, nem uma palavra vira subcomando", () => {
  const mensagem = '--dangerously-skip-permissions'
  const argumentos = argumentosDoClaude({ ...pedido, card: { ...card, nome: '--print' }, mensagem })
  expect(argumentos).toContain('--name=--print')
  expect(argumentos).not.toContain('--print')
  expect(argumentos.at(-1)).toBe(` ${mensagem}`)
  expect(argumentosDoClaude({ ...pedido, mensagem: 'update' }).at(-1)).toBe(' update')
  expect(argumentosDoClaude({ ...pedido, mensagem: '/compact' }).at(-1)).toBe('/compact')
})

it('tira as marcas de outra sessão e conserva a configuração da pessoa', () => {
  const ambiente = ambienteDoClaude(
    {
      CLAUDE_CODE_GIT_BASH_PATH: 'C:\\Git\\bin\\bash.exe',
      CLAUDE_CODE_MAX_OUTPUT_TOKENS: '9000',
      CLAUDECODE: '1',
      claude_pid: '10',
      CLAUDE_CODE_SESSION_ID: 'x',
      CLAUDE_CODE_CHILD_SESSION: '1',
      CLAUDE_CODE_CHILD_NOTES_DIR: 'x',
      CLAUDE_CODE_ENTRYPOINT: 'cli',
      CLAUDE_CODE_MESSAGING_SOCKET: 'x',
      CLAUDE_CODE_MESSAGING_TOKEN: 'x',
      CLAUDE_CODE_SESSION_ATTENDED: '1',
      CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS: '1',
      ELECTRON_RUN_AS_NODE: '1',
      NODETERM_NODE_ID: 'x',
      Path: 'C:\\antigo',
      PATH: 'C:\\novo',
      Central_Token: 'velho',
      VAZIA: undefined,
    },
    'token-novo',
  )
  expect(ambiente).toEqual({
    CLAUDE_CODE_GIT_BASH_PATH: 'C:\\Git\\bin\\bash.exe',
    CLAUDE_CODE_MAX_OUTPUT_TOKENS: '9000',
    PATH: 'C:\\novo',
    CENTRAL_TOKEN: 'token-novo',
  })
})

it('só o card com a permissão usa criar e ligar sem o terminal perguntar', () => {
  const liberadas = (podeCriarChats: boolean) => argumentosDoClaude({ card: { ...card, podeCriarChats }, sessaoId: 's', retomar: false, arquivoDeConfiguracao: 'c', arquivoMcp: 'm' }).find((a) => a.startsWith('--allowedTools='))
  expect(liberadas(true)).toContain('mcp__central__criar,mcp__central__ligar')
  expect(liberadas(false)).not.toContain('criar')
})

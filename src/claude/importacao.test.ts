import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { abertaEmOutroClaude, lerChatsDoNodeterm, sessaoOciosa, sessoesAbertas } from './importacao'

let raiz: string
beforeEach(() => void (raiz = mkdtempSync(join(tmpdir(), 'central-importacao-'))))
afterEach(() => rmSync(raiz, { recursive: true, force: true }))

const id = (n: number) => `0b0f7d0e-1111-4111-8111-${String(n).padStart(12, '0')}`
const chat = (n: number, extra = {}) => ({ kind: 'terminal', agentId: 'claude', agentSessionId: id(n), title: `Chat ${n}`, ...extra })

function gravar(conteudo: unknown, ...partes: string[]) {
  const caminho = join(raiz, ...partes)
  mkdirSync(join(caminho, '..'), { recursive: true })
  writeFileSync(caminho, typeof conteudo === 'string' ? conteudo : JSON.stringify(conteudo))
}

it('traz os chats das duas formas de projeto e pula o que for estranho', async () => {
  const projeto = join(raiz, 'projeto')
  gravar(
    {
      nodes: [
        chat(1, { cwd: 'C:\\outra' }),
        chat(2, { title: 'n'.repeat(200) }),
        chat(3, { agentId: 'codex' }),
        chat(4, { kind: 'group' }),
        chat(5, { agentSessionId: '../fora' }),
        chat(6, { title: ' ' }),
        chat(9, { cwd: '.' }),
        chat(10, { cwd: 'pacotes/app' }),
        null,
        'texto',
      ],
    },
    'projeto',
    '.nodeterm',
    'project.json',
  )
  gravar('{ quebrado', 'ruim', '.nodeterm', 'project.json')
  gravar(
    {
      entries: [
        null,
        7,
        { cwd: 42 },
        { cwd: join(raiz, 'nao-existe') },
        { cwd: join(raiz, 'ruim') },
        { cwd: projeto },
        { project: { nodes: [chat(7, { cwd: 'C:\\embutido' }), chat(8), chat(11, { cwd: '.' }), chat(1, { cwd: 'C:\\repetida' })] } },
      ],
    },
    'node-terminal',
    'workspace.json',
  )
  const comum = { modelo: null, modoPermissao: 'default' }
  expect(await lerChatsDoNodeterm(raiz)).toEqual([
    { ...comum, nome: 'Chat 1', pasta: 'C:\\outra', sessaoId: id(1) },
    { ...comum, nome: 'n'.repeat(80), pasta: projeto, sessaoId: id(2) },
    { ...comum, nome: 'Chat 9', pasta: projeto, sessaoId: id(9) },
    { ...comum, nome: 'Chat 10', pasta: join(projeto, 'pacotes', 'app'), sessaoId: id(10) },
    { ...comum, nome: 'Chat 7', pasta: 'C:\\embutido', sessaoId: id(7) },
  ])
})

it('sem nodeterm, ou com o arquivo quebrado, não traz nada', async () => {
  expect(await lerChatsDoNodeterm(raiz)).toEqual([])
  gravar('{ quebrado', 'node-terminal', 'workspace.json')
  expect(await lerChatsDoNodeterm(raiz)).toEqual([])
})

it('devolve só as sessões de processo vivo', async () => {
  const morto = spawnSync(process.execPath, ['-e', '']).pid
  gravar({ pid: process.pid, sessionId: id(1) }, 'sessions', 'viva.json')
  gravar({ pid: morto, sessionId: id(2) }, 'sessions', 'morta.json')
  gravar({ pid: 0, sessionId: id(3) }, 'sessions', 'zero.json')
  gravar({ pid: process.pid, sessionId: id(4) }, 'sessions', 'chave.key')
  gravar('{ quebrado', 'sessions', 'ruim.json')
  expect(await sessoesAbertas(raiz)).toEqual(new Set([id(1)]))
  expect(await sessoesAbertas(join(raiz, 'nada'))).toEqual(new Set())
})

it('pid reaproveitado por outro programa não conta como conversa aberta', async () => {
  gravar({ pid: process.pid, sessionId: id(1) }, 'sessions', 'viva.json')
  expect(await abertaEmOutroClaude(raiz, id(1))).toBe(false)
  expect(await abertaEmOutroClaude(raiz, id(1), 'node.exe')).toBe(true)
  expect(await abertaEmOutroClaude(raiz, id(2), 'node.exe')).toBe(false)
}, 30_000)

it('diz se a sessão está ociosa, e na dúvida diz que não', async () => {
  gravar({ pid: 41, sessionId: id(1), status: 'idle' }, 'sessions', '41.json')
  gravar({ pid: 42, sessionId: id(2), status: 'busy' }, 'sessions', '42.json')
  expect(await Promise.all([41, 42, 43].map((pid) => sessaoOciosa(raiz, pid)))).toEqual([true, false, false])
})

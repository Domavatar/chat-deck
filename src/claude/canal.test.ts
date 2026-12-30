import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { abrirCanal, RecusaDoCanal, type Canal } from './canal'

const A = 'card-a'
const B = 'card-b'
const ligados: Record<string, { id: string; nome: string; atividade: 'parado' }[]> = {
  [A]: [{ id: 'id-revisor', nome: 'Revisor', atividade: 'parado' }],
  [B]: [{ id: 'id-segredo', nome: 'Segredo', atividade: 'parado' }],
}
const aoEvento = vi.fn()
const ler = vi.fn(async () => 'conversa')
const enviar = vi.fn(() => 'gravada')
const evento = { hook_event_name: 'Stop', session_id: '2b0b4c0e-6f0a-4b51-9d55-0f6f3c2f6a11' }

let pasta: string
let canal: Canal

beforeAll(async () => {
  pasta = await mkdtemp(join(tmpdir(), 'canal-'))
  canal = await abrirCanal({ pastaDeArquivos: pasta, aoEvento, listar: (id) => ligados[id] ?? [], ler, enviar })
})
afterAll(async () => {
  await canal.fechar()
  await rm(pasta, { recursive: true, force: true })
})
beforeEach(() => vi.clearAllMocks())

function postar(caminho: string, token: string, corpo: unknown) {
  return fetch(`http://127.0.0.1:${canal.porta}${caminho}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
  })
}

async function rpc(token: string, method: string, params?: unknown) {
  return (await postar('/mcp', token, { jsonrpc: '2.0', id: 1, method, params })).json()
}

async function usar(token: string, name: string, args: object = {}) {
  return (await rpc(token, 'tools/call', { name, arguments: args })).result
}

it('o token diz qual é o card, e um card não age pelo outro', async () => {
  const deA = canal.registrar(A)
  canal.registrar(B)
  await postar('/hook', deA, { ...evento, card_id: B, extra: 'fora do schema' })
  expect(aoEvento).toHaveBeenCalledExactlyOnceWith(A, evento)
  const lista = (await usar(deA, 'listar')).content[0].text
  expect(lista).toContain('Revisor')
  expect(lista).not.toContain('Segredo')
})

it('token revogado, trocado ou ausente dá 401', async () => {
  const antigo = canal.registrar(A)
  const novo = canal.registrar(A)
  expect((await postar('/hook', antigo, evento)).status).toBe(401)
  expect((await postar('/hook', '', evento)).status).toBe(401)
  canal.revogar(A)
  expect((await postar('/mcp', novo, {})).status).toBe(401)
  expect(aoEvento).not.toHaveBeenCalled()
})

it('sem token válido, o 401 sai antes de o corpo chegar', async () => {
  const status = await new Promise((pronto, falhou) => {
    const pedido = request(
      {
        host: '127.0.0.1',
        port: canal.porta,
        path: '/hook',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': 1000 },
      },
      (res) => {
        pronto(res.statusCode)
        pedido.destroy()
      },
    ).on('error', falhou)
    pedido.flushHeaders()
  })
  expect(status).toBe(401)
})

it('não lê nem envia para chat que não está ligado', async () => {
  const token = canal.registrar(A)
  for (const chat of ['Segredo', 'id-segredo']) {
    for (const resposta of [await usar(token, 'ler', { chat }), await usar(token, 'enviar', { chat, texto: 'oi' })]) {
      expect(resposta.isError).toBe(true)
      expect(resposta.content[0].text).toContain('Revisor')
      expect(resposta.content[0].text).not.toContain('Segredo')
    }
  }
  expect(ler).not.toHaveBeenCalled()
  expect(enviar).not.toHaveBeenCalled()
})

it('lê e envia por nome ou id, e esconde erro que não é recusa', async () => {
  const token = canal.registrar(A)
  expect((await usar(token, 'ler', { chat: 'REVISOR' })).content[0].text).toBe('conversa')
  expect(ler).toHaveBeenCalledWith(A, 'id-revisor', 15)
  await usar(token, 'enviar', { chat: 'id-revisor', texto: 'oi' })
  expect(enviar).toHaveBeenCalledWith(A, 'id-revisor', 'oi')

  enviar.mockImplementationOnce(() => {
    throw new RecusaDoCanal('Limite de mensagens atingido.')
  })
  expect((await usar(token, 'enviar', { chat: 'Revisor', texto: 'oi' })).content[0].text).toBe('Limite de mensagens atingido.')
  ler.mockRejectedValueOnce(new Error('SQLITE_BUSY em C:\\segredo'))
  const falha = await usar(token, 'ler', { chat: 'Revisor' })
  expect(falha.isError).toBe(true)
  expect(falha.content[0].text).not.toContain('SQLITE')
})

it('nome repetido pede o id', async () => {
  const token = canal.registrar('card-c')
  ligados['card-c'] = [
    { id: 'um', nome: 'Igual', atividade: 'parado' },
    { id: 'dois', nome: 'igual', atividade: 'parado' },
  ]
  expect((await usar(token, 'ler', { chat: 'igual' })).content[0].text).toContain('use o id')
  expect(ler).not.toHaveBeenCalled()
})

it('fala o MCP: initialize, notificação, ping, lista e erros', async () => {
  const token = canal.registrar(A)
  expect((await rpc(token, 'initialize', { protocolVersion: '2025-06-18' })).result.protocolVersion).toBe('2025-06-18')
  const aviso = await postar('/mcp', token, { jsonrpc: '2.0', method: 'notifications/initialized' })
  expect([aviso.status, await aviso.text()]).toEqual([202, ''])
  expect((await rpc(token, 'ping')).result).toEqual({})
  const { tools } = (await rpc(token, 'tools/list')).result
  expect(tools.map((t: { name: string }) => t.name)).toEqual(['listar', 'ler', 'enviar'])
  expect(tools[1].inputSchema.required).toEqual(['chat'])
  expect((await rpc(token, 'tools/call', { name: 'listar' })).result.content[0].text).toContain('Revisor')
  expect((await (await postar('/mcp', token, '{')).json()).error.code).toBe(-32700)
  expect((await rpc(token, 'resources/list')).error.code).toBe(-32601)
  expect((await rpc(token, 'tools/call', { name: 'ler', arguments: { chat: 'Revisor', quantas: 51 } })).error.code).toBe(-32602)
  const get = await fetch(`http://127.0.0.1:${canal.porta}/mcp`, { headers: { Authorization: `Bearer ${token}` } })
  expect(get.status).toBe(405)
})

it('entrega o guia de uso ao Claude, dentro do limite de 2 KB', async () => {
  const { instructions } = (await rpc(canal.registrar(A), 'initialize', { protocolVersion: '2025-06-18' })).result
  for (const ferramenta of ['listar', 'ler', 'enviar']) expect(instructions).toContain(`\`${ferramenta}\``)
  expect(Buffer.byteLength(instructions)).toBeLessThanOrEqual(2048)
})

it('Origin ou Host estranho dão 403', async () => {
  const token = canal.registrar(A)
  const status = (headers: Record<string, string>) =>
    new Promise((pronto, falhou) => {
      request(
        {
          host: '127.0.0.1',
          port: canal.porta,
          path: '/hook',
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...headers },
        },
        (res) => pronto(res.resume().statusCode),
      )
        .on('error', falhou)
        .end(JSON.stringify(evento))
    })
  expect(await status({ Origin: `http://127.0.0.1:${canal.porta}` })).toBe(403)
  expect(await status({ Host: `localhost:${canal.porta}` })).toBe(403)
  expect(await status({ Host: 'atacante.example' })).toBe(403)
  expect(aoEvento).not.toHaveBeenCalled()
  expect(await status({})).toBe(200)
})

it('corpo acima do teto é recusado e o servidor continua de pé', async () => {
  const token = canal.registrar(A)
  expect((await postar('/mcp', token, 'x'.repeat(1024 * 1024 + 1))).status).toBe(413)
  expect((await postar('/hook', token, 'x'.repeat(16 * 1024 * 1024 + 1))).status).toBe(413)
  expect((await postar('/hook', token, { ...evento, prompt: 'x'.repeat(2 * 1024 * 1024) })).status).toBe(200)
  expect((await rpc(token, 'ping')).result).toEqual({})
})

it('evento inválido ou falha do app respondem 200 vazio', async () => {
  const token = canal.registrar(A)
  for (const corpo of ['não é json', { ...evento, hook_event_name: 'Desconhecido' }, { hook_event_name: 'Stop' }]) {
    const resposta = await postar('/hook', token, corpo)
    expect([resposta.status, await resposta.json()]).toEqual([200, {}])
  }
  expect(aoEvento).not.toHaveBeenCalled()
  aoEvento.mockImplementationOnce(() => {
    throw new Error('banco fechado')
  })
  const resposta = await postar('/hook', token, evento)
  expect([resposta.status, await resposta.json()]).toEqual([200, {}])
})

it('o Claude abre com a animação reduzida', async () => {
  expect(JSON.parse(await readFile(canal.arquivoDeConfiguracao, 'utf8')).prefersReducedMotion).toBe(true)
})

it('os arquivos gerados não têm token, e o curl do SessionStart entrega o evento', async () => {
  const token = canal.registrar(A)
  const configuracao = await readFile(canal.arquivoDeConfiguracao, 'utf8')
  const mcp = await readFile(canal.arquivoMcp, 'utf8')
  expect(configuracao + mcp).not.toContain(token)
  expect(JSON.parse(mcp).mcpServers.central.headers.Authorization).toBe('Bearer ${CENTRAL_TOKEN}')

  const { command, args } = JSON.parse(configuracao).hooks.SessionStart[0].hooks[0]
  const inicio = { ...evento, hook_event_name: 'SessionStart', source: 'startup' }
  const saida = await new Promise((pronto, falhou) => {
    const curl = execFile(command, args, { env: { ...process.env, CENTRAL_TOKEN: token } }, (erro, stdout) =>
      erro ? falhou(erro) : pronto(stdout),
    )
    curl.stdin?.end(JSON.stringify(inicio))
  })
  expect(saida).toBe('')
  expect(aoEvento).toHaveBeenCalledExactlyOnceWith(A, inicio)
})

it('criar e ligar só passam com a permissão, que vale por card e na hora', async () => {
  const outra = await mkdtemp(join(tmpdir(), 'canal-'))
  const liberados = new Set<string>()
  const criar = vi.fn(async () => 'id-novo')
  const ligar = vi.fn(async () => 'Ligado.')
  const naoLigados = () => [{ id: 'id-quadro', nome: 'Quadro', atividade: 'pausado' as const }]
  const antigo = canal
  canal = await abrirCanal({
    pastaDeArquivos: outra,
    aoEvento,
    listar: (id) => ligados[id] ?? [],
    ler,
    enviar,
    equipe: { permitida: (id) => liberados.has(id), naoLigados, criar, ligar },
  })
  try {
    const [deA, deB] = [canal.registrar(A), canal.registrar(B)]
    const { tools } = (await rpc(deA, 'tools/list')).result
    expect(tools.map((t: { name: string }) => t.name)).toEqual(['listar', 'ler', 'enviar', 'criar', 'ligar'])

    liberados.add(B)
    for (const recusa of [await usar(deA, 'criar', { nome: 'x' }), await usar(deA, 'ligar', { chat: 'Quadro' })]) {
      expect(recusa.isError).toBe(true)
      expect(recusa.content[0].text).toContain('Can create, link and close chats')
    }
    expect((await usar(deA, 'listar')).content[0].text).not.toContain('Quadro')
    expect(criar).not.toHaveBeenCalled()
    expect(ligar).not.toHaveBeenCalled()

    expect(JSON.parse((await usar(deB, 'listar')).content[0].text)).toEqual([
      { ...ligados[B]![0], ligado: true },
      { ...naoLigados()[0], ligado: false },
    ])
    expect((await usar(deB, 'criar', { nome: 'x', mensagem: 'oi' })).content[0].text).toBe('id-novo')
    expect(criar).toHaveBeenCalledWith(B, { nome: 'x', mensagem: 'oi' })
    await usar(deB, 'ligar', { chat: 'quadro' })
    expect(ligar).toHaveBeenCalledWith(B, 'id-quadro')
    expect((await usar(deB, 'ligar', { chat: 'Revisor' })).isError).toBe(true)
    // Pasta e modo não são escolha do agente.
    for (const extra of [{ pasta: 'C:\\' }, { modoPermissao: 'auto' }]) expect((await rpc(deB, 'tools/call', { name: 'criar', arguments: { nome: 'x', ...extra } })).error.code).toBe(-32602)
  } finally {
    await canal.fechar()
    canal = antigo
    await rm(outra, { recursive: true, force: true })
  }
})

it('o guia manda testar no Docker e limpar só o que o chat criou', async () => {
  const { instructions } = (await rpc(canal.registrar(A), 'initialize', { protocolVersion: '2025-06-18' })).result
  expect(instructions).toContain('não crie venv')
  expect(instructions).toContain('Não apague o que não criou')
  expect(Buffer.byteLength(instructions)).toBeLessThanOrEqual(2048)
})

it('pede nomes curtos para os chats e subagentes que o Claude abrir', async () => {
  const { instructions } = (await rpc(canal.registrar(A), 'initialize', { protocolVersion: '2025-06-18' })).result
  expect(instructions).toContain('nomes de uma ou duas palavras')
})

it('o texto que o app devolve no envio vai ao Claude pela resposta do hook', async () => {
  const token = canal.registrar(A)
  expect(await (await postar('/hook', token, evento)).json()).toEqual({})
  aoEvento.mockReturnValueOnce('texto da mensagem')
  expect(await (await postar('/hook', token, { ...evento, hook_event_name: 'UserPromptSubmit' })).json()).toEqual({
    hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: 'texto da mensagem' },
  })
})

it('fechar só alcança chat ligado, e só com a permissão', async () => {
  const outra = await mkdtemp(join(tmpdir(), 'canal-'))
  const liberados = new Set<string>()
  const fechar = vi.fn(async () => 'Fechado.')
  const nunca = async () => ''
  const antigo = canal
  canal = await abrirCanal({
    pastaDeArquivos: outra,
    aoEvento,
    listar: (id) => ligados[id] ?? [],
    ler,
    enviar,
    equipe: { permitida: (id) => liberados.has(id), naoLigados: () => [{ id: 'id-quadro', nome: 'Quadro', atividade: 'parado' }], criar: nunca, ligar: nunca, fechar },
  })
  try {
    const token = canal.registrar(B)
    const ligado = ligados[B]![0]!
    expect((await usar(token, 'fechar', { chat: ligado.nome })).isError).toBe(true)
    liberados.add(B)
    expect((await usar(token, 'fechar', { chat: 'Quadro' })).isError).toBe(true)
    expect(fechar).not.toHaveBeenCalled()
    expect((await usar(token, 'fechar', { chat: ligado.nome })).content[0].text).toBe('Fechado.')
    expect(fechar).toHaveBeenCalledExactlyOnceWith(B, ligado.id)
  } finally {
    await canal.fechar()
    canal = antigo
    await rm(outra, { recursive: true, force: true })
  }
})

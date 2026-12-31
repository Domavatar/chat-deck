// Faz o papel do claude no E2E: mesmos argumentos, hooks, conversa em JSONL e ferramentas MCP.
// Pedidos: "demora N" segura a resposta N ms; "usa enviar <chat> <texto>" chama a ferramenta; "chama <ferramenta> <json>" usa qualquer uma; "perde o aviso" cala o UserPromptSubmit seguinte; "/clear" troca a sessão.
// Um pedido na linha de comando é respondido logo que o chat abre.
// Com "-p", responde o uso do plano e sai. Com "auth status", diz que há conta e sai.
// "pergunta N" pede permissão e, depois de um "s", roda uma ferramenta por N ms.
// "link <endereço>" escreve um link com o texto "abre-aqui".
// "tamanho" responde as colunas e linhas do terminal.
// Com o arquivo "inicio-lento" na pasta de teste, o SessionStart demora.
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const args = process.argv.slice(2)
const valor = (nome) => {
  const junto = args.find((a) => a.startsWith(`${nome}=`))
  return junto ? junto.slice(nome.length + 1) : args[args.indexOf(nome) + 1]
}
const tem = (nome) => args.some((a) => a === nome || a.startsWith(`${nome}=`))
if (tem('-p')) {
  console.log(JSON.stringify({ is_error: false, result: 'Current session: 24% used · resets Dec 29, 1:20pm (X)\nCurrent week (all models): 5% used · resets Jan 2, 2027, 8pm (X)' }))
  process.exit(0)
}
if (args[0] === 'auth' && args[1] === 'status') {
  console.log(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', email: 'teste@example.com' }, null, 2))
  process.exit(0)
}
const pasta = join(process.env.CENTRAL_TESTE, 'claude', 'projects', 'teste')
mkdirSync(pasta, { recursive: true })
let sessao = tem('--resume') ? valor('--resume') : valor('--session-id')
const arquivo = () => join(pasta, `${sessao}.jsonl`)
const conversa = () => (existsSync(arquivo()) ? readFileSync(arquivo(), 'utf8') : '')
if (tem('--resume') && !conversa().includes('"type":"user"')) {
  console.log('No conversation found')
  process.exit(1)
}
const { hooks } = JSON.parse(readFileSync(valor('--settings'), 'utf8'))
const mcp = JSON.parse(readFileSync(valor('--mcp-config'), 'utf8')).mcpServers.central
const sessoes = join(process.env.CENTRAL_TESTE, 'claude', 'sessions')
mkdirSync(sessoes, { recursive: true })
const situacao = (status) => writeFileSync(join(sessoes, `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: sessao, status }))
situacao('idle')
const troca = (texto) => texto.replace(/\$\{?CENTRAL_TOKEN\}?/g, process.env.CENTRAL_TOKEN)
const cabecalhos = (h) => Object.fromEntries(Object.entries(h.headers ?? {}).map(([k, v]) => [k, troca(v)]))

async function hook(nome, dados = {}) {
  const corpo = JSON.stringify({ hook_event_name: nome, session_id: sessao, transcript_path: arquivo(), cwd: process.cwd(), ...dados })
  let contexto = ''
  for (const h of (hooks[nome] ?? []).flatMap((g) => g.hooks)) {
    if (h.type === 'http') {
      const lida = await fetch(h.url, { method: 'POST', headers: { 'content-type': 'application/json', ...cabecalhos(h) }, body: corpo })
        .then((r) => r.json())
        .catch(() => undefined)
      contexto += lida?.hookSpecificOutput?.additionalContext ?? ''
    } else spawnSync(h.command, h.args ?? [], { input: corpo })
  }
  return contexto
}
const grava = (type, texto) =>
  appendFileSync(arquivo(), JSON.stringify({ type, sessionId: sessao, cwd: process.cwd(), message: { role: type, content: [{ type: 'text', text: texto }] } }) + '\n')
const chama = (method, params) =>
  fetch(mcp.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...cabecalhos(mcp) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  }).then((r) => r.json())

let surdo = false
let interrompe = () => undefined
let aprova = null
async function responde(texto) {
  situacao('busy')
  const contexto = surdo ? '' : await hook('UserPromptSubmit', { prompt: texto })
  surdo = texto === 'perde o aviso'
  grava('user', texto)
  const demora = /^demora (\d+)/.exec(texto)
  if (demora) {
    const parou = await new Promise((r) => {
      interrompe = () => r(true)
      setTimeout(() => r(false), Number(demora[1]))
    })
    // Como o Claude: interromper não dispara hook nenhum.
    if (parou) return situacao('idle')
  }
  const pergunta = /^pergunta (\d+)/.exec(texto)
  if (pergunta) {
    await hook('PreToolUse', { tool_name: 'Bash' })
    await hook('PermissionRequest', { tool_name: 'Bash' })
    situacao('waiting')
    await new Promise((r) => (aprova = r))
    aprova = null
    // Como o Claude: a aprovação só aparece no hook quando a ferramenta termina.
    situacao('busy')
    await new Promise((r) => setTimeout(r, Number(pergunta[1])))
    await hook('PostToolUse', { tool_name: 'Bash' })
  }
  const usa = /^usa enviar (\S+) (.+)$/.exec(texto)
  let resposta = `ouvi: ${(contexto || texto).trim().split(/[\r\n]/).at(-1)}`
  if (texto.startsWith('link ')) resposta = `\x1b]8;;${texto.slice(5)}\x1b\\abre-aqui\x1b]8;;\x1b\\`
  if (texto === 'tamanho') resposta = `${process.stdout.columns}x${process.stdout.rows}`
  if (usa) resposta = JSON.stringify((await chama('tools/call', { name: 'enviar', arguments: { chat: usa[1], texto: usa[2] } })).result)
  const outra = /^chama (\S+) (.+)$/.exec(texto)
  if (outra) resposta = JSON.stringify((await chama('tools/call', { name: outra[1], arguments: JSON.parse(outra[2]) })).result)
  grava('assistant', resposta)
  console.log(resposta)
  situacao('idle')
  await hook('Stop', { last_assistant_message: resposta })
}

process.stdin.setRawMode?.(true)
process.stdin.setEncoding('utf8')
let linha = ''
const lento = existsSync(join(process.env.CENTRAL_TESTE, 'inicio-lento')) ? 35_000 : 0
const primeiro = args.length > 2 && !args.at(-1).startsWith('-') ? args.at(-1) : ''
let fila = new Promise((r) => setTimeout(r, lento))
  .then(() => hook('SessionStart', { source: tem('--resume') ? 'resume' : 'startup' }))
  .then(() => console.log(`pronto ${sessao}`))
  .then(() => primeiro && responde(primeiro))
process.stdin.on('data', (dados) => {
  if (dados === '\x1b') return interrompe()
  if (aprova && dados === 's') return aprova()
  // eslint-disable-next-line no-control-regex
  for (const parte of dados.replace(/\x1b\[20[01]~/g, '').split(/(\r)/)) {
    if (parte !== '\r') {
      linha += parte
      continue
    }
    const pedido = linha
    linha = ''
    if (!pedido) continue
    fila = fila.then(async () => {
      if (pedido !== '/clear') return responde(pedido)
      await hook('SessionEnd', { reason: 'clear' })
      sessao = randomUUID()
      appendFileSync(arquivo(), JSON.stringify({ type: 'custom-title', sessionId: sessao }) + '\n')
      situacao('idle')
      await hook('SessionStart', { source: 'clear' })
      console.log(`limpo ${sessao}`)
    })
  }
})

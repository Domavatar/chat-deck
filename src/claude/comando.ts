import { statSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import type { Card } from '../nucleo/contratos'
import { BONS_HABITOS } from '../nucleo/habitos'
import { RecusaDoCanal } from './canal'
import { NO_MAC } from './sistema'

const FERRAMENTAS = ['mcp__central__listar', 'mcp__central__ler', 'mcp__central__enviar']
const FERRAMENTAS_DA_EQUIPE = ['mcp__central__criar', 'mcp__central__ligar', 'mcp__central__fechar']

/** Marcas de outra sessão do Claude, do nodeterm e do Electron. As demais CLAUDE_CODE_* são configuração da pessoa. */
const FORA_DO_AMBIENTE = new Set([
  'CLAUDECODE',
  'CLAUDE_PID',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_CHILD_NOTES_DIR',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'CLAUDE_CODE_SESSION_ATTENDED',
  'CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS',
  'ELECTRON_RUN_AS_NODE',
])

export function acharClaude(env: NodeJS.ProcessEnv = process.env): string {
  const pastas = (env.PATH ?? env.Path ?? '').split(NO_MAC ? ':' : ';').map((pasta) => pasta.replaceAll('"', '').trim())
  const casa = NO_MAC ? env.HOME : env.USERPROFILE
  if (casa) pastas.unshift(join(casa, '.local', 'bin'))
  const achado = pastas
    .filter((pasta) => isAbsolute(pasta))
    .map((pasta) => join(pasta, NO_MAC ? 'claude' : 'claude.exe'))
    .find((caminho) => statSync(caminho, { throwIfNoEntry: false })?.isFile())
  if (!achado) {
    throw new RecusaDoCanal(`Couldn’t find ${NO_MAC ? 'claude' : 'claude.exe'}. Install Claude Code and try again.`)
  }
  return achado
}

export interface PedidoDeArgumentos {
  card: Card
  sessaoId: string
  retomar: boolean
  arquivoDeConfiguracao: string
  arquivoMcp: string
  habitos?: boolean
  mensagem?: string
}

export function argumentosDoClaude(pedido: PedidoDeArgumentos): string[] {
  const { card, sessaoId, retomar, arquivoDeConfiguracao, arquivoMcp, habitos, mensagem } = pedido
  // Com --opcao=valor, um valor que começa com '-' não vira opção e as opções de vários valores não engolem a mensagem.
  const argumentos = [
    retomar ? '--resume' : '--session-id',
    sessaoId,
    `--name=${card.nome}`,
    ...(card.modelo ? [`--model=${card.modelo}`] : []),
    `--permission-mode=${card.modoPermissao}`,
    `--settings=${arquivoDeConfiguracao}`,
    `--mcp-config=${arquivoMcp}`,
    // O Claude grava as instruções na primeira mensagem e as repete ao retomar. Sem gravar, ligar e desligar vale também para conversa antiga.
    ...(habitos ? [`--append-system-prompt=${BONS_HABITOS.join('\n')}`, '--system-prompt-snapshot=off'] : []),
    // A pessoa já autorizou no card; sem isto o terminal perguntaria de novo a cada uso.
    `--allowedTools=${[...FERRAMENTAS, ...(card.podeCriarChats ? FERRAMENTAS_DA_EQUIPE : [])].join(',')}`,
  ]
  // O espaço impede que '-x' seja lido como opção e que uma palavra só, como 'mcp' ou 'update', seja lida como subcomando.
  if (mensagem) argumentos.push(/^(-|[a-z-]+$)/i.test(mensagem) ? ` ${mensagem}` : mensagem)
  return argumentos
}

export function ambienteDoClaude(env: NodeJS.ProcessEnv, token: string): Record<string, string> {
  // O Windows não distingue Path de PATH: fica a última, que é a de quem alterou o ambiente herdado.
  const porNome = new Map<string, [string, string]>()
  for (const [chave, valor] of Object.entries(env)) {
    const nome = chave.toUpperCase()
    if (valor === undefined || nome.startsWith('NODETERM_') || FORA_DO_AMBIENTE.has(nome)) continue
    porNome.set(nome, [chave, valor])
  }
  porNome.set('CENTRAL_TOKEN', ['CENTRAL_TOKEN', token])
  return Object.fromEntries(porNome.values())
}

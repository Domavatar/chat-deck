import { expect, it } from 'vitest'
import type { Atividade, Card, EventoDeHook } from './contratos'
import { atividadeDepoisDe, deveDormir, excedeuLimite, linhaDaMensagem, pessoaMexeu, podeEntregar, quemAcordar, textoDaMensagem } from './regras'

const evento = (hook_event_name: EventoDeHook['hook_event_name'], resto: Partial<EventoDeHook> = {}): EventoDeHook => ({
  hook_event_name,
  session_id: 's',
  ...resto,
})

it('segue os hooks', () => {
  const casos: [Atividade, EventoDeHook, Atividade][] = [
    ['parado', evento('UserPromptSubmit'), 'trabalhando'],
    ['trabalhando', evento('PreToolUse', { tool_name: 'AskUserQuestion' }), 'precisa_de_voce'],
    ['precisa_de_voce', evento('PostToolUse'), 'trabalhando'],
    ['trabalhando', evento('Notification', { notification_type: 'permission_prompt' }), 'precisa_de_voce'],
    ['trabalhando', evento('SessionStart', { source: 'compact' }), 'trabalhando'],
    ['trabalhando', evento('SessionStart', { source: 'clear' }), 'parado'],
    ['trabalhando', evento('SubagentStop'), 'trabalhando'],
    ['trabalhando', evento('SessionEnd'), 'trabalhando'],
    ['trabalhando', evento('PreToolUse', { tool_name: 'ExitPlanMode' }), 'precisa_de_voce'],
    ['parado', evento('PreToolUse', { tool_name: 'Bash' }), 'trabalhando'],
    ['trabalhando', evento('PermissionRequest'), 'precisa_de_voce'],
    ['trabalhando', evento('Notification', { notification_type: 'idle_prompt' }), 'parado'],
    ['trabalhando', evento('Notification', { notification_type: 'auth_success' }), 'trabalhando'],
    ['trabalhando', evento('Stop'), 'parado'],
    ['trabalhando', evento('StopFailure'), 'falhou'],
  ]
  for (const [atual, hook, depois] of casos) expect(atividadeDepoisDe(atual, hook)).toBe(depois)
})

it('só dorme quem está parado há tempo e sem nada pendente', () => {
  const chat = {
    atividade: 'parado' as Atividade,
    paradoDesde: 0,
    agora: 30 * 60_000,
    minutosParaDormir: 30,
    sempreAcordado: false,
    subagentes: 0,
    terminalAberto: false,
    temRascunho: false,
    mensagensEsperando: 0,
  }
  expect(deveDormir(chat)).toBe(true)
  const impedimentos = [
    { atividade: 'precisa_de_voce' as const },
    { agora: chat.agora - 1 },
    { sempreAcordado: true },
    { subagentes: 1 },
    { terminalAberto: true },
    { temRascunho: true },
    { mensagensEsperando: 1 },
  ]
  for (const impedimento of impedimentos) expect(deveDormir({ ...chat, ...impedimento })).toBe(false)
})

it('acorda os não pausados na ordem dos cards', () => {
  const card = (id: string, ordem: number, pausado = false) => ({ id, ordem, pausado }) as Card
  expect(quemAcordar([card('c', 2), card('b', 1, true), card('a', 0)]).map(({ id }) => id)).toEqual(['a', 'c'])
})

it('só entrega a chat livre e sem rascunho', () => {
  expect(podeEntregar({ atividade: 'interrompido', temRascunho: false })).toBe(true)
  expect(podeEntregar({ atividade: 'parado', temRascunho: true })).toBe(false)
  expect(podeEntregar({ atividade: 'trabalhando', temRascunho: false })).toBe(false)
})

it('barra a vigésima primeira mensagem do par em dez minutos', () => {
  const envios = Array<number>(20).fill(1000)
  expect(excedeuLimite(envios.slice(1), 1000)).toBe(false)
  expect(excedeuLimite(envios, 1000)).toBe(true)
  expect(excedeuLimite(envios, 1000 + 10 * 60_000)).toBe(false)
})

it('tira ESC e outros controles do nome e do texto', () => {
  const texto = textoDaMensagem(
    { id: 'm1', origem: 'c1', destino: 'c2', texto: 'a\u001b[201~b\r\n\tc\u009b', estado: 'entregando', tentativas: 1, criadaEm: 0 },
    'chat\u001b\u0007',
  )
  expect(texto).toContain('a[201~b\n\tc')
  expect(texto).toContain('"chat"')
  expect(texto).toContain('m1')
  expect(texto).not.toMatch(/(?![\n\t])\p{Cc}/u)
})

it('separa a tecla da pessoa do que o terminal manda sozinho', () => {
  for (const sozinho of ['\x1b[I', '\x1b[O', '\x1b[<35;10;5M', '\x1b[M !!', '\x1b[?62;22c', '\x1b[12;40R', '\x1b]11;rgb:00/00/00\x07']) {
    expect(pessoaMexeu(sozinho), JSON.stringify(sozinho)).toBe(false)
  }
  for (const tecla of ['a', '\r', '\x1b', '\x1b[A', '\x7f', '\x1b[I\r']) expect(pessoaMexeu(tecla), JSON.stringify(tecla)).toBe(true)
})

it('a linha que aparece no terminal traz só quem mandou', () => {
  expect(linhaDaMensagem('m1', 'chat\u001b[201~')).toBe('[Mensagem m1 do chat "chat[201~"]')
})

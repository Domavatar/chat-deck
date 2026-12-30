import type { Ajudas } from '../nucleo/contratos'

export const AJUDAS: { id: keyof Ajudas; nome: string; semEla: string }[] = [
  { id: 'preparar', nome: 'Prepare this project', semEla: 'Off: hides the button and the menu item. Files stay.' },
  { id: 'habitos', nome: 'Good habits', semEla: 'Off: new chats open without these instructions. Changes only reach chats opened afterwards.' },
  { id: 'comecos', nome: 'Starting points', semEla: 'Off: New chat asks only for the name.' },
  { id: 'abertura', nome: 'Setup guide', semEla: 'Off: with no projects, shows the simple first screen.' },
  { id: 'dicas', nome: 'Tips', semEla: 'Off: no tips appear.' },
]

export const todasAsAjudas = (ligadas: boolean): Ajudas => ({ preparar: ligadas, habitos: ligadas, comecos: ligadas, abertura: ligadas, dicas: ligadas })

export interface Comeco {
  nome: string
  dica: string
  /** `inicio` abre a linha do pedido que leva a resposta. Só a primeira é obrigatória. */
  perguntas: { pergunta: string; inicio: string }[]
  instrucao: string
}

const PLANO = 'Look at the project first. Then show me a short plan in simple words and wait for my OK.'
const PARA_QUEM = { pergunta: 'Who is it for?', inicio: 'Who it’s for' }
const QUANDO_PRONTO = { pergunta: 'How will you know it’s done?', inicio: 'It’s done when' }

export const EQUIPE: Comeco = {
  nome: 'Plan with a team',
  dica: 'several chats share the work',
  perguntas: [{ pergunta: 'What do you want to get done?', inicio: 'I want to get this done' }, PARA_QUEM, QUANDO_PRONTO],
  instrucao: `${PLANO} Split it into parts, and write the first message for each chat so I can open them myself.`,
}
const INSTRUCAO_DA_EQUIPE_QUE_ABRE = `${PLANO} After my OK, open one chat for each part, with short names, send each one its task, and tell me when everything is ready and tested.`

export const COMECOS: Comeco[] = [
  {
    nome: 'Build something',
    dica: 'make something new',
    perguntas: [{ pergunta: 'What do you want to build?', inicio: 'I want to build' }, PARA_QUEM, QUANDO_PRONTO],
    instrucao: `${PLANO} Test it before you say it’s done, and tell me how to see it.`,
  },
  {
    nome: 'Fix a problem',
    dica: 'something is not working',
    perguntas: [
      { pergunta: 'What is going wrong?', inicio: 'Something is wrong' },
      { pergunta: 'When does it happen?', inicio: 'It happens' },
      { pergunta: 'How will you know it’s fixed?', inicio: 'It’s fixed when' },
    ],
    instrucao: 'Find the cause first and explain it in simple words. Then fix only that, test it, and tell me how to check.',
  },
  {
    nome: 'Understand this project',
    dica: 'ask what it does and how',
    perguntas: [
      { pergunta: 'What do you want to understand?', inicio: 'I want to understand' },
      { pergunta: 'What do you already know?', inicio: 'What I already know' },
    ],
    instrucao: 'Explain it in simple words, with one example from this project. Don’t change any files.',
  },
  EQUIPE,
]

/** A resposta vazia tira a linha dela. */
export function montarPedido(comeco: Comeco, respostas: string[], podeCriarChats: boolean): string {
  const linhas = comeco.perguntas.flatMap(({ inicio }, i) => {
    const resposta = (respostas[i] ?? '').trim()
    return resposta ? [`${inicio}: ${resposta}${/[.!?]$/.test(resposta) ? '' : '.'}`] : []
  })
  return [...linhas, '', comeco === EQUIPE && podeCriarChats ? INSTRUCAO_DA_EQUIPE_QUE_ABRE : comeco.instrucao].join('\n')
}

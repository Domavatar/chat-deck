import type { Ajudas, CardNaTela, Dica } from '../nucleo/contratos'
import { ehAntigo, mesmaPasta } from '../nucleo/regras'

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

/** O chat de preparo de um projeto é o que tem este nome. */
export const PREPARO = 'Preparation'
export const PEDIDO_DE_PREPARO =
  'Prepare this project. Look at the folder first. Then ask me up to 4 short questions, one at a time, in simple words. After that, show me and create two files: CLAUDE.md, with the rules of this project, and STATE.md, with where the work stopped. CLAUDE.md must say to read STATE.md at the start and update it at the end. If a file already exists, never remove or replace what is there: suggest additions and ask me first. Change nothing else.'

export interface DicaNaTela {
  dica: Dica
  texto: string
}

export const DICA_DE_PARAR: DicaNaTela = { dica: 'parar', texto: 'Want Claude to stop? Click the terminal and press Esc. The conversation stays.' }

/** As dicas que cabem no que acabou de mudar. `antes` nulo é a abertura da janela: só conta quem já espera a pessoa. */
export function dicasDoMomento(antes: Map<string, CardNaTela> | null, cards: CardNaTela[], focado: string | null): DicaNaTela[] {
  return cards.flatMap((card): DicaNaTela[] => {
    const era = antes?.get(card.id)
    if (card.atividade === 'precisa_de_voce' && era?.atividade !== 'precisa_de_voce') return [{ dica: 'precisa', texto: 'When a chat says “Needs you”, click it and answer in the terminal.' }]
    if (card.terminou && !era?.terminou) return [{ dica: 'terminou', texto: `${card.nome} finished while you were away. Click it to read the reply.` }]
    if (!antes) return []
    if (era && !ehAntigo(era) && card.atividade === 'dormindo') return [{ dica: 'dormiu', texto: `${card.nome} is asleep to save memory. Find it in Old chats: it continues where it stopped.` }]
    if (card.id === focado && card.conversaLonga && card.atividade === 'parado' && (!era?.conversaLonga || era.atividade === 'trabalhando')) {
      return [{ dica: 'longa', texto: 'This conversation is long. Ask Claude to save a summary, then start a new chat.' }]
    }
    const abriu = !ehAntigo(card) && (!era || ehAntigo(era))
    const par = abriu && cards.find((outro) => outro.id !== card.id && !ehAntigo(outro) && mesmaPasta(outro.pasta, card.pasta) && !card.ligadoA.includes(outro.id) && outro.nome !== PREPARO)
    return par && card.nome !== PREPARO ? [{ dica: 'ligar', texto: `${par.nome} and ${card.nome} can work together. Click “Link to...” in one of them.` }] : []
  })
}

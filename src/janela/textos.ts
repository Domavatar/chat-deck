import type { Atividade, CardNaTela } from '../nucleo/contratos'
import { nomeDaPasta } from '../nucleo/regras'

export const MAXIMO_DE_TERMINAIS = 4

export type Estado = Atividade | 'terminou'

export const ESTADOS: Record<Estado, string> = {
  iniciando: 'Starting',
  trabalhando: 'Working',
  precisa_de_voce: 'Needs you',
  parado: 'Idle',
  terminou: 'Finished',
  interrompido: 'Interrupted',
  dormindo: 'Asleep',
  pausado: 'Paused',
  falhou: 'Failed',
}

export const MODOS: Record<CardNaTela['modoPermissao'], string> = {
  default: 'Ask before acting',
  acceptEdits: 'Accept edits',
  plan: 'Plan only',
  auto: 'Automatic',
}

export const estadoDe = (card: CardNaTela): Estado => (card.terminou && card.atividade === 'parado' ? 'terminou' : card.atividade)

export function agrupar(cards: CardNaTela[]): [string, CardNaTela[]][] {
  const grupos = new Map<string, CardNaTela[]>()
  for (const card of [...cards].sort((a, b) => a.ordem - b.ordem)) {
    const projeto = nomeDaPasta(card.pasta)
    grupos.set(projeto, [...(grupos.get(projeto) ?? []), card])
  }
  return [...grupos]
}

/** O chat que o projeto abre sozinho: quem chama a pessoa, quem terminou sem ela ver, quem já roda e, por fim, um que dorme. O pausado pode estar aberto em outro programa. */
export function quemAbrir(cards: CardNaTela[]): CardNaTela | undefined {
  const ordem: Atividade[] = ['precisa_de_voce', 'trabalhando', 'interrompido', 'parado', 'iniciando', 'dormindo']
  const vez = (card: CardNaTela) => (estadoDe(card) === 'terminou' ? 0.5 : ordem.indexOf(card.atividade))
  return cards.filter((card) => ordem.includes(card.atividade)).sort((a, b) => vez(a) - vez(b) || a.ordem - b.ordem)[0]
}

/** Quem terminou sem a pessoa ver continua contando depois de dormir. */
const terminouSemVer = (card: CardNaTela) => card.terminou === true && (card.atividade === 'parado' || card.atividade === 'dormindo')

/** O que os sinais de um projeto contam. */
export function andamento(cards: CardNaTela[]) {
  const quantos = (vale: (card: CardNaTela) => boolean) => cards.filter(vale).length
  return {
    chamam: quantos((card) => card.atividade === 'precisa_de_voce'),
    rodando: quantos((card) => card.atividade === 'trabalhando'),
    terminaram: quantos(terminouSemVer),
  }
}

export const precisam = (quantos: number) => (quantos === 0 ? '' : quantos === 1 ? '1 needs you' : `${quantos} need you`)

export const quantosChats = (quantos: number) => (quantos === 1 ? '1 chat' : `${quantos} chats`)

/** O nome do projeto para quem não vê as bolas. */
export function nomeComAndamento(nome: string, { chamam, rodando, terminaram }: ReturnType<typeof andamento>): string {
  return [nome, precisam(chamam), rodando && `${rodando} working`, terminaram && `${terminaram} finished`].filter(Boolean).join(', ')
}

/** Duas letras por projeto; a sigla repetida ganha um número. */
export function siglas(nomes: string[]): string[] {
  const vezes = new Map<string, number>()
  return nomes.map((nome) => {
    const [primeira = [], segunda] = (nome.match(/[\p{L}\p{N}]+/gu) ?? [nome]).map((palavra) => [...palavra])
    const sigla = `${primeira[0] ?? ''}${segunda?.[0] ?? primeira[1] ?? ''}`.toUpperCase()
    const vez = (vezes.get(sigla) ?? 0) + 1
    vezes.set(sigla, vez)
    return vez === 1 ? sigla : `${sigla}${vez}`
  })
}

const horaDe = (data: Date) => data.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

export function quandoRenova(renovaEm: number | null, agora = new Date()): string {
  if (renovaEm === null) return ''
  const data = new Date(renovaEm)
  if (data.toDateString() === agora.toDateString()) return `resets at ${horaDe(data)}`
  return `resets ${data.toLocaleDateString('en-US', { weekday: 'short' })} at ${horaDe(data)}`
}

export function quandoAbriu(abertoEm: number | null | undefined, agora = new Date()): string {
  if (!abertoEm) return ''
  const data = new Date(abertoEm)
  if (data.toDateString() === agora.toDateString()) return `today, ${horaDe(data)}`
  const ontem = new Date(agora)
  ontem.setDate(agora.getDate() - 1)
  if (data.toDateString() === ontem.toDateString()) return 'yesterday'
  const ano = data.getFullYear() === agora.getFullYear() ? {} : ({ year: 'numeric' } as const)
  return data.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...ano })
}

/** À direita de um chat antigo: o que o distingue dos outros e quando a pessoa o abriu. */
export function detalheDoAntigo(card: CardNaTela, agora = new Date()): string {
  const marca = card.atividade === 'pausado' ? ESTADOS.pausado : terminouSemVer(card) ? ESTADOS.terminou : ''
  return [marca, quandoAbriu(card.abertoEm, agora)].filter(Boolean).join(', ')
}

export function textoEsperando(quantas: number): string {
  if (quantas === 0) return ''
  return quantas === 1 ? '1 message waiting' : `${quantas} messages waiting`
}

export function textoImportados(quantos: number): string {
  if (quantos === 0) return 'No new chats to import.'
  return `${quantosChats(quantos)} imported.`
}

/** O Electron embrulha o erro do principal em "Error invoking remote method 'x': Error: ...". */
export function textoDoErro(erro: unknown): string {
  const texto = erro instanceof Error ? erro.message : String(erro)
  return texto.replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, '')
}

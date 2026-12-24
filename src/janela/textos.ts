import type { Atividade, CardNaTela } from '../nucleo/contratos'

export const MAXIMO_DE_TERMINAIS = 4

export const ESTADOS: Record<Atividade, string> = {
  iniciando: 'Iniciando',
  trabalhando: 'Trabalhando',
  precisa_de_voce: 'Precisa de você',
  parado: 'Parado',
  interrompido: 'Interrompido',
  dormindo: 'Dormindo',
  pausado: 'Pausado',
  falhou: 'Falhou',
}

export const MODOS: Record<CardNaTela['modoPermissao'], string> = {
  default: 'Perguntar antes de agir',
  acceptEdits: 'Aceitar edições',
  plan: 'Só planejar',
  auto: 'Automático',
}

export function nomeDaPasta(pasta: string): string {
  return pasta.split(/[\\/]/).filter(Boolean).at(-1) ?? pasta
}

export function agrupar(cards: CardNaTela[]): [string, CardNaTela[]][] {
  const grupos = new Map<string, CardNaTela[]>()
  for (const card of [...cards].sort((a, b) => a.ordem - b.ordem)) {
    const projeto = nomeDaPasta(card.pasta)
    grupos.set(projeto, [...(grupos.get(projeto) ?? []), card])
  }
  return [...grupos]
}

export function chamadoDoTopo(cards: CardNaTela[]): string {
  const quantos = cards.filter((card) => card.atividade === 'precisa_de_voce').length
  if (quantos === 0) return ''
  return quantos === 1 ? '1 chat precisa de você' : `${quantos} chats precisam de você`
}

export function textoEsperando(quantas: number): string {
  if (quantas === 0) return ''
  return quantas === 1 ? '1 mensagem esperando' : `${quantas} mensagens esperando`
}

export function textoImportados(quantos: number): string {
  if (quantos === 0) return 'Nenhum chat novo para importar.'
  return quantos === 1 ? '1 chat importado.' : `${quantos} chats importados.`
}

/** O Electron embrulha o erro do principal em "Error invoking remote method 'x': Error: ...". */
export function textoDoErro(erro: unknown): string {
  const texto = erro instanceof Error ? erro.message : String(erro)
  return texto.replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, '')
}

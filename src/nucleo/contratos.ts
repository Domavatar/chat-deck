import { z } from 'zod'

export const MODOS_DE_PERMISSAO = ['default', 'acceptEdits', 'plan', 'auto'] as const
export type ModoDePermissao = (typeof MODOS_DE_PERMISSAO)[number]

// O nome vai na linha de comando do Claude, e um caractere nulo cortaria o que vem depois, como o modo de permissão.
const nome = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .refine((texto) => !/\p{Cc}/u.test(texto))
const pasta = z.string().min(3).max(260)
const modelo = z.string().regex(/^[A-Za-z0-9._[\]-]{1,64}$/)

export const idSchema = z.uuid()

export const novoCardSchema = z.strictObject({
  nome,
  pasta,
  modelo: modelo.nullable().default(null),
  modoPermissao: z.enum(MODOS_DE_PERMISSAO).default('auto'),
  /** Conversa que já existe no Claude; sem ela, o card nasce com uma conversa nova. */
  sessaoId: idSchema.nullable().default(null),
})
export type NovoCard = z.infer<typeof novoCardSchema>

export const mudancaDeCardSchema = z
  .strictObject({
    nome,
    modelo: modelo.nullable(),
    modoPermissao: z.enum(MODOS_DE_PERMISSAO),
    pausado: z.boolean(),
    sempreAcordado: z.boolean(),
    podeCriarChats: z.boolean(),
    ordem: z.number().int().min(0),
  })
  .partial()
export type MudancaDeCard = z.infer<typeof mudancaDeCardSchema>

export interface Card {
  id: string
  nome: string
  pasta: string
  modelo: string | null
  modoPermissao: (typeof MODOS_DE_PERMISSAO)[number]
  pausado: boolean
  sempreAcordado: boolean
  /** O Claude deste card pode criar chats e se ligar a outros da mesma pasta. Só a janela muda isto. */
  podeCriarChats?: boolean
  ordem: number
  /** Quando a pessoa abriu o terminal pela última vez. */
  abertoEm?: number | null
  /** Dormiu por tempo ou a pedido da pessoa. Fechar o app ou uma queda não marca: quem estava aberto volta aberto. */
  dormindo?: boolean
  /** A sessão atual do Claude. Muda no /clear; o id do card nunca muda. */
  sessaoId: string | null
  /** Caminho do JSONL da conversa, informado pelos hooks. */
  transcricao: string | null
  /** Verdadeiro entre o pedido e o fim da resposta. Verdadeiro ao subir quer dizer que a queda interrompeu. */
  emTurno: boolean
}

/** Não tem direção: o par é guardado com o menor id em `a`. */
export interface Ligacao {
  a: string
  b: string
}

export type EstadoDaMensagem = 'pendente' | 'entregando' | 'entregue' | 'falhou'

export interface Mensagem {
  id: string
  origem: string
  destino: string
  texto: string
  estado: EstadoDaMensagem
  tentativas: number
  criadaEm: number
}

export type Atividade =
  | 'iniciando'
  | 'trabalhando'
  | 'precisa_de_voce'
  | 'parado'
  | 'interrompido'
  | 'dormindo'
  | 'pausado'
  | 'falhou'

export interface CardNaTela extends Card {
  atividade: Atividade
  ultimaFrase: string
  ligadoA: string[]
  mensagensEsperando: number
  /** Respondeu com o terminal fora da tela, e a pessoa ainda não abriu para ver. */
  terminou?: boolean
}

/** Por nome de projeto. Quem não aparece aqui tem a aba aberta, com o nome da pasta, depois das que têm posição. */
const abasSchema = z.record(z.string().min(1).max(260), z.strictObject({ nome: nome.optional(), fechada: z.boolean().optional(), posicao: z.number().int().min(0).optional() }))
export type Abas = z.infer<typeof abasSchema>

interface JanelaDeUso {
  porcento: number
  renovaEm: number | null
}

/** Quanto do plano do Claude já foi gasto, na janela de 5 horas e na semana. */
export interface Uso {
  sessao: JanelaDeUso
  semana: JanelaDeUso
  lidoEm: number
}

export interface EstadoDaTela {
  cards: CardNaTela[]
  uso?: Uso | null
  /** Versão nova do app, pronta para instalar. */
  atualizacao?: string | null
  abas?: Abas
  iniciaComWindows: boolean
  minutosParaDormir: number
}

export const configSchema = z
  .strictObject({ iniciaComWindows: z.boolean(), minutosParaDormir: z.number().int().min(5).max(1440), abas: abasSchema })
  .partial()
export type Config = z.infer<typeof configSchema>

export const eventoDeHookSchema = z.object({
  hook_event_name: z.enum([
    'SessionStart',
    'SessionEnd',
    'UserPromptSubmit',
    'PreToolUse',
    'PostToolUse',
    'PermissionRequest',
    'Notification',
    'Stop',
    'StopFailure',
    'SubagentStart',
    'SubagentStop',
  ]),
  session_id: idSchema,
  transcript_path: z.string().max(1000).optional(),
  source: z.string().max(40).optional(),
  notification_type: z.string().max(60).optional(),
  tool_name: z.string().max(200).optional(),
  prompt: z.string().optional(),
  last_assistant_message: z.string().optional(),
  /** Subagentes e comandos que continuam depois do fim da resposta. */
  background_tasks: z.array(z.unknown()).optional(),
})
export type EventoDeHook = z.infer<typeof eventoDeHookSchema>

/** O que a janela pode pedir ao processo principal. O preload expõe isto em `window.central`. */
export interface Central {
  estado(): Promise<EstadoDaTela>
  aoMudar(ouvinte: (estado: EstadoDaTela) => void): () => void
  criarCard(novo: NovoCard): Promise<string>
  mudarCard(id: string, mudanca: MudancaDeCard): Promise<void>
  /** `comConversa` apaga também o arquivo da conversa no Claude, e não tem volta. */
  apagarCard(id: string, comConversa?: boolean): Promise<void>
  ligar(a: string, b: string): Promise<void>
  desligar(a: string, b: string): Promise<void>
  acordar(id: string): Promise<void>
  dormir(id: string): Promise<void>
  /** Devolve o histórico da tela e passa a receber a saída nova daquele card. */
  abrirTerminal(id: string, colunas: number, linhas: number): Promise<string>
  fecharTerminal(id: string): Promise<void>
  escrever(id: string, dados: string): void
  redimensionar(id: string, colunas: number, linhas: number): void
  aoReceberSaida(ouvinte: (id: string, dados: string) => void): () => void
  escolherPasta(): Promise<string | null>
  configurar(config: Config): Promise<void>
  /** Traz os chats do nodeterm que ainda não estão aqui e devolve quantos vieram. */
  importarDoNodeterm(): Promise<number>
  /** Abre o instalador da versão nova e fecha o app. */
  atualizar?(): Promise<void>
}

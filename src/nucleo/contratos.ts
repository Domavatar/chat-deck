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
  podeCriarChats: z.boolean().optional(),
  /** Vai ao Claude assim que o chat abre. O caractere nulo cortaria a linha de comando. */
  primeiroPedido: z.string().trim().min(1).max(4000).refine((texto) => !texto.includes('\0')).optional(),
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
  /** A conversa já ocupa boa parte do espaço do Claude. Só serve à dica. */
  conversaLonga?: boolean
}

/** Por nome de projeto. Quem não aparece aqui tem a aba aberta, com o nome da pasta, depois das que têm posição. */
const abasSchema = z.record(z.string().min(1).max(260), z.strictObject({ nome: nome.optional(), fechada: z.boolean().optional(), posicao: z.number().int().min(0).optional(), semPreparo: z.boolean().optional() }))
export type Abas = z.infer<typeof abasSchema>

/** As ajudas para quem começa. Cada uma se desliga em Settings. */
const ajudasSchema = z.strictObject({ preparar: z.boolean(), habitos: z.boolean(), comecos: z.boolean(), abertura: z.boolean(), dicas: z.boolean() })
export type Ajudas = z.infer<typeof ajudasSchema>

export const DICAS = ['precisa', 'dormiu', 'ligar', 'longa', 'terminou', 'parar'] as const
export type Dica = (typeof DICAS)[number]

export const CORES = ['blue', 'gray', 'lime', 'purple', 'orange', 'pink'] as const
export type Cor = (typeof CORES)[number]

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
  /** Sem isto, todas desligadas. */
  ajudas?: Ajudas
  dicasVistas?: Dica[]
  cor?: Cor
  iniciaComWindows: boolean
  minutosParaDormir: number
}

export const configSchema = z
  .strictObject({
    iniciaComWindows: z.boolean(),
    minutosParaDormir: z.number().int().min(5).max(1440),
    abas: abasSchema,
    ajudas: ajudasSchema,
    dicasVistas: z.array(z.enum(DICAS)).max(DICAS.length),
    cor: z.enum(CORES),
  })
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

/** Uma conversa do Claude Code achada neste computador, de qualquer programa, que ainda não está no app. */
export interface ConversaAchada {
  sessaoId: string
  /** O título gravado ou, sem ele, o começo do primeiro pedido. */
  titulo: string
  semTitulo: boolean
  pasta: string
  ultimaAtividade: number
  /** Aberta em outro programa: não pode vir agora. */
  aberta: boolean
}

export interface ConversasAchadas {
  conversas: ConversaAchada[]
  /** Ficaram de fora porque a pasta delas não existe mais ou não está gravada. */
  semPasta: number
}

export interface SituacaoDoClaude {
  instalado: boolean
  /** `null`: não deu para conferir. */
  conectado: boolean | null
}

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
  listarConversas(): Promise<ConversasAchadas>
  /** Entram pausadas, sem abrir o Claude. `ficaram`: as que foram abertas em outro programa ou sumiram nesse meio-tempo. */
  importarConversas(ids: string[]): Promise<{ vieram: number; ficaram: number }>
  /** Quais arquivos de preparo já existem na pasta de um chat. */
  conferirPreparo(id: string): Promise<{ regras: boolean; estado: boolean }>
  conferirClaude(): Promise<SituacaoDoClaude>
  /** O próprio Claude Code abre o navegador; o app não vê a senha. */
  entrarNaConta(): Promise<void>
  /** Abre o instalador da versão nova e fecha o app. */
  atualizar?(): Promise<void>
}

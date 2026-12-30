import { randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { basename, isAbsolute, join, relative } from 'node:path'
import { abrirCanal, RecusaDoCanal, type Canal, type PedidoDeChat } from '../claude/canal'
import { ambienteDoClaude, argumentosDoClaude } from '../claude/comando'
import { contaConectada, entrar } from '../claude/conta'
import { acharConversas } from '../claude/conversas'
import { abertaEmOutroClaude, sessaoOciosa, statusDaSessao } from '../claude/importacao'
import { abrirTerminal, type Terminal } from '../claude/terminal'
import { acharTranscricao, apagarConversa, consumoDaConversa, fraseDe, lerConversa, pastaDaConversa, temConversa, ultimaFrase } from '../claude/transcricao'
import { lerUso } from '../claude/uso'
import type { Banco } from '../dados/banco'
import { novoCardSchema, type Atividade, type Card, type CardNaTela, type Config, type ConversasAchadas, type EstadoDaTela, type EventoDeHook, type MudancaDeCard, type NovoCard, type SituacaoDoClaude, type Uso } from '../nucleo/contratos'
import { atividadeDepoisDe, deveDormir, ehLonga, excedeuLimite, linhaDaMensagem, maisAberto, mesmaPasta, nomeDaPasta, pessoaMexeu, podeEntregar, quemAcordar, textoDaMensagem } from '../nucleo/regras'
import { juntarSaida, type SaidaJunta } from './saida'

const CONFIRMA_ENTREGA_MS = 20_000
/** Com a CPU cheia, o console do Windows já levou 31 s para passar 400 caracteres; colar de novo antes disso duplicaria. */
const DESISTE_DA_ENTREGA_MS = 90_000
const REFORCOS = 2
const ESPERA_INICIO_MS = 20_000
/** A caixa de texto do Claude aparece um pouco depois do SessionStart. */
const ASSENTA_MS = 2_500
const INICIOS_JUNTOS = 2
const MAXIMO_DE_CRIADOS = 8
/** Reabrir a janela em seguida não precisa de outra leitura do uso. */
const USO_VALE_MS = 60_000
/** O Claude da subida anterior pode levar alguns segundos para sair. */
const ESPERA_SESSAO_MS = 10_000
/** Como linhaDaMensagem começa. */
const ID_DA_MENSAGEM = /\[Mensagem ([0-9a-f-]{36}) /g

interface Vivo {
  terminal: Terminal | null
  atividade: Atividade
  frase: string
  paradoDesde: number
  iniciadoEm: number
  subagentes: number
  emSegundoPlano: number
  /** A pessoa tocou no teclado depois do último envio: pode haver menu aberto ou texto na caixa. */
  mexido: boolean
  /** A pergunta já apareceu na tela; antes disso o Claude ainda diz que trabalha. */
  perguntou: boolean
  /** Quem chama a pessoa é o app, e não uma pergunta do Claude: estar ocioso não quer dizer que ela respondeu. */
  avisoDoApp: boolean
  /** Terminou uma resposta que a pessoa ainda não viu. */
  terminou: boolean
  conversaLonga: boolean
  apagando: boolean
  naTela: boolean
  saida: SaidaJunta | null
  tamanho: [colunas: number, linhas: number]
  parar: (() => void) | null
  entrega: { id: string; desde: number; reforcos: number } | null
  inicio: Promise<void> | null
  fim: Promise<void> | null
}

export interface OpcoesDaCentral {
  banco: Banco
  executavel: string
  /** Argumentos antes dos do Claude; só o E2E usa, para rodar um Claude de mentira. */
  prefixo?: string[]
  ambiente: NodeJS.ProcessEnv
  /** O `ambiente` ainda está sendo completado: nenhum Claude abre antes. */
  ambientePronto?: Promise<void>
  pastaDeArquivos: string
  pastaDoClaude: string
  aoMudar(estado: EstadoDaTela): void
  aoReceberSaida(cardId: string, dados: string): void
  avisar(card: Card): void
}

const espera = (ms: number) => new Promise<void>((pronto) => setTimeout(pronto, ms))

export class CentralDeChats {
  private readonly vivos = new Map<string, Vivo>()
  private readonly envios = new Map<string, number[]>()
  private canal!: Canal
  private relogio: NodeJS.Timeout | null = null
  private vigia: NodeJS.Timeout | null = null
  private uso: Uso | null = null
  private atualizacao: string | null = null
  private leituraDoUso: AbortController | null = null
  private entrada: AbortController | null = null
  private avisoMarcado = false
  private fechando = false
  private encerramento: Promise<void> | null = null

  constructor(private readonly o: OpcoesDaCentral) {}

  async iniciar(): Promise<void> {
    const { banco } = this.o
    this.canal = await abrirCanal({
      pastaDeArquivos: this.o.pastaDeArquivos,
      aoEvento: (id, evento) => this.recebeEvento(id, evento),
      listar: (id) => banco.ligadosDe(id).map((outro) => this.resumo(outro)),
      ler: (_id, alvo, quantas) => this.lerCard(alvo, quantas),
      enviar: (id, alvo, texto) => this.enviar(id, alvo, texto),
      equipe: {
        permitida: (id) => this.card(id).podeCriarChats === true,
        naoLigados: (id) => this.naoLigados(id),
        criar: (id, pedido) => this.criarPara(id, pedido),
        ligar: (id, alvo) => this.ligarPara(id, alvo),
        fechar: (id, alvo) => this.fecharPara(id, alvo),
      },
    })
    // O sistema pode desligar enquanto o canal abre, e o banco já fechou.
    if (this.fechando) return
    banco.recuperar()
    void this.lerFrases()
    this.relogio = setInterval(() => this.passada(), 5_000)
    this.vigia = setInterval(() => this.confereSessoes(), 2_000)
    const fila = quemAcordar(banco.listarCards(), banco.mensagensEsperando())
    // Senão quem espera a vez apareceria entre os antigos até abrir.
    for (const { id } of fila) this.vivo(id).atividade = 'iniciando'
    this.mudou()
    await Promise.all(
      Array.from({ length: INICIOS_JUNTOS }, async () => {
        for (let card = fila.shift(); card && !this.fechando; card = fila.shift()) {
          // A fila é de quando o app subiu; a pessoa pode ter apagado, pausado ou posto o card para dormir desde então.
          const agora = banco.obterCard(card.id)
          if (!agora) continue
          if (quemAcordar([agora], banco.mensagensEsperando()).length === 0) {
            // O motivo de acordar pode ter sumido, como a mensagem de um chat desligado.
            await this.dormir(card.id)
            continue
          }
          await this.acordar(card.id).catch(() => undefined)
          await this.esperaInicio(card.id)
        }
      }),
    )
  }

  /** Em segundo plano: ler todas as conversas atrasava em segundos o primeiro chat da subida. */
  private async lerFrases(): Promise<void> {
    for (const { id, transcricao } of this.o.banco.listarCards()) {
      if (!transcricao) continue
      const frase = await ultimaFrase(transcricao).catch(() => '')
      if (this.fechando) return
      // A pessoa pode ter apagado o card durante a leitura.
      if (!frase || !this.o.banco.obterCard(id)) continue
      const vivo = this.vivo(id)
      // O que já está no card chegou depois da subida, e é mais novo que o arquivo.
      if (vivo.frase) continue
      vivo.frase = frase
      this.mudou()
    }
  }

  /** Os turnos em curso ficam marcados no banco: é assim que a próxima subida sabe o que foi interrompido. */
  encerrar(): Promise<void> {
    return (this.encerramento ??= this.fecharTudo())
  }

  private async fecharTudo(): Promise<void> {
    this.calar()
    await Promise.all([...this.vivos.values()].map((vivo) => vivo.terminal?.encerrar()))
    await this.canal.fechar()
  }

  /** Sem esperar os Claudes: quem chama pode fechar o banco em seguida. */
  largar(): void {
    this.calar()
    void this.canal?.fechar()
  }

  /** O banco fecha logo depois: nada que chegue atrasado pode mais escrever nele. */
  private calar(): void {
    this.fechando = true
    if (this.relogio) clearInterval(this.relogio)
    if (this.vigia) clearInterval(this.vigia)
    this.leituraDoUso?.abort()
    this.entrada?.abort()
    for (const vivo of this.vivos.values()) vivo.parar?.()
  }

  estado(): EstadoDaTela {
    const esperando = this.o.banco.mensagensEsperando()
    const cards = this.o.banco.listarCards().map((card): CardNaTela => {
      const vivo = this.vivo(card.id)
      return {
        ...card,
        atividade: vivo.atividade,
        ultimaFrase: vivo.frase,
        ligadoA: this.o.banco.ligadosDe(card.id),
        mensagensEsperando: esperando.get(card.id) ?? 0,
        terminou: vivo.terminou,
        conversaLonga: vivo.conversaLonga,
      }
    })
    return { cards, uso: this.uso, atualizacao: this.atualizacao, ...this.o.banco.lerConfig() }
  }

  haAtualizacao(versao: string | null): void {
    if (versao === this.atualizacao) return
    this.atualizacao = versao
    this.mudou()
  }

  async atualizarUso(): Promise<void> {
    if (this.fechando || this.leituraDoUso || Date.now() - (this.uso?.lidoEm ?? 0) < USO_VALE_MS) return
    this.leituraDoUso = new AbortController()
    try {
      this.uso = await lerUso({ ...(await this.programa()), sinal: this.leituraDoUso.signal })
      this.mudou()
    } catch {
      // Sem rede ou com a máquina cheia, vale a leitura anterior; a tela diz de quando ela é.
    } finally {
      this.leituraDoUso = null
    }
  }

  async criarCard(novo: NovoCard): Promise<string> {
    const info = await stat(novo.pasta).catch(() => null)
    if (!info?.isDirectory()) throw new RecusaDoCanal('This folder doesn’t exist.')
    const card = this.o.banco.criarCard(novo)
    this.mudou()
    void this.acordar(card.id).catch(() => undefined)
    return card.id
  }

  async mudarCard(id: string, mudanca: MudancaDeCard): Promise<void> {
    this.o.banco.mudarCard(id, mudanca)
    if (mudanca.pausado === true) await this.dormir(id)
    if (mudanca.pausado === false) await this.acordar(id)
    this.mudou()
  }

  async apagarCard(id: string, comConversa = false): Promise<void> {
    const vivo = this.vivo(id)
    vivo.apagando = true
    await this.dormir(id)
    if (comConversa) {
      try {
        await this.apagarConversasDe(id)
      } catch (erro) {
        vivo.apagando = false
        throw erro
      }
    }
    this.vivos.delete(id)
    this.o.banco.apagarCard(id)
    this.mudou()
  }

  private async apagarConversasDe(id: string): Promise<void> {
    const conversas = this.o.banco.conversasDe(id).filter((conversa) => !this.o.banco.conversaDeOutro(conversa, id))
    for (const conversa of conversas) {
      if (await abertaEmOutroClaude(this.o.pastaDoClaude, conversa)) {
        throw new RecusaDoCanal(`The conversation of "${this.card(id).nome}" is open in another program. Close it there and try again.`)
      }
    }
    for (const conversa of conversas) await apagarConversa(conversa, this.o.pastaDoClaude)
  }

  ligar(a: string, b: string): void {
    this.o.banco.ligar(a, b)
    this.mudou()
  }

  desligar(a: string, b: string): void {
    this.o.banco.desligar(a, b)
    this.mudou()
  }

  configurar(config: Config): void {
    this.o.banco.gravarConfig(config)
    this.mudou()
  }

  async acordar(id: string): Promise<void> {
    const vivo = this.vivo(id)
    await vivo.fim
    if (vivo.apagando) throw new RecusaDoCanal('This chat is being deleted.')
    if (vivo.terminal) return
    vivo.inicio ??= this.abrirClaude(id, vivo).finally(() => (vivo.inicio = null))
    return vivo.inicio
  }

  async dormir(id: string): Promise<void> {
    const vivo = this.vivo(id)
    await vivo.inicio?.catch(() => undefined)
    const { pausado } = this.card(id)
    // Antes de encerrar o Claude, para valer também depois de uma queda. Apagar passa por aqui, mas não é dormir.
    if (!vivo.apagando) this.o.banco.marcarDormindo(id, !pausado)
    const { terminal } = vivo
    if (terminal) this.soltaTerminal(id, vivo)
    vivo.atividade = pausado ? 'pausado' : 'dormindo'
    this.mudou()
    if (!terminal) return
    vivo.fim = terminal.encerrar().finally(() => (vivo.fim = null))
    await vivo.fim
  }

  async abrirTerminal(id: string, colunas: number, linhas: number): Promise<string> {
    const vivo = this.vivo(id)
    vivo.tamanho = [colunas, linhas]
    if (this.card(id).pausado) this.o.banco.mudarCard(id, { pausado: false })
    this.o.banco.marcarAberto(id)
    try {
      await this.acordar(id)
    } finally {
      // Só agora: a saída de antes já vai no histórico e chegaria duas vezes.
      vivo.naTela = true
      vivo.terminou = false
      this.mudou()
    }
    // A área pode ter mudado enquanto o Claude abria.
    vivo.terminal?.redimensionar(...vivo.tamanho)
    return vivo.terminal?.historico() ?? ''
  }

  /** O card pode ter sido apagado com o terminal na tela. */
  fecharTerminal(id: string): void {
    const vivo = this.vivos.get(id)
    if (vivo) this.tiraDaTela(vivo)
  }

  /** A janela foi destruída: nenhum terminal está mais na tela. */
  janelaFechou(): void {
    for (const vivo of this.vivos.values()) this.tiraDaTela(vivo)
  }

  private tiraDaTela(vivo: Vivo): void {
    vivo.naTela = false
    vivo.saida?.descartar()
  }

  escrever(id: string, dados: string): void {
    const vivo = this.vivos.get(id)
    if (!vivo?.terminal) return
    if (dados === '\x03') vivo.mexido = false
    else if (pessoaMexeu(dados)) vivo.mexido = true
    vivo.terminal.escrever(dados)
  }

  redimensionar(id: string, colunas: number, linhas: number): void {
    const vivo = this.vivos.get(id)
    if (!vivo) return
    vivo.tamanho = [colunas, linhas]
    vivo.terminal?.redimensionar(colunas, linhas)
  }

  async listarConversas(): Promise<ConversasAchadas> {
    const { conversas, semPasta } = await acharConversas(this.o.pastaDoClaude, (sessaoId) => !this.o.banco.conversaDeAlgum(sessaoId))
    return { conversas: conversas.map(({ conversa }) => conversa), semPasta }
  }

  /** O caminho sai dos nomes que estão no disco: o que veio da janela só escolhe entre eles, e as outras conversas não são lidas. */
  async importarConversas(ids: string[]): Promise<{ vieram: number; ficaram: number }> {
    const { banco, pastaDoClaude } = this.o
    const pedidas = new Set(ids)
    const { conversas } = await acharConversas(pastaDoClaude, (sessaoId) => pedidas.has(sessaoId))
    let vieram = 0
    for (const { conversa, caminho } of conversas) {
      const { sessaoId, titulo, pasta, ultimaAtividade, aberta } = conversa
      if (aberta || this.fechando || banco.conversaDeAlgum(sessaoId)) continue
      const { id } = banco.criarCard(novoCardSchema.parse({ nome: titulo, pasta, sessaoId }))
      banco.mudarCard(id, { pausado: true })
      banco.registrarSessao(id, sessaoId, caminho)
      banco.marcarAberto(id, ultimaAtividade)
      vieram++
    }
    this.mudou()
    return { vieram, ficaram: pedidas.size - vieram }
  }

  async conferirPreparo(id: string): Promise<{ regras: boolean; estado: boolean }> {
    const { pasta } = this.card(id)
    const existe = async (nome: string) => (await stat(join(pasta, nome)).catch(() => null))?.isFile() ?? false
    const [regras, estado] = await Promise.all([existe('CLAUDE.md'), existe('STATE.md')])
    return { regras, estado }
  }

  async conferirClaude(): Promise<SituacaoDoClaude> {
    let programa
    try {
      programa = await this.programa()
    } catch {
      return { instalado: false, conectado: null }
    }
    return { instalado: true, conectado: await contaConectada(programa) }
  }

  /** Pedir de novo recomeça: quem fechou a página do navegador ficaria preso à espera dela. */
  async entrarNaConta(): Promise<void> {
    const programa = await this.programa()
    this.entrada?.abort()
    const entrada = (this.entrada = new AbortController())
    const entrou = await entrar(programa, entrada.signal)
    if (!entrou && !entrada.signal.aborted) throw new RecusaDoCanal('Sign-in didn’t finish. Try again.')
  }

  private async programa() {
    await this.o.ambientePronto
    const { executavel, prefixo = [], pastaDeArquivos: pasta } = this.o
    return { executavel, prefixo, pasta, ambiente: ambienteDoClaude(this.o.ambiente, '') }
  }

  private card(id: string): Card {
    const card = this.o.banco.obterCard(id)
    if (!card) throw new RecusaDoCanal('This chat no longer exists.')
    return card
  }

  /** Um projeto fechado volta à lista: senão a pessoa não veria quem a chama. */
  private chama(card: Card): void {
    const { abas } = this.o.banco.lerConfig()
    const projeto = nomeDaPasta(card.pasta)
    if (abas?.[projeto]?.fechada) this.configurar({ abas: { ...abas, [projeto]: { ...abas[projeto], fechada: false } } })
    this.o.avisar(card)
  }

  private vivo(id: string): Vivo {
    let vivo = this.vivos.get(id)
    if (!vivo) {
      vivo = {
        terminal: null,
        atividade: this.card(id).pausado ? 'pausado' : 'dormindo',
        frase: '',
        paradoDesde: Date.now(),
        iniciadoEm: 0,
        subagentes: 0,
        emSegundoPlano: 0,
        mexido: false,
        perguntou: false,
        avisoDoApp: false,
        terminou: false,
        conversaLonga: false,
        apagando: false,
        naTela: false,
        saida: null,
        tamanho: [120, 35],
        parar: null,
        entrega: null,
        inicio: null,
        fim: null,
      }
      this.vivos.set(id, vivo)
    }
    return vivo
  }

  private async abrirClaude(id: string, vivo: Vivo): Promise<void> {
    vivo.atividade = 'iniciando'
    vivo.iniciadoEm = Date.now()
    this.mudou()
    try {
      await this.o.ambientePronto
      // Já aqui: o chat que falha ao abrir não está dormindo.
      this.o.banco.marcarDormindo(id, false)
      const card = this.card(id)
      let sessaoId = card.sessaoId ?? randomUUID()
      const limite = Date.now() + ESPERA_SESSAO_MS
      while (card.sessaoId && (await abertaEmOutroClaude(this.o.pastaDoClaude, sessaoId))) {
        if (Date.now() < limite && !this.fechando) {
          await espera(500)
          continue
        }
        throw new RecusaDoCanal('This conversation is already open in another program. Close it there and try again.')
      }
      let transcricao = await acharTranscricao(sessaoId, this.o.pastaDoClaude, card.transcricao)
      if (transcricao && !(await temConversa(transcricao))) {
        // Depois de um /clear o arquivo existe sem mensagem nenhuma, e o Claude se recusa a retomá-lo.
        transcricao = null
        sessaoId = randomUUID()
      }
      if (this.fechando) return
      this.o.banco.registrarSessao(id, sessaoId, transcricao)
      // Com conversa, o pedido já entrou, mesmo que o aviso dele tenha se perdido.
      if (transcricao) this.o.banco.esquecerPrimeiroPedido(id)
      const terminal = abrirTerminal({
        executavel: this.o.executavel,
        argumentos: [
          ...(this.o.prefixo ?? []),
          ...argumentosDoClaude({
            card,
            sessaoId,
            retomar: transcricao !== null,
            arquivoDeConfiguracao: this.canal.arquivoDeConfiguracao,
            arquivoMcp: this.canal.arquivoMcp,
            habitos: this.o.banco.lerConfig().ajudas.habitos,
            mensagem: this.o.banco.primeiroPedido(id),
          }),
        ],
        pasta: card.pasta,
        ambiente: ambienteDoClaude(this.o.ambiente, this.canal.registrar(id)),
        colunas: vivo.tamanho[0],
        linhas: vivo.tamanho[1],
      })
      vivo.terminal = terminal
      vivo.subagentes = 0
      vivo.emSegundoPlano = 0
      vivo.mexido = false
      const saida = juntarSaida((dados) => this.o.aoReceberSaida(id, dados))
      vivo.saida = saida
      const pararSaida = terminal.aoReceber((dados) => {
        if (vivo.naTela) saida.receber(dados)
      })
      const pararFim = terminal.aoEncerrar((codigo) => {
        this.soltaTerminal(id, vivo)
        vivo.atividade = codigo === 0 ? 'dormindo' : 'falhou'
        if (codigo !== 0) vivo.frase = `Claude closed with an error (code ${codigo}).`
        this.mudou()
      })
      vivo.parar = () => {
        pararSaida()
        pararFim()
        saida.soltar()
      }
    } catch (erro) {
      vivo.atividade = 'falhou'
      vivo.frase = erro instanceof RecusaDoCanal ? erro.message : 'Couldn’t open Claude in this folder.'
      this.mudou()
      throw erro
    }
  }

  private soltaTerminal(id: string, vivo: Vivo): void {
    vivo.parar?.()
    vivo.parar = null
    vivo.terminal = null
    this.canal.revogar(id)
    this.devolveEntrega(id, vivo)
  }

  private async chegou(cardId: string, mensagem: string): Promise<boolean> {
    const caminho = this.card(cardId).transcricao
    return caminho !== null && (await lerConversa(caminho, 50).catch(() => '')).includes(mensagem)
  }

  private confirma(id: string, vivo: Vivo, mensagem: string): void {
    this.o.banco.confirmarMensagem(mensagem, id)
    if (vivo.entrega?.id === mensagem) vivo.entrega = null
  }

  /** Sem o aviso do Claude, só a linha entrou, e o texto não: a mensagem volta à fila. */
  private async confereEntrega(id: string, vivo: Vivo, entrega: { id: string; desde: number }): Promise<void> {
    const chegou = await this.chegou(id, entrega.id)
    if (vivo.entrega !== entrega || this.fechando) return
    if (chegou || Date.now() - entrega.desde > DESISTE_DA_ENTREGA_MS) this.devolveEntrega(id, vivo)
    this.mudou()
  }

  private devolveEntrega(id: string, vivo: Vivo): void {
    const { entrega } = vivo
    vivo.entrega = null
    if (!entrega || !this.o.banco.devolverMensagem(entrega.id)) return
    vivo.atividade = 'precisa_de_voce'
    vivo.avisoDoApp = true
    vivo.frase = 'A message from another chat didn’t get in. Send something here to try it again.'
    this.chama(this.card(id))
  }

  /** O token do card está no ambiente do Claude: um script dele não pode apontar o card para a conversa de outro. */
  private sessaoValida(id: string, evento: EventoDeHook): boolean {
    if (this.o.banco.listarCards().some((card) => card.id !== id && card.sessaoId === evento.session_id)) return false
    if (evento.transcript_path === undefined) return true
    const dentro = relative(join(this.o.pastaDoClaude, 'projects'), evento.transcript_path)
    return !dentro.startsWith('..') && !isAbsolute(dentro) && basename(dentro) === `${evento.session_id}.jsonl`
  }

  private async esperaInicio(id: string): Promise<void> {
    const limite = Date.now() + ESPERA_INICIO_MS
    while (this.vivos.get(id)?.atividade === 'iniciando' && Date.now() < limite && !this.fechando) await espera(200)
  }

  private recebeEvento(id: string, evento: EventoDeHook): string | void {
    const { banco } = this.o
    const vivo = this.vivos.get(id)
    if (this.fechando || !vivo?.terminal || !banco.obterCard(id) || !this.sessaoValida(id, evento)) return
    const interrompido = this.card(id).emTurno && evento.hook_event_name === 'SessionStart' && evento.source !== 'compact'
    // O SessionEnd do /clear ainda traz a sessão antiga.
    if (evento.hook_event_name !== 'SessionEnd') banco.registrarSessao(id, evento.session_id, evento.transcript_path ?? null)

    const contexto: string[] = []
    const antes = vivo.atividade
    vivo.atividade = interrompido ? 'interrompido' : atividadeDepoisDe(antes, evento)
    // A permissão pedida por um subagente continua na tela depois que a resposta principal termina.
    if (evento.hook_event_name === 'Stop' && antes === 'precisa_de_voce' && vivo.subagentes > 0) vivo.atividade = antes
    switch (evento.hook_event_name) {
      case 'UserPromptSubmit':
        banco.marcarTurno(id, true)
        banco.esquecerPrimeiroPedido(id)
        vivo.terminou = false
        banco.tentarFalhasDeNovo(id)
        vivo.mexido = false
        // Vale mesmo atrasada, com a mensagem já devolvida à fila: senão ela chegaria duas vezes.
        for (const [, mensagem] of evento.prompt?.matchAll(ID_DA_MENSAGEM) ?? []) {
          const guardada = banco.mensagemPara(mensagem!, id)
          if (!guardada) continue
          this.confirma(id, vivo, guardada.id)
          contexto.push(textoDaMensagem(guardada, this.nomeDe(guardada.origem)))
        }
        break
      case 'SessionStart':
        banco.tentarFalhasDeNovo(id)
        // A frase era o aviso de que o Claude não começava.
        if (antes === 'precisa_de_voce') vivo.frase = ''
        vivo.mexido = false
        void this.medeConversa(id, vivo)
        break
      case 'Stop':
      case 'StopFailure':
        if (evento.last_assistant_message) vivo.frase = fraseDe(evento.last_assistant_message)
        vivo.emSegundoPlano = evento.background_tasks?.length ?? 0
        vivo.terminou = !vivo.naTela
        banco.marcarTurno(id, false)
        void this.medeConversa(id, vivo)
        break
      case 'SubagentStart':
        vivo.subagentes++
        break
      case 'SubagentStop':
        vivo.subagentes = Math.max(0, vivo.subagentes - 1)
        if (!vivo.subagentes && antes === 'precisa_de_voce' && !this.card(id).emTurno) vivo.atividade = 'parado'
        break
    }
    if (vivo.atividade === 'parado' || vivo.atividade === 'interrompido' || vivo.atividade === 'falhou') banco.marcarTurno(id, false)
    if (vivo.atividade !== antes) {
      vivo.paradoDesde = Date.now()
      vivo.perguntou = false
      vivo.avisoDoApp = false
      if (vivo.atividade === 'precisa_de_voce') this.chama(this.card(id))
      if (podeEntregar({ atividade: vivo.atividade, temRascunho: false })) setTimeout(() => this.entregar(id), ASSENTA_MS)
    }
    this.mudou()
    return contexto.join('\n\n')
  }

  private async medeConversa(id: string, vivo: Vivo): Promise<void> {
    const { transcricao } = this.card(id)
    const longa = transcricao !== null && ehLonga(await consumoDaConversa(transcricao).catch(() => 0))
    // Um /clear durante a leitura troca a conversa.
    if (this.fechando || this.o.banco.obterCard(id)?.transcricao !== transcricao || vivo.conversaLonga === longa) return
    vivo.conversaLonga = longa
    this.mudou()
  }

  private async lerCard(id: string, quantas: number): Promise<string> {
    const { transcricao } = this.card(id)
    if (!transcricao) throw new RecusaDoCanal('Esse chat ainda não tem conversa.')
    return lerConversa(transcricao, quantas)
  }

  private resumo(id: string) {
    return { id, nome: this.card(id).nome, atividade: this.vivo(id).atividade }
  }

  private naoLigados(id: string) {
    const { pasta } = this.card(id)
    const fora = [id, ...this.o.banco.ligadosDe(id)]
    return this.o.banco
      .listarCards()
      .filter((card) => !fora.includes(card.id) && mesmaPasta(card.pasta, pasta))
      .map((card) => this.resumo(card.id))
  }

  /** Pedido de um Claude, e não da pessoa: pasta, modelo e modo de permissão são os do card que pediu. */
  private async criarPara(id: string, { nome, conversa, mensagem }: PedidoDeChat): Promise<string> {
    const { banco, pastaDoClaude } = this.o
    const sessaoId = conversa?.toLowerCase() ?? null
    let aberta = false
    if (sessaoId) {
      const transcricao = await acharTranscricao(sessaoId, pastaDoClaude)
      const pasta = transcricao && (await pastaDaConversa(transcricao))
      if (!pasta || !mesmaPasta(pasta, this.card(id).pasta)) throw new RecusaDoCanal('Não há conversa salva com esse id nesta pasta.')
      aberta = await abertaEmOutroClaude(pastaDoClaude, sessaoId)
    }
    // Daqui em diante nada espera: dois pedidos juntos não passam do teto nem repetem a conversa.
    const { pasta, modelo, modoPermissao, sessaoId: minha } = this.aindaPode(id)
    if (sessaoId && (sessaoId === minha || banco.conversaDeOutro(sessaoId, id))) throw new RecusaDoCanal('Essa conversa já está em outro card. Use `ligar`.')
    if (aberta) throw new RecusaDoCanal('Essa conversa está aberta em outro programa. A pessoa precisa fechá-la lá.')
    if (banco.quantosCriou(id) >= MAXIMO_DE_CRIADOS) throw new RecusaDoCanal(`Este chat já criou ${MAXIMO_DE_CRIADOS} chats, que é o limite. A pessoa pode apagar algum.`)
    const card = banco.criarCard({ nome, pasta, modelo, modoPermissao, sessaoId }, id)
    banco.ligar(id, card.id)
    if (mensagem) this.enviar(id, card.id, mensagem)
    this.mudou()
    void this.acordar(card.id).catch(() => undefined)
    return card.id
  }

  /** A pessoa pode ter tirado a permissão, ou apagado o card, enquanto o pedido esperava o disco. */
  private aindaPode(id: string): Card {
    const card = this.card(id)
    if (!card.podeCriarChats || this.vivo(id).apagando) throw new RecusaDoCanal('A pessoa tirou a permissão deste chat.')
    return card
  }

  private async ligarPara(id: string, alvo: string): Promise<string> {
    const { nome, pausado, sessaoId, modoPermissao } = this.card(alvo)
    // Senão um chat que só planeja mandaria outro agir por ele.
    if (maisAberto(modoPermissao, this.card(id).modoPermissao)) {
      throw new RecusaDoCanal('Esse chat tem um modo de permissão mais aberto que o deste. Só a pessoa pode ligar os dois.')
    }
    if (pausado && sessaoId && (await abertaEmOutroClaude(this.o.pastaDoClaude, sessaoId))) {
      throw new RecusaDoCanal('A conversa desse chat está aberta em outro programa. A pessoa precisa fechá-la lá.')
    }
    this.aindaPode(id)
    this.ligar(id, alvo)
    if (pausado) void this.mudarCard(alvo, { pausado: false }).catch(() => undefined)
    return `Ligado a ${JSON.stringify(nome)}.`
  }

  /** Pausa, e não dorme: dormindo, ele voltaria na próxima mensagem ou subida do app. */
  private async fecharPara(id: string, alvo: string): Promise<string> {
    const { nome, pasta } = this.card(alvo)
    const vivo = this.vivo(alvo)
    if (!mesmaPasta(pasta, this.aindaPode(id).pasta)) throw new RecusaDoCanal('Esse chat é de outra pasta. Só a pessoa pode fechá-lo.')
    if (vivo.atividade === 'precisa_de_voce') throw new RecusaDoCanal('Esse chat espera uma resposta da pessoa. Só ela pode fechá-lo.')
    const ocupado = vivo.atividade === 'trabalhando' || vivo.atividade === 'iniciando' || vivo.subagentes + vivo.emSegundoPlano > 0
    if (ocupado || this.o.banco.mensagensEsperando().get(alvo)) {
      throw new RecusaDoCanal('Esse chat ainda trabalha ou tem mensagem para receber. Feche depois que ele terminar.')
    }
    if (vivo.mexido || vivo.terminal?.temRascunho()) throw new RecusaDoCanal('A pessoa está escrevendo nesse chat. Só ela pode fechá-lo.')
    await this.mudarCard(alvo, { pausado: true })
    return `${JSON.stringify(nome)} foi fechado. A pessoa o reabre pelo card.`
  }

  private enviar(origem: string, destino: string, texto: string): string {
    const par = [origem, destino].sort().join()
    const agora = Date.now()
    const envios = this.envios.get(par) ?? []
    if (excedeuLimite(envios, agora)) throw new RecusaDoCanal('Mensagens demais entre estes dois chats. Espere alguns minutos ou fale com a pessoa.')
    const mensagem = this.o.banco.guardarMensagem(origem, destino, texto)
    this.envios.set(par, [...envios.slice(-50), agora])
    setImmediate(() => this.entregar(destino))
    this.mudou()
    return mensagem.id
  }

  private entregar(id: string): void {
    if (this.fechando) return
    const vivo = this.vivos.get(id)
    if (!vivo || !this.o.banco.obterCard(id) || vivo.apagando || vivo.entrega || !this.o.banco.mensagensEsperando().get(id)) return
    if (!vivo.terminal) {
      // O que ainda espera a vez na subida passa na frente.
      if (vivo.atividade === 'dormindo' || vivo.atividade === 'iniciando') void this.acordar(id).catch(() => undefined)
      return
    }
    if (Date.now() - vivo.paradoDesde < ASSENTA_MS - 100) return
    if (vivo.subagentes > 0 || !this.caixaLivre(vivo)) return
    const mensagem = this.o.banco.proximaMensagem(id)
    if (!mensagem) return
    vivo.entrega = { id: mensagem.id, desde: Date.now(), reforcos: 0 }
    // Se o terminal fechar no meio, soltaTerminal já devolveu a mensagem à fila.
    vivo.terminal.colar(linhaDaMensagem(mensagem.id, this.nomeDe(mensagem.origem))).catch(() => undefined)
    this.mudou()
  }

  private nomeDe(id: string): string {
    return this.o.banco.obterCard(id)?.nome ?? 'chat apagado'
  }

  /** Nada da pessoa na frente do Enter do app: nem pergunta, nem menu, nem texto. */
  private caixaLivre(vivo: Vivo): boolean {
    return podeEntregar({ atividade: vivo.atividade, temRascunho: vivo.mexido || (vivo.terminal?.temRascunho() ?? false) })
  }

  private async confereInterrupcao(id: string, vivo: Vivo, terminal: Terminal): Promise<void> {
    const { atividade, paradoDesde } = vivo
    const ociosa = await sessaoOciosa(this.o.pastaDoClaude, terminal.pid)
    if (!ociosa || this.fechando || vivo.terminal !== terminal || vivo.atividade !== atividade || vivo.paradoDesde !== paradoDesde) return
    vivo.atividade = this.card(id).emTurno ? 'interrompido' : 'parado'
    vivo.paradoDesde = Date.now()
    this.o.banco.marcarTurno(id, false)
    this.mudou()
  }

  /** Ninguém avisa que a pessoa respondeu: sem isto o card chamaria até a ferramenta terminar. */
  private async conferePergunta(id: string, vivo: Vivo, terminal: Terminal): Promise<void> {
    const { atividade, paradoDesde } = vivo
    const status = await statusDaSessao(this.o.pastaDoClaude, terminal.pid)
    if (this.fechando || vivo.terminal !== terminal || vivo.atividade !== atividade || vivo.paradoDesde !== paradoDesde) return
    if (atividade === 'trabalhando') {
      // Com duas perguntas na fila, a segunda aparece depois de a primeira ser respondida, e sem aviso novo.
      if (status !== 'waiting') return
      vivo.atividade = 'precisa_de_voce'
      vivo.paradoDesde = Date.now()
      vivo.perguntou = true
      vivo.avisoDoApp = false
      this.chama(this.card(id))
      return this.mudou()
    }
    if (status === 'waiting') vivo.perguntou = true
    if (status !== 'busy' || !vivo.perguntou) return
    vivo.atividade = 'trabalhando'
    vivo.paradoDesde = Date.now()
    vivo.perguntou = false
    this.mudou()
  }

  private confereSessoes(): void {
    for (const [id, vivo] of this.vivos) {
      if (!vivo.terminal) continue
      const pergunta = vivo.atividade === 'precisa_de_voce' && !vivo.avisoDoApp
      // Logo depois da resposta o arquivo ainda diz `waiting`.
      const trabalha = vivo.atividade === 'trabalhando' && Date.now() - vivo.paradoDesde > 3_000
      if (pergunta || trabalha) void this.conferePergunta(id, vivo, vivo.terminal)
      // A pergunta de um subagente continua na tela com a resposta principal terminada.
      const emAberto = vivo.atividade === 'trabalhando' || (pergunta && vivo.perguntou && !vivo.subagentes) || (vivo.atividade === 'precisa_de_voce' && vivo.mexido)
      if (emAberto && Date.now() - vivo.paradoDesde > 5_000) void this.confereInterrupcao(id, vivo, vivo.terminal)
    }
  }

  private passada(): void {
    const agora = Date.now()
    const { minutosParaDormir } = this.o.banco.lerConfig()
    const esperando = this.o.banco.mensagensEsperando()
    for (const card of this.o.banco.listarCards()) {
      const vivo = this.vivo(card.id)
      if (vivo.atividade === 'iniciando' && vivo.terminal && agora - vivo.iniciadoEm > ESPERA_INICIO_MS) {
        vivo.atividade = 'precisa_de_voce'
        vivo.avisoDoApp = true
        vivo.frase = 'Claude is waiting for an answer before it starts. Open the terminal.'
        this.chama(card)
        this.mudou()
      }
      if (vivo.entrega && agora - vivo.entrega.desde > CONFIRMA_ENTREGA_MS) void this.confereEntrega(card.id, vivo, vivo.entrega)
      // O Claude às vezes toma o Enter logo depois de uma colagem como parte dela.
      else if (vivo.entrega && agora - vivo.entrega.desde > 4_000 && vivo.entrega.reforcos < REFORCOS && this.caixaLivre(vivo)) {
        vivo.entrega.reforcos++
        vivo.terminal?.escrever('\r')
      }
      this.entregar(card.id)
      const dorme = deveDormir({
        atividade: vivo.atividade,
        paradoDesde: vivo.paradoDesde,
        agora,
        minutosParaDormir,
        sempreAcordado: card.sempreAcordado,
        subagentes: vivo.subagentes + vivo.emSegundoPlano,
        terminalAberto: vivo.naTela,
        temRascunho: vivo.terminal?.temRascunho() ?? false,
        // Uma tecla esquecida seguraria a fila para sempre; dormir limpa a caixa, e a mensagem acorda o chat.
        mensagensEsperando: vivo.mexido ? 0 : (esperando.get(card.id) ?? 0),
      })
      if (dorme) void this.dormir(card.id).catch(() => undefined)
    }
  }

  /** Junta as mudanças de um mesmo instante em um aviso só: uma ferramenta gera vários eventos seguidos. */
  private mudou(): void {
    if (this.avisoMarcado || this.fechando) return
    this.avisoMarcado = true
    setTimeout(() => {
      this.avisoMarcado = false
      if (!this.fechando) this.o.aoMudar(this.estado())
    }, 50)
  }
}

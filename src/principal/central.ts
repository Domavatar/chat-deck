import { randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { abrirCanal, RecusaDoCanal, type Canal } from '../claude/canal'
import { ambienteDoClaude, argumentosDoClaude } from '../claude/comando'
import { lerChatsDoNodeterm, sessoesAbertas } from '../claude/importacao'
import { abrirTerminal, type Terminal } from '../claude/terminal'
import { acharTranscricao, lerConversa, ultimaFrase } from '../claude/transcricao'
import type { Banco } from '../dados/banco'
import type { Atividade, Card, CardNaTela, Config, EstadoDaTela, EventoDeHook, MudancaDeCard, NovoCard } from '../nucleo/contratos'
import { atividadeDepoisDe, deveDormir, excedeuLimite, podeEntregar, quemAcordar, textoDaMensagem } from '../nucleo/regras'

const CONFIRMA_ENTREGA_MS = 20_000
const ESPERA_INICIO_MS = 20_000
/** A caixa de texto do Claude aparece um pouco depois do SessionStart. */
const ASSENTA_MS = 2_500
const INICIOS_JUNTOS = 2
/** Como textoDaMensagem começa. */
const ID_DA_MENSAGEM = /\[Mensagem ([0-9a-f-]{36}) /g

interface Vivo {
  terminal: Terminal | null
  atividade: Atividade
  frase: string
  paradoDesde: number
  iniciadoEm: number
  subagentes: number
  naTela: boolean
  tamanho: [colunas: number, linhas: number]
  parar: (() => void) | null
  entrega: { id: string; desde: number } | null
  inicio: Promise<void> | null
}

export interface OpcoesDaCentral {
  banco: Banco
  executavel: string
  /** Argumentos antes dos do Claude; só o E2E usa, para rodar um Claude de mentira. */
  prefixo?: string[]
  ambiente: NodeJS.ProcessEnv
  pastaDeArquivos: string
  pastaDoClaude: string
  pastaAppData: string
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
  private avisoMarcado = false
  private fechando = false

  constructor(private readonly o: OpcoesDaCentral) {}

  async iniciar(): Promise<void> {
    const { banco } = this.o
    this.canal = await abrirCanal({
      pastaDeArquivos: this.o.pastaDeArquivos,
      aoEvento: (id, evento) => this.recebeEvento(id, evento),
      listar: (id) => banco.ligadosDe(id).map((outro) => ({ id: outro, nome: this.card(outro).nome, atividade: this.vivo(outro).atividade })),
      ler: (_id, alvo, quantas) => this.lerCard(alvo, quantas),
      enviar: (id, alvo, texto) => this.enviar(id, alvo, texto),
    })
    banco.recuperar()
    for (const card of banco.listarCards()) {
      const vivo = this.vivo(card.id)
      if (card.transcricao) vivo.frase = await ultimaFrase(card.transcricao).catch(() => '')
    }
    this.relogio = setInterval(() => this.passada(), 5_000)
    this.mudou()
    const fila = quemAcordar(banco.listarCards())
    await Promise.all(
      Array.from({ length: INICIOS_JUNTOS }, async () => {
        for (let card = fila.shift(); card && !this.fechando; card = fila.shift()) {
          await this.acordar(card.id).catch(() => undefined)
          await this.esperaInicio(card.id)
        }
      }),
    )
  }

  /** Os turnos em curso ficam marcados no banco: é assim que a próxima subida sabe o que foi interrompido. */
  async encerrar(): Promise<void> {
    if (this.fechando) return
    this.fechando = true
    if (this.relogio) clearInterval(this.relogio)
    await Promise.all(
      [...this.vivos.values()].map((vivo) => {
        // O banco fecha logo depois: um aviso de saída atrasado não pode mais escrever nele.
        vivo.parar?.()
        return vivo.terminal?.encerrar()
      }),
    )
    await this.canal.fechar()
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
      }
    })
    return { cards, ...this.o.banco.lerConfig() }
  }

  async criarCard(novo: NovoCard): Promise<string> {
    const info = await stat(novo.pasta).catch(() => null)
    if (!info?.isDirectory()) throw new RecusaDoCanal('Essa pasta não existe.')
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

  async apagarCard(id: string): Promise<void> {
    await this.dormir(id)
    this.vivos.delete(id)
    this.o.banco.apagarCard(id)
    this.mudou()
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

  acordar(id: string): Promise<void> {
    const vivo = this.vivo(id)
    if (vivo.terminal) return Promise.resolve()
    vivo.inicio ??= this.abrirClaude(id, vivo).finally(() => (vivo.inicio = null))
    return vivo.inicio
  }

  async dormir(id: string): Promise<void> {
    const vivo = this.vivo(id)
    await vivo.inicio?.catch(() => undefined)
    if (!vivo.terminal) {
      vivo.atividade = this.card(id).pausado ? 'pausado' : 'dormindo'
      return this.mudou()
    }
    const terminal = vivo.terminal
    this.soltaTerminal(id, vivo)
    vivo.atividade = this.card(id).pausado ? 'pausado' : 'dormindo'
    this.mudou()
    await terminal.encerrar()
  }

  async abrirTerminal(id: string, colunas: number, linhas: number): Promise<string> {
    const vivo = this.vivo(id)
    vivo.tamanho = [colunas, linhas]
    if (this.card(id).pausado) this.o.banco.mudarCard(id, { pausado: false })
    try {
      await this.acordar(id)
    } finally {
      // Só agora: a saída de antes já vai no histórico e chegaria duas vezes.
      vivo.naTela = true
    }
    vivo.terminal?.redimensionar(colunas, linhas)
    return vivo.terminal?.historico() ?? ''
  }

  /** O card pode ter sido apagado com o terminal na tela. */
  fecharTerminal(id: string): void {
    const vivo = this.vivos.get(id)
    if (vivo) vivo.naTela = false
  }

  /** A janela foi destruída: nenhum terminal está mais na tela. */
  janelaFechou(): void {
    for (const vivo of this.vivos.values()) vivo.naTela = false
  }

  escrever(id: string, dados: string): void {
    this.vivos.get(id)?.terminal?.escrever(dados)
  }

  redimensionar(id: string, colunas: number, linhas: number): void {
    const vivo = this.vivos.get(id)
    if (!vivo) return
    vivo.tamanho = [colunas, linhas]
    vivo.terminal?.redimensionar(colunas, linhas)
  }

  async importarDoNodeterm(): Promise<number> {
    const daqui = new Set(this.o.banco.listarCards().map((card) => card.sessaoId))
    let vieram = 0
    for (const novo of await lerChatsDoNodeterm(this.o.pastaAppData)) {
      if (daqui.has(novo.sessaoId)) continue
      daqui.add(novo.sessaoId)
      // Nasce pausado: o mesmo chat ainda pode estar aberto no nodeterm.
      const card = this.o.banco.criarCard(novo)
      this.o.banco.mudarCard(card.id, { pausado: true })
      this.vivo(card.id).atividade = 'pausado'
      vieram++
    }
    this.mudou()
    return vieram
  }

  private card(id: string): Card {
    const card = this.o.banco.obterCard(id)
    if (!card) throw new RecusaDoCanal('Esse chat não existe mais.')
    return card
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
        naTela: false,
        tamanho: [120, 35],
        parar: null,
        entrega: null,
        inicio: null,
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
      const card = this.card(id)
      const sessaoId = card.sessaoId ?? randomUUID()
      if (card.sessaoId && (await sessoesAbertas(this.o.pastaDoClaude)).has(sessaoId)) {
        throw new RecusaDoCanal('Essa conversa já está aberta em outro programa. Feche lá e tente de novo.')
      }
      const transcricao = await acharTranscricao(sessaoId, this.o.pastaDoClaude)
      if (this.fechando) return
      this.o.banco.registrarSessao(id, sessaoId, transcricao)
      const terminal = abrirTerminal({
        executavel: this.o.executavel,
        argumentos: [
          ...(this.o.prefixo ?? []),
          ...argumentosDoClaude({
            card,
            sessaoId,
            // Sem transcrição não há o que retomar: a conversa nunca chegou a ter uma mensagem.
            retomar: transcricao !== null,
            arquivoDeConfiguracao: this.canal.arquivoDeConfiguracao,
            arquivoMcp: this.canal.arquivoMcp,
          }),
        ],
        pasta: card.pasta,
        ambiente: ambienteDoClaude(this.o.ambiente, this.canal.registrar(id)),
        colunas: vivo.tamanho[0],
        linhas: vivo.tamanho[1],
      })
      vivo.terminal = terminal
      vivo.subagentes = 0
      const pararSaida = terminal.aoReceber((dados) => {
        if (vivo.naTela) this.o.aoReceberSaida(id, dados)
      })
      const pararFim = terminal.aoEncerrar((codigo) => {
        this.soltaTerminal(id, vivo)
        vivo.atividade = codigo === 0 ? 'dormindo' : 'falhou'
        if (codigo !== 0) vivo.frase = `O Claude fechou com erro (código ${codigo}).`
        this.mudou()
      })
      vivo.parar = () => {
        pararSaida()
        pararFim()
      }
    } catch (erro) {
      vivo.atividade = 'falhou'
      vivo.frase = erro instanceof RecusaDoCanal ? erro.message : 'Não foi possível abrir o Claude nessa pasta.'
      this.mudou()
      throw erro
    }
  }

  private soltaTerminal(id: string, vivo: Vivo): void {
    vivo.parar?.()
    vivo.parar = null
    vivo.terminal = null
    this.canal.revogar(id)
    this.devolveEntrega(vivo)
  }

  private confirma(vivo: Vivo, mensagem: string): void {
    this.o.banco.confirmarMensagem(mensagem)
    if (vivo.entrega?.id === mensagem) vivo.entrega = null
  }

  /** O aviso do Claude pode se perder; antes de mandar de novo, a conversa diz se a mensagem chegou. */
  private async confereEntrega(card: Card, vivo: Vivo): Promise<void> {
    const { entrega } = vivo
    const conversa = card.transcricao ? await lerConversa(card.transcricao, 50).catch(() => '') : ''
    if (!entrega || vivo.entrega !== entrega || this.fechando) return
    if (conversa.includes(entrega.id)) this.confirma(vivo, entrega.id)
    else this.devolveEntrega(vivo)
    this.mudou()
  }

  private devolveEntrega(vivo: Vivo): void {
    if (vivo.entrega) this.o.banco.devolverMensagem(vivo.entrega.id)
    vivo.entrega = null
  }

  private async esperaInicio(id: string): Promise<void> {
    const limite = Date.now() + ESPERA_INICIO_MS
    while (this.vivos.get(id)?.atividade === 'iniciando' && Date.now() < limite && !this.fechando) await espera(200)
  }

  private recebeEvento(id: string, evento: EventoDeHook): void {
    const { banco } = this.o
    const vivo = this.vivos.get(id)
    if (!vivo?.terminal || !banco.obterCard(id)) return
    const interrompido = this.card(id).emTurno && evento.hook_event_name === 'SessionStart' && evento.source !== 'compact'
    // O SessionEnd do /clear ainda traz a sessão antiga.
    if (evento.hook_event_name !== 'SessionEnd') banco.registrarSessao(id, evento.session_id, evento.transcript_path ?? null)

    const antes = vivo.atividade
    vivo.atividade = interrompido ? 'interrompido' : atividadeDepoisDe(antes, evento)
    switch (evento.hook_event_name) {
      case 'UserPromptSubmit':
        banco.marcarTurno(id, true)
        // Vale mesmo atrasada, com a mensagem já devolvida à fila: senão ela chegaria duas vezes.
        for (const [, mensagem] of evento.prompt?.matchAll(ID_DA_MENSAGEM) ?? []) this.confirma(vivo, mensagem!)
        break
      case 'Stop':
      case 'StopFailure':
        if (evento.last_assistant_message) vivo.frase = umaLinha(evento.last_assistant_message)
        break
      case 'SubagentStart':
        vivo.subagentes++
        break
      case 'SubagentStop':
        vivo.subagentes = Math.max(0, vivo.subagentes - 1)
        break
    }
    if (vivo.atividade === 'parado' || vivo.atividade === 'interrompido' || vivo.atividade === 'falhou') banco.marcarTurno(id, false)
    if (vivo.atividade !== antes) {
      vivo.paradoDesde = Date.now()
      if (vivo.atividade === 'precisa_de_voce') this.o.avisar(this.card(id))
      if (podeEntregar({ atividade: vivo.atividade, temRascunho: false })) setTimeout(() => this.entregar(id), ASSENTA_MS)
    }
    this.mudou()
  }

  private async lerCard(id: string, quantas: number): Promise<string> {
    const { transcricao } = this.card(id)
    if (!transcricao) throw new RecusaDoCanal('Esse chat ainda não tem conversa.')
    return lerConversa(transcricao, quantas)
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
    const vivo = this.vivos.get(id)
    const card = this.o.banco.obterCard(id)
    if (this.fechando || !vivo || !card || vivo.entrega || !this.o.banco.mensagensEsperando().get(id)) return
    if (!vivo.terminal) {
      if (vivo.atividade === 'dormindo') void this.acordar(id).catch(() => undefined)
      return
    }
    if (Date.now() - vivo.paradoDesde < ASSENTA_MS - 100) return
    if (!podeEntregar({ atividade: vivo.atividade, temRascunho: vivo.terminal.temRascunho() })) return
    const mensagem = this.o.banco.proximaMensagem(id)
    if (!mensagem) return
    vivo.entrega = { id: mensagem.id, desde: Date.now() }
    const origem = this.o.banco.obterCard(mensagem.origem)
    // Se o terminal fechar no meio, soltaTerminal já devolveu a mensagem à fila.
    vivo.terminal.colar(textoDaMensagem(mensagem, origem?.nome ?? 'chat apagado')).catch(() => undefined)
    this.mudou()
  }

  private passada(): void {
    const agora = Date.now()
    const { minutosParaDormir } = this.o.banco.lerConfig()
    const esperando = this.o.banco.mensagensEsperando()
    for (const card of this.o.banco.listarCards()) {
      const vivo = this.vivo(card.id)
      if (vivo.atividade === 'iniciando' && vivo.terminal && agora - vivo.iniciadoEm > ESPERA_INICIO_MS) {
        vivo.atividade = 'precisa_de_voce'
        vivo.frase = 'O Claude espera uma resposta para começar. Abra o terminal.'
        this.o.avisar(card)
        this.mudou()
      }
      if (vivo.entrega && agora - vivo.entrega.desde > CONFIRMA_ENTREGA_MS) void this.confereEntrega(card, vivo)
      this.entregar(card.id)
      const dorme = deveDormir({
        atividade: vivo.atividade,
        paradoDesde: vivo.paradoDesde,
        agora,
        minutosParaDormir,
        sempreAcordado: card.sempreAcordado,
        subagentes: vivo.subagentes,
        terminalAberto: vivo.naTela,
        temRascunho: vivo.terminal?.temRascunho() ?? false,
        mensagensEsperando: (esperando.get(card.id) ?? 0) + (vivo.entrega ? 1 : 0),
      })
      if (dorme) void this.dormir(card.id)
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

function umaLinha(texto: string): string {
  return texto.slice(0, 400).replace(/\s+/g, ' ').trim().slice(0, 140)
}

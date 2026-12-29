import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { abrirBanco, type Banco } from '../dados/banco'
import { novoCardSchema } from '../nucleo/contratos'
import { CentralDeChats } from './central'

interface Aberto {
  sair(codigo: number): void
}
const abertos: Aberto[] = []
/** O que o banco dizia no instante em que cada Claude foi encerrado. */
const aoEncerrar: boolean[][] = []
let falhaAoAbrir = false
const avisar = vi.fn()

vi.mock('../claude/terminal', () => ({
  abrirTerminal() {
    if (falhaAoAbrir) throw new Error('não abriu')
    const fim = new Set<(codigo: number) => void>()
    abertos.push({ sair: (codigo) => fim.forEach((ouvinte) => ouvinte(codigo)) })
    return {
      pid: 0,
      escrever() {},
      redimensionar() {},
      historico: () => '',
      aoReceber: () => () => {},
      aoEncerrar: (ouvinte: (codigo: number) => void) => (fim.add(ouvinte), () => void fim.delete(ouvinte)),
      colar: async () => {},
      temRascunho: () => false,
      encerrar: async () => void aoEncerrar.push(marcados()),
    }
  },
}))
vi.mock('../claude/transcricao', async (original) => ({ ...(await original<object>()), ultimaFrase: async () => 'frase guardada' }))

let pasta: string
let banco: Banco
let central: CentralDeChats
let vezes = 0
const desfazer: (() => Promise<void>)[] = []

const marcados = () => banco.listarCards().map((card) => card.dormindo === true)
const atividades = () => central.estado().cards.map((card) => card.atividade)

function sobe(caminho: string) {
  const b = (banco = abrirBanco(caminho))
  const c = (central = new CentralDeChats({
    banco,
    executavel: 'nenhum.exe',
    ambiente: {},
    pastaDeArquivos: pasta,
    pastaDoClaude: join(pasta, 'claude'),
    pastaAppData: pasta,
    aoMudar() {},
    aoReceberSaida() {},
    avisar,
  }))
  let fechou = false
  const fecha = async () => {
    if (fechou) return
    fechou = true
    await c.encerrar()
    b.fechar()
  }
  desfazer.push(fecha)
  return fecha
}

let fecha: () => Promise<void>
const arquivo = () => join(pasta, `central-${vezes}.db`)

async function fechaEReabre() {
  await fecha()
  abertos.length = 0
  fecha = sobe(arquivo())
}

/** A cópia é o que estaria no disco se a luz caísse agora: o app não se despede. */
function caiEReabre() {
  vezes++
  banco.copiarPara(arquivo())
  abertos.length = 0
  fecha = sobe(arquivo())
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'central-dormir-'))
  fecha = sobe(arquivo())
})
afterEach(async () => {
  for (const fechar of desfazer.splice(0)) await fechar()
  rmSync(pasta, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  abertos.length = 0
  aoEncerrar.length = 0
  falhaAoAbrir = false
  avisar.mockClear()
  vi.useRealTimers()
})

const cria = (nome: string) => banco.criarCard(novoCardSchema.parse({ nome, pasta })).id

/** Sobe o app vazio e abre os chats depois, para não esperar o início de cada Claude. */
async function comChats(...nomes: string[]) {
  await central.iniciar()
  const ids = nomes.map(cria)
  for (const id of ids) await central.acordar(id)
  return ids as [string, ...string[]]
}

/** Não espera o fim da subida: ela aguarda o aviso de início, que este Claude de mentira não manda. */
async function abreSo(quantos: number) {
  void central.iniciar()
  await vi.waitFor(() => expect(abertos).toHaveLength(quantos))
  await new Promise((pronto) => setTimeout(pronto, 50))
  expect(abertos).toHaveLength(quantos)
}

it.each([
  ['fechar o app', fechaEReabre],
  ['uma queda', caiEReabre],
])('depois de %s, quem dormia continua dormindo e quem estava aberto volta aberto', async (_como, reabre) => {
  const [dorme] = await comChats('dorme', 'aberto')
  await central.dormir(dorme)
  expect(aoEncerrar).toEqual([[true, false]])
  banco.registrarSessao(dorme, 'sessao-1', join(pasta, 'conversa.jsonl'))
  await reabre()
  await abreSo(1)
  expect(marcados()).toEqual([true, false])
  expect(atividades()).toEqual(['dormindo', 'iniciando'])
  expect(central.estado().cards[0]?.ultimaFrase).toBe('frase guardada')
})

it('na subida acordam o sempre acordado e quem tem mensagem na fila', async () => {
  const [sempre, chamado, dorme] = (await comChats('sempre', 'chamado', 'dorme')) as [string, string, string]
  for (const id of [sempre, chamado, dorme]) await central.dormir(id)
  banco.mudarCard(sempre, { sempreAcordado: true })
  banco.ligar(chamado, dorme)
  banco.guardarMensagem(dorme, chamado, 'oi')
  await fechaEReabre()
  await abreSo(2)
  expect(atividades()).toEqual(['iniciando', 'iniciando', 'dormindo'])
})

it('clicar acorda, e na subida seguinte ele volta aberto', async () => {
  const [id] = await comChats('api')
  await central.dormir(id)
  await fechaEReabre()
  await central.iniciar()
  expect(abertos).toHaveLength(0)
  await central.abrirTerminal(id, 80, 24)
  expect(marcados()).toEqual([false])
  await fechaEReabre()
  await abreSo(1)
})

it('falhar ao abrir ou fechar com erro não é dormir', async () => {
  const [naoAbre, cai] = (await comChats('não abre', 'cai')) as [string, string]
  await central.dormir(naoAbre)
  falhaAoAbrir = true
  await expect(central.acordar(naoAbre)).rejects.toThrow()
  abertos[1]!.sair(1)
  expect(atividades()).toEqual(['falhou', 'falhou'])
  expect(marcados()).toEqual([false, false])
  expect(banco.obterCard(cai)?.dormindo).toBe(false)
})

it('apagar e pausar não marcam ninguém como dormindo', async () => {
  const [apagado, pausado] = (await comChats('apagado', 'pausado')) as [string, string]
  await central.apagarCard(apagado)
  await central.mudarCard(pausado, { pausado: true })
  expect(aoEncerrar).toEqual([[false, false], [false]])
  expect(marcados()).toEqual([false])
  expect(atividades()).toEqual(['pausado'])
})

it('na subida, quem espera a vez aparece como iniciando, e quem dorme, como dormindo desde o começo', async () => {
  const ids = ['a', 'b', 'espera', 'dorme'].map(cria)
  banco.marcarDormindo(ids[3]!, true)
  await abreSo(2)
  expect(atividades()).toEqual(['iniciando', 'iniciando', 'iniciando', 'dormindo'])
})

it('quem espera a vez não avisa de início lento nem dorme, e a mensagem que chega o faz passar na frente', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'Date'] })
  banco.gravarConfig({ minutosParaDormir: 0 })
  const [a, , , chamado] = ['a', 'b', 'espera', 'chamado'].map(cria) as [string, string, string, string]
  await abreSo(2)
  vi.advanceTimersByTime(5_000)
  expect(avisar).not.toHaveBeenCalled()
  expect(atividades()).toEqual(['iniciando', 'iniciando', 'iniciando', 'iniciando'])
  expect(abertos).toHaveLength(2)
  banco.ligar(a, chamado)
  banco.guardarMensagem(a, chamado, 'oi')
  vi.advanceTimersByTime(5_000)
  await vi.waitFor(() => expect(abertos).toHaveLength(3))
  expect(banco.mensagensEsperando().get(chamado)).toBe(1)
})

it('pausar, pôr para dormir, apagar ou perder o motivo de acordar enquanto espera a vez não prende ninguém em iniciando', async () => {
  const [a, b, pausado, dorme, apagado, semMotivo] = ['a', 'b', 'pausado', 'dorme', 'apagado', 'sem motivo'].map(cria) as [string, string, string, string, string, string]
  banco.marcarDormindo(semMotivo, true)
  banco.ligar(a, semMotivo)
  banco.guardarMensagem(a, semMotivo, 'oi')
  await abreSo(2)
  expect(atividades().at(-1)).toBe('iniciando')
  await central.mudarCard(pausado, { pausado: true })
  await central.dormir(dorme)
  await central.apagarCard(apagado)
  central.desligar(a, semMotivo)
  // Os dois primeiros saem da frente, e a fila anda.
  for (const id of [a, b]) await central.dormir(id)
  await vi.waitFor(() => expect(atividades()).toEqual(['dormindo', 'dormindo', 'pausado', 'dormindo', 'dormindo']))
  expect(abertos).toHaveLength(2)
})

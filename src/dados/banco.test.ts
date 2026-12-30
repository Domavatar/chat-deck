import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { novoCardSchema } from '../nucleo/contratos'
import { abrirBanco, type Banco } from './banco'

let dir: string
let banco: Banco

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'central-'))
  banco = abrirBanco(join(dir, 'central.db'))
})

afterEach(() => {
  banco.fechar()
  rmSync(dir, { recursive: true, force: true })
})

const card = (nome: string) => banco.criarCard(novoCardSchema.parse({ nome, pasta: 'C:\\x' }))

function reabrir() {
  banco.fechar()
  banco = abrirBanco(join(dir, 'central.db'))
}

function par() {
  const a = card('a')
  const b = card('b')
  banco.ligar(b.id, a.id)
  return [a.id, b.id] as const
}

it('conserva card, ligação e mensagem ao reabrir', () => {
  const [a, b] = par()
  const enviada = banco.guardarMensagem(a, b, 'oi')
  reabrir()
  expect(banco.listarCards().map((c) => [c.nome, c.ordem])).toEqual([['a', 0], ['b', 1]])
  expect(banco.ligacoes()).toEqual([{ a: [a, b].sort()[0], b: [a, b].sort()[1] }])
  expect(banco.proximaMensagem(b)).toMatchObject({ id: enviada.id, texto: 'oi' })
})

it('não entrega a mesma mensagem duas vezes e devolve a que caiu no meio', () => {
  const [a, b] = par()
  const enviada = banco.guardarMensagem(a, b, 'oi')
  banco.guardarMensagem(a, b, 'depois')
  expect(banco.proximaMensagem(b)?.id).toBe(enviada.id)
  expect(banco.proximaMensagem(b)).toBeNull()
  reabrir()
  banco.recuperar()
  expect(banco.proximaMensagem(b)).toMatchObject({ id: enviada.id, tentativas: 2 })
  banco.confirmarMensagem(enviada.id)
  expect(banco.mensagensEsperando()).toEqual(new Map([[b, 1]]))
})

it('desiste da mensagem na quinta tentativa', () => {
  const [a, b] = par()
  const enviada = banco.guardarMensagem(a, b, 'oi')
  for (let i = 0; i < 5; i++) {
    expect(banco.proximaMensagem(b)?.id).toBe(enviada.id)
    banco.devolverMensagem(enviada.id)
  }
  expect(banco.proximaMensagem(b)).toBeNull()
  expect(banco.mensagensEsperando().size).toBe(0)
})

it('conserva as ligações e a transcrição conhecida quando o /clear troca a sessão', () => {
  const [a, b] = par()
  banco.registrarSessao(a, 's1', 'C:\\s1.jsonl')
  banco.registrarSessao(a, 's2', null)
  expect(banco.obterCard(a)).toMatchObject({ sessaoId: 's2', transcricao: null })
  banco.registrarSessao(a, 's1', null)
  expect(banco.obterCard(a)).toMatchObject({ sessaoId: 's1', transcricao: 'C:\\s1.jsonl' })
  expect(banco.ligadosDe(a)).toEqual([b])
})

it('recusa ligar o card a ele mesmo e apaga em cascata', () => {
  const [a, b] = par()
  banco.ligar(a, b)
  expect(banco.ligacoes()).toHaveLength(1)
  expect(() => banco.ligar(a, a)).toThrow()
  banco.guardarMensagem(a, b, 'oi')
  banco.apagarCard(a)
  expect(banco.ligadosDe(b)).toEqual([])
  expect(banco.proximaMensagem(b)).toBeNull()
})

it('muda card e config, e a cópia abre com o mesmo conteúdo', () => {
  const { id } = card('a')
  banco.mudarCard(id, { pausado: true, modelo: 'haiku' })
  banco.marcarTurno(id, true)
  expect(banco.lerConfig()).toMatchObject({ iniciaComWindows: true, minutosParaDormir: 30 })
  banco.gravarConfig({ minutosParaDormir: 10 })
  banco.copiarPara(join(dir, 'copia.db'))
  const copia = abrirBanco(join(dir, 'copia.db'))
  expect(copia.obterCard(id)).toMatchObject({ pausado: true, sempreAcordado: false, emTurno: true, modelo: 'haiku' })
  expect(copia.lerConfig()).toMatchObject({ iniciaComWindows: true, minutosParaDormir: 10 })
  copia.fechar()
})

it('desligar cancela o que esperava entre os dois, e só entre eles', () => {
  const [a, b] = par()
  const c = card('c')
  banco.guardarMensagem(a, b, 'x')
  banco.guardarMensagem(b, a, 'y')
  banco.guardarMensagem(c.id, b, 'z')
  banco.desligar(b, a)
  expect([...banco.mensagensEsperando()]).toEqual([[b, 1]])
  expect(banco.proximaMensagem(b)?.texto).toBe('z')
})

it('a confirmação só vale para o destino, e a falha pode ser tentada de novo', () => {
  const [a, b] = par()
  const { id } = banco.guardarMensagem(a, b, 'x')
  banco.confirmarMensagem(id, a)
  expect(banco.mensagensEsperando().get(b)).toBe(1)
  const falhou = Array.from({ length: 5 }, () => (banco.proximaMensagem(b), banco.devolverMensagem(id)))
  expect(falhou).toEqual([false, false, false, false, true])
  expect(banco.proximaMensagem(b)).toBeNull()
  banco.tentarFalhasDeNovo(b)
  expect(banco.proximaMensagem(b)?.id).toBe(id)
  expect(banco.mensagensEmEntrega().map((m) => m.id)).toEqual([id])
  banco.confirmarMensagem(id, b)
  expect(banco.mensagensEsperando().size).toBe(0)
})

it('guarda o nome e o fechamento das abas', () => {
  const abas = { loja: { nome: 'Site', fechada: true } }
  banco.gravarConfig({ abas })
  expect(banco.lerConfig()).toMatchObject({ iniciaComWindows: true, minutosParaDormir: 30, abas })
})

it('quem vem da versão 1 passa a abrir em automático, e só quem estava no padrão antigo', () => {
  const [a, b] = par()
  banco.mudarCard(a, { modoPermissao: 'default' })
  banco.mudarCard(b, { modoPermissao: 'plan' })
  banco.fechar()
  const antigo = new DatabaseSync(join(dir, 'central.db'))
  antigo.exec('ALTER TABLE cards DROP COLUMN pode_criar_chats; ALTER TABLE cards DROP COLUMN criado_por; ALTER TABLE cards DROP COLUMN aberto_em; ALTER TABLE cards DROP COLUMN dormindo; PRAGMA user_version = 1')
  antigo.close()
  banco = abrirBanco(join(dir, 'central.db'))
  expect([a, b].map((id) => banco.obterCard(id)?.modoPermissao)).toEqual(['auto', 'plan'])
  const copia = new DatabaseSync(join(dir, 'central.db.v1.bak'))
  expect(copia.prepare('SELECT modo_permissao AS modo FROM cards WHERE id = ?').get(a)).toEqual({ modo: 'default' })
  copia.close()
  banco.mudarCard(a, { modoPermissao: 'default' })
  reabrir()
  expect(banco.obterCard(a)?.modoPermissao).toBe('default')
})

it('a permissão de criar chats nasce desligada, e quem criou fica contado até o chat sair', () => {
  const { id } = card('gerente')
  expect(banco.obterCard(id)?.podeCriarChats).toBe(false)
  banco.mudarCard(id, { podeCriarChats: true })
  const novo = { nome: 'novo', pasta: 'C:\\x', modelo: null, modoPermissao: 'plan', sessaoId: null } as const
  const criado = banco.criarCard(novo, id)
  expect(criado.podeCriarChats).toBe(false)
  expect([banco.quantosCriou(id), banco.quantosCriou(criado.id)]).toEqual([1, 0])
  banco.apagarCard(id)
  expect(banco.obterCard(criado.id)).not.toBeNull()
})

it('a conversa de antes do /clear continua sendo daquele card', () => {
  const [a, b] = par()
  banco.registrarSessao(a, 's1', null)
  banco.registrarSessao(a, 's2', null)
  expect([banco.conversaDeOutro('s1', b), banco.conversaDeOutro('s1', a), banco.conversaDeOutro('s3', b)]).toEqual([true, false, false])
})

it('o texto da mensagem só sai para o card de destino', () => {
  const [a, b] = par()
  const { id } = banco.guardarMensagem(a, b, 'segredo')
  expect(banco.mensagemPara(id, b)?.texto).toBe('segredo')
  expect(banco.mensagemPara(id, a)).toBeNull()
})

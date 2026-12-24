import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import type { Central, EstadoDaTela } from '../src/nucleo/contratos'

declare global {
  interface Window {
    central: Central
  }
}

let pasta: string
let app: ElectronApplication
let tela: Page

async function sobe(): Promise<void> {
  const ambiente = { ...process.env, CENTRAL_TESTE: pasta, CENTRAL_TESTE_CLAUDE: resolve('e2e/claude-de-mentira.mjs') } as Record<string, string>
  delete ambiente['ELECTRON_RUN_AS_NODE']
  app = await _electron.launch({ args: ['.'], env: ambiente })
  tela = await app.firstWindow()
  await tela.waitForFunction(() => 'central' in window)
}

/** Mata a árvore inteira, como uma queda de energia: nada do app consegue se despedir. */
function derruba(): void {
  execFileSync('C:\\Windows\\System32\\taskkill.exe', ['/PID', String(app.process().pid), '/T', '/F'], { stdio: 'ignore' })
}

/** Com a máquina carregada, o Windows demora a soltar a trava de instância única do processo morto. */
const travaSolta = () => expect(() => rmSync(join(pasta, 'lockfile'), { force: true })).toPass({ timeout: 60_000 })

const estado = (): Promise<EstadoDaTela> => tela.evaluate(() => window.central.estado())
const card = async (nome: string) => (await estado()).cards.find((c) => c.nome === nome)!
const cria = (nome: string) =>
  tela.evaluate(([n, p]) => window.central.criarCard({ nome: n!, pasta: p!, modelo: null, modoPermissao: 'default', sessaoId: null }), [nome, pasta])
const digita = (id: string, texto: string) => tela.evaluate(([i, t]) => window.central.escrever(i!, `${t}\r`), [id, texto])
const chega = (nome: string, atividade: string) => expect.poll(async () => (await card(nome)).atividade, { timeout: 60_000 }).toBe(atividade)
const frase = (nome: string) => expect.poll(async () => (await card(nome)).ultimaFrase, { timeout: 90_000 })

async function par(): Promise<[string, string]> {
  const a = await cria('Alfa')
  const b = await cria('Beta')
  await chega('Alfa', 'parado')
  await chega('Beta', 'parado')
  await tela.evaluate(([x, y]) => window.central.ligar(x!, y!), [a, b])
  return [a, b]
}

test.beforeEach(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'central-e2e-'))
  await sobe()
})

test.afterEach(() => {
  // Com a máquina carregada, o Windows leva dezenas de segundos para soltar um Electron que já saiu.
  try {
    derruba()
    rmSync(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  } catch {
    // O processo já saiu ou ainda segura a pasta, que fica no diretório temporário.
  }
})

test('a ligação e a conversa sobrevivem a uma queda, e a mensagem continua chegando', async () => {
  const [a, b] = await par()
  await digita(a, 'primeira')
  await frase('Alfa').toBe('ouvi: primeira')
  await digita(b, 'demora 60000')
  await chega('Beta', 'trabalhando')
  const sessao = (await card('Alfa')).sessaoId

  derruba()
  await travaSolta()
  await sobe()

  await chega('Alfa', 'parado')
  await chega('Beta', 'interrompido')
  expect((await card('Alfa')).sessaoId).toBe(sessao)
  expect((await card('Alfa')).ligadoA).toEqual([b])
  await digita(a, 'usa enviar Beta depois-da-queda')
  await frase('Beta').toContain('depois-da-queda')
})

test('a mensagem espera o chat ocupado terminar e chega uma vez só', async () => {
  const [a, b] = await par()
  await digita(b, 'demora 6000')
  await chega('Beta', 'trabalhando')
  await digita(a, 'usa enviar Beta recado-unico')
  await expect.poll(async () => (await card('Beta')).mensagensEsperando, { timeout: 30_000 }).toBe(1)
  await frase('Beta').toContain('recado-unico')
  await expect.poll(async () => (await card('Beta')).mensagensEsperando).toBe(0)
  const historico = await tela.evaluate((id) => window.central.abrirTerminal(id, 200, 30), b)
  expect(historico.split('recado-unico').length - 1).toBe(1)
})

test('se o aviso do Claude se perde, a mensagem não chega duas vezes', async () => {
  const [a, b] = await par()
  await digita(b, 'perde o aviso')
  await frase('Beta').toBe('ouvi: perde o aviso')
  await digita(a, 'usa enviar Beta sem-repetir')
  await frase('Beta').toContain('sem-repetir')
  await expect.poll(async () => (await card('Beta')).mensagensEsperando, { timeout: 40_000 }).toBe(0)
  const historico = await tela.evaluate((id) => window.central.abrirTerminal(id, 200, 30), b)
  expect(historico.split('sem-repetir').length - 1).toBe(1)
})

test('a mensagem que esperava na hora da queda é entregue depois', async () => {
  const [a, b] = await par()
  await digita(b, 'demora 60000')
  await chega('Beta', 'trabalhando')
  await digita(a, 'usa enviar Beta guardado')
  await expect.poll(async () => (await card('Beta')).mensagensEsperando, { timeout: 30_000 }).toBe(1)
  derruba()
  await travaSolta()
  await sobe()
  await frase('Beta').toContain('guardado')
})

test('a mensagem acorda o chat que dorme', async () => {
  const [a, b] = await par()
  await digita(b, 'oi')
  await frase('Beta').toBe('ouvi: oi')
  await tela.evaluate((id) => window.central.dormir(id), b)
  await chega('Beta', 'dormindo')
  await digita(a, 'usa enviar Beta acorda')
  await frase('Beta').toContain('acorda')
})

test('um início lento avisa a pessoa, e a mensagem entra quando o chat começa', async () => {
  const [a, b] = await par()
  await tela.evaluate((id) => window.central.dormir(id), b)
  writeFileSync(join(pasta, 'inicio-lento'), '')
  await digita(a, 'usa enviar Beta demorou')
  await chega('Beta', 'precisa_de_voce')
  await chega('Beta', 'parado')
  expect((await card('Beta')).ultimaFrase).not.toContain('espera uma resposta')
  await frase('Beta').toContain('demorou')
})

test('a ligação continua depois do /clear', async () => {
  const [a, b] = await par()
  const antes = (await card('Beta')).sessaoId
  await digita(b, '/clear')
  await expect.poll(async () => (await card('Beta')).sessaoId, { timeout: 30_000 }).not.toBe(antes)
  await digita(a, 'usa enviar Beta ainda-aqui')
  await frase('Beta').toContain('ainda-aqui')
})

test('o chat dorme e acorda logo depois do /clear, com a conversa vazia', async () => {
  const [a, b] = await par()
  const antes = (await card('Beta')).sessaoId
  await digita(b, '/clear')
  await expect.poll(async () => (await card('Beta')).sessaoId, { timeout: 30_000 }).not.toBe(antes)
  await tela.evaluate((id) => window.central.dormir(id), b)
  await digita(a, 'usa enviar Beta bom-dia')
  await frase('Beta').toContain('bom-dia')
})

test('depois de um Esc o card não fica preso em trabalhando, e a mensagem espera a pessoa', async () => {
  const [a, b] = await par()
  await digita(b, 'demora 60000')
  await chega('Beta', 'trabalhando')
  await tela.evaluate((id) => window.central.escrever(id, '\x1b'), b)
  await chega('Beta', 'interrompido')
  await digita(a, 'usa enviar Beta sem-atropelar')
  await expect.poll(async () => (await card('Beta')).mensagensEsperando, { timeout: 30_000 }).toBe(1)
  await tela.waitForTimeout(6_000)
  expect((await card('Beta')).mensagensEsperando).toBe(1)
  await digita(b, 'pode vir')
  await frase('Beta').toContain('sem-atropelar')
})

test('apagar um card enquanto o app sobe não derruba os outros', async () => {
  const [a, b] = await par()
  derruba()
  await travaSolta()
  await sobe()
  await tela.evaluate((id) => window.central.apagarCard(id), a)
  await chega('Beta', 'parado')
  expect((await estado()).cards.map((c) => c.id)).toEqual([b])
})

test('chat não ligado não recebe', async () => {
  const [a, b] = await par()
  await tela.evaluate(([x, y]) => window.central.desligar(x!, y!), [a, b])
  await digita(a, 'usa enviar Beta intruso')
  await frase('Alfa').toContain('isError')
  expect((await card('Beta')).mensagensEsperando).toBe(0)
})

test('sair fecha todos os chats e a janela não acessa o Node', async () => {
  await par()
  expect(await tela.evaluate(() => 'require' in window || 'process' in window)).toBe(false)
  const vivos = () =>
    execFileSync('powershell.exe', [
          '-NoProfile',
          '-Command',
    `@(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*claude-de-mentira*${pasta.split('\\').pop()}*' }).Count`,
    ])
      .toString()
      .trim()
  expect(vivos()).toBe('2')
  void app.close().catch(() => undefined)
  await expect.poll(vivos, { timeout: 30_000 }).toBe('0')
})

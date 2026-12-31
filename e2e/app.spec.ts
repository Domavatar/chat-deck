import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { descendentes, NO_MAC } from '../src/claude/sistema'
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
  if (NO_MAC) {
    for (const pid of descendentes(execFileSync('/bin/ps', ['-axo', 'pid=,ppid=']).toString(), [app.process().pid!])) {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {
        // Já saiu.
      }
    }
    return
  }
  execFileSync('C:\\Windows\\System32\\taskkill.exe', ['/PID', String(app.process().pid), '/T', '/F'], { stdio: 'ignore' })
}

/** Com a máquina carregada, o Windows demora a soltar a trava de instância única do processo morto. */
const travaSolta = () => expect(() => rmSync(join(pasta, 'lockfile'), { force: true })).toPass({ timeout: 60_000 })

const estado = (): Promise<EstadoDaTela> => tela.evaluate(() => window.central.estado())
const card = async (nome: string) => (await estado()).cards.find((c) => c.nome === nome)!
const cria = (nome: string) =>
  tela.evaluate(([n, p]) => window.central.criarCard({ nome: n!, pasta: p!, modelo: null, modoPermissao: 'default', sessaoId: null }), [nome, pasta])
/** O chat que outro cria aparece depois; os outros auxiliares contam que ele já exista. */
const nasce = (nome: string) => expect.poll(() => card(nome), { timeout: 60_000 }).toBeTruthy()
const digita = (id: string, texto: string) => tela.evaluate(([i, t]) => window.central.escrever(i!, `${t}\r`), [id, texto])
const chega = (nome: string, atividade: string) => expect.poll(async () => (await card(nome)).atividade, { timeout: 60_000 }).toBe(atividade)
const frase = (nome: string) => expect.poll(async () => (await card(nome)).ultimaFrase, { timeout: 90_000 })

/** O banco vazio nasce com elas ligadas, como numa instalação nova. */
const ajudas = (liga: boolean) =>
  tela.evaluate((l) => window.central.configurar({ ajudas: { preparar: l, habitos: l, comecos: l, abertura: l, dicas: l } }), liga)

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
  // No Mac a pasta temporária é um atalho, e o Claude grava o caminho de verdade.
  if (NO_MAC) pasta = realpathSync(pasta)
  await sobe()
  await ajudas(false)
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
  expect((await card('Beta')).ultimaFrase).not.toContain('waiting for an answer')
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

test('respondida a pergunta, o card para de chamar antes de a ferramenta terminar', async () => {
  const [, b] = await par()
  await digita(b, 'pergunta 60000')
  await chega('Beta', 'precisa_de_voce')
  await tela.waitForTimeout(8_000)
  expect((await card('Beta')).atividade).toBe('precisa_de_voce')
  await tela.evaluate((id) => window.central.escrever(id, 's'), b)
  await expect.poll(async () => (await card('Beta')).atividade, { timeout: 20_000 }).toBe('trabalhando')
})

test('a área que muda enquanto o chat abre é a que vale', async () => {
  const [, b] = await par()
  await digita(b, 'oi')
  await frase('Beta').toBe('ouvi: oi')
  await tela.evaluate((id) => window.central.dormir(id), b)
  await chega('Beta', 'dormindo')
  await tela.evaluate((id) => {
    const abrindo = window.central.abrirTerminal(id, 100, 30)
    window.central.redimensionar(id, 61, 21)
    return abrindo
  }, b)
  await chega('Beta', 'parado')
  await digita(b, 'tamanho')
  await frase('Beta').toBe('61x21')
})

test('com a permissão, um chat cria outro que trabalha, e não passa a permissão adiante', async () => {
  const a = await cria('Alfa')
  await chega('Alfa', 'parado')
  await digita(a, 'chama criar {"nome":"Cedo"}')
  await frase('Alfa').toContain('Can create, link and close chats')
  await tela.evaluate((id) => window.central.mudarCard(id, { podeCriarChats: true }), a)
  await digita(a, 'chama criar {"nome":"Gama","mensagem":"primeiro-pedido"}')
  await nasce('Gama')
  await frase('Gama').toContain('primeiro-pedido')
  const gama = await card('Gama')
  expect(gama).toMatchObject({ ligadoA: [a], modoPermissao: 'default', podeCriarChats: false, pasta: (await card('Alfa')).pasta })
  await digita(gama.id, 'chama criar {"nome":"Neto"}')
  await frase('Gama').toContain('Can create, link and close chats')
  expect((await estado()).cards.map((c) => c.nome)).toEqual(['Alfa', 'Gama'])
})

test('ligar retoma o pausado da mesma pasta e não alcança outra', async () => {
  const a = await cria('Alfa')
  const quadro = await cria('Quadro')
  const longe = await tela.evaluate((p) => window.central.criarCard({ nome: 'Longe', pasta: p, modelo: null, modoPermissao: 'default', sessaoId: null }), tmpdir())
  for (const nome of ['Alfa', 'Quadro', 'Longe']) await chega(nome, 'parado')
  await digita(longe, 'conversa de outra pasta')
  await frase('Longe').toContain('outra pasta')
  const { sessaoId } = await card('Longe')
  await tela.evaluate((id) => window.central.mudarCard(id, { pausado: true }), quadro)
  await tela.evaluate((id) => window.central.mudarCard(id, { podeCriarChats: true }), a)

  await digita(a, 'chama ligar {"chat":"Longe"}')
  await frase('Alfa').toContain('Não há chat para ligar')
  await digita(a, `chama criar {"nome":"Copia","conversa":"${sessaoId}"}`)
  await frase('Alfa').toContain('Não há conversa salva')
  await tela.evaluate((id) => window.central.mudarCard(id, { modoPermissao: 'auto' }), quadro)
  await digita(a, 'chama ligar {"chat":"Quadro"}')
  await frase('Alfa').toContain('mais aberto')
  await tela.evaluate((id) => window.central.mudarCard(id, { modoPermissao: 'default' }), quadro)
  await digita(a, 'chama ligar {"chat":"Quadro"}')
  await chega('Quadro', 'parado')
  expect((await card('Alfa')).ligadoA).toEqual([quadro])
  await tela.evaluate((id) => window.central.apagarCard(id), quadro)
})

test('chat criado continua a conversa salva, uma vez só, até o teto de oito', async () => {
  const a = await cria('Alfa')
  const velho = await cria('Velho')
  await chega('Alfa', 'parado')
  await chega('Velho', 'parado')
  await digita(velho, 'conversa antiga')
  await frase('Velho').toBe('ouvi: conversa antiga')
  const { sessaoId } = await card('Velho')
  await tela.evaluate((id) => window.central.mudarCard(id, { podeCriarChats: true }), a)
  const pedido = `chama criar {"nome":"Retomado","conversa":"${sessaoId}"}`
  await digita(a, pedido)
  await frase('Alfa').toContain('já está em outro card')
  await tela.evaluate((id) => window.central.apagarCard(id), velho)
  await digita(a, pedido)
  await nasce('Retomado')
  await chega('Retomado', 'parado')
  expect(await card('Retomado')).toMatchObject({ sessaoId, ligadoA: [a] })

  for (let n = 2; n <= 8; n++) {
    await digita(a, `chama criar {"nome":"Chat ${n}"}`)
    await expect.poll(async () => (await estado()).cards.length, { timeout: 60_000 }).toBe(n + 1)
    await chega('Alfa', 'parado')
  }
  await digita(a, 'chama criar {"nome":"Demais"}')
  await frase('Alfa').toContain('é o limite')
  expect((await estado()).cards).toHaveLength(9)
})

test('a barra lateral mostra o uso do plano', async () => {
  await cria('Alfa')
  await expect(tela.getByRole('region', { name: 'Claude usage' })).toContainText('24%', { timeout: 60_000 })
})

test('o chat que termina fora da tela fica marcado até a pessoa abrir', async () => {
  const a = await cria('Alfa')
  await chega('Alfa', 'parado')
  expect((await card('Alfa')).terminou).toBe(false)
  await digita(a, 'oi')
  await expect.poll(async () => (await card('Alfa')).terminou, { timeout: 60_000 }).toBe(true)
  await tela.evaluate((id) => window.central.abrirTerminal(id, 100, 30), a)
  expect((await card('Alfa')).terminou).toBe(false)
  await digita(a, 'de novo')
  await frase('Alfa').toBe('ouvi: de novo')
  expect((await card('Alfa')).terminou).toBe(false)
})

test('o link do terminal abre no navegador, e só se for da web', async () => {
  const a = await cria('Alfa')
  await chega('Alfa', 'parado')
  await app.evaluate(({ shell }) => {
    const abertos: string[] = []
    Object.assign(globalThis, { abertos })
    shell.openExternal = async (endereco) => void abertos.push(endereco)
  })
  const abertos = () => app.evaluate(() => (globalThis as unknown as { abertos: string[] }).abertos)
  await tela.getByRole('button', { name: 'Alfa', exact: true }).click()
  await digita(a, 'link https://exemplo.test/pull/5')
  const link = tela.locator('.xterm-rows span', { hasText: /^abre-aqui$/ }).last()
  await expect(link).toBeVisible()
  const onde = (await link.boundingBox())!
  await tela.mouse.move(onde.x + 5, onde.y + 5)
  await tela.mouse.move(onde.x + 9, onde.y + 6)
  await expect(tela.locator('.tela')).toHaveAttribute('title', 'https://exemplo.test/pull/5')
  await tela.mouse.down()
  await tela.mouse.up()
  await expect.poll(abertos).toEqual(['https://exemplo.test/pull/5'])
  await tela.evaluate(() => ['file:///C:/Windows/System32/calc.exe', 'ms-settings:'].forEach((endereco) => window.open(endereco)))
  await tela.waitForTimeout(500)
  expect(await abertos()).toHaveLength(1)
  expect(app.windows()).toHaveLength(1)
})

test('a versão nova aparece na tela, e atualizar abre o instalador e fecha o app', async () => {
  test.skip(NO_MAC, 'No Mac a versão nova é instalada à mão.')
  const entrega = join(pasta, 'atualizacao')
  mkdirSync(entrega, { recursive: true })
  // Faz as vezes do instalador: abre e sai sem mexer em nada.
  copyFileSync('C:\\Windows\\System32\\whoami.exe', join(entrega, 'novo.exe'))
  const publica = (sha512: string) => writeFileSync(join(entrega, 'latest.yml'), `version: 99.0.0\npath: novo.exe\nsha512: ${sha512}\n`)
  publica('errado')
  await tela.getByRole('button', { name: 'Update to version 99.0.0' }).click({ timeout: 60_000 })
  await tela.getByRole('button', { name: 'Update now' }).click()
  await expect(tela.getByRole('alert')).toContainText('incomplete')
  publica(createHash('sha512').update(readFileSync(join(entrega, 'novo.exe'))).digest('base64'))
  const fechou = app.waitForEvent('close')
  await tela.getByRole('button', { name: 'Update now' }).click()
  await fechou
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
  const noMac = () =>
    String(execFileSync('/bin/ps', ['-axo', 'command=']).toString().split('\n').filter((linha) => linha.includes('claude-de-mentira') && linha.includes(basename(pasta))).length)
  const noWindows = () =>
    execFileSync('powershell.exe', [
          '-NoProfile',
          '-Command',
    `@(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*claude-de-mentira*${pasta.split('\\').pop()}*' }).Count`,
    ])
      .toString()
      .trim()
  const vivos = NO_MAC ? noMac : noWindows
  expect(vivos()).toBe('2')
  void app.close().catch(() => undefined)
  await expect.poll(vivos, { timeout: 30_000 }).toBe('0')
})

test('com a permissão, um chat fecha o ligado que terminou, e nunca o que trabalha', async () => {
  const [a, b] = await par()
  await tela.evaluate((id) => window.central.mudarCard(id, { podeCriarChats: true }), a)
  await digita(b, 'demora 8000')
  await chega('Beta', 'trabalhando')
  await digita(a, 'chama fechar {"chat":"Beta"}')
  await frase('Alfa').toContain('ainda trabalha')
  await chega('Beta', 'parado')
  await digita(a, 'chama fechar {"chat":"Beta"}')
  await chega('Beta', 'pausado')
  await frase('Alfa').toContain('foi fechado')
  expect(await card('Beta')).toMatchObject({ pausado: true, ligadoA: [a] })
})

test('a aba arrastada muda de lugar, e apagar o projeto em definitivo leva a conversa', async () => {
  const outra = join(pasta, 'horta')
  mkdirSync(outra)
  await cria('Alfa')
  await tela.evaluate((p) => window.central.criarCard({ nome: 'Longe', pasta: p, modelo: null, modoPermissao: 'default', sessaoId: null }), outra)
  await chega('Alfa', 'parado')
  await chega('Longe', 'parado')
  await digita((await card('Longe')).id, 'conversa velha')
  await frase('Longe').toBe('ouvi: conversa velha')
  await digita((await card('Alfa')).id, 'conversa que fica')
  await frase('Alfa').toBe('ouvi: conversa que fica')
  const arquivo = async (nome: string) => join(pasta, 'claude', 'projects', 'teste', `${(await card(nome)).sessaoId}.jsonl`)
  const [velha, fica] = [await arquivo('Longe'), await arquivo('Alfa')]
  expect([existsSync(velha), existsSync(fica)]).toEqual([true, true])

  const abas = tela.locator('.projeto')
  await expect(abas.last()).toContainText('horta')
  await abas.last().dragTo(abas.nth(1))
  await expect(abas.nth(1)).toContainText('horta')
  expect((await estado()).abas?.['horta']?.posicao).toBe(0)

  await abas.nth(1).hover()
  await tela.getByRole('button', { name: 'More options for horta' }).click()
  await tela.getByRole('button', { name: 'Delete project' }).click()
  await tela.getByLabel('Also delete the Claude conversation').check()
  await tela.getByRole('button', { name: 'Delete permanently' }).click()
  await expect(tela.getByRole('dialog')).toBeHidden({ timeout: 30_000 })
  expect((await estado()).cards.map((c) => c.nome)).toEqual(['Alfa'])
  expect([existsSync(velha), existsSync(fica)]).toEqual([false, true])
})

test('com as ajudas ligadas, quem começa confere a conta, traz uma conversa e prepara o projeto', async () => {
  const loja = join(pasta, 'loja')
  const conversas = join(pasta, 'claude', 'projects', 'antigas')
  mkdirSync(loja)
  mkdirSync(conversas, { recursive: true })
  const sessionId = '0b0f7d0e-1111-4111-8111-000000000001'
  const linhas = [
    { type: 'user', sessionId, cwd: loja, message: { role: 'user', content: 'oi' } },
    { type: 'custom-title', sessionId, customTitle: 'Vitrine' },
  ]
  writeFileSync(join(conversas, `${sessionId}.jsonl`), linhas.map((linha) => `${JSON.stringify(linha)}\n`).join(''))

  await ajudas(true)
  await expect(tela.getByText('Your account is connected')).toBeVisible({ timeout: 60_000 })
  await tela.getByRole('button', { name: 'Choose chats' }).click()
  await tela.getByLabel('Select all').check()
  await tela.getByRole('button', { name: 'Import 1 chat' }).click()
  await tela.getByRole('button', { name: 'Done' }).click()
  expect(await card('Vitrine')).toMatchObject({ pausado: true, pasta: loja, sessaoId: sessionId })
  expect((await estado()).ajudas?.abertura).toBe(false)

  await tela.locator('.projeto', { hasText: 'loja' }).getByRole('button', { name: 'loja', exact: true }).click()
  await tela.getByRole('button', { name: 'Prepare this project' }).filter({ visible: true }).click()
  await nasce('Preparation')
  await frase('Preparation').toContain('ouvi: Prepare this project.')
})

test('no Mac, o menu tem copiar e colar sem recarregar, e o Dock reabre a janela', async () => {
  test.skip(!NO_MAC, 'Só no Mac.')
  const papeis = await app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.items.flatMap((menu) => menu.submenu!.items.map((item) => String(item.role).toLowerCase())))
  expect(papeis).toEqual(expect.arrayContaining(['copy', 'paste', 'selectall', 'quit', 'close']))
  expect(papeis.filter((papel) => /reload|devtools/.test(papel))).toEqual([])
  await cria('Alfa')
  await chega('Alfa', 'parado')
  await tela.close()
  const reaberta = app.waitForEvent('window')
  await app.evaluate(({ app: programa }) => void programa.emit('activate'))
  tela = await reaberta
  await tela.waitForFunction(() => 'central' in window)
  expect((await card('Alfa')).atividade).toBe('parado')
})

test('no Mac, o app não segura o desligamento, e a subida seguinte recupera os chats', async () => {
  test.skip(!NO_MAC, 'Só no Mac.')
  const [a, b] = await par()
  await digita(a, 'primeira')
  await frase('Alfa').toBe('ouvi: primeira')
  await digita(b, 'demora 60000')
  await chega('Beta', 'trabalhando')
  const processo = app.process()
  const saiu = new Promise((pronto) => processo.once('exit', (...fim) => pronto(fim)))
  await app.evaluate(({ app: programa, powerMonitor }) => {
    setTimeout(() => {
      powerMonitor.emit('shutdown')
      programa.quit()
    }, 100)
  })
  expect(await saiu).toEqual([0, null])
  await sobe()
  await chega('Alfa', 'parado')
  await chega('Beta', 'interrompido')
})

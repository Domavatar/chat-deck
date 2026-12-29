import { mkdirSync, renameSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, Notification, session, Tray } from 'electron'
import { acharClaude } from '../claude/comando'
import { abrirBanco } from '../dados/banco'
import { CentralDeChats } from './central'
import { criarPedidos } from './pedidos'

// Sem GPU o app usa cerca de metade da memória (medido em 24/12/2026, docs/planos/app-de-chats.md).
app.disableHardwareAcceleration()

const PAGINA = join(import.meta.dirname, '../renderer/index.html')
const ICONE = join(app.getAppPath(), 'recursos/icone.png')
const NA_BANDEJA = '--bandeja'
const USO_A_CADA_MS = 5 * 60_000

// Só fora do app instalado: o E2E usa uma pasta própria e um Claude de mentira.
const teste = app.isPackaged ? undefined : process.env['CENTRAL_TESTE']
if (teste) app.setPath('userData', teste)

let janela: BrowserWindow | null = null
let bandeja: Tray | null = null
let central: CentralDeChats | null = null

function mostrar(): void {
  if (janela) {
    if (janela.isMinimized()) janela.restore()
    janela.show()
    janela.focus()
    return
  }
  const nova = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 640,
    minHeight: 400,
    title: 'Central de chats',
    icon: ICONE,
    autoHideMenuBar: true,
    webPreferences: { preload: join(import.meta.dirname, '../preload/index.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  janela = nova
  nova.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  nova.webContents.on('will-navigate', (evento) => evento.preventDefault())
  // Fechar destrói a janela, e com ela a memória do renderizador; os chats seguem na bandeja.
  nova.on('closed', () => {
    janela = null
    central?.janelaFechou()
  })
  nova.webContents.on('render-process-gone', () => nova.destroy())
  void nova.loadFile(PAGINA)
  void central?.atualizarUso()
}

function iniciarComWindows(liga: boolean): void {
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: liga, args: [NA_BANDEJA] })
}

async function subir(): Promise<void> {
  const dados = app.getPath('userData')
  mkdirSync(dados, { recursive: true })
  const banco = abrirBanco(join(dados, 'central.db'))
  // Só copiar do terminal; todo o resto é negado.
  const permitida = (permissao: string) => permissao === 'clipboard-sanitized-write'
  session.defaultSession.setPermissionRequestHandler((_conteudo, permissao, responde) => responde(permitida(permissao)))
  session.defaultSession.setPermissionCheckHandler((_conteudo, permissao) => permitida(permissao))

  const mentira = teste ? process.env['CENTRAL_TESTE_CLAUDE'] : undefined
  const envia = (canal: string, ...valores: unknown[]) => {
    if (janela && !janela.isDestroyed()) janela.webContents.send(canal, ...valores)
  }
  const nova = new CentralDeChats({
    banco,
    executavel: mentira ? 'node.exe' : acharClaude(),
    prefixo: mentira ? [mentira] : [],
    ambiente: process.env,
    pastaDeArquivos: dados,
    pastaDoClaude: teste && mentira ? join(teste, 'claude') : (process.env['CLAUDE_CONFIG_DIR'] ?? join(homedir(), '.claude')),
    pastaAppData: teste ?? app.getPath('appData'),
    aoMudar: (estado) => {
      envia('mudou', estado)
      const precisam = estado.cards.filter((card) => card.atividade === 'precisa_de_voce').length
      bandeja?.setToolTip(precisam ? `Central de chats: ${precisam} precisam de você` : 'Central de chats')
    },
    aoReceberSaida: (id, saida) => envia('saida', id, saida),
    avisar: (card) => {
      if (janela?.isFocused()) return
      const aviso = new Notification({ title: card.nome, body: 'Precisa de você.' })
      aviso.on('click', mostrar)
      aviso.show()
    },
  })
  central = nova

  const configura = () => iniciarComWindows(banco.lerConfig().iniciaComWindows)
  const responder = criarPedidos(
    nova,
    async () => {
      const escolha = await dialog.showOpenDialog(janela!, { properties: ['openDirectory'] })
      return escolha.filePaths[0] ?? null
    },
    configura,
  )
  ipcMain.handle('pedir', (evento, nome: unknown, valores: unknown) => {
    if (evento.sender !== janela?.webContents || evento.senderFrame !== evento.sender.mainFrame) throw new Error('Pedido recusado.')
    return responder(nome, valores)
  })
  configura()

  bandeja = new Tray(nativeImage.createFromPath(ICONE))
  bandeja.setToolTip('Central de chats')
  bandeja.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Abrir', click: mostrar },
      { type: 'separator' },
      { label: 'Sair e fechar os chats', click: () => app.quit() },
    ]),
  )
  bandeja.on('click', mostrar)

  const copia = () => {
    try {
      const nova = join(dados, 'central-nova.bak')
      rmSync(nova, { force: true })
      banco.copiarPara(nova)
      renameSync(nova, join(dados, `central-${new Date().getDay()}.bak`))
    } catch {
      // A cópia é a segunda defesa; falhar aqui não pode derrubar os chats.
    }
  }
  copia()
  setInterval(copia, 24 * 60 * 60 * 1000)
  // Cada leitura abre um Claude por alguns segundos: só com alguém olhando.
  setInterval(() => {
    if (janela && !janela.isMinimized()) void nova.atualizarUso()
  }, USO_A_CADA_MS)

  let saiu = false
  app.on('before-quit', (evento) => {
    if (saiu) return
    evento.preventDefault()
    void nova.encerrar().finally(() => {
      banco.fechar()
      saiu = true
      app.quit()
    })
  })

  const chats = nova.iniciar()
  if (!process.argv.includes(NA_BANDEJA)) mostrar()
  await chats
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.setAppUserModelId('br.domavatar.central-de-chats')
  app.on('second-instance', mostrar)
  app.on('window-all-closed', () => undefined)
  app
    .whenReady()
    .then(subir)
    .catch((erro: unknown) => {
      dialog.showErrorBox('Central de chats', erro instanceof Error ? erro.message : 'O app não conseguiu iniciar.')
      app.exit(1)
    })
}

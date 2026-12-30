import { spawn } from 'node:child_process'
import { mkdirSync, renameSync, rmSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, nativeTheme, Notification, powerMonitor, session, shell, Tray } from 'electron'
import { RecusaDoCanal } from '../claude/canal'
import { acharClaude } from '../claude/comando'
import { completarPath, NO_MAC } from '../claude/sistema'
import { abrirBanco } from '../dados/banco'
import type { Cor } from '../nucleo/contratos'
import { estaInteiro, procurarAtualizacao } from './atualizacao'
import { CentralDeChats } from './central'
import { criarEncerramento } from './encerramento'
import { criarPedidos } from './pedidos'

// Sem GPU o app usa cerca de metade da memória (medido em 24/12/2026, docs/planos/app-de-chats.md).
app.disableHardwareAcceleration()
// Vale também para a barra de título e os diálogos do Windows.
nativeTheme.themeSource = 'dark'

const PAGINA = join(import.meta.dirname, '../renderer/index.html')
const ICONE = join(app.getAppPath(), 'recursos/icone.png')
/** O Mac acha o `@2x` ao lado e, pelo nome, pinta o ícone conforme a barra de menus. */
const ICONE_DA_BANDEJA = NO_MAC ? join(app.getAppPath(), 'recursos/bandejaTemplate.png') : ICONE
const NA_BANDEJA = '--bandeja'
const USO_A_CADA_MS = 5 * 60_000
const PROCURA_ATUALIZACAO_MS = 30_000
/** O `--fundo` de cada paleta da janela. */
const FUNDO: Record<Cor, string> = { blue: '#1b1d22', gray: '#1d1d1d', lime: '#1c1e19', purple: '#1e1c21', orange: '#211c19', pink: '#201b1f' }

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
    title: 'Chat Deck',
    icon: ICONE,
    // Sem isto a janela abre branca por um instante.
    backgroundColor: FUNDO[central?.estado().cor ?? 'blue'],
    autoHideMenuBar: true,
    webPreferences: { preload: join(import.meta.dirname, '../preload/index.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  janela = nova
  // Link de um terminal vai para o navegador. O endereço vem do Claude: outro protocolo poderia abrir um programa.
  nova.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url).catch(() => undefined)
    return { action: 'deny' }
  })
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
  if (app.isPackaged) app.setLoginItemSettings(NO_MAC ? { openAtLogin: liga } : { openAtLogin: liga, args: [NA_BANDEJA] })
}

/** O Mac não passa argumentos a quem abre com o sistema. */
const abriuComOSistema = () => (NO_MAC ? app.getLoginItemSettings().wasOpenedAtLogin : process.argv.includes(NA_BANDEJA))

/** No Mac, copiar, colar e sair pelo teclado dependem do menu. O padrão do Electron traria também recarregar a janela. */
function menuDoMac(): Menu {
  return Menu.buildFromTemplate([
    {
      label: 'Chat Deck',
      submenu: [
        { role: 'about', label: 'About Chat Deck' },
        { type: 'separator' },
        { role: 'hide', label: 'Hide Chat Deck' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit', label: 'Quit Chat Deck' },
      ],
    },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'close' }] },
  ])
}

async function subir(): Promise<void> {
  if (NO_MAC) Menu.setApplicationMenu(menuDoMac())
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
    // Procurado a cada uso: o app abre sem o Claude e o acha assim que a pessoa o instala.
    get executavel() {
      return mentira ? (NO_MAC ? 'node' : 'node.exe') : acharClaude()
    },
    prefixo: mentira ? [mentira] : [],
    ambiente: process.env,
    ambientePronto: NO_MAC ? completarPath(process.env).catch(() => undefined) : undefined,
    pastaDeArquivos: dados,
    pastaDoClaude: teste && mentira ? join(teste, 'claude') : (process.env['CLAUDE_CONFIG_DIR'] ?? join(homedir(), '.claude')),
    aoMudar: (estado) => {
      envia('mudou', estado)
      const precisam = estado.cards.filter((card) => card.atividade === 'precisa_de_voce').length
      bandeja?.setToolTip(precisam ? `Chat Deck: ${precisam} need${precisam === 1 ? 's' : ''} you` : 'Chat Deck')
    },
    aoReceberSaida: (id, saida) => envia('saida', id, saida),
    avisar: (card) => {
      if (janela?.isFocused()) return
      const aviso = new Notification({ title: card.nome, body: 'Needs you.' })
      aviso.on('click', mostrar)
      aviso.show()
    },
  })
  central = nova

  const configura = () => iniciarComWindows(banco.lerConfig().iniciaComWindows)
  const pastaDaAtualizacao = join(dados, 'atualizacao')
  const procura = async () => {
    // No Mac a versão nova é instalada à mão.
    const achada = NO_MAC ? null : await procurarAtualizacao(pastaDaAtualizacao, app.getVersion())
    nova.haAtualizacao(achada?.versao ?? null)
    return achada
  }
  void procura().then((achada) => {
    // O instalador da versão que já está aqui ocupa mais de 100 MB à toa. Logo depois de atualizar ele ainda está fechando.
    if (!achada) rm(pastaDaAtualizacao, { recursive: true, force: true, maxRetries: 10, retryDelay: 1_000 }).catch(() => undefined)
  })
  setInterval(() => void procura(), PROCURA_ATUALIZACAO_MS)
  const atualizar = async () => {
    const achada = await procura()
    if (!achada || !(await estaInteiro(achada))) throw new RecusaDoCanal('The installer for the new version is incomplete. Build it again.')
    const instalador = spawn(achada.arquivo, ['--updated'], { detached: true, stdio: 'ignore' })
    await new Promise<void>((abriu, falhou) => {
      instalador.once('spawn', abriu)
      instalador.once('error', falhou)
    })
    instalador.unref()
    app.quit()
  }

  const responder = criarPedidos(
    nova,
    async () => {
      const escolha = await dialog.showOpenDialog(janela!, { properties: ['openDirectory'] })
      return escolha.filePaths[0] ?? null
    },
    configura,
    atualizar,
  )
  ipcMain.handle('pedir', (evento, nome: unknown, valores: unknown) => {
    if (evento.sender !== janela?.webContents || evento.senderFrame !== evento.sender.mainFrame) throw new Error('Request refused.')
    return responder(nome, valores)
  })
  configura()

  bandeja = new Tray(nativeImage.createFromPath(ICONE_DA_BANDEJA))
  bandeja.setToolTip('Chat Deck')
  bandeja.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open', click: mostrar },
      { type: 'separator' },
      { label: 'Quit and close chats', click: () => app.quit() },
    ]),
  )
  // No Mac o clique já abre o menu.
  if (!NO_MAC) bandeja.on('click', mostrar)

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

  const encerramento = criarEncerramento(nova, banco, () => app.quit())
  // Também ao encerrar a sessão da pessoa.
  if (NO_MAC) powerMonitor.on('shutdown', encerramento.sistemaVaiDesligar)
  app.on('before-quit', encerramento.antesDeSair)

  const chats = nova.iniciar()
  if (!abriuComOSistema()) mostrar()
  // Clique no Dock. Só agora: antes, abrir com o sistema mostraria a janela.
  app.on('activate', mostrar)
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
      dialog.showErrorBox('Chat Deck', erro instanceof Error ? erro.message : 'The app couldn’t start.')
      app.exit(1)
    })
}

import { join } from 'node:path'
import { app, BrowserWindow } from 'electron'

// Sem GPU o app usa cerca de metade da memória (medido em 24/12/2026, docs/planos/app-de-chats.md).
app.disableHardwareAcceleration()

void app.whenReady().then(() => {
  const janela = new BrowserWindow({
    webPreferences: { preload: join(import.meta.dirname, '../preload/index.cjs'), sandbox: true, contextIsolation: true },
  })
  void janela.loadFile(join(import.meta.dirname, '../renderer/index.html'))
})

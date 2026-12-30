import { createRoot } from 'react-dom/client'
import type { Central } from '../nucleo/contratos'
import { App } from './App'
import '@xterm/xterm/css/xterm.css'
import './estilo.css'

declare global {
  interface Window {
    central: Central
  }
}

// O estado só chega depois do primeiro desenho, e a janela piscaria em azul.
document.documentElement.dataset.cor = localStorage.getItem('cor') ?? 'blue'
createRoot(document.getElementById('raiz')!).render(<App central={window.central} />)

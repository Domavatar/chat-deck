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

createRoot(document.getElementById('raiz')!).render(<App central={window.central} />)

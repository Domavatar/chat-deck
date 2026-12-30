import { contextBridge, ipcRenderer } from 'electron'
import type { Central, EstadoDaTela } from '../nucleo/contratos'

function ouvir<A extends unknown[]>(canal: string, ouvinte: (...dados: A) => void): () => void {
  const repassa = (_evento: unknown, ...dados: unknown[]) => ouvinte(...(dados as A))
  ipcRenderer.on(canal, repassa)
  return () => ipcRenderer.off(canal, repassa)
}

const pedir = (nome: string, ...dados: unknown[]) => ipcRenderer.invoke('pedir', nome, dados)

const central: Central = {
  estado: () => pedir('estado'),
  aoMudar: (ouvinte) => ouvir<[EstadoDaTela]>('mudou', ouvinte),
  criarCard: (novo) => pedir('criarCard', novo),
  mudarCard: (id, mudanca) => pedir('mudarCard', id, mudanca),
  apagarCard: (id, comConversa = false) => pedir('apagarCard', id, comConversa),
  ligar: (a, b) => pedir('ligar', a, b),
  desligar: (a, b) => pedir('desligar', a, b),
  acordar: (id) => pedir('acordar', id),
  dormir: (id) => pedir('dormir', id),
  abrirTerminal: (id, colunas, linhas) => pedir('abrirTerminal', id, colunas, linhas),
  fecharTerminal: (id) => pedir('fecharTerminal', id),
  escrever: (id, dados) => void pedir('escrever', id, dados),
  redimensionar: (id, colunas, linhas) => void pedir('redimensionar', id, colunas, linhas),
  aoReceberSaida: (ouvinte) => ouvir<[string, string]>('saida', ouvinte),
  escolherPasta: () => pedir('escolherPasta'),
  configurar: (config) => pedir('configurar', config),
  listarConversas: () => pedir('listarConversas'),
  importarConversas: (ids) => pedir('importarConversas', ids),
  conferirPreparo: (id) => pedir('conferirPreparo', id),
  conferirClaude: () => pedir('conferirClaude'),
  entrarNaConta: () => pedir('entrarNaConta'),
  atualizar: () => pedir('atualizar'),
}

contextBridge.exposeInMainWorld('central', central)

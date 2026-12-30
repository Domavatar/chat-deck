import type { Ajudas } from '../nucleo/contratos'

export const AJUDAS: { id: keyof Ajudas; nome: string; semEla: string }[] = [
  { id: 'preparar', nome: 'Prepare this project', semEla: 'Off: hides the button and the menu item. Files stay.' },
  { id: 'habitos', nome: 'Good habits', semEla: 'Off: new chats open without these instructions. Changes only reach chats opened afterwards.' },
  { id: 'comecos', nome: 'Starting points', semEla: 'Off: New chat asks only for the name.' },
  { id: 'abertura', nome: 'Setup guide', semEla: 'Off: with no projects, shows the simple first screen.' },
  { id: 'dicas', nome: 'Tips', semEla: 'Off: no tips appear.' },
]

export const todasAsAjudas = (ligadas: boolean): Ajudas => ({ preparar: ligadas, habitos: ligadas, comecos: ligadas, abertura: ligadas, dicas: ligadas })

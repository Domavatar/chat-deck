import { expect, it } from 'vitest'
import type { CardNaTela } from '../nucleo/contratos'
import { agrupar, chamadoDoTopo, nomeDaPasta, textoDoErro, textoEsperando } from './textos'

const card = (nome: string, pasta: string, ordem: number, atividade: CardNaTela['atividade'] = 'parado') =>
  ({ nome, pasta, ordem, atividade }) as CardNaTela

it('agrupa pelo nome da última pasta, na ordem dos cards', () => {
  const grupos = agrupar([card('c', 'C:\\a\\site', 2), card('a', 'C:\\x\\app\\', 0), card('b', 'D:/y/site', 1)])
  expect(grupos.map(([projeto, cards]) => [projeto, cards.map((c) => c.nome)])).toEqual([
    ['app', ['a']],
    ['site', ['b', 'c']],
  ])
  expect(nomeDaPasta('C:\\')).toBe('C:')
})

it('conta quem precisa de você e as mensagens esperando', () => {
  expect(chamadoDoTopo([card('a', 'x', 0)])).toBe('')
  expect(chamadoDoTopo([card('a', 'x', 0, 'precisa_de_voce'), card('b', 'x', 1, 'precisa_de_voce')])).toBe('2 chats precisam de você')
  expect(textoEsperando(1)).toBe('1 mensagem esperando')
})

it('tira o embrulho do Electron do erro', () => {
  expect(textoDoErro(new Error("Error invoking remote method 'ligar': Error: card não existe"))).toBe('card não existe')
})

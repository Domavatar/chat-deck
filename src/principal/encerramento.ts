import type { Banco } from '../dados/banco'
import type { CentralDeChats } from './central'

/** Outro programa pode cancelar o desligamento, e o Mac não avisa: depois deste prazo, sair volta a esperar os chats. */
const AVISO_VALE_MS = 2 * 60_000

export function criarEncerramento(central: Pick<CentralDeChats, 'encerrar' | 'largar'>, banco: Pick<Banco, 'fechar'>, sair: () => void) {
  let fechado = false
  let avisadoEm = -Infinity

  function fecharBanco() {
    fechado = true
    banco.fechar()
  }

  return {
    /** Só anota: se o desligamento for cancelado aqui, o app continua inteiro. */
    sistemaVaiDesligar() {
      avisadoEm = Date.now()
    },
    antesDeSair(evento: { preventDefault(): void }) {
      if (fechado) return
      if (Date.now() - avisadoEm < AVISO_VALE_MS) {
        // Segurar a saída aqui cancelaria o desligamento do Mac. Os Claudes caem com o terminal, e a próxima subida os recupera.
        central.largar()
        fecharBanco()
        return
      }
      evento.preventDefault()
      void central.encerrar().finally(() => {
        // O sistema pode ter mandado desligar enquanto os chats encerravam.
        if (fechado) return
        fecharBanco()
        sair()
      })
    },
  }
}

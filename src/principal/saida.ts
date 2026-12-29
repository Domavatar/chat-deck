/** Um quadro da tela. */
const JUNTA_POR_MS = 16

export interface SaidaJunta {
  receber(dados: string): void
  /** Entrega já o que esperava. */
  soltar(): void
  /** Joga fora o que esperava: ninguém mais está vendo, e o histórico já o guardou. */
  descartar(): void
}

/** O Claude escreve em muitos pedaços pequenos, e cada um custava um desenho da janela. O primeiro depois de uma pausa vai na hora, para a tecla não atrasar. */
export function juntarSaida(enviar: (dados: string) => void): SaidaJunta {
  let junto = ''
  let relogio: NodeJS.Timeout | undefined

  function descartar() {
    clearTimeout(relogio)
    relogio = undefined
    junto = ''
  }

  function soltar() {
    const dados = junto
    descartar()
    if (dados) enviar(dados)
  }

  function passar() {
    const havia = junto !== ''
    soltar()
    if (havia) relogio = setTimeout(passar, JUNTA_POR_MS)
  }

  return {
    receber(dados) {
      junto += dados
      if (!relogio) passar()
    },
    soltar,
    descartar,
  }
}

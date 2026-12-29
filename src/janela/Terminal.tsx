import { useEffect, useRef } from 'react'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal as Xterm } from '@xterm/xterm'
import type { Central } from '../nucleo/contratos'

// Abrir e fechar o mesmo card vão em fila: um fechar que ultrapassa um abrir lento deixaria o principal mandando saída.
const filas = new Map<string, Promise<unknown>>()

function naFila<T>(id: string, pedido: () => Promise<T>): Promise<T> {
  const proximo = (filas.get(id) ?? Promise.resolve()).then(pedido)
  filas.set(id, proximo.catch(() => {}))
  return proximo
}

interface Props {
  central: Central
  id: string
  nome: string
  focado: boolean
  /** Muda a cada clique no card, para o foco voltar ao terminal que já estava escolhido. */
  vez: number
  aoFocar: () => void
  aoFechar: () => void
  aoSair: () => void
  aoFalhar: (erro: unknown) => void
}

export function Terminal({ central, id, nome, focado, vez, aoFocar, aoFechar, aoSair, aoFalhar }: Props) {
  const caixa = useRef<HTMLDivElement>(null)
  const terminal = useRef<Xterm>(null)
  const avisos = useRef({ aoSair, aoFalhar })
  useEffect(() => {
    avisos.current = { aoSair, aoFalhar }
  })

  useEffect(() => {
    const tela = caixa.current!
    const xterm = new Xterm({
      scrollback: 3000,
      cursorBlink: !matchMedia('(prefers-reduced-motion: reduce)').matches,
      fontFamily: "'Cascadia Mono', Consolas, monospace",
      fontSize: 13,
      theme: { background: '#14161a', foreground: '#e4e6ea' },
      linkHandler: {
        activate: (_evento, endereco) => void window.open(endereco),
        // O texto do link pode dizer uma coisa e o endereço ser outro.
        hover: (_evento, endereco) => (tela.title = endereco),
        leave: () => tela.removeAttribute('title'),
      },
    })
    const ajuste = new FitAddon()
    xterm.loadAddon(ajuste)
    xterm.open(tela)
    ajuste.fit()
    terminal.current = xterm

    xterm.attachCustomKeyEventHandler((tecla) => {
      const apertou = tecla.type === 'keydown'
      // O terminal prende o Tab, então o teclado precisa de outra saída.
      if (tecla.key === 'F6') {
        if (apertou) avisos.current.aoSair()
      } else if (tecla.key === 'Enter' && tecla.shiftKey) {
        if (apertou) central.escrever(id, '\x1b\r')
      } else if (tecla.ctrlKey && tecla.key.toLowerCase() === 'c' && xterm.hasSelection()) {
        if (apertou) {
          navigator.clipboard.writeText(xterm.getSelection()).catch(avisos.current.aoFalhar)
          xterm.clearSelection()
        }
      } else {
        // Sem preventDefault, o Ctrl+V vira o evento paste, que o xterm já trata.
        return !(tecla.ctrlKey && tecla.key.toLowerCase() === 'v')
      }
      tecla.preventDefault()
      return false
    })

    let montado = true
    let espera: string[] | null = []
    const parar = central.aoReceberSaida((de, dados) => {
      if (de !== id) return
      if (espera) espera.push(dados)
      else xterm.write(dados)
    })
    xterm.onResize(({ cols, rows }) => central.redimensionar(id, cols, rows))
    naFila(id, () => central.abrirTerminal(id, xterm.cols, xterm.rows)).then(
      (historico) => {
        if (!montado) return
        // A digitação só liga depois do histórico: perguntas de terminal gravadas nele não podem ser respondidas de novo.
        xterm.write(historico, () => xterm.onData((dados) => central.escrever(id, dados)))
        for (const dados of espera ?? []) xterm.write(dados)
        espera = null
      },
      (erro) => avisos.current.aoFalhar(erro),
    )

    const observador = new ResizeObserver(() => ajuste.fit())
    observador.observe(tela)

    return () => {
      montado = false
      observador.disconnect()
      parar()
      naFila(id, () => central.fecharTerminal(id)).catch((erro) => avisos.current.aoFalhar(erro))
      xterm.dispose()
    }
  }, [central, id])

  useEffect(() => {
    if (focado) terminal.current?.focus()
  }, [focado, vez])

  return (
    <section className={focado ? 'terminal focado' : 'terminal'} aria-label={`Terminal de ${nome}`} onFocus={aoFocar} onPointerDown={aoFocar}>
      <header>
        <h2>{nome}</h2>
        <span>F6 volta aos cards</span>
        <button type="button" onClick={aoFechar} aria-label={`Fechar o terminal de ${nome}`}>
          Fechar
        </button>
      </header>
      <div className="tela" ref={caixa} />
    </section>
  )
}
